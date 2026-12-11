const MANAGER_ROLES = new Set(["admin", "manager"]);

export function getUserRole(user) {
  return user?.role ?? "admin";
}

export function getLoginRole(user) {
  return getUserRole(user) === "manager" ? "admin" : getUserRole(user);
}

export function getWorkspaceId(user) {
  return user?.workspaceId ?? user?._id;
}

export function canManageTasks(user) {
  return MANAGER_ROLES.has(getUserRole(user));
}

export function isTaskProgressUpdate(payload) {
  return Object.keys(payload).length === 1 && Object.hasOwn(payload, "status");
}

export function getTaskReadFilter(user) {
  return { owner: getWorkspaceId(user) };
}

export function getTaskUpdateFilter(user) {
  const filter = { owner: getWorkspaceId(user) };
  if (getUserRole(user) === "employee") {
    const assignmentFilters = [{ assigneeUser: user._id }];
    if (user.employeeId) {
      assignmentFilters.push({ assigneeEmployeeId: user.employeeId });
    }
    filter.$or = assignmentFilters;
  }
  return filter;
}

export function getNotificationReadFilter(user) {
  return {
    owner: getWorkspaceId(user),
    actor: { $ne: user._id },
    $and: [
      {
        $or: [
          { recipient: user._id },
          { recipient: { $exists: false } },
        ],
      },
      {
        $or: [
          { audience: { $exists: false } },
          { audience: { $size: 0 } },
          { audience: getUserRole(user) },
          { recipient: user._id },
        ],
      },
    ],
  };
}

export function requireRoles(...allowedRoles) {
  return function roleAuthorization(request, response, next) {
    if (!allowedRoles.includes(getUserRole(request.user))) {
      return response.status(403).json({ message: "You do not have permission to perform this action." });
    }
    return next();
  };
}
