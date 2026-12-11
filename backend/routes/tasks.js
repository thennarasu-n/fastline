import { Router } from "express";
import mongoose from "mongoose";
import Task from "../models/Task.js";
import Team from "../models/Team.js";
import User from "../models/User.js";
import { employeeRecords } from "../models/constants.js";
import {
  canManageTasks,
  getTaskReadFilter,
  getTaskUpdateFilter,
  getWorkspaceId,
  isTaskProgressUpdate,
  requireRoles,
} from "../security/authorization.js";
import { createWorkspaceNotification } from "../services/notifications.js";

const router = Router();
const TASK_FIELDS = new Set(["title", "description", "assigneeEmployeeId", "team", "priority", "dueDate", "status"]);

function readTaskPayload(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) return null;
  const entries = Object.entries(body);
  if (entries.length === 0 || entries.some(([key]) => !TASK_FIELDS.has(key))) return null;
  return Object.fromEntries(entries);
}

function findEmployeeRecord(employeeId) {
  return employeeRecords.find((employee) => employee.employeeId === employeeId) ?? null;
}

async function validateTeam(teamName, workspaceId) {
  return typeof teamName === "string"
    && Boolean(await Team.exists({ name: teamName.trim(), owner: workspaceId }));
}

router.get(
  "/assignees",
  requireRoles("admin", "manager"),
  async (request, response) => {
    const linkedUsers = await User.find({
      workspaceId: getWorkspaceId(request.user),
      role: "employee",
      employeeId: { $in: employeeRecords.map((employee) => employee.employeeId) },
    }).select("employeeId email");
    const emailByEmployeeId = new Map(linkedUsers.map((user) => [user.employeeId, user.email]));
    return response.json({
      data: employeeRecords.map((employee) => ({
        ...employee,
        linkedAccount: emailByEmployeeId.has(employee.employeeId),
        email: emailByEmployeeId.get(employee.employeeId) ?? null,
      })),
    });
  },
);

router.use(requireRoles("admin", "manager", "employee"));

router.get("/", async (request, response) => {
  const tasks = await Task.find(getTaskReadFilter(request.user)).sort({ createdAt: -1 });
  return response.json({ data: tasks });
});

router.get("/:id", async (request, response) => {
  if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
    return response.status(400).json({ message: "Invalid task ID." });
  }
  const task = await Task.findOne({
    _id: request.params.id,
    ...getTaskReadFilter(request.user),
  });
  if (!task) return response.status(404).json({ message: "Task not found." });
  return response.json({ data: task });
});

router.post("/", requireRoles("admin", "manager"), async (request, response) => {
  const payload = readTaskPayload(request.body);
  if (
    !payload
    || !["title", "description", "assigneeEmployeeId", "team", "priority", "dueDate", "status"]
      .every((field) => Object.hasOwn(payload, field))
  ) {
    return response.status(400).json({ message: "Provide all required task fields." });
  }

  const workspaceId = getWorkspaceId(request.user);
  const assignee = findEmployeeRecord(payload.assigneeEmployeeId);
  const teamExists = await validateTeam(payload.team, workspaceId);
  if (!assignee) {
    return response.status(400).json({ message: "Select a valid employee." });
  }
  if (!teamExists) {
    return response.status(400).json({ message: "Select a team that exists in this workspace." });
  }

  const task = await Task.create({
    ...payload,
    assignee: assignee.name,
    team: payload.team.trim(),
    owner: workspaceId,
  });
  await createWorkspaceNotification({
    workspaceId,
    actor: request.user._id,
    type: "task_created",
    message: `${request.user.name} created "${task.title}" for ${task.assignee}.`,
    resourceType: "task",
    resourceId: task.id,
  });
  return response.status(201).json({ data: task });
});

async function updateTask(request, response) {
  const payload = readTaskPayload(request.body);
  if (!payload) {
    return response.status(400).json({ message: "Provide valid task fields to update." });
  }

  if (!canManageTasks(request.user) && !isTaskProgressUpdate(payload)) {
    return response.status(403).json({ message: "Employees may only update the progress of their assigned tasks." });
  }

  if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
    return response.status(400).json({ message: "Invalid task ID." });
  }

  const task = await Task.findOne({
    _id: request.params.id,
    ...getTaskUpdateFilter(request.user),
  });
  if (!task) return response.status(404).json({ message: "Task not found." });
  const previousTask = {
    title: task.title,
    description: task.description,
    assigneeEmployeeId: task.assigneeEmployeeId,
    team: task.team,
    priority: task.priority,
    dueDate: task.dueDate,
    status: task.status,
  };

  if (canManageTasks(request.user)) {
    const workspaceId = getWorkspaceId(request.user);
    if (payload.assigneeEmployeeId !== undefined) {
      const assignee = findEmployeeRecord(payload.assigneeEmployeeId);
      if (!assignee) {
        return response.status(400).json({ message: "Select a valid employee." });
      }
      task.assigneeEmployeeId = assignee.employeeId;
      task.assigneeUser = null;
      task.assignee = assignee.name;
    }
    if (payload.team !== undefined) {
      if (!await validateTeam(payload.team, workspaceId)) {
        return response.status(400).json({ message: "Select a team that exists in this workspace." });
      }
      task.team = payload.team.trim();
    }

    for (const [field, value] of Object.entries(payload)) {
      if (field !== "assigneeEmployeeId" && field !== "team") {
        task[field] = value;
      }
    }
  } else {
    task.status = payload.status;
  }

  await task.save();
  const workspaceId = getWorkspaceId(request.user);
  if (previousTask.status !== task.status) {
    await createWorkspaceNotification({
      workspaceId,
      actor: request.user._id,
      type: "task_progress",
      message: `${request.user.name} changed "${task.title}" to ${task.status}.`,
      resourceType: "task",
      resourceId: task.id,
    });
  }
  if (
    payload.assigneeEmployeeId !== undefined
    && previousTask.assigneeEmployeeId !== task.assigneeEmployeeId
  ) {
    await createWorkspaceNotification({
      workspaceId,
      actor: request.user._id,
      type: "task_assigned",
      message: `${request.user.name} assigned "${task.title}" to ${task.assignee}.`,
      resourceType: "task",
      resourceId: task.id,
    });
  }
  const hasOtherChanges = Object.keys(payload).some((field) =>
    field !== "status"
    && field !== "assigneeEmployeeId"
    && String(previousTask[field] ?? "") !== String(task[field] ?? ""),
  );
  if (hasOtherChanges) {
    await createWorkspaceNotification({
      workspaceId,
      actor: request.user._id,
      type: "task_updated",
      message: `${request.user.name} updated "${task.title}".`,
      resourceType: "task",
      resourceId: task.id,
    });
  }
  return response.json({ data: task });
}

router.put("/:id", updateTask);
router.patch("/:id", updateTask);

router.delete("/:id", requireRoles("admin", "manager"), async (request, response) => {
  if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
    return response.status(400).json({ message: "Invalid task ID." });
  }
  const deleted = await Task.findOneAndDelete({
    _id: request.params.id,
    owner: getWorkspaceId(request.user),
  });
  if (!deleted) return response.status(404).json({ message: "Task not found." });
  await createWorkspaceNotification({
    workspaceId: getWorkspaceId(request.user),
    actor: request.user._id,
    type: "task_deleted",
    message: `${request.user.name} deleted "${deleted.title}".`,
    resourceType: "task",
    resourceId: deleted.id ?? request.params.id,
  });
  return response.json({ data: { id: deleted.id ?? request.params.id, deleted: true } });
});

export default router;
