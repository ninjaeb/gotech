import "dotenv/config";
import { execFileSync, spawn } from "node:child_process";
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import path from "node:path";
import { db } from "../src/lib/db";
import { handleMcpHttp, type McpServerInfo } from "../src/lib/mcp/protocol";
import { createCrmTools } from "../src/lib/mcp/crm-tools";
import { bearerToken, configuredToken, isLockedOut, originAllowed, recordFailure, tokensMatch } from "../src/lib/mcp/auth";
import { verifyWebhookSignature } from "../src/lib/webhook-signature";

// The CRM's MCP server as a standalone Node process, for running on a
// machine other than the CRM itself (e.g. a VPS) and reaching the CRM's
// MySQL database over the network. It serves exactly the same tools as the
// in-app /api/mcp route (src/lib/mcp/crm-tools.ts) with the same token
// check (src/lib/mcp/auth.ts). Why it exists: shared hosting that puts a
// bot-check splash page (e.g. Imunify360 WebShield) in front of the CRM
// blocks Claude's servers, which can't solve it, and the host won't exempt
// them. See mcp-server/README.md for setup.
//
// Differences from the in-app route: no Next.js page revalidation (the
// CRM's pages render per request anyway) and no Google Calendar sync on
// create_task (that needs the CRM's own Google credentials).
//
// Routes:
//   POST /mcp/<token> or /mcp with Authorization: Bearer <token>: MCP
//   GET  /health: liveness and a SELECT 1, no secrets
//   POST /deploy: GitHub push webhook (signed with DEPLOY_WEBHOOK_SECRET)
//     that runs mcp-server/deploy.sh for pushes to DEPLOY_BRANCH

const PORT = Number(process.env.PORT || 8787);
const HOST = process.env.HOST || "127.0.0.1";
const REPO_ROOT = path.resolve(__dirname, "..");

// The commit this process runs, shown by /health so a deploy can be checked.
const COMMIT = (() => {
  try {
    return execFileSync("git", ["rev-parse", "--short", "HEAD"], { cwd: REPO_ROOT, encoding: "utf8" }).trim();
  } catch {
    return process.env.GIT_COMMIT ?? null;
  }
})();

const SERVER: McpServerInfo = {
  name: "gotka-crm",
  title: "Gotka CRM",
  version: "1.1.0",
  instructions:
    "Tools for the Gotka CRM's contacts (people) and companies (client businesses). " +
    "Search before creating, to avoid duplicates. Updates change only the fields you pass. " +
    "Use add_note to record calls, meetings and remarks on a record's timeline, and create_task for something still to do. " +
    "Nothing here deletes records or sends messages to anyone.",
};

const MAX_BODY_BYTES = 1_000_000;

function readBody(req: IncomingMessage): Promise<Buffer> {
  return new Promise((resolve, reject) => {
    const chunks: Buffer[] = [];
    let size = 0;
    req.on("data", (chunk: Buffer) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) {
        reject(new Error("Body too large"));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on("end", () => resolve(Buffer.concat(chunks)));
    req.on("error", reject);
  });
}

function send(res: ServerResponse, status: number, body: string, headers: Record<string, string> = {}) {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store", ...headers });
  res.end(body);
}

function clientKey(req: IncomingMessage): string {
  const forwarded = req.headers["x-forwarded-for"];
  const first = (Array.isArray(forwarded) ? forwarded[0] : forwarded)?.split(",")[0]?.trim();
  return first || req.socket.remoteAddress || "unknown";
}

async function handleMcp(req: IncomingMessage, res: ServerResponse, segment: string | null) {
  const expected = configuredToken();
  if (!expected) return send(res, 404, JSON.stringify({ error: "Not found" }));
  if (!originAllowed((req.headers.origin as string | undefined) ?? null)) {
    return send(res, 403, JSON.stringify({ error: "Forbidden origin" }));
  }
  const key = clientKey(req);
  if (isLockedOut(key)) return send(res, 429, JSON.stringify({ error: "Too many failed attempts" }), { "Retry-After": "900" });

  const provided = segment ? decodeURIComponent(segment) : bearerToken((req.headers.authorization as string | undefined) ?? null);
  if (!tokensMatch(provided, expected)) {
    recordFailure(key);
    return send(res, 401, JSON.stringify({ error: "Unauthorized" }), { "WWW-Authenticate": 'Bearer realm="gotka-crm"' });
  }

  const body = req.method === "POST" ? await readBody(req) : undefined;
  const request = new Request(`http://localhost${req.url}`, {
    method: req.method,
    headers: { "content-type": String(req.headers["content-type"] ?? "application/json") },
    body: body && body.length > 0 ? new Uint8Array(body) : undefined,
  });
  const tools = createCrmTools(db);
  const response = await handleMcpHttp(request, tools, SERVER, (tool, error) => console.error(`[mcp] ${tool} failed:`, error));
  res.writeHead(response.status, Object.fromEntries(response.headers));
  res.end(Buffer.from(await response.arrayBuffer()));
}

let deploying = false;

async function handleDeploy(req: IncomingMessage, res: ServerResponse) {
  const secret = process.env.DEPLOY_WEBHOOK_SECRET;
  const branch = process.env.DEPLOY_BRANCH;
  if (!secret || !branch) return send(res, 503, JSON.stringify({ error: "Auto-deploy is not configured" }));
  const raw = (await readBody(req)).toString("utf8");
  if (!verifyWebhookSignature(raw, (req.headers["x-hub-signature-256"] as string | undefined) ?? null, secret)) {
    return send(res, 401, JSON.stringify({ error: "Bad signature" }));
  }
  if (req.headers["x-github-event"] !== "push") return send(res, 202, JSON.stringify({ ignored: "not a push" }));
  let ref = "";
  try {
    ref = String(JSON.parse(raw).ref ?? "");
  } catch {
    return send(res, 400, JSON.stringify({ error: "Bad JSON" }));
  }
  if (ref !== `refs/heads/${branch}`) return send(res, 202, JSON.stringify({ ignored: `push to ${ref}` }));
  if (deploying) return send(res, 202, JSON.stringify({ queued: false, note: "a deploy is already running" }));
  deploying = true;
  send(res, 202, JSON.stringify({ deploying: branch }));
  // Detached so it survives this process being restarted by the script.
  const child = spawn("bash", [path.join(REPO_ROOT, "mcp-server", "deploy.sh")], {
    cwd: REPO_ROOT,
    env: process.env,
    detached: true,
    stdio: "ignore",
  });
  child.on("exit", () => {
    deploying = false;
  });
  child.unref();
}

const server = createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://localhost");
    const parts = url.pathname.split("/").filter(Boolean);
    if (url.pathname === "/health" && req.method === "GET") {
      let dbOk = false;
      try {
        await db.$queryRawUnsafe("SELECT 1");
        dbOk = true;
      } catch {
        dbOk = false;
      }
      return send(res, dbOk ? 200 : 503, JSON.stringify({ ok: dbOk, commit: COMMIT }));
    }
    if (url.pathname === "/deploy" && req.method === "POST") return await handleDeploy(req, res);
    if (parts[0] === "mcp" && parts.length <= 2) return await handleMcp(req, res, parts[1] ?? null);
    return send(res, 404, JSON.stringify({ error: "Not found" }));
  } catch (error) {
    console.error("[mcp-server] request failed:", error);
    if (!res.headersSent) send(res, 500, JSON.stringify({ error: "Internal error" }));
  }
});

server.listen(PORT, HOST, () => {
  console.log(`[mcp-server] listening on http://${HOST}:${PORT}`);
});
