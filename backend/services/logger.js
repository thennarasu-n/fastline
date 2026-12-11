import { randomUUID } from "node:crypto";
import { performance } from "node:perf_hooks";

function writeLog(level, event, fields = {}) {
  console[level](JSON.stringify({
    timestamp: new Date().toISOString(),
    level,
    event,
    ...fields,
  }));
}

function getErrorFields(error) {
  return {
    errorName: error instanceof Error ? error.name : "Error",
    ...(error instanceof Error && error.stack
      ? { stack: error.stack.split("\n").slice(1).join("\n") }
      : {}),
  };
}

export const logger = {
  info: (event, fields) => writeLog("info", event, fields),
  warn: (event, fields) => writeLog("warn", event, fields),
  error: (event, error, fields = {}) =>
    writeLog("error", event, { ...fields, ...getErrorFields(error) }),
};

export function requestLogger(request, response, next) {
  const requestId = randomUUID();
  const startedAt = performance.now();
  const path = new URL(request.originalUrl, "http://localhost").pathname;

  request.id = requestId;
  response.setHeader("X-Request-Id", requestId);
  response.on("finish", () => {
    const level = response.statusCode >= 500 ? "error" : response.statusCode >= 400 ? "warn" : "info";
    writeLog(level, "http.request", {
      requestId,
      method: request.method,
      path,
      statusCode: response.statusCode,
      durationMs: Math.round(performance.now() - startedAt),
    });
  });

  next();
}
