import mongoose from "mongoose";
import { employeeIds, priorities, taskStatuses } from "./constants.js";
import { createSchemaOptions } from "./schemaOptions.js";

function isValidDate(value) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

const taskSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, select: false },
  title: { type: String, required: true, trim: true, minlength: 3 },
  description: { type: String, required: true, trim: true, minlength: 1 },
  assignee: { type: String, required: true, trim: true },
  assigneeEmployeeId: { type: String, enum: Object.values(employeeIds) },
  assigneeUser: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
  team: { type: String, required: true, trim: true, minlength: 1 },
  priority: { type: String, required: true, enum: priorities },
  dueDate: {
    type: String,
    required: true,
    validate: { validator: isValidDate, message: "Please provide a valid due date." },
  },
  status: { type: String, required: true, enum: taskStatuses },
}, createSchemaOptions());

export default mongoose.model("Task", taskSchema);
