// The CRM normally runs at the root of its domain (crm.gotka.com). A staging
// copy runs under a sub-path of the same domain instead (crm.gotka.com/staging),
// set by NEXT_PUBLIC_BASE_PATH at build time — next.config.ts passes it to
// Next's own `basePath`, which prefixes <Link>, router pushes, redirect() and
// /_next assets by itself. Everything Next can't see (a raw <img src>, a
// fetch() to an API route, a plain <form action>, a NextResponse.redirect
// built from a URL string in the proxy) goes through withBasePath() instead.
//
// With the variable unset (the live CRM) every export here is a no-op: an
// empty BASE_PATH, unchanged paths and cookie names, cookie path "/".
function normalizeBasePath(raw: string | undefined): string {
  const trimmed = (raw ?? "").trim().replace(/\/+$/, "");
  if (!trimmed) return "";
  if (!/^\/[A-Za-z0-9._~-]+(\/[A-Za-z0-9._~-]+)*$/.test(trimmed)) {
    throw new Error(`NEXT_PUBLIC_BASE_PATH must look like "/staging", got ${JSON.stringify(raw)}`);
  }
  return trimmed;
}

export const BASE_PATH = normalizeBasePath(process.env.NEXT_PUBLIC_BASE_PATH);

// A staging copy: served under a base path, or explicitly marked. Gates every
// page behind the staff login and adds noindex (see src/proxy.ts and
// next.config.ts), so a test copy is never browsable or searchable.
export const IS_STAGING = BASE_PATH !== "" || process.env.NEXT_PUBLIC_APP_ENV === "staging";

export function withBasePath(path: string): string {
  if (!BASE_PATH || !path.startsWith("/") || path.startsWith("//")) return path;
  if (path === BASE_PATH || path.startsWith(`${BASE_PATH}/`)) return path;
  return `${BASE_PATH}${path}`;
}

// Staging shares the live CRM's domain, so its session cookies need their own
// names and path — otherwise signing in to staging would overwrite (and, with
// its different SESSION_SECRET, invalidate) the live CRM's session cookie.
export function cookieName(name: string): string {
  return IS_STAGING ? `${name}__staging` : name;
}

export const COOKIE_PATH = BASE_PATH || "/";
