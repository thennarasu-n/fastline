import mongoose from "mongoose";
import { employeeIds } from "./constants.js";
import { createSchemaOptions } from "./schemaOptions.js";

const userSchema = new mongoose.Schema({
  name: { type: String, required: true, trim: true, minlength: 2, maxlength: 80 },
  email: {
    type: String,
    required: true,
    trim: true,
    lowercase: true,
    maxlength: 254,
    match: /^[^\s@]+@[^\s@]+\.[^\s@]+$/,
    unique: true,
  },
  passwordHash: { type: String, required: true, select: false },
  role: { type: String, enum: ["admin", "manager", "employee"] },
  requestedRole: { type: String, enum: ["admin"] },
  workspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  requestedWorkspaceId: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  approvalStatus: { type: String, enum: ["pending", "approved", "rejected"], default: "approved" },
  employeeId: { type: String, enum: Object.values(employeeIds) },
}, createSchemaOptions());

userSchema.index(
  { workspaceId: 1, employeeId: 1 },
  { unique: true, partialFilterExpression: { employeeId: { $type: "string" } } },
);

export default mongoose.model("User", userSchema);
