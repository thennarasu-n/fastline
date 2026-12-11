import { Router } from "express";
import EmployeeProfile from "../models/EmployeeProfile.js";
import User from "../models/User.js";
import { employeeIds, employees } from "../models/constants.js";
import { getWorkspaceId, requireRoles } from "../security/authorization.js";
import { getCloudinaryConfig, validateEmployeePhoto } from "../services/cloudinary.js";
import { createWorkspaceNotification } from "../services/notifications.js";

const router = Router();

router.get("/join-requests", requireRoles("admin", "manager"), async (request, response) => {
  const requests = await User.find({
    requestedWorkspaceId: getWorkspaceId(request.user),
    approvalStatus: "pending",
    role: "employee",
  }).select("name email createdAt").sort({ createdAt: 1 });
  return response.json({
    data: requests.map((joinRequest) => ({
      id: joinRequest.id,
      name: joinRequest.name,
      email: joinRequest.email,
      createdAt: joinRequest.createdAt,
    })),
  });
});

router.post(
  "/join-requests/:id/approve",
  requireRoles("admin", "manager"),
  async (request, response) => {
    const { employeeId } = request.body ?? {};
    if (!Object.values(employeeIds).includes(employeeId)) {
      return response.status(400).json({ message: "Select a valid Employee ID." });
    }

    const workspaceId = getWorkspaceId(request.user);
    const joinRequest = await User.findOne({
      _id: request.params.id,
      requestedWorkspaceId: workspaceId,
      approvalStatus: "pending",
      role: "employee",
    });
    if (!joinRequest) {
      return response.status(404).json({ message: "Pending join request not found." });
    }

    const assignedEmployee = await User.findOne({
      _id: { $ne: joinRequest._id },
      workspaceId,
      employeeId,
    });
    if (assignedEmployee) {
      return response.status(409).json({ message: "That Employee ID is already linked to an account in this workspace." });
    }

    joinRequest.workspaceId = workspaceId;
    joinRequest.employeeId = employeeId;
    joinRequest.approvalStatus = "approved";
    await joinRequest.save();
    await createWorkspaceNotification({
      workspaceId,
      actor: request.user._id,
      recipient: joinRequest._id,
      type: "employee_join_approved",
      message: `Your request to join the workspace was approved as ${employeeId}.`,
      resourceType: "employee",
      resourceId: joinRequest.id,
    });
    return response.json({
      data: {
        id: joinRequest.id,
        name: joinRequest.name,
        email: joinRequest.email,
        employeeId: joinRequest.employeeId,
      },
    });
  },
);

router.post(
  "/join-requests/:id/reject",
  requireRoles("admin", "manager"),
  async (request, response) => {
    const joinRequest = await User.findOne({
      _id: request.params.id,
      requestedWorkspaceId: getWorkspaceId(request.user),
      approvalStatus: "pending",
      role: "employee",
    });
    if (!joinRequest) {
      return response.status(404).json({ message: "Pending join request not found." });
    }

    joinRequest.approvalStatus = "rejected";
    await joinRequest.save();
    await createWorkspaceNotification({
      workspaceId: getWorkspaceId(request.user),
      actor: request.user._id,
      audience: ["admin", "manager"],
      type: "employee_join_rejected",
      message: `${request.user.name} declined ${joinRequest.name}'s workspace request.`,
      resourceType: "employee",
      resourceId: joinRequest.id,
    });
    return response.json({ data: { id: joinRequest.id, rejected: true } });
  },
);

router.post("/link", requireRoles("admin", "manager"), async (request, response) => {
  const { email, employeeId } = request.body ?? {};
  if (
    typeof email !== "string"
    || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    || !Object.values(employeeIds).includes(employeeId)
  ) {
    return response.status(400).json({ message: "Provide a valid employee email and Employee ID." });
  }

  const employee = await User.findOne({
    email: email.trim().toLowerCase(),
    role: "employee",
  });
  if (!employee) {
    return response.status(404).json({ message: "No Employee account was found with that email." });
  }
  if (employee.approvalStatus === "pending") {
    return response.status(409).json({ message: "Approve this employee's join request before linking their account." });
  }

  const workspaceId = getWorkspaceId(request.user);
  if (employee.workspaceId && String(employee.workspaceId) !== String(workspaceId)) {
    return response.status(409).json({ message: "This Employee account is already linked to another workspace." });
  }
  if (employee.employeeId && employee.employeeId !== employeeId) {
    return response.status(409).json({ message: "This Employee account is already linked to a different Employee ID." });
  }

  const assignedEmployee = await User.findOne({
    _id: { $ne: employee._id },
    workspaceId,
    employeeId,
  });
  if (assignedEmployee) {
    return response.status(409).json({ message: "That Employee ID is already linked to another account in this workspace." });
  }

  employee.workspaceId = workspaceId;
  employee.employeeId = employeeId;
  await employee.save();

  return response.json({
    data: {
      id: employee.id,
      name: employee.name,
      email: employee.email,
      employeeId: employee.employeeId,
    },
  });
});

router.get("/", async (request, response) => {
  const profiles = await EmployeeProfile.find({ owner: request.user._id });
  const profilesByName = new Map(profiles.map((profile) => [profile.name, profile]));
  return response.json({
    data: employees.map((name) => ({
      name,
      employeeId: profilesByName.get(name)?.employeeId ?? employeeIds[name],
      photo: profilesByName.get(name)?.photo ?? null,
    })),
  });
});

router.put("/:name/profile-photo", async (request, response) => {
  const { name } = request.params;
  if (!employees.includes(name)) {
    return response.status(404).json({ message: "Employee not found." });
  }

  const config = getCloudinaryConfig();
  if (!config) {
    return response.status(503).json({ message: "Cloudinary is not configured on the API server." });
  }

  const validationError = validateEmployeePhoto(request.body?.photo, request.user.id, config.cloudName);
  if (validationError) {
    return response.status(400).json({ message: validationError });
  }

  const profile = await EmployeeProfile.findOne({ owner: request.user._id, name })
    ?? new EmployeeProfile({ owner: request.user._id, name });
  profile.employeeId = employeeIds[name];
  profile.photo = request.body.photo;
  await profile.save();

  return response.json({ data: { name: profile.name, employeeId: profile.employeeId, photo: profile.photo } });
});

export default router;
