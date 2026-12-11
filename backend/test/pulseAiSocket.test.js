import test from "node:test";
import assert from "node:assert/strict";
import { attachPulseAiSocket } from "../services/pulseAiSocket.js";

function createHarness(options = {}) {
  let authenticate;
  let connection;
  const handlers = {};
  const socket = {
    request: { headers: {} },
    data: {},
    on(event, handler) {
      handlers[event] = handler;
    },
  };
  const io = {
    use(handler) {
      authenticate = handler;
    },
    on(event, handler) {
      if (event === "connection") connection = handler;
    },
  };

  attachPulseAiSocket(io, options);
  return { authenticate, connect: connection, handlers, socket };
}

test("rejects sockets that do not have an authenticated user", async () => {
  const harness = createHarness({ authenticate: async () => null });
  let authError;

  await harness.authenticate(harness.socket, (error) => { authError = error; });

  assert.match(authError.message, /sign in/);
});

test("returns a Gemini reply through the authenticated chat event", async () => {
  let generatedInput;
  const harness = createHarness({
    authenticate: async () => ({ id: "employee-1" }),
    rateLimit: { check: (userId) => (userId === "employee-1" ? null : 30) },
    generateReply: async (messages, telemetry) => {
      generatedInput = { messages, telemetry };
      return { reply: "Race-ready.", model: "test-model" };
    },
    getTelemetry: () => ({ cars: [{ id: "sim-car-1", source: "simulated" }] }),
  });
  let authError;
  await harness.authenticate(harness.socket, (error) => { authError = error; });
  assert.equal(authError, undefined);
  harness.connect(harness.socket);

  let result;
  await harness.handlers["pulseai:chat"]({
    messages: [{ role: "user", content: "Hi" }],
    carId: "sim-car-1",
  }, (response) => { result = response; });

  assert.deepEqual(result, { data: { reply: "Race-ready.", model: "test-model" } });
  assert.deepEqual(generatedInput, {
    messages: [{ role: "user", content: "Hi" }],
    telemetry: { id: "sim-car-1", source: "simulated" },
  });
});

test("returns input validation and per-user rate limit errors over the socket", async () => {
  const harness = createHarness({
    authenticate: async () => ({ id: "employee-1" }),
    rateLimit: { check: () => 45 },
  });
  await harness.authenticate(harness.socket, () => {});
  harness.connect(harness.socket);

  let result;
  await harness.handlers["pulseai:chat"]({}, (response) => { result = response; });

  assert.equal(result.error.status, 429);
  assert.equal(result.error.retryAfterSeconds, 45);
});

test("rejects malformed chat messages before calling the AI service", async () => {
  let generated = false;
  const harness = createHarness({
    authenticate: async () => ({ id: "employee-1" }),
    rateLimit: { check: () => null },
    generateReply: async () => { generated = true; },
  });
  await harness.authenticate(harness.socket, () => {});
  harness.connect(harness.socket);

  let result;
  await harness.handlers["pulseai:chat"]({
    messages: [{ role: "assistant", content: "invalid first turn" }],
  }, (response) => { result = response; });

  assert.equal(result.error.status, 400);
  assert.equal(generated, false);
});
