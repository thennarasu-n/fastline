import test from "node:test";
import assert from "node:assert/strict";
import { EventEmitter } from "node:events";
import { requestLogger } from "../services/logger.js";

test("request logger records status and duration without query parameters", () => {
  const originalInfo = console.info;
  const logs = [];
  console.info = (line) => logs.push(JSON.parse(line));

  try {
    const request = { method: "GET", originalUrl: "/api/tasks?token=private-value" };
    const response = new EventEmitter();
    response.statusCode = 200;
    response.setHeader = () => {};
    let nextCalled = false;

    requestLogger(request, response, () => { nextCalled = true; });
    response.emit("finish");

    assert.equal(nextCalled, true);
    assert.match(request.id, /^[\da-f-]{36}$/i);
    assert.equal(logs.length, 1);
    assert.equal(logs[0].event, "http.request");
    assert.equal(logs[0].method, "GET");
    assert.equal(logs[0].path, "/api/tasks");
    assert.equal(logs[0].statusCode, 200);
    assert.equal(typeof logs[0].durationMs, "number");
    assert.equal(JSON.stringify(logs).includes("private-value"), false);
  } finally {
    console.info = originalInfo;
  }
});

test("request logger warns on client errors and errors on server failures", () => {
  const originalWarn = console.warn;
  const originalError = console.error;
  const warnings = [];
  const errors = [];
  console.warn = (line) => warnings.push(JSON.parse(line));
  console.error = (line) => errors.push(JSON.parse(line));

  try {
    for (const statusCode of [404, 500]) {
      const request = { method: "POST", originalUrl: "/api/example" };
      const response = new EventEmitter();
      response.statusCode = statusCode;
      response.setHeader = () => {};
      requestLogger(request, response, () => {});
      response.emit("finish");
    }

    assert.equal(warnings[0].statusCode, 404);
    assert.equal(errors[0].statusCode, 500);
  } finally {
    console.warn = originalWarn;
    console.error = originalError;
  }
});
