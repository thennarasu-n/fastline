import { Router } from "express";
import {
  createEmployeePhotoSignature,
  createProjectImageSignature,
  getCloudinaryConfig,
} from "../services/cloudinary.js";
import { createGeminiReply, GeminiChatError } from "../services/gemini.js";
import { aiRateLimit, validateAiChatRequest } from "../security/aiProtection.js";
import { requireRoles } from "../security/authorization.js";

const router = Router();
const simulationStartedAt = Date.now();
const carNames = ["Apex GT-R", "Velocity RS", "Vortex GT", "Striker X"];

export function createTelemetry() {
  const elapsedSeconds = (Date.now() - simulationStartedAt) / 1000;
  const cars = carNames.map((name, index) => {
    const phase = elapsedSeconds / 3 + index * 1.7;
    const speedKph = Math.round(155 + 48 * Math.sin(phase));

    return {
      id: `sim-car-${index + 1}`,
      name,
      source: "simulated",
      status: speedKph < 125 ? "Cornering" : "On track",
      raceStage: "Race day",
      lap: Math.floor(elapsedSeconds / 95) + 1,
      position: index + 1,
      speedKph,
      rpm: Math.round(5700 + 1750 * Math.sin(phase + 0.8)),
      gear: Math.max(2, Math.min(7, Math.round(speedKph / 35))),
      fuelPercent: Math.max(12, Math.round(88 - ((elapsedSeconds / 90 + index * 4) % 70))),
      tyreTempC: Math.round(86 + 16 * Math.abs(Math.sin(phase / 2))),
      oilTempC: Math.round(96 + 12 * Math.abs(Math.sin(phase / 4))),
      lapTimeSeconds: Number((82 + 5 * Math.abs(Math.sin(phase / 5))).toFixed(2)),
    };
  });

  return { source: "simulated", generatedAt: new Date().toISOString(), cars };
}

router.post("/cloudinary/project-image-signature", requireRoles("admin", "manager"), (request, response) => {
  const config = getCloudinaryConfig();
  if (!config) {
    return response.status(503).json({
      message: "Cloudinary is not configured. Set CLOUDINARY_CLOUD_NAME, CLOUDINARY_API_KEY, and CLOUDINARY_API_SECRET.",
    });
  }

  return response.json({ data: createProjectImageSignature(request.user.id, config) });
});

router.post("/cloudinary/employee-photo-signature", requireRoles("admin", "manager"), (request, response) => {
  const config = getCloudinaryConfig();
  if (!config) {
    return response.status(503).json({ message: "Cloudinary is not configured on the API server." });
  }
  return response.json({ data: createEmployeePhotoSignature(request.user.id, config) });
});

router.get("/telemetry", (_request, response) => {
  response.json({ data: createTelemetry() });
});

router.post("/pulseai/chat", aiRateLimit, async (request, response, next) => {
  const input = validateAiChatRequest(request.body);
  if (input.error) {
    return response.status(400).json({ message: input.error });
  }

  let selectedCar = null;
  if (input.carId) {
    selectedCar = createTelemetry().cars.find((car) => car.id === input.carId);
    if (!selectedCar) {
      return response.status(400).json({ message: "Select a valid simulated car." });
    }
  }

  try {
    const result = await createGeminiReply(
      input.messages,
      selectedCar,
    );
    return response.json({ data: result });
  } catch (error) {
    if (error instanceof GeminiChatError) {
      return response.status(error.status).json({ message: error.message });
    }
    return next(error);
  }
});

export default router;
