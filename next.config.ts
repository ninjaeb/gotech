import type { NextConfig } from "next";
import path from "node:path";

// Hosts like cPanel's "Setup Node.js App" install dependencies into a
// per-account "nodevenv" directory and symlink node_modules back into the
// app root from there. Turbopack refuses to follow that symlink ("points
// out of the filesystem root") unless its root is widened to a directory
// that actually contains both the app and the symlink target. Only widen
// it when $HOME genuinely is an ancestor of this project (true on that
// kind of host) — everywhere else (local dev, most CI/hosting), leave
// Turbopack's own root auto-detection alone.
function turbopackRoot(): string | undefined {
  const home = process.env.HOME;
  if (!home) return undefined;
  const relative = path.relative(home, __dirname);
  const isDescendant = relative === "" || (!relative.startsWith("..") && !path.isAbsolute(relative));
  return isDescendant ? home : undefined;
}

const root = turbopackRoot();

// A staging copy served under a sub-path of the live domain
// (crm.gotka.com/staging) — see src/lib/base-path.ts. Unset on the live CRM.
const basePath = (process.env.NEXT_PUBLIC_BASE_PATH ?? "").trim().replace(/\/+$/, "");
const isStaging = basePath !== "" || process.env.NEXT_PUBLIC_APP_ENV === "staging";

const nextConfig: NextConfig = {
  ...(basePath ? { basePath } : {}),
  async rewrites() {
    return [
      {
        // Browsers, link-preview bots, and some crawlers request
        // /favicon.ico regardless of the <link rel="icon"> tags in <head>,
        // so this 404ed on every page load. Serve the same PNG Next already
        // exposes at /icon.png (from src/app/icon.png) there instead.
        source: "/favicon.ico",
        destination: "/icon.png",
      },
    ];
  },
  async headers() {
    return [
      // Keep a staging copy out of every search engine, page and asset alike.
      ...(isStaging ? [{ source: "/:path*", headers: [{ key: "X-Robots-Tag", value: "noindex, nofollow" }] }] : []),
      {
        // These embeddable widget scripts (public/embed/*.js) get linked
        // directly from other companies' websites — unlike everything
        // under /_next/static, their filename never changes when the
        // content does, so a cache duration long enough to matter for
        // repeat visitors still needs a short enough max-age that a fix or
        // feature change here actually reaches embedders in a reasonable
        // time. stale-while-revalidate covers the gap: a cached copy still
        // serves instantly past the hour mark while a fresh one loads in
        // the background for next time, rather than every visitor blocking
        // on a network round trip.
        source: "/embed/:path*.js",
        headers: [{ key: "Cache-Control", value: "public, max-age=3600, stale-while-revalidate=604800" }],
      },
    ];
  },
  experimental: {
    serverActions: {
      // Default is 1mb. 24mb covers the largest WhatsApp attachment this
      // app allows (16MB video/document — see MAX_MEDIA_BYTES in
      // src/lib/whatsapp.ts) once base64-inflated by the Server Action's
      // own FormData encoding (~4/3), plus headroom; comfortably above the
      // 5mb this was previously raised to for the Google Contacts CSV
      // import upload too.
      bodySizeLimit: "24mb",
    },
    // Both the "Collecting page data" and "Generating static pages" build
    // phases spawn one worker *process* per experimental.cpus (see
    // getNumberOfWorkers in next/dist/build/index.js), which defaults to
    // the host's *reported* CPU count (os.cpus().length) — on shared
    // hosting that's typically the whole physical box's core count, not
    // what this account's resource limits (CloudLinux LVE, on the cPanel
    // host this deploys to) actually allow it to use concurrently. Left at
    // that default, the build tried to spawn a worker per reported core
    // (31 in production), the OS refused past the account's real
    // thread/process ceiling ("OS can't spawn worker thread: Resource
    // temporarily unavailable"), and the build crashed outright. Pinning
    // this low keeps worker count independent of whatever core count the
    // host happens to report.
    cpus: 2,
  },
  ...(root ? { turbopack: { root } } : {}),
};

export default nextConfig;
