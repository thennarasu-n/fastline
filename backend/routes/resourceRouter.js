import { Router } from "express";
import mongoose from "mongoose";
import { getUserRole } from "../security/authorization.js";

const RESERVED_FIELDS = new Set(["_id", "id", "owner", "createdAt", "updatedAt", "__v"]);

function sanitizeBody(body) {
  if (!body || typeof body !== "object" || Array.isArray(body)) {
    return null;
  }

  const sanitized = {};
  for (const [key, value] of Object.entries(body)) {
    if (!RESERVED_FIELDS.has(key)) {
      sanitized[key] = value;
    }
  }
  return sanitized;
}

function validateId(id, resourceName, response) {
  if (!mongoose.Types.ObjectId.isValid(id)) {
    response.status(400).json({ message: `Invalid ${resourceName.toLowerCase()} ID.` });
    return false;
  }
  return true;
}

/**
 * Create an owner-scoped Express CRUD router for a Mongoose model.
 */
export default function createResourceRouter(Model, {
  resourceName = "Record",
  beforeSave,
  afterCreate,
  afterUpdate,
  afterDelete,
  getOwnerId = (request) => request.user._id,
  writeRoles,
} = {}) {
  const router = Router();

  function canWrite(request, response) {
    if (!writeRoles || writeRoles.includes(getUserRole(request.user))) return true;
    response.status(403).json({ message: "You do not have permission to change this resource." });
    return false;
  }

  router.get("/", async (request, response) => {
    const records = await Model.find({ owner: getOwnerId(request) }).sort({ createdAt: -1 });
    response.json({ data: records });
  });

  router.get("/:id", async (request, response) => {
    if (!validateId(request.params.id, resourceName, response)) return;

    const record = await Model.findOne({ _id: request.params.id, owner: getOwnerId(request) });
    if (!record) {
      return response.status(404).json({ message: `${resourceName} not found.` });
    }
    return response.json({ data: record });
  });

  router.post("/", async (request, response) => {
    if (!canWrite(request, response)) return;
    const payload = sanitizeBody(request.body);
    if (!payload) {
      return response.status(400).json({ message: "Request body must be a JSON object." });
    }

    if (beforeSave) {
      const validationError = await beforeSave(payload, request, null);
      if (validationError) {
        return response.status(validationError.status).json({ message: validationError.message });
      }
    }

    const record = await Model.create({ ...payload, owner: getOwnerId(request) });
    if (afterCreate) {
      await afterCreate(record, request);
    }
    return response.status(201).json({ data: record });
  });

  async function updateRecord(request, response) {
    if (!canWrite(request, response)) return;
    if (!validateId(request.params.id, resourceName, response)) return;

    const payload = sanitizeBody(request.body);
    if (!payload || Object.keys(payload).length === 0) {
      return response.status(400).json({ message: "Provide at least one field to update." });
    }

    const record = await Model.findOne({ _id: request.params.id, owner: getOwnerId(request) });
    if (!record) {
      return response.status(404).json({ message: `${resourceName} not found.` });
    }

    if (beforeSave) {
      const validationError = await beforeSave(payload, request, record);
      if (validationError) {
        return response.status(validationError.status).json({ message: validationError.message });
      }
    }

    const previous = record.toObject();
    Object.assign(record, payload);
    const updated = await record.save();

    if (afterUpdate) {
      await afterUpdate(updated, previous, request);
    }

    return response.json({ data: updated });
  }

  router.put("/:id", updateRecord);
  router.patch("/:id", updateRecord);

  router.delete("/:id", async (request, response) => {
    if (!canWrite(request, response)) return;
    if (!validateId(request.params.id, resourceName, response)) return;

    const deleted = await Model.findOneAndDelete({ _id: request.params.id, owner: getOwnerId(request) });
    if (!deleted) {
      return response.status(404).json({ message: `${resourceName} not found.` });
    }

    if (afterDelete) {
      await afterDelete(deleted, request);
    }
    return response.json({ data: { id: deleted.id ?? request.params.id, deleted: true } });
  });

  return router;
}
