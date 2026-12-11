const DISALLOWED_AI_CHARACTERS = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\u200B\u200E\u200F\u202A-\u202E\u2060-\u206F\uFEFF]/g;

export function sanitizeAiText(value) {
  return value
    .normalize("NFC")
    .replace(DISALLOWED_AI_CHARACTERS, "")
    .replace(/\r\n?/g, "\n")
    .replace(/\t/g, " ")
    .trim();
}

export function createAiRateLimiter({
  limit = 10,
  windowMs = 60_000,
  now = Date.now,
} = {}) {
  const requestsByUser = new Map();
  let lastCleanupAt = now();

  function check(userId) {
    const currentTime = now();
    if (currentTime - lastCleanupAt >= windowMs) {
      for (const [userId, window] of requestsByUser) {
        if (currentTime - window.startedAt >= windowMs) {
          requestsByUser.delete(userId);
        }
      }
      lastCleanupAt = currentTime;
    }

    const key = String(userId ?? "unknown");
    let userWindow = requestsByUser.get(key);
    if (!userWindow || currentTime - userWindow.startedAt >= windowMs) {
      userWindow = { startedAt: currentTime, count: 0 };
      requestsByUser.set(key, userWindow);
    }

    if (userWindow.count >= limit) {
      return Math.max(
        1,
        Math.ceil((userWindow.startedAt + windowMs - currentTime) / 1000),
      );
    }

    userWindow.count += 1;
    return null;
  }

  function aiRateLimit(request, response, next) {
    const userId = request.user?._id ?? request.user?.id ?? request.ip ?? "unknown";
    const retryAfterSeconds = check(userId);
    if (retryAfterSeconds !== null) {
      response.setHeader("Retry-After", String(retryAfterSeconds));
      return response.status(429).json({
        message: "PulseAI request limit reached. Please wait before sending another message.",
      });
    }

    return next();
  }

  aiRateLimit.check = check;
  return aiRateLimit;
}

export function validateAiChatRequest(body) {
  const { messages, carId } = body ?? {};
  if (
    !Array.isArray(messages)
    || messages.length < 1
    || messages.length > 20
    || messages.some((message, index) => (
      !message
      || typeof message !== "object"
      || Array.isArray(message)
      || Object.keys(message).some((key) => !["role", "content"].includes(key))
      || message.role !== (index % 2 === 0 ? "user" : "assistant")
      || !["user", "assistant"].includes(message.role)
      || typeof message.content !== "string"
    ))
    || messages[messages.length - 1]?.role !== "user"
    || (carId !== undefined && (typeof carId !== "string" || carId.length > 64))
  ) {
    return { error: "Send up to 20 alternating chat messages, with your latest message from you." };
  }

  const sanitizedMessages = messages.map(({ role, content }) => ({
    role,
    content: sanitizeAiText(content),
  }));
  if (
    sanitizedMessages.some(({ content }) => !content || content.length > 2000)
    || sanitizedMessages.reduce((total, message) => total + message.content.length, 0) > 12000
  ) {
    return { error: "Chat messages must contain text and stay within the message and conversation character limits." };
  }

  return { messages: sanitizedMessages, carId };
}

export const aiRateLimit = createAiRateLimiter();
