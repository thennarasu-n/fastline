import { createServer } from "node:http";
import cors from "cors";
import dotenv from "dotenv";
import express from "express";
import mongoose from "mongoose";
import { Server } from "socket.io";
import RaceProject from "./models/RaceProject.js";
import Task from "./models/Task.js";
import Team from "./models/Team.js";
import authRouter from "./routes/auth.js";
import createResourceRouter from "./routes/resourceRouter.js";
import employeeRouter from "./routes/employees.js";
import notificationRouter from "./routes/notifications.js";
import raceRouter from "./routes/race.js";
import taskRouter from "./routes/tasks.js";
import { assertJwtSecret, requireAuth } from "./security/tokens.js";
import { getWorkspaceId } from "./security/authorization.js";
import { getCloudinaryConfig, validateProjectImage } from "./services/cloudinary.js";
import { createWorkspaceNotification } from "./services/notifications.js";
import { attachPulseAiSocket } from "./services/pulseAiSocket.js";
import { logger, requestLogger } from "./services/logger.js";

dotenv.config();

const app = express();
const httpServer = createServer(app);
const port = Number(process.env.PORT || 5000);
const frontendOrigins = (process.env.FRONTEND_URL || "http://localhost:5173")
  .split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

app.use(requestLogger);

if (process.env.NODE_ENV !== "production") {
  frontendOrigins.push(
    "http://localhost:5174",
    "http://127.0.0.1:5173",
    "http://127.0.0.1:5174",
  );
}

app.use(cors({
  origin: (origin, callback) => callback(null, !origin || frontendOrigins.includes(origin)),
  credentials: true,
}));

const io = new Server(httpServer, {
  cors: {
    origin: (origin, callback) => callback(null, !origin || frontendOrigins.includes(origin)),
    credentials: true,
  },
  maxHttpBufferSize: 64 * 1024,
});

attachPulseAiSocket(io);

app.use(express.json({ limit: "1mb" }));

app.get("/api/health", (_request, response) => {
  response.json({
    status: "ok",
    database: mongoose.connection.readyState === 1 ? "connected" : "disconnected",
  });
});
app.use("/api/auth", authRouter);
app.use("/api/tasks", requireAuth, taskRouter);
app.use("/api/employees", requireAuth, employeeRouter);
app.use("/api/notifications", requireAuth, notificationRouter);
app.use(
  "/api/teams",
  requireAuth,
  createResourceRouter(Team, {
    resourceName: "Team",
    getOwnerId: (request) => getWorkspaceId(request.user),
    writeRoles: ["admin", "manager"],
    afterCreate: (team, request) => createWorkspaceNotification({
      workspaceId: getWorkspaceId(request.user),
      actor: request.user._id,
      type: "team_created",
      message: `${request.user.name} created the team "${team.name}".`,
      resourceType: "team",
      resourceId: team.id,
    }),
    afterUpdate: async (updatedTeam, previousTeam, request) => {
      if (previousTeam.name !== updatedTeam.name) {
        await Task.updateMany(
          { owner: getWorkspaceId(request.user), team: previousTeam.name },
          { $set: { team: updatedTeam.name } },
        );
      }
      await createWorkspaceNotification({
        workspaceId: getWorkspaceId(request.user),
        actor: request.user._id,
        type: "team_updated",
        message: `${request.user.name} updated the team "${updatedTeam.name}".`,
        resourceType: "team",
        resourceId: updatedTeam.id,
      });
    },
    afterDelete: (team, request) => createWorkspaceNotification({
      workspaceId: getWorkspaceId(request.user),
      actor: request.user._id,
      type: "team_deleted",
      message: `${request.user.name} deleted the team "${team.name}".`,
      resourceType: "team",
      resourceId: team.id,
    }),
  }),
);
app.use(
  "/api/projects",
  requireAuth,
  createResourceRouter(RaceProject, {
    resourceName: "Project",
    getOwnerId: (request) => getWorkspaceId(request.user),
    writeRoles: ["admin", "manager"],
    afterCreate: (project, request) => createWorkspaceNotification({
      workspaceId: getWorkspaceId(request.user),
      actor: request.user._id,
      type: "project_created",
      message: `${request.user.name} created the race project "${project.name}".`,
      resourceType: "project",
      resourceId: project.id,
    }),
    afterUpdate: (project, _previousProject, request) => createWorkspaceNotification({
      workspaceId: getWorkspaceId(request.user),
      actor: request.user._id,
      type: "project_updated",
      message: `${request.user.name} updated the race project "${project.name}".`,
      resourceType: "project",
      resourceId: project.id,
    }),
    afterDelete: (project, request) => createWorkspaceNotification({
      workspaceId: getWorkspaceId(request.user),
      actor: request.user._id,
      type: "project_deleted",
      message: `${request.user.name} deleted the race project "${project.name}".`,
      resourceType: "project",
      resourceId: project.id,
    }),
    beforeSave: (payload, request, existingProject) => {
      if (!Object.hasOwn(payload, "image") && existingProject?.image?.url) {
        return null;
      }
      if (!payload.image) return null;

      const config = getCloudinaryConfig();
      if (!config) {
        return { status: 503, message: "Cloudinary is not configured on the API server." };
      }
      const message = validateProjectImage(payload.image, request.user.id, config.cloudName);
      return message ? { status: 400, message } : null;
    },
  }),
);
app.use("/api", requireAuth, raceRouter);

app.use((_request, response) => {
  response.status(404).json({ message: "API endpoint not found." });
});

app.use((error, _request, response, next) => {
  if (response.headersSent) return next(error);

  if (error instanceof mongoose.Error.ValidationError || error instanceof mongoose.Error.CastError) {
    return response.status(400).json({ message: error.message });
  }
  if (error.code === 11000) {
    return response.status(409).json({ message: "An account or record with that value already exists." });
  }
  if (error.type === "entity.parse.failed") {
    return response.status(400).json({ message: "Request body must contain valid JSON." });
  }

  logger.error("api.unhandled_error", error, {
    requestId: _request.id,
    method: _request.method,
    path: new URL(_request.originalUrl, "http://localhost").pathname,
  });
  return response.status(500).json({ message: "Internal server error." });
});

async function startServer() {
  assertJwtSecret();
  if (!process.env.MONGODB_URI) {
    throw new Error("MONGODB_URI is required. Copy .env.example to .env and configure MongoDB.");
  }

  await mongoose.connect(process.env.MONGODB_URI);
  httpServer.listen(port, () => {
    logger.info("server.started", { port, database: "connected" });
  });
}

startServer().catch((error) => {
  logger.error("server.start_failed", error);
  process.exitCode = 1;
});
