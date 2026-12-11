import test from "node:test";
import assert from "node:assert/strict";
import {
  canManageTasks,
  getLoginRole,
  getNotificationReadFilter,
  getTaskReadFilter,
  getTaskUpdateFilter,
  getUserRole,
  getWorkspaceId,
  isTaskProgressUpdate,
  requireRoles,
} from "../security/authorization.js";

test("legacy accounts without a role retain admin access", () => {
  const legacyUser = { _id: "workspace-1" };

  assert.equal(getUserRole(legacyUser), "admin");
  assert.equal(canManageTasks(legacyUser), true);
  assert.equal(getWorkspaceId(legacyUser), "workspace-1");
});

test("managers and employees use their assigned workspace", () => {
  const manager = { _id: "manager-1", role: "manager", workspaceId: "workspace-1" };
  const employee = { _id: "employee-1", role: "employee", workspaceId: "workspace-1" };

  assert.deepEqual(getTaskReadFilter(manager), { owner: "workspace-1" });
  assert.deepEqual(getTaskReadFilter(employee), { owner: "workspace-1" });
  assert.deepEqual(getTaskUpdateFilter(employee), {
    owner: "workspace-1",
    $or: [{ assigneeUser: "employee-1" }],
  });
  assert.equal(canManageTasks(manager), true);
  assert.equal(canManageTasks(employee), false);
});

test("employees can read workspace tasks but update only tasks assigned to them", () => {
  const employee = {
    _id: "employee-1",
    role: "employee",
    workspaceId: "workspace-1",
    employeeId: "EMP-001",
  };

  assert.deepEqual(getTaskReadFilter(employee), { owner: "workspace-1" });
  assert.deepEqual(getTaskUpdateFilter(employee), {
    owner: "workspace-1",
    $or: [
      { assigneeUser: "employee-1" },
      { assigneeEmployeeId: "EMP-001" },
    ],
  });
});

test("notification feed is scoped to the user's workspace and role", () => {
  const employee = { _id: "employee-1", role: "employee", workspaceId: "workspace-1" };
  const filter = getNotificationReadFilter(employee);

  assert.equal(filter.owner, "workspace-1");
  assert.deepEqual(filter.actor, { $ne: "employee-1" });
  assert.deepEqual(filter.$and[0].$or, [
    { recipient: "employee-1" },
    { recipient: { $exists: false } },
  ]);
  assert.deepEqual(filter.$and[1].$or[2], { audience: "employee" });
});

test("employee progress updates can change status and nothing else", () => {
  assert.equal(isTaskProgressUpdate({ status: "In Progress" }), true);
  assert.equal(isTaskProgressUpdate({ status: "Completed", title: "Changed" }), false);
  assert.equal(isTaskProgressUpdate({ title: "Changed" }), false);
});

test("login account type maps managers to the admin permission tier", () => {
  assert.equal(getLoginRole({ role: "admin" }), "admin");
  assert.equal(getLoginRole({ role: "manager" }), "admin");
  assert.equal(getLoginRole({ role: "employee" }), "employee");
});

test("role middleware rejects employees from manager-only routes", () => {
  const middleware = requireRoles("admin", "manager");
  let nextCalled = false;
  const response = {
    statusCode: null,
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };

  middleware({ user: { role: "employee" } }, response, () => { nextCalled = true; });

  assert.equal(response.statusCode, 403);
  assert.equal(nextCalled, false);
});
