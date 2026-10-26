import { createHmac, timingSafeEqual } from "crypto";
import bcrypt from "bcryptjs";
import { cookies } from "next/headers";

export const REPORTS_COOKIE = "crm-reports-ok";
const COOKIE_TTL_MS = 8 * 60 * 60 * 1000;
const MAX_FAILS = 8;
const LOCK_MS = 15 * 60 * 1000;

type FailState = { count: number; lockedUntil: number };
const fails = new Map<string, FailState>();

function secret() {
  const value = process.env.AUTH_SECRET || process.env.REPORTS_PIN;
  if (value) return value;
  if (process.env.NODE_ENV === "production") {
    throw new Error("AUTH_SECRET is required in production to sign the Reports unlock cookie.");
  }
  return "reports-pin-dev-fallback";
}

function sign(value: string) {
  return createHmac("sha256", secret()).update(value).digest("hex");
}

function safeEqual(a: string, b: string) {
  const left = Buffer.from(a);
  const right = Buffer.from(b);
  if (left.length !== right.length) return false;
  return timingSafeEqual(left, right);
}

export function pinAttemptAllowed(restaurantId: string): { ok: true } | { ok: false; retryAfterSec: number } {
  const state = fails.get(restaurantId);
  if (!state) return { ok: true };
  if (state.lockedUntil > Date.now()) {
    return { ok: false, retryAfterSec: Math.ceil((state.lockedUntil - Date.now()) / 1000) };
  }
  return { ok: true };
}

export function recordPinFailure(restaurantId: string) {
  const prev = fails.get(restaurantId) ?? { count: 0, lockedUntil: 0 };
  const count = prev.count + 1;
  const lockedUntil = count >= MAX_FAILS ? Date.now() + LOCK_MS : 0;
  fails.set(restaurantId, { count, lockedUntil });
}

export function clearPinFailures(restaurantId: string) {
  fails.delete(restaurantId);
}

export async function verifyReportsPinValue(pin: string, reportsPinHash: string | null | undefined) {
  const trimmed = pin.trim();
  if (!trimmed) return false;
  if (reportsPinHash) {
    if (!/^\$2[aby]\$[\d.]+\$[./A-Za-z0-9]{53}$/.test(reportsPinHash)) {
      console.error("reports PIN: stored reportsPinHash is not a valid bcrypt hash");
      return false;
    }
    return bcrypt.compare(trimmed, reportsPinHash);
  }
  const expected = (process.env.REPORTS_PIN || "").trim();
  if (!expected) return false;
  return safeEqual(trimmed, expected);
}

export async function hashReportsPin(pin: string) {
  return bcrypt.hash(pin.trim(), 10);
}

export async function setReportsUnlockCookie(restaurantId: string) {
  const exp = Date.now() + COOKIE_TTL_MS;
  const payload = `${restaurantId}.${exp}`;
  const value = `${payload}.${sign(payload)}`;
  const jar = await cookies();
  jar.set(REPORTS_COOKIE, value, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: COOKIE_TTL_MS / 1000,
  });
}

export async function clearReportsUnlockCookie() {
  const jar = await cookies();
  jar.delete(REPORTS_COOKIE);
}

export async function reportsUnlockedFor(restaurantId: string) {
  const jar = await cookies();
  const raw = jar.get(REPORTS_COOKIE)?.value;
  if (!raw) return false;
  const parts = raw.split(".");
  if (parts.length !== 3) return false;
  const [rid, expStr, sig] = parts;
  if (rid !== restaurantId) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || exp < Date.now()) return false;
  return safeEqual(sig, sign(`${rid}.${expStr}`));
}
