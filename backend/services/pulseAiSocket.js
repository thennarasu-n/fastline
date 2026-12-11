import { createTelemetry } from "../routes/race.js";
import { aiRateLimit, validateAiChatRequest } from "../security/aiProtection.js";
import { resolveAuthUser } from "../security/tokens.js";
import { createGeminiReply, GeminiChatError } from "./gemini.js";
import { logger } from "./logger.js";

export function attachPulseAiSocket(io, {
  authenticate = resolveAuthUser,
  rateLimit = aiRateLimit,
  validate = validateAiChatRequest,
  generateReply = createGeminiReply,
  getTelemetry = createTelemetry,
} = {}) {
  io.use(async (socket, next) => {
    try {
      const user = await authenticate(socket.request);
      if (!user) return next(new Error("Please sign in to use PulseAI."));
      socket.data.user = user;
      return next();
    } catch (error) {
      logger.error("pulseai.socket.authentication_failed", error);
      return next(new Error("Unable to authenticate the PulseAI connection."));
    }
  });

  io.on("connection", (socket) => {
    socket.on("pulseai:chat", async (body, acknowledge) => {
      if (typeof acknowledge !== "function") return;

      const retryAfterSeconds = rateLimit.check(socket.data.user.id);
      if (retryAfterSeconds !== null) {
        return acknowledge({
          error: {
            message: "PulseAI request limit reached. Please wait before sending another message.",
            status: 429,
            retryAfterSeconds,
          },
        });
      }

      const input = validate(body);
      if (input.error) {
        return acknowledge({ error: { message: input.error, status: 400 } });
      }

      let selectedCar = null;
      if (input.carId) {
        selectedCar = getTelemetry().cars.find((car) => car.id === input.carId);
        if (!selectedCar) {
          return acknowledge({ error: { message: "Select a valid simulated car.", status: 400 } });
        }
      }

      try {
        const result = await generateReply(input.messages, selectedCar);
        return acknowledge({ data: result });
      } catch (error) {
        if (error instanceof GeminiChatError) {
          return acknowledge({ error: { message: error.message, status: error.status } });
        }
        logger.error("pulseai.socket.request_failed", error);
        return acknowledge({ error: { message: "PulseAI could not reply right now.", status: 500 } });
      }
    });
  });
}
