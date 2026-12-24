import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { handleMcpHttp, type McpServerInfo } from "@/lib/mcp/protocol";
import { createCrmTools } from "@/lib/mcp/crm-tools";
import { syncTaskCalendarEvents } from "@/lib/task-calendar-sync";
import { bearerToken, configuredToken, isLockedOut, originAllowed, recordFailure, tokensMatch } from "@/lib/mcp/auth";

// The Gotka CRM as an MCP server, so an AI client such as Claude can look
// up and edit Contacts and Companies (see src/lib/mcp/crm-tools.ts for
// exactly what it can and can't do). Served at both /api/mcp (token in an
// `Authorization: Bearer` header) and /api/mcp/<token> (token in the URL,
// for clients whose connector settings take only a URL) — see
// src/lib/mcp/auth.ts. Off entirely (404) until MCP_ACCESS_TOKEN is set.
//
// Listed in ALWAYS_PUBLIC_PREFIXES in src/proxy.ts, since the caller has no
// staff session cookie; the token check below is what authenticates it.
export const dynamic = "force-dynamic";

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

type RouteContext = { params: Promise<{ token?: string[] }> };

function clientKey(request: Request): string {
  return request.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || request.headers.get("x-real-ip") || "unknown";
}

function unauthorized(): Response {
  return new Response(JSON.stringify({ error: "Unauthorized" }), {
    status: 401,
    headers: { "Content-Type": "application/json", "WWW-Authenticate": 'Bearer realm="gotka-crm"' },
  });
}

async function handle(request: Request, context: RouteContext): Promise<Response> {
  const expected = configuredToken();
  if (!expected) return new Response("Not found", { status: 404 });

  if (!originAllowed(request.headers.get("origin"))) {
    return new Response("Forbidden origin", { status: 403 });
  }

  const key = clientKey(request);
  if (isLockedOut(key)) {
    return new Response("Too many failed attempts", { status: 429, headers: { "Retry-After": "900" } });
  }

  const { token: segments = [] } = await context.params;
  if (segments.length > 1) return new Response("Not found", { status: 404 });
  const provided = segments[0] ? decodeURIComponent(segments[0]) : bearerToken(request.headers.get("authorization"));
  if (!tokensMatch(provided, expected)) {
    recordFailure(key);
    return unauthorized();
  }

  const tools = createCrmTools(
    db,
    (paths) => {
      for (const path of paths) revalidatePath(path);
    },
    async (taskId) => {
      // Same calendar sync the staff task form runs. A calendar hiccup
      // mustn't fail a task that's already saved, so it's only logged.
      try {
        await syncTaskCalendarEvents(taskId);
      } catch (error) {
        console.error(`[mcp] calendar sync for task ${taskId} failed:`, error);
      }
    },
  );
  return handleMcpHttp(request, tools, SERVER, (tool, error) => {
    console.error(`[mcp] ${tool} failed:`, error);
  });
}

export const POST = handle;
export const GET = handle;
export const DELETE = handle;
