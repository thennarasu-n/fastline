import mongoose from "mongoose";
import { createSchemaOptions } from "./schemaOptions.js";

const notificationSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, select: false },
  actor: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  recipient: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  audience: [{ type: String, enum: ["admin", "manager", "employee"] }],
  type: {
    type: String,
    required: true,
    enum: [
      "employee_join_approved",
      "employee_join_rejected",
      "task_created",
      "task_assigned",
      "task_updated",
      "task_deleted",
      "task_progress",
      "team_created",
      "team_updated",
      "team_deleted",
      "project_created",
      "project_updated",
      "project_deleted",
    ],
  },
  message: { type: String, required: true, trim: true, maxlength: 240 },
  resourceType: { type: String, enum: ["employee", "task", "team", "project"] },
  resourceId: { type: String, maxlength: 80 },
  readBy: [{ type: mongoose.Schema.Types.ObjectId, ref: "User" }],
}, createSchemaOptions());

notificationSchema.index({ owner: 1, createdAt: -1 });
notificationSchema.index({ recipient: 1, createdAt: -1 });

export default mongoose.model("Notification", notificationSchema);
