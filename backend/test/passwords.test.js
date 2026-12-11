import test from "node:test";
import assert from "node:assert/strict";
import { hashPassword, verifyPassword } from "../security/passwords.js";

test("password hashes verify only the original password", async () => {
  const storedHash = await hashPassword("race-day-password");

  assert.equal(await verifyPassword("race-day-password", storedHash), true);
  assert.equal(await verifyPassword("not-the-password", storedHash), false);
});

test("password hashes use a new salt for each account", async () => {
  const firstHash = await hashPassword("race-day-password");
  const secondHash = await hashPassword("race-day-password");

  assert.notEqual(firstHash, secondHash);
});

test("malformed password hashes are rejected", async () => {
  assert.equal(await verifyPassword("race-day-password", "invalid"), false);
});
