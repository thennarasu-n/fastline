import { Router } from "express";
import mongoose from "mongoose";
import Notification from "../models/Notification.js";
import { getNotificationReadFilter } from "../security/authorization.js";

const router = Router();

router.get("/", async (request, response) => {
  const filter = getNotificationReadFilter(request.user);
  const [notifications, unreadCount] = await Promise.all([
    Notification.find(filter)
      .sort({ createdAt: -1 })
      .limit(50)
      .select("actor recipient audience type message resourceType resourceId readBy createdAt")
      .lean(),
    Notification.countDocuments({
      ...filter,
      readBy: { $ne: request.user._id },
    }),
  ]);

  return response.json({
    data: {
      notifications: notifications.map((notification) => ({
        id: notification._id.toString(),
        type: notification.type,
        message: notification.message,
        ...(notification.resourceType ? { resourceType: notification.resourceType } : {}),
        ...(notification.resourceId ? { resourceId: notification.resourceId } : {}),
        createdAt: notification.createdAt,
        read: notification.readBy.some((userId) => String(userId) === String(request.user._id)),
      })),
      unreadCount,
    },
  });
});

router.patch("/:id/read", async (request, response) => {
  if (!mongoose.Types.ObjectId.isValid(request.params.id)) {
    return response.status(400).json({ message: "Invalid notification ID." });
  }

  const updated = await Notification.updateOne(
    { _id: request.params.id, ...getNotificationReadFilter(request.user) },
    { $addToSet: { readBy: request.user._id } },
  );
  if (updated.matchedCount === 0) {
    return response.status(404).json({ message: "Notification not found." });
  }
  return response.json({ data: { id: request.params.id, read: true } });
});

router.post("/read-all", async (request, response) => {
  const result = await Notification.updateMany(
    getNotificationReadFilter(request.user),
    { $addToSet: { readBy: request.user._id } },
  );
  return response.json({ data: { markedRead: result.modifiedCount } });
});

export default router;
