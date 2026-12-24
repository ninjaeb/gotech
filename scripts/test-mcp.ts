// Checks the MCP server (src/lib/mcp) without a database or a running app:
// the protocol handshake, auth helpers, and every CRM tool against a fake
// Prisma client that records what it was asked. Run with `npm run test:mcp`.
import assert from "node:assert/strict";
import { handleMcpHttp, handleMcpMessage, type McpServerInfo } from "../src/lib/mcp/protocol";
import { createCrmTools, type CrmDb } from "../src/lib/mcp/crm-tools";
import { bearerToken, configuredToken, isLockedOut, originAllowed, recordFailure, tokensMatch } from "../src/lib/mcp/auth";

type Call = { model: string; method: string; args: Record<string, unknown> };

const SERVER: McpServerInfo = { name: "gotka-crm", version: "test" };
const now = new Date("2026-12-22T10:00:00Z");

const company = { id: "co1", name: "TCM Pertama", domain: "tcmpertama.com", industry: "HEALTHCARE", phone: null, address: null, updatedAt: now, _count: { contacts: 1, deals: 0 } };
const contact = {
  id: "c1",
  firstName: "Mei",
  lastName: "Ling",
  email: "mei@example.com",
  phone: "+60123456789",
  title: "Owner",
  lifecycleStage: "LEAD",
  updatedAt: now,
  company: { id: "co1", name: "TCM Pertama" },
};

function fakeDb(options: { duplicates?: boolean } = {}) {
  const calls: Call[] = [];
  const model = (name: string, rows: Record<string, unknown>[]) => ({
    async findMany(args: Record<string, unknown>) {
      calls.push({ model: name, method: "findMany", args });
      // Duplicate checks pass a `where` with email/phone or an exact name.
      const where = (args.where ?? {}) as Record<string, unknown>;
      const isDuplicateCheck = "OR" in where || typeof where.name === "string";
      if (isDuplicateCheck) return options.duplicates ? rows : [];
      return rows;
    },
    async findUnique(args: { where: { id: string } }) {
      calls.push({ model: name, method: "findUnique", args });
      const row = rows.find((candidate) => candidate.id === args.where.id);
      if (!row) return null;
      return { ...row, notes: null, createdAt: now, emailOptOut: false, tags: [], deals: [], tasks: [], activities: [], contacts: [], companyId: "co1", registrationNo: null, taxRegistrationNo: null };
    },
    async create(args: { data: Record<string, unknown> }) {
      calls.push({ model: name, method: "create", args });
      const row: Record<string, unknown> = { ...rows[0], ...args.data, id: "new", createdAt: now, updatedAt: now };
      // A nested create ({ assignees: { create: [...] } }) comes back from
      // Prisma as the related rows, not the input shape.
      if (row.assignees && !Array.isArray(row.assignees)) row.assignees = [];
      return row;
    },
    async update(args: { data: Record<string, unknown> }) {
      calls.push({ model: name, method: "update", args });
      return { ...rows[0], ...args.data };
    },
  });
  const db = {
    contact: model("contact", [contact]),
    company: model("company", [company]),
    activity: model("activity", [{ id: "a1", type: "NOTE", content: "", createdAt: now }]),
    task: model("task", [{ id: "t1", title: "", type: "OTHER", priority: "MEDIUM", dueDate: null, contact: null, company: null, assignees: [] }]),
    user: model("user", [{ id: "u1", name: "Eugene", email: "eugene@example.com", role: "ADMIN" }]),
  } as unknown as CrmDb;
  return { db, calls };
}

async function call(tools: ReturnType<typeof createCrmTools>, name: string, args: Record<string, unknown>) {
  const response = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name, arguments: args } }, tools, SERVER);
  assert.ok(response && "result" in response, `tools/call ${name} should return a result`);
  return response.result as { isError: boolean; content: { text: string }[]; structuredContent?: Record<string, unknown> };
}

let passed = 0;
async function test(name: string, fn: () => Promise<void> | void) {
  try {
    await fn();
    passed += 1;
    console.log(`ok   ${name}`);
  } catch (error) {
    console.error(`FAIL ${name}`);
    throw error;
  }
}

async function main() {
  // --- protocol ---------------------------------------------------------
  await test("initialize negotiates a supported version", async () => {
    const response = await handleMcpMessage(
      { jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "2025-06-18", capabilities: {}, clientInfo: { name: "t", version: "1" } } },
      [],
      SERVER,
    );
    assert.ok(response && "result" in response);
    const result = response.result as Record<string, unknown>;
    assert.equal(result.protocolVersion, "2025-06-18");
    assert.deepEqual(result.capabilities, { tools: { listChanged: false } });
  });

  await test("initialize falls back to latest for an unknown version", async () => {
    const response = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "initialize", params: { protocolVersion: "1999-01-01" } }, [], SERVER);
    assert.ok(response && "result" in response);
    assert.equal((response.result as Record<string, unknown>).protocolVersion, "2025-11-25");
  });

  await test("notifications get no reply, unknown methods an error", async () => {
    assert.equal(await handleMcpMessage({ jsonrpc: "2.0", method: "notifications/initialized" }, [], SERVER), null);
    const response = await handleMcpMessage({ jsonrpc: "2.0", id: 2, method: "nope" }, [], SERVER);
    assert.ok(response && "error" in response);
    assert.equal(response.error.code, -32601);
  });

  await test("tools/list lists all eleven tools with schemas and no delete", async () => {
    const tools = createCrmTools(fakeDb().db);
    const response = await handleMcpMessage({ jsonrpc: "2.0", id: 3, method: "tools/list" }, tools, SERVER);
    assert.ok(response && "result" in response);
    const listed = (response.result as { tools: { name: string; inputSchema: { type: string } }[] }).tools;
    assert.deepEqual(
      listed.map((tool) => tool.name),
      ["search_contacts", "get_contact", "create_contact", "update_contact", "search_companies", "get_company", "create_company", "update_company", "list_team_members", "create_task", "add_note"],
    );
    assert.ok(listed.every((tool) => tool.inputSchema.type === "object"));
    assert.ok(!listed.some((tool) => /delete/.test(tool.name)));
  });

  await test("HTTP: POST JSON answered, notification 202, GET 405, bad JSON 400", async () => {
    const post = (body: string) => new Request("https://crm.test/api/mcp", { method: "POST", body, headers: { "Content-Type": "application/json" } });
    const ok = await handleMcpHttp(post(JSON.stringify({ jsonrpc: "2.0", id: 1, method: "ping" })), [], SERVER);
    assert.equal(ok.status, 200);
    assert.deepEqual(await ok.json(), { jsonrpc: "2.0", id: 1, result: {} });
    assert.equal((await handleMcpHttp(post(JSON.stringify({ jsonrpc: "2.0", method: "notifications/initialized" })), [], SERVER)).status, 202);
    assert.equal((await handleMcpHttp(new Request("https://crm.test/api/mcp"), [], SERVER)).status, 405);
    assert.equal((await handleMcpHttp(post("{nope"), [], SERVER)).status, 400);
  });

  await test("an unexpected tool failure is reported without internals", async () => {
    const boom = [{ name: "x", description: "", inputSchema: { type: "object" }, handler: async () => { throw new Error("SQL secret detail"); } }];
    let logged = "";
    const response = await handleMcpMessage({ jsonrpc: "2.0", id: 1, method: "tools/call", params: { name: "x" } }, boom, SERVER, (_tool, error) => {
      logged = String(error);
    });
    assert.ok(response && "result" in response);
    const result = response.result as { isError: boolean; content: { text: string }[] };
    assert.equal(result.isError, true);
    assert.ok(!result.content[0].text.includes("SQL secret"));
    assert.ok(logged.includes("SQL secret"));
  });

  // --- auth -------------------------------------------------------------
  await test("token must be set and long enough", () => {
    assert.equal(configuredToken({}), null);
    assert.equal(configuredToken({ MCP_ACCESS_TOKEN: "short" }), null);
    assert.equal(configuredToken({ MCP_ACCESS_TOKEN: "x".repeat(32) }), "x".repeat(32));
  });

  await test("token comparison, bearer parsing, origin and lockout", () => {
    const secret = "s".repeat(40);
    assert.equal(tokensMatch(secret, secret), true);
    assert.equal(tokensMatch("s".repeat(39), secret), false);
    assert.equal(tokensMatch(null, secret), false);
    assert.equal(bearerToken("Bearer abc"), "abc");
    assert.equal(bearerToken("Basic abc"), null);
    assert.equal(originAllowed(null, {}), true);
    assert.equal(originAllowed("https://claude.ai", {}), true);
    assert.equal(originAllowed("https://evil.example", {}), false);
    assert.equal(originAllowed("https://my.tool", { MCP_ALLOWED_ORIGINS: "https://my.tool" }), true);
    for (let i = 0; i < 20; i += 1) recordFailure("1.2.3.4", 1000);
    assert.equal(isLockedOut("1.2.3.4", 2000), true);
    assert.equal(isLockedOut("1.2.3.4", 1000 + 16 * 60 * 1000), false);
  });

  // --- tools ------------------------------------------------------------
  await test("search_contacts builds a per-word AND of ORs, with phone digits", async () => {
    const { db, calls } = fakeDb();
    const result = await call(createCrmTools(db), "search_contacts", { query: "mei 012-345", limit: 500 });
    assert.equal(result.isError, false);
    const args = calls[0].args as { where: { AND: { OR: Record<string, unknown>[] }[] }; take: number };
    assert.equal(args.take, 50);
    assert.equal(args.where.AND.length, 2);
    assert.ok(args.where.AND[1].OR.some((clause) => JSON.stringify(clause) === JSON.stringify({ phone: { contains: "12345" } })));
    assert.equal((result.structuredContent as { count: number }).count, 1);
  });

  await test("get_contact returns details without image data; unknown id is a readable error", async () => {
    const { db } = fakeDb();
    const tools = createCrmTools(db);
    const found = await call(tools, "get_contact", { id: "c1" });
    assert.equal(found.isError, false);
    assert.equal((found.structuredContent as { name: string }).name, "Mei Ling");
    assert.ok(!found.content[0].text.includes("photoUrl"));
    const missing = await call(tools, "get_contact", { id: "zzz" });
    assert.equal(missing.isError, true);
    assert.match(missing.content[0].text, /No contact/);
  });

  await test("create_contact normalizes and title-cases, and revalidates pages", async () => {
    const { db, calls } = fakeDb();
    const changed: string[] = [];
    const result = await call(createCrmTools(db, (paths) => changed.push(...paths)), "create_contact", {
      firstName: "  ahmad ",
      lastName: "bin ali",
      email: "Ahmad@Example.COM",
      phone: "+60 12-345 6789",
      lifecycleStage: "customer",
      companyId: "co1",
    });
    assert.equal(result.isError, false, result.content[0].text);
    const create = calls.find((entry) => entry.method === "create")!;
    assert.deepEqual(create.args.data, {
      firstName: "Ahmad",
      lastName: "Bin Ali",
      email: "ahmad@example.com",
      phone: "+60123456789",
      lifecycleStage: "CUSTOMER",
      companyId: "co1",
    });
    assert.ok(changed.includes("/system/contacts"));
  });

  await test("create_contact refuses a duplicate unless allowDuplicate", async () => {
    const dup = fakeDb({ duplicates: true });
    const refused = await call(createCrmTools(dup.db), "create_contact", { firstName: "Mei", email: "mei@example.com" });
    assert.equal(refused.isError, true);
    assert.ok(!dup.calls.some((entry) => entry.method === "create"));
    const allowed = await call(createCrmTools(dup.db), "create_contact", { firstName: "Mei", email: "mei@example.com", allowDuplicate: true });
    assert.equal(allowed.isError, false);
  });

  await test("bad input is rejected before any write", async () => {
    const { db, calls } = fakeDb();
    const tools = createCrmTools(db);
    for (const [name, args] of [
      ["create_contact", {}],
      ["create_contact", { firstName: "A", phone: "0123" }],
      ["create_contact", { firstName: "A", email: "not-an-email" }],
      ["create_contact", { firstName: "A", lifecycleStage: "VIP" }],
      ["create_contact", { firstName: "A", companyId: "missing" }],
      ["update_contact", { id: "c1" }],
      ["update_contact", { id: "c1", firstName: null }],
      ["update_company", { id: "co1", industry: "SPACE" }],
      ["add_note", { content: "hi" }],
      ["add_note", { content: "hi", contactId: "c1", type: "EMAIL" }],
    ] as const) {
      const result = await call(tools, name, args);
      assert.equal(result.isError, true, `${name} ${JSON.stringify(args)} should be rejected`);
    }
    assert.ok(!calls.some((entry) => entry.method === "create" || entry.method === "update"));
  });

  await test("update_contact changes only the fields passed, null clears", async () => {
    const { db, calls } = fakeDb();
    const result = await call(createCrmTools(db), "update_contact", { id: "c1", title: "Director", email: null });
    assert.equal(result.isError, false, result.content[0].text);
    const update = calls.find((entry) => entry.method === "update")!;
    assert.deepEqual(update.args.data, { email: null, title: "Director" });
    assert.deepEqual((result.structuredContent as { changedFields: string[] }).changedFields, ["email", "title"]);
  });

  await test("companies: search, create (dedupe on name) and update", async () => {
    const { db, calls } = fakeDb();
    const tools = createCrmTools(db);
    assert.equal((await call(tools, "search_companies", { query: "pertama", industry: "healthcare" })).isError, false);
    const created = await call(tools, "create_company", { name: "Gotka Technologies", industry: "Technology", phone: "+60 3 1234 5678" });
    assert.equal(created.isError, false, created.content[0].text);
    assert.deepEqual(calls.find((entry) => entry.method === "create")!.args.data, { name: "Gotka Technologies", industry: "TECHNOLOGY", phone: "+60312345678" });
    const updated = await call(tools, "update_company", { id: "co1", address: "Puchong, Selangor" });
    assert.equal(updated.isError, false, updated.content[0].text);
    const dup = fakeDb({ duplicates: true });
    assert.equal((await call(createCrmTools(dup.db), "create_company", { name: "TCM Pertama" })).isError, true);
  });

  await test("add_note logs on a contact", async () => {
    const { db, calls } = fakeDb();
    const result = await call(createCrmTools(db), "add_note", { contactId: "c1", content: "Called about the redesign.", type: "call" });
    assert.equal(result.isError, false, result.content[0].text);
    assert.deepEqual(calls.find((entry) => entry.method === "create")!.args.data, {
      type: "CALL",
      content: "Called about the redesign.",
      contactId: "c1",
      companyId: null,
    });
  });

  await test("create_task links a contact, assigns staff and syncs the calendar", async () => {
    const { db, calls } = fakeDb();
    const synced: string[] = [];
    const changed: string[] = [];
    const tools = createCrmTools(db, (paths) => changed.push(...paths), (id) => {
      synced.push(id);
    });
    const result = await call(tools, "create_task", {
      title: "Call Elizabeth",
      type: "call",
      priority: "high",
      dueDate: "2026-12-28",
      contactId: "c1",
      assigneeIds: ["u1"],
    });
    assert.equal(result.isError, false, result.content[0].text);
    const create = calls.find((entry) => entry.model === "task" && entry.method === "create")!;
    assert.deepEqual(create.args.data, {
      title: "Call Elizabeth",
      description: null,
      type: "CALL",
      priority: "HIGH",
      dueDate: new Date("2026-12-28"),
      contactId: "c1",
      companyId: null,
      assignees: { create: [{ userId: "u1" }] },
    });
    assert.deepEqual(synced, ["new"]);
    assert.ok(changed.includes("/system/tasks") && changed.includes("/system/contacts/c1"));
  });

  await test("create_task rejects bad input before any write", async () => {
    const { db, calls } = fakeDb();
    const tools = createCrmTools(db);
    for (const args of [
      {},
      { title: "x", dueDate: "next friday" },
      { title: "x", dueDate: "2026-13-45" },
      { title: "x", type: "PARTY" },
      { title: "x", contactId: "missing" },
      { title: "x", assigneeIds: ["nobody"] },
      { title: "x", assigneeIds: "u1" },
    ]) {
      const result = await call(tools, "create_task", args);
      assert.equal(result.isError, true, `create_task ${JSON.stringify(args)} should be rejected`);
    }
    assert.ok(!calls.some((entry) => entry.method === "create"));
  });

  await test("list_team_members leaves out partners", async () => {
    const { db, calls } = fakeDb();
    const result = await call(createCrmTools(db), "list_team_members", {});
    assert.equal(result.isError, false);
    assert.deepEqual((calls[0].args as { where: unknown }).where, { role: { not: "PARTNER" } });
  });

  console.log(`\n${passed} passed`);
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
