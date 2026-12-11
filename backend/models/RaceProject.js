import mongoose from "mongoose";
import { carConditions, raceCars, raceStages } from "./constants.js";
import { createSchemaOptions } from "./schemaOptions.js";

const raceProjectSchema = new mongoose.Schema({
  owner: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, select: false },
  name: { type: String, required: true, trim: true, minlength: 2 },
  car: { type: String, required: true, enum: raceCars },
  condition: { type: String, required: true, enum: carConditions },
  stage: { type: String, required: true, enum: raceStages },
  image: {
    folder: { type: String, trim: true },
    publicId: { type: String, trim: true },
    url: { type: String, trim: true },
  },
}, createSchemaOptions());

export default mongoose.model("RaceProject", raceProjectSchema);
