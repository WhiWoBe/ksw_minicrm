import { createHmac, randomBytes, scryptSync, timingSafeEqual } from "node:crypto";
import type { Context, Next } from "hono";
import { deleteCookie, getCookie, setCookie } from "hono/cookie";

const COOKIE = "crm_session";

function secret() {
  return process.env.SESSION_SECRET || "dev-secret-change";
}

function passwordHash() {
  const password = process.env.APP_PASSWORD || "beispiel";
  return scryptSync(password, "minicrm", 32);
}

export function passwordMatches(input: string) {
  const actual = scryptSync(input, "minicrm", 32);
  return timingSafeEqual(actual, passwordHash());
}

function sign(payload: string) {
  return createHmac("sha256", secret()).update(payload).digest("hex");
}

export function createSession() {
  const exp = Date.now() + 1000 * 60 * 60 * 24 * 30;
  const nonce = randomBytes(8).toString("hex");
  const payload = `${exp}.${nonce}`;
  return `${payload}.${sign(payload)}`;
}

export function sessionValid(token: string | undefined) {
  if (!token) return false;
  const parts = token.split(".");
  if (parts.length !== 3) return false;
  const [exp, nonce, mac] = parts;
  const payload = `${exp}.${nonce}`;
  const expected = sign(payload);
  const a = Buffer.from(mac);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return false;
  return Number(exp) > Date.now();
}

export function readSession(c: Context) {
  return sessionValid(getCookie(c, COOKIE));
}

export function writeSession(c: Context) {
  const https = c.req.header("x-forwarded-proto") === "https";
  setCookie(c, COOKIE, createSession(), {
    httpOnly: true,
    sameSite: "Lax",
    path: "/",
    secure: https || process.env.COOKIE_SECURE === "1",
    maxAge: 60 * 60 * 24 * 30,
  });
}

export function clearSession(c: Context) {
  deleteCookie(c, COOKIE, { path: "/" });
}

export async function requireAuth(c: Context, next: Next) {
  if (c.req.path === "/api/login" || c.req.path === "/api/health") return next();
  if (!c.req.path.startsWith("/api")) return next();
  if (!readSession(c)) return c.json({ error: "Anmeldung erforderlich" }, 401);
  return next();
}
