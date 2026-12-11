import test from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import {
  clearAuthCookie,
  setAuthCookie,
  signAuthToken,
  verifyAuthToken,
} from "../security/tokens.js";

const userId = "507f1f77bcf86cd799439011";
const secret = "a-private-test-secret-with-at-least-32-bytes";
const now = 1_800_000_000_000;

test("JWTs are signed and contain a bounded user identity and expiry", () => {
  const token = signAuthToken(userId, secret, now);
  const payload = verifyAuthToken(token, secret, now);

  assert.equal(token.split(".").length, 3);
  assert.equal(payload.sub, userId);
  assert.equal(payload.exp - payload.iat, 7 * 24 * 60 * 60);
});

test("JWT verification rejects tampered, expired, and wrongly signed tokens", () => {
  const token = signAuthToken(userId, secret, now);

  assert.equal(verifyAuthToken(token, "a-different-secret-of-at-least-32-bytes", now), null);
  assert.equal(verifyAuthToken(`${token.slice(0, -1)}x`, secret, now), null);
  assert.equal(verifyAuthToken(token, secret, now + 7 * 24 * 60 * 60 * 1000), null);
});

test("JWT verification rejects malformed claims", () => {
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from("null").toString("base64url");
  const signingInput = `${header}.${payload}`;
  const signature = createHmac("sha256", secret).update(signingInput).digest("base64url");

  assert.equal(verifyAuthToken(`${signingInput}.${signature}`, secret, now), null);
  assert.equal(verifyAuthToken("not-a-jwt", secret, now), null);
});

test("production auth cookies support cross-origin frontend requests securely", () => {
  const originalNodeEnv = process.env.NODE_ENV;
  const headers = {};
  const response = { setHeader: (name, value) => { headers[name] = value; } };
  process.env.NODE_ENV = "production";

  try {
    setAuthCookie(response, "token");
    assert.match(headers["Set-Cookie"], /HttpOnly; SameSite=None;/);
    assert.match(headers["Set-Cookie"], /; Secure$/);

    clearAuthCookie(response);
    assert.match(headers["Set-Cookie"], /HttpOnly; SameSite=None;/);
    assert.match(headers["Set-Cookie"], /Max-Age=0; Secure$/);
  } finally {
    if (originalNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = originalNodeEnv;
  }
});
