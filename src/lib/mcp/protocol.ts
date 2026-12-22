// A minimal Model Context Protocol (MCP) server over the "Streamable HTTP"
// transport, in its stateless JSON-response form: every request is one POST
// carrying one JSON-RPC message, answered with one application/json body.
// No session ids, no server-sent events, no server-initiated messages —
// none of the tools here need them, and staying stateless means it works
// unchanged behind Passenger/LiteSpeed, which can recycle the Node process
// between any two requests.
//
// Deliberately dependency-free (no SDK, no zod, no Next imports) so it can
// be exercised by a plain Node script with a fake tool set — see
// scripts/test-mcp.ts. The Next route handler (src/app/api/mcp) supplies
// authentication and the real CRM tools.

export const SUPPORTED_PROTOCOL_VERSIONS = ["2025-11-25", "2025-06-18", "2025-03-26", "2024-11-05"];
export const LATEST_PROTOCOL_VERSION = SUPPORTED_PROTOCOL_VERSIONS[0];

export type JsonSchema = Record<string, unknown>;

export type McpTool = {
  name: string;
  title?: string;
  description: string;
  inputSchema: JsonSchema;
  annotations?: {
    readOnlyHint?: boolean;
    destructiveHint?: boolean;
    idempotentHint?: boolean;
    openWorldHint?: boolean;
  };
  handler: (args: Record<string, unknown>) => Promise<unknown>;
};

export type McpServerInfo = { name: string; title?: string; version: string; instructions?: string };

// Thrown by a tool handler for a problem with what the caller asked for
// (a missing field, an unknown id) — reported back as a tool result with
// isError: true, so the model can read the message and correct itself,
// rather than as a protocol-level failure.
export class ToolInputError extends Error {}

type JsonRpcId = string | number | null;
type JsonRpcRequest = { jsonrpc: "2.0"; id?: JsonRpcId; method: string; params?: unknown };
type JsonRpcResponse =
  | { jsonrpc: "2.0"; id: JsonRpcId; result: unknown }
  | { jsonrpc: "2.0"; id: JsonRpcId; error: { code: number; message: string; data?: unknown } };

const PARSE_ERROR = -32700;
const INVALID_REQUEST = -32600;
const METHOD_NOT_FOUND = -32601;
const INVALID_PARAMS = -32602;
const INTERNAL_ERROR = -32603;

function errorResponse(id: JsonRpcId, code: number, message: string): JsonRpcResponse {
  return { jsonrpc: "2.0", id, error: { code, message } };
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function toolResult(value: unknown, isError = false) {
  const text = typeof value === "string" ? value : JSON.stringify(value, null, 2);
  return {
    content: [{ type: "text", text }],
    ...(isObject(value) && !isError ? { structuredContent: value } : {}),
    isError,
  };
}

// Handles one JSON-RPC message. Returns null for anything that takes no
// reply (notifications, and responses a client might send back).
export async function handleMcpMessage(
  message: unknown,
  tools: McpTool[],
  server: McpServerInfo,
  onToolError?: (tool: string, error: unknown) => void,
): Promise<JsonRpcResponse | null> {
  if (!isObject(message) || message.jsonrpc !== "2.0") {
    return errorResponse(null, INVALID_REQUEST, "Not a JSON-RPC 2.0 message");
  }
  // A response from the client (to a server request we never send) or a
  // notification: nothing to answer.
  if (typeof message.method !== "string") return null;
  const request = message as JsonRpcRequest;
  const isNotification = !("id" in message) || message.id === undefined;
  if (isNotification) return null;
  const id = (request.id ?? null) as JsonRpcId;
  const params = isObject(request.params) ? request.params : {};

  switch (request.method) {
    case "initialize": {
      const requested = typeof params.protocolVersion === "string" ? params.protocolVersion : "";
      const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested) ? requested : LATEST_PROTOCOL_VERSION;
      return {
        jsonrpc: "2.0",
        id,
        result: {
          protocolVersion,
          capabilities: { tools: { listChanged: false } },
          serverInfo: { name: server.name, ...(server.title ? { title: server.title } : {}), version: server.version },
          ...(server.instructions ? { instructions: server.instructions } : {}),
        },
      };
    }
    case "ping":
      return { jsonrpc: "2.0", id, result: {} };
    case "tools/list":
      return {
        jsonrpc: "2.0",
        id,
        result: {
          tools: tools.map((tool) => ({
            name: tool.name,
            ...(tool.title ? { title: tool.title } : {}),
            description: tool.description,
            inputSchema: tool.inputSchema,
            ...(tool.annotations ? { annotations: { ...(tool.title ? { title: tool.title } : {}), ...tool.annotations } } : {}),
          })),
        },
      };
    case "tools/call": {
      const name = params.name;
      const tool = typeof name === "string" ? tools.find((candidate) => candidate.name === name) : undefined;
      if (!tool) return errorResponse(id, INVALID_PARAMS, `Unknown tool: ${String(name)}`);
      const args = isObject(params.arguments) ? params.arguments : {};
      try {
        const value = await tool.handler(args);
        return { jsonrpc: "2.0", id, result: toolResult(value) };
      } catch (error) {
        if (error instanceof ToolInputError) {
          return { jsonrpc: "2.0", id, result: toolResult(error.message, true) };
        }
        onToolError?.(tool.name, error);
        return { jsonrpc: "2.0", id, result: toolResult("The CRM couldn't complete that request. Nothing was changed by the failed step.", true) };
      }
    }
    // Optional capabilities this server doesn't offer, answered with empty
    // lists so clients that probe for them don't log errors.
    case "resources/list":
      return { jsonrpc: "2.0", id, result: { resources: [] } };
    case "resources/templates/list":
      return { jsonrpc: "2.0", id, result: { resourceTemplates: [] } };
    case "prompts/list":
      return { jsonrpc: "2.0", id, result: { prompts: [] } };
    default:
      return errorResponse(id, METHOD_NOT_FOUND, `Method not found: ${request.method}`);
  }
}

const JSON_HEADERS = { "Content-Type": "application/json", "Cache-Control": "no-store" };

// Wraps handleMcpMessage in the HTTP side of the transport: POST only,
// a JSON body, 202 Accepted for notification-only input.
export async function handleMcpHttp(
  request: Request,
  tools: McpTool[],
  server: McpServerInfo,
  onToolError?: (tool: string, error: unknown) => void,
): Promise<Response> {
  if (request.method !== "POST") {
    // No server-to-client stream (GET) and no sessions to end (DELETE).
    return new Response(null, { status: 405, headers: { Allow: "POST" } });
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return new Response(JSON.stringify(errorResponse(null, PARSE_ERROR, "Body is not valid JSON")), {
      status: 400,
      headers: JSON_HEADERS,
    });
  }

  try {
    if (Array.isArray(body)) {
      // Batches were dropped from the spec in 2025-06-18, but older
      // clients may still send them; answering them costs nothing.
      const responses = (await Promise.all(body.map((item) => handleMcpMessage(item, tools, server, onToolError)))).filter(
        (response): response is JsonRpcResponse => response !== null,
      );
      if (responses.length === 0) return new Response(null, { status: 202 });
      return new Response(JSON.stringify(responses), { status: 200, headers: JSON_HEADERS });
    }
    const response = await handleMcpMessage(body, tools, server, onToolError);
    if (response === null) return new Response(null, { status: 202 });
    return new Response(JSON.stringify(response), { status: 200, headers: JSON_HEADERS });
  } catch (error) {
    onToolError?.("(protocol)", error);
    return new Response(JSON.stringify(errorResponse(null, INTERNAL_ERROR, "Internal error")), {
      status: 500,
      headers: JSON_HEADERS,
    });
  }
}
