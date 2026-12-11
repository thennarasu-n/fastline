import mongoose from "mongoose";
import { employees } from "./constants.js";
import { createSchemaOptions } from "./schemaOptions.js";

const teamSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, select: false },
  name: { type: String, required: true, trim: true, minlength: 2, unique: true },
  members: {
    type: [{ type: String, enum: employees }],
    required: true,
    validate: { validator: (members) => members.length > 0, message: "Select at least one team member." },
  },
}, createSchemaOptions());

export default mongoose.model("Team", teamSchema);
