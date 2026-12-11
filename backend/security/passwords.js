import { randomBytes, scrypt as scryptCallback, timingSafeEqual } from "node:crypto";

const KEY_LENGTH = 64;
const SCRYPT_OPTIONS = { N: 16384, r: 8, p: 1, maxmem: 64 * 1024 * 1024 };

function deriveKey(password, salt) {
  return new Promise((resolve, reject) => {
    scryptCallback(password, salt, KEY_LENGTH, SCRYPT_OPTIONS, (error, key) => {
      if (error) reject(error);
      else resolve(key);
    });
  });
}

export async function hashPassword(password) {
  const salt = randomBytes(16);
  const hash = await deriveKey(password, salt);
  return `${salt.toString("base64url")}:${hash.toString("base64url")}`;
}

export async function verifyPassword(password, storedHash) {
  if (typeof storedHash !== "string") return false;
  const [encodedSalt, encodedHash, extra] = storedHash.split(":");
  if (!encodedSalt || !encodedHash || extra !== undefined) return false;

  let salt;
  let expectedHash;
  try {
    salt = Buffer.from(encodedSalt, "base64url");
    expectedHash = Buffer.from(encodedHash, "base64url");
  } catch {
    return false;
  }
  if (salt.length !== 16 || expectedHash.length !== KEY_LENGTH) return false;

  const actualHash = await deriveKey(password, salt);
  return timingSafeEqual(actualHash, expectedHash);
}
