import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { NextResponse } from "next/server";

const COOKIE_NAME = "ft_guest";
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30; // 30 days
const GUEST_ID_RE = /^g_[a-f0-9]{32}$/;

const globalKey = globalThis as typeof globalThis & {
  __fasttrackGuestSecret?: string;
};

function secret(): string {
  const configured = process.env.GUEST_COOKIE_SECRET;
  if (configured && configured.length >= 16) return configured;
  if (!globalKey.__fasttrackGuestSecret) {
    globalKey.__fasttrackGuestSecret = randomBytes(32).toString("hex");
  }
  return globalKey.__fasttrackGuestSecret;
}

function sign(value: string): string {
  return createHmac("sha256", secret()).update(value).digest("base64url");
}

function parseCookies(header: string | null): Map<string, string> {
  const map = new Map<string, string>();
  if (!header) return map;
  for (const part of header.split(";")) {
    const idx = part.indexOf("=");
    if (idx <= 0) continue;
    const key = part.slice(0, idx).trim();
    const val = part.slice(idx + 1).trim();
    map.set(key, decodeURIComponent(val));
  }
  return map;
}

function verifyCookieValue(raw: string | undefined): string | null {
  if (!raw) return null;
  const dot = raw.indexOf(".");
  if (dot <= 0) return null;
  const id = raw.slice(0, dot);
  const sig = raw.slice(dot + 1);
  if (!GUEST_ID_RE.test(id) || !sig) return null;
  const expected = Buffer.from(sign(id));
  const received = Buffer.from(sig);
  if (expected.length !== received.length || !timingSafeEqual(expected, received)) {
    return null;
  }
  return id;
}

function isHttpsRequest(req: Request): boolean {
  const forwardedProto = req.headers.get("x-forwarded-proto")?.split(",")[0]?.trim();
  if (forwardedProto) return forwardedProto === "https";
  if (process.env.COOKIE_SECURE === "1") return true;
  if (process.env.APP_URL?.startsWith("https://")) return true;
  try {
    return new URL(req.url).protocol === "https:";
  } catch {
    return false;
  }
}

export function readGuestId(req: Request): string | null {
  const cookies = parseCookies(req.headers.get("cookie"));
  return verifyCookieValue(cookies.get(COOKIE_NAME));
}

export function getOrCreateGuestSession(req: Request): {
  guestId: string;
  isNew: boolean;
} {
  const existing = readGuestId(req);
  if (existing) return { guestId: existing, isNew: false };
  return {
    guestId: `g_${randomBytes(16).toString("hex")}`,
    isNew: true,
  };
}

export function attachGuestCookie(
  res: NextResponse,
  req: Request,
  guestId: string,
  isNew: boolean,
): NextResponse {
  if (!isNew) return res;
  const value = `${guestId}.${sign(guestId)}`;
  const secure = isHttpsRequest(req);
  const parts = [
    `${COOKIE_NAME}=${encodeURIComponent(value)}`,
    "Path=/",
    `Max-Age=${COOKIE_MAX_AGE}`,
    "HttpOnly",
  ];
  if (secure) {
    parts.push("SameSite=None", "Secure", "Partitioned");
  } else {
    parts.push("SameSite=Lax");
  }
  res.headers.append("Set-Cookie", parts.join("; "));
  return res;
}
