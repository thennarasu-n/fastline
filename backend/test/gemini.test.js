import test from "node:test";
import assert from "node:assert/strict";
import { createGeminiReply, GeminiChatError } from "../services/gemini.js";

const messages = [{ role: "user", content: "Hi, what can Fastline do?" }];

test("sends conversation and optional simulated car context to Gemini", async () => {
  let requestUrl;
  let requestOptions;
  const result = await createGeminiReply(messages, { name: "Apex GT-R", fuelPercent: 70 }, {
    apiKey: "test-key",
    model: "test-model",
    fetchImpl: async (url, options) => {
      requestUrl = url;
      requestOptions = options;
      return {
        ok: true,
        json: async () => ({
          candidates: [{
            content: { parts: [{ text: "Fastline manages race work." }] },
          }],
        }),
      };
    },
  });

  const payload = JSON.parse(requestOptions.body);
  assert.equal(requestUrl, "https://generativelanguage.googleapis.com/v1beta/models/test-model:generateContent");
  assert.equal(requestOptions.headers["x-goog-api-key"], "test-key");
  assert.equal(payload.systemInstruction.parts[0].text.includes("simulated telemetry"), true);
  assert.deepEqual(payload.contents, [{ role: "user", parts: [{ text: messages[0].content }] }]);
  assert.deepEqual(result, { reply: "Fastline manages race work.", model: "test-model" });
});

test("reports a missing Gemini key without making a request", async () => {
  await assert.rejects(
    createGeminiReply(messages, null, { apiKey: "" }),
    (error) => error instanceof GeminiChatError && error.status === 503,
  );
});

test("returns a useful error when Gemini denies the API key", async () => {
  await assert.rejects(
    createGeminiReply(messages, null, {
      apiKey: "invalid-test-key",
      fetchImpl: async () => ({
        ok: false,
        status: 403,
        json: async () => ({ error: { message: "Forbidden" } }),
      }),
    }),
    (error) => error instanceof GeminiChatError && /Gemini denied this request/.test(error.message),
  );
});

test("rejects successful Gemini responses that contain no text", async () => {
  await assert.rejects(
    createGeminiReply(messages, null, {
      apiKey: "test-key",
      fetchImpl: async () => ({ ok: true, json: async () => ({ candidates: [] }) }),
    }),
    (error) => error instanceof GeminiChatError && error.status === 502,
  );
});
