import { createHash, timingSafeEqual } from "node:crypto";

// Access control for the MCP endpoint (src/app/api/mcp). There is no staff
// login on this path — the caller is an AI client such as Claude, which
// can't hold a browser session — so one shared secret, MCP_ACCESS_TOKEN,
// stands in for it. Unset (or too short to be a real secret) means the
// endpoint is switched off entirely, rather than open.
//
// The token is accepted two ways, because MCP clients differ in what they
// let a user configure: an `Authorization: Bearer <token>` header (Claude
// Code, most SDK clients), or as the last path segment of the URL,
// /api/mcp/<token> (Claude's "Add custom connector" dialog, which takes a
// URL but no custom headers). Either way the comparison is constant-time
// over SHA-256 digests, so neither the token's content nor its length
// leaks through response timing.

export const MIN_TOKEN_LENGTH = 32;

export function configuredToken(env: Record<string, string | undefined> = process.env): string | null {
  const token = env.MCP_ACCESS_TOKEN?.trim();
  if (!token || token.length < MIN_TOKEN_LENGTH) return null;
  return token;
}

function digest(value: string): Buffer {
  return createHash("sha256").update(value, "utf8").digest();
}

export function tokensMatch(provided: string | null | undefined, expected: string): boolean {
  if (!provided) return false;
  return timingSafeEqual(digest(provided), digest(expected));
}

export function bearerToken(authorization: string | null): string | null {
  if (!authorization) return null;
  const match = /^Bearer\s+(.+)$/i.exec(authorization.trim());
  return match ? match[1].trim() : null;
}

// The MCP spec asks servers to validate Origin so a web page in someone's
// browser can't drive the endpoint (DNS-rebinding style). Server-to-server
// callers — Claude's connector backend, Claude Code — send no Origin at
// all, so a missing header is fine; a present one must be on the list.
const DEFAULT_ALLOWED_ORIGINS = ["https://claude.ai", "https://claude.com"];

export function originAllowed(origin: string | null, env: Record<string, string | undefined> = process.env): boolean {
  if (!origin) return true;
  const extra = (env.MCP_ALLOWED_ORIGINS ?? "")
    .split(",")
    .map((value) => value.trim().replace(/\/$/, ""))
    .filter(Boolean);
  return [...DEFAULT_ALLOWED_ORIGINS, ...extra].includes(origin.replace(/\/$/, ""));
}

// Best-effort brake on token guessing: after too many failed attempts from
// one address inside the window, that address is refused until the window
// passes. In-memory only, so a process restart resets it — the token's
// length is the real protection; this just keeps logs quiet.
const FAILURE_WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 20;
const failures = new Map<string, { count: number; firstAt: number }>();

export function isLockedOut(key: string, now = Date.now()): boolean {
  const entry = failures.get(key);
  if (!entry) return false;
  if (now - entry.firstAt > FAILURE_WINDOW_MS) {
    failures.delete(key);
    return false;
  }
  return entry.count >= MAX_FAILURES;
}

export function recordFailure(key: string, now = Date.now()): void {
  const entry = failures.get(key);
  if (!entry || now - entry.firstAt > FAILURE_WINDOW_MS) {
    failures.set(key, { count: 1, firstAt: now });
  } else {
    entry.count += 1;
  }
  if (failures.size > 5000) failures.clear();
}
