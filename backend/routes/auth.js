import { Router } from "express";
import User from "../models/User.js";
import { hashPassword, verifyPassword } from "../security/passwords.js";
import {
  clearAuthCookie,
  resolveAuthUser,
  setUserAuthCookie,
} from "../security/tokens.js";
import { getLoginRole, getUserRole, getWorkspaceId } from "../security/authorization.js";

const router = Router();

function publicUser(user) {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: getUserRole(user),
    ...(user.approvalStatus ? { approvalStatus: user.approvalStatus } : {}),
    ...(user.employeeId ? { employeeId: user.employeeId } : {}),
    ...(user.requestedRole ? { requestedRole: user.requestedRole } : {}),
  };
}

function validPassword(password) {
  return typeof password === "string" && password.length >= 8 && password.length <= 128;
}

router.post("/register", async (request, response) => {
  const { name, email, password, role, workspaceAdminEmail } = request.body ?? {};
  if (
    typeof name !== "string" || name.trim().length < 2 || name.trim().length > 80
    || typeof email !== "string" || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.trim())
    || !validPassword(password)
    || !["admin", "employee"].includes(role)
  ) {
    return response.status(400).json({
      message: "Enter a name, valid email address, password between 8 and 128 characters, and account type.",
    });
  }

  const normalizedEmail = email.trim().toLowerCase();
  let requestedWorkspaceId;
  if (role === "employee") {
    if (
      typeof workspaceAdminEmail !== "string"
      || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(workspaceAdminEmail.trim())
    ) {
      return response.status(400).json({ message: "Enter the email address of the workspace admin." });
    }

    const workspaceAdmin = await User.findOne({ email: workspaceAdminEmail.trim().toLowerCase() });
    if (!workspaceAdmin || !["admin", "manager"].includes(getUserRole(workspaceAdmin))) {
      return response.status(404).json({ message: "No admin workspace was found with that email." });
    }
    requestedWorkspaceId = getWorkspaceId(workspaceAdmin);
  }

  if (await User.exists({ email: normalizedEmail })) {
    return response.status(409).json({ message: "An account with this email already exists." });
  }

  const user = await User.create({
    name: name.trim(),
    email: normalizedEmail,
    passwordHash: await hashPassword(password),
    role: "employee",
    ...(role === "employee"
      ? { requestedWorkspaceId, approvalStatus: "pending" }
      : {}),
    ...(role === "admin" ? { requestedRole: "admin" } : {}),
  });
  if (role === "admin") setUserAuthCookie(user, response);
  return response.status(201).json({ data: publicUser(user) });
});

router.post("/login", async (request, response) => {
  const { email, password, role } = request.body ?? {};
  if (
    typeof email !== "string"
    || !validPassword(password)
    || !["admin", "employee"].includes(role)
  ) {
    return response.status(400).json({ message: "Enter a valid email address, password, and account type." });
  }

  const user = await User.findOne({ email: email.trim().toLowerCase() }).select("+passwordHash");
  if (
    !user
    || !(await verifyPassword(password, user.passwordHash))
    || getLoginRole(user) !== role
  ) {
    return response.status(401).json({ message: "Email, password, or account type is incorrect." });
  }

  if (user.approvalStatus === "pending") {
    return response.status(403).json({ message: "Your request to join this workspace is waiting for admin approval." });
  }
  if (user.approvalStatus === "rejected") {
    return response.status(403).json({ message: "Your request to join this workspace was not approved. Contact the workspace admin." });
  }

  setUserAuthCookie(user, response);
  return response.json({ data: publicUser(user) });
});

router.get("/me", async (request, response) => {
  const user = await resolveAuthUser(request);
  return response.json({ data: user ? publicUser(user) : null });
});

router.post("/logout", async (request, response) => {
  clearAuthCookie(response);
  return response.json({ data: { signedOut: true } });
});

export default router;
