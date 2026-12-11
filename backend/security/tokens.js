import { createHmac, timingSafeEqual } from "node:crypto";
import User from "../models/User.js";

const COOKIE_NAME = "fastline_token";
const TOKEN_DURATION_SECONDS = 7 * 24 * 60 * 60;
const JWT_ISSUER = "fastline-api";
const JWT_AUDIENCE = "fastline-web";

function getJwtSecret() {
  const secret = process.env.JWT_SECRET;
  if (!secret || Buffer.byteLength(secret) < 32) {
    throw new Error("JWT_SECRET must be set to a random value of at least 32 bytes.");
  }
  return secret;
}

export function assertJwtSecret() {
  getJwtSecret();
}

export function signAuthToken(userId, secret = getJwtSecret(), now = Date.now()) {
  const issuedAt = Math.floor(now / 1000);
  const header = Buffer.from(JSON.stringify({ alg: "HS256", typ: "JWT" })).toString("base64url");
  const payload = Buffer.from(JSON.stringify({
    sub: String(userId),
    iss: JWT_ISSUER,
    aud: JWT_AUDIENCE,
    iat: issuedAt,
    exp: issuedAt + TOKEN_DURATION_SECONDS,
  })).toString("base64url");
  const signingInput = `${header}.${payload}`;
  const signature = createHmac("sha256", secret).update(signingInput).digest("base64url");
  return `${signingInput}.${signature}`;
}

export function verifyAuthToken(token, secret = getJwtSecret(), now = Date.now()) {
  if (typeof token !== "string") return null;
  const parts = token.split(".");
  if (parts.length !== 3 || parts.some((part) => !part)) return null;

  const signingInput = `${parts[0]}.${parts[1]}`;
  const expectedSignature = createHmac("sha256", secret).update(signingInput).digest();
  let receivedSignature;
  let header;
  let payload;
  try {
    receivedSignature = Buffer.from(parts[2], "base64url");
    header = JSON.parse(Buffer.from(parts[0], "base64url").toString("utf8"));
    payload = JSON.parse(Buffer.from(parts[1], "base64url").toString("utf8"));
  } catch {
    return null;
  }

  if (
    receivedSignature.length !== expectedSignature.length
    || !timingSafeEqual(receivedSignature, expectedSignature)
    || receivedSignature.toString("base64url") !== parts[2]
    || !header || typeof header !== "object" || Array.isArray(header)
    || !payload || typeof payload !== "object" || Array.isArray(payload)
    || header.alg !== "HS256"
    || header.typ !== "JWT"
    || typeof payload.sub !== "string"
    || !/^[a-f\d]{24}$/i.test(payload.sub)
    || payload.iss !== JWT_ISSUER
    || payload.aud !== JWT_AUDIENCE
    || !Number.isInteger(payload.iat)
    || !Number.isInteger(payload.exp)
    || payload.exp !== payload.iat + TOKEN_DURATION_SECONDS
    || payload.iat > Math.floor(now / 1000)
    || payload.exp <= Math.floor(now / 1000)
  ) {
    return null;
  }

  return payload;
}

function readAuthToken(request) {
  const cookies = request.headers.cookie?.split(";") ?? [];
  const authCookie = cookies.map((cookie) => cookie.trim()).find((cookie) => cookie.startsWith(`${COOKIE_NAME}=`));
  return authCookie?.slice(COOKIE_NAME.length + 1) || null;
}

export function setAuthCookie(response, token) {
  const production = process.env.NODE_ENV === "production";
  const secure = production ? "; Secure" : "";
  const sameSite = production ? "None" : "Lax";
  response.setHeader(
    "Set-Cookie",
    `${COOKIE_NAME}=${token}; HttpOnly; SameSite=${sameSite}; Path=/; Max-Age=${TOKEN_DURATION_SECONDS}${secure}`,
  );
}

export function clearAuthCookie(response) {
  const production = process.env.NODE_ENV === "production";
  const secure = production ? "; Secure" : "";
  const sameSite = production ? "None" : "Lax";
  response.setHeader("Set-Cookie", `${COOKIE_NAME}=; HttpOnly; SameSite=${sameSite}; Path=/; Max-Age=0${secure}`);
}

export function setUserAuthCookie(user, response) {
  setAuthCookie(response, signAuthToken(user.id));
}

export async function resolveAuthUser(request) {
  const token = readAuthToken(request);
  if (!token) return null;

  const payload = verifyAuthToken(token);
  if (!payload) return null;
  return User.findById(payload.sub);
}

export async function requireAuth(request, response, next) {
  try {
    const user = await resolveAuthUser(request);
    if (!user) return response.status(401).json({ message: "Please sign in to continue." });
    request.user = user;
    return next();
  } catch (error) {
    return next(error);
  }
}
