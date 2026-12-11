import Notification from "../models/Notification.js";

export async function createWorkspaceNotification({
  workspaceId,
  actor,
  recipient,
  audience,
  type,
  message,
  resourceType,
  resourceId,
}) {
  const boundedMessage = message.length > 240 ? `${message.slice(0, 237)}...` : message;
  return Notification.create({
    owner: workspaceId,
    ...(actor ? { actor } : {}),
    ...(recipient ? { recipient } : {}),
    ...(audience ? { audience } : {}),
    type,
    message: boundedMessage,
    ...(resourceType ? { resourceType } : {}),
    ...(resourceId ? { resourceId: String(resourceId) } : {}),
  });
}
