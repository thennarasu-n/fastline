import test from "node:test";
import assert from "node:assert/strict";
import {
  createAiRateLimiter,
  sanitizeAiText,
  validateAiChatRequest,
} from "../security/aiProtection.js";

function createResponse() {
  return {
    headers: {},
    statusCode: null,
    body: null,
    setHeader(name, value) {
      this.headers[name] = value;
    },
    status(statusCode) {
      this.statusCode = statusCode;
      return this;
    },
    json(body) {
      this.body = body;
      return this;
    },
  };
}

test("sanitizes control and invisible formatting characters while preserving text", () => {
  assert.equal(sanitizeAiText("  Hello\u0000\tworld\u202E!\r\nNext  "), "Hello world!\nNext");
});

test("rate limits each authenticated user and includes a retry delay", () => {
  let currentTime = 1_000;
  const rateLimit = createAiRateLimiter({ limit: 2, windowMs: 60_000, now: () => currentTime });
  let allowedRequests = 0;
  const request = { user: { id: "user-1" } };

  rateLimit(request, createResponse(), () => { allowedRequests += 1; });
  rateLimit(request, createResponse(), () => { allowedRequests += 1; });
  const limitedResponse = createResponse();
  rateLimit(request, limitedResponse, () => { allowedRequests += 1; });

  assert.equal(allowedRequests, 2);
  assert.equal(limitedResponse.statusCode, 429);
  assert.equal(limitedResponse.headers["Retry-After"], "60");

  currentTime += 60_000;
  rateLimit(request, createResponse(), () => { allowedRequests += 1; });
  assert.equal(allowedRequests, 3);
});

test("rate limits are independent for separate authenticated users", () => {
  const rateLimit = createAiRateLimiter({ limit: 1 });
  const firstUserResponse = createResponse();
  const secondUserResponse = createResponse();

  rateLimit({ user: { id: "user-1" } }, firstUserResponse, () => {});
  rateLimit({ user: { id: "user-2" } }, secondUserResponse, () => {});

  assert.equal(firstUserResponse.statusCode, null);
  assert.equal(secondUserResponse.statusCode, null);
});

test("validates and sanitizes socket AI chat payloads", () => {
  assert.deepEqual(
    validateAiChatRequest({
      messages: [
        { role: "user", content: "Hi\u0000 there" },
        { role: "assistant", content: "hello" },
        { role: "user", content: "How are we doing?" },
      ],
      carId: "sim-car-1",
    }),
    {
      messages: [
        { role: "user", content: "Hi there" },
        { role: "assistant", content: "hello" },
        { role: "user", content: "How are we doing?" },
      ],
      carId: "sim-car-1",
    },
  );
  assert.match(validateAiChatRequest({ messages: [{ role: "assistant", content: "No user turn" }] }).error, /alternating/);
  assert.match(validateAiChatRequest({ messages: [{ role: "user", content: " " }] }).error, /character limits/);
});
