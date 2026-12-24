import { isValidPhoneFormat, normalizePhone, PHONE_FORMAT_HINT, phoneMatchKey } from "../phone";
import { toTitleCase } from "../names";
import { ToolInputError, type McpTool } from "./protocol";

// The CRM tools the MCP endpoint (src/app/api/mcp) offers: look up, create
// and edit Contacts and Companies, log a note against one, and add Tasks. Writes apply
// the same rules as the staff forms in src/app/actions/contacts.ts and
// companies.ts — title-cased names, phone numbers stored as "+<digits>",
// curated industry/lifecycle values — so a record edited through Claude
// looks exactly like one edited by hand.
//
// What's deliberately left out: deleting anything, and anything that
// messages a client (email, WhatsApp, sequences, newsletters). Notes logged
// here never trigger @mention notifications either, since those can send
// WhatsApp messages to staff.
//
// The value lists below mirror enums in prisma/schema.prisma. They're
// copied rather than imported from the generated client so this file (and
// scripts/test-mcp.ts) stays runnable without it; keep them in step.

export const LIFECYCLE_STAGE_VALUES = [
  "SUBSCRIBER",
  "LEAD",
  "MQL",
  "SQL",
  "OPPORTUNITY",
  "CUSTOMER",
  "EVANGELIST",
  "OTHER",
] as const;

export const INDUSTRY_VALUES = [
  "TECHNOLOGY",
  "RETAIL_ECOMMERCE",
  "HEALTHCARE",
  "FINANCE_BANKING",
  "MANUFACTURING",
  "CONSTRUCTION_REAL_ESTATE",
  "EDUCATION",
  "HOSPITALITY_TOURISM",
  "PROFESSIONAL_SERVICES",
  "MEDIA_ENTERTAINMENT",
  "TRANSPORTATION_LOGISTICS",
  "AGRICULTURE",
  "ENERGY_UTILITIES",
  "GOVERNMENT_NONPROFIT",
  "TELECOMMUNICATIONS",
  "AUTOMOTIVE",
  "FOOD_BEVERAGE",
  "LEGAL",
  "MARKETING_ADVERTISING",
  "OTHER",
] as const;

// Only the kinds of activity a person logs by hand. EMAIL and WHATSAPP are
// left out on purpose: in this CRM those rows record a message that was
// actually sent or received, and a note can't honestly claim that.
export const NOTE_TYPE_VALUES = ["NOTE", "CALL", "MEETING"] as const;

// Mirror TaskType and TaskPriority in prisma/schema.prisma.
export const TASK_TYPE_VALUES = ["CALL", "EMAIL", "MEETING", "FOLLOW_UP", "MILESTONE", "OTHER"] as const;
export const TASK_PRIORITY_VALUES = ["LOW", "MEDIUM", "HIGH"] as const;

// The slice of the Prisma client these tools use, typed loosely on purpose:
// the where/select objects below are built at runtime from tool arguments,
// and the real PrismaClient (src/lib/db.ts) satisfies this as-is, as does
// the fake in scripts/test-mcp.ts.
type Delegate = {
  findMany(args: any): Promise<unknown>; // eslint-disable-line @typescript-eslint/no-explicit-any
  findUnique(args: any): Promise<unknown>; // eslint-disable-line @typescript-eslint/no-explicit-any
  create(args: any): Promise<unknown>; // eslint-disable-line @typescript-eslint/no-explicit-any
  update(args: any): Promise<unknown>; // eslint-disable-line @typescript-eslint/no-explicit-any
};
export type CrmDb = { contact: Delegate; company: Delegate; activity: Delegate; task: Delegate; user: Delegate };

// Called after every successful write with the CRM pages that now show
// stale data, so the route handler can revalidate them.
export type OnCrmChange = (paths: string[]) => void;

// Called after create_task succeeds, so the route handler can run the same
// Google Calendar sync the staff form does (src/lib/task-calendar-sync.ts).
// Kept out of this file so it stays free of server-only imports.
export type OnTaskCreated = (taskId: string) => Promise<void> | void;

const MAX_SHORT_TEXT = 255;
const MAX_LONG_TEXT = 20_000;
const MAX_LIMIT = 50;
const DEFAULT_LIMIT = 20;
const RECENT_ACTIVITY_COUNT = 10;
const ACTIVITY_PREVIEW_CHARS = 500;

// ---------------------------------------------------------------------------
// Argument parsing. Every field an update accepts follows one convention:
// key absent = leave it alone, null or "" = clear it, a value = set it.

type Patch<T> = { set: false } | { set: true; value: T | null };

function requireString(args: Record<string, unknown>, key: string, max = MAX_SHORT_TEXT): string {
  const value = args[key];
  if (typeof value !== "string" || value.trim() === "") {
    throw new ToolInputError(`"${key}" is required.`);
  }
  const trimmed = value.trim();
  if (trimmed.length > max) throw new ToolInputError(`"${key}" must be at most ${max} characters.`);
  return trimmed;
}

function optionalString(args: Record<string, unknown>, key: string, max = MAX_SHORT_TEXT): Patch<string> {
  if (!(key in args) || args[key] === undefined) return { set: false };
  const value = args[key];
  if (value === null) return { set: true, value: null };
  if (typeof value !== "string") throw new ToolInputError(`"${key}" must be a string or null.`);
  const trimmed = value.trim();
  if (trimmed.length > max) throw new ToolInputError(`"${key}" must be at most ${max} characters.`);
  return { set: true, value: trimmed === "" ? null : trimmed };
}

function optionalEnum<T extends string>(args: Record<string, unknown>, key: string, allowed: readonly T[]): Patch<T> {
  const patch = optionalString(args, key);
  if (!patch.set || patch.value === null) return patch as Patch<T>;
  const upper = patch.value.toUpperCase().replace(/[\s-]+/g, "_");
  if (!(allowed as readonly string[]).includes(upper)) {
    throw new ToolInputError(`"${key}" must be one of: ${allowed.join(", ")}.`);
  }
  return { set: true, value: upper as T };
}

function emailPatch(args: Record<string, unknown>, key: string): Patch<string> {
  const patch = optionalString(args, key);
  if (patch.set && patch.value !== null) {
    const email = patch.value.toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) throw new ToolInputError(`"${key}" is not a valid email address.`);
    return { set: true, value: email };
  }
  return patch;
}

function phonePatch(args: Record<string, unknown>, key: string): Patch<string> {
  const patch = optionalString(args, key, 40);
  if (patch.set && patch.value !== null) {
    if (!isValidPhoneFormat(patch.value)) throw new ToolInputError(`"${key}": ${PHONE_FORMAT_HINT}`);
    return { set: true, value: normalizePhone(patch.value) };
  }
  return patch;
}

function limitArg(args: Record<string, unknown>): number {
  const value = args.limit;
  if (value === undefined || value === null) return DEFAULT_LIMIT;
  const number = typeof value === "number" ? value : Number(value);
  if (!Number.isFinite(number) || number < 1) throw new ToolInputError(`"limit" must be a positive number.`);
  return Math.min(Math.floor(number), MAX_LIMIT);
}

function apply<T>(data: Record<string, unknown>, key: string, patch: Patch<T>, transform?: (value: T) => unknown) {
  if (!patch.set) return;
  data[key] = patch.value === null ? null : transform ? transform(patch.value) : patch.value;
}

// Splits a search into words that must each match some field, so "john
// tan" finds John Tan without needing a full-name column. MySQL's default
// collation makes `contains` case-insensitive.
function searchWords(query: string): string[] {
  return query
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 6);
}

// A phone-looking word ("012-345 6789", "+60123456789") is also matched on
// its bare digits, minus any leading 0 or +, so a local number finds the
// "+60..." form that's stored.
function phoneDigits(word: string): string | null {
  if (!/^[+\d][\d\s\-()]{3,}$/.test(word)) return null;
  const digits = phoneMatchKey(word).replace(/^0+/, "");
  return digits.length >= 4 ? digits : null;
}

function iso(value: Date | null | undefined): string | null {
  return value ? value.toISOString() : null;
}

function preview(text: string): string {
  return text.length > ACTIVITY_PREVIEW_CHARS ? `${text.slice(0, ACTIVITY_PREVIEW_CHARS)}…` : text;
}

function fullName(firstName: string, lastName: string | null): string {
  return [firstName, lastName].filter(Boolean).join(" ");
}

// ---------------------------------------------------------------------------
// Shapes returned to the client. Never includes photo or business-card
// image data (multi-MB base64), consent internals, or anything from Users.

const contactSummarySelect = {
  id: true,
  firstName: true,
  lastName: true,
  email: true,
  phone: true,
  title: true,
  lifecycleStage: true,
  updatedAt: true,
  company: { select: { id: true, name: true } },
} as const;

type ContactSummaryRow = {
  id: string;
  firstName: string;
  lastName: string | null;
  email: string | null;
  phone: string | null;
  title: string | null;
  lifecycleStage: string | null;
  updatedAt: Date;
  company: { id: string; name: string } | null;
};

function contactSummary(row: ContactSummaryRow) {
  return {
    id: row.id,
    name: fullName(row.firstName, row.lastName),
    firstName: row.firstName,
    lastName: row.lastName,
    email: row.email,
    phone: row.phone,
    title: row.title,
    lifecycleStage: row.lifecycleStage,
    company: row.company,
    updatedAt: iso(row.updatedAt),
  };
}

const companySummarySelect = {
  id: true,
  name: true,
  domain: true,
  industry: true,
  phone: true,
  address: true,
  updatedAt: true,
  _count: { select: { contacts: true, deals: true } },
} as const;

type CompanySummaryRow = {
  id: string;
  name: string;
  domain: string | null;
  industry: string | null;
  phone: string | null;
  address: string | null;
  updatedAt: Date;
  _count: { contacts: number; deals: number };
};

function companySummary(row: CompanySummaryRow) {
  return {
    id: row.id,
    name: row.name,
    domain: row.domain,
    industry: row.industry,
    phone: row.phone,
    address: row.address,
    contactCount: row._count.contacts,
    dealCount: row._count.deals,
    updatedAt: iso(row.updatedAt),
  };
}

type DealRow = {
  id: string;
  title: string;
  value: { toString(): string };
  expectedCloseDate: Date | null;
  pipelineStage: { name: string; isWon: boolean; isLost: boolean };
  pipeline: { name: string };
};

const dealSelect = {
  id: true,
  title: true,
  value: true,
  expectedCloseDate: true,
  pipelineStage: { select: { name: true, isWon: true, isLost: true } },
  pipeline: { select: { name: true } },
} as const;

function dealSummary(row: DealRow) {
  return {
    id: row.id,
    title: row.title,
    value: row.value.toString(),
    pipeline: row.pipeline.name,
    stage: row.pipelineStage.name,
    status: row.pipelineStage.isWon ? "won" : row.pipelineStage.isLost ? "lost" : "open",
    expectedCloseDate: iso(row.expectedCloseDate),
  };
}

const activitySelect = { id: true, type: true, content: true, createdAt: true } as const;

function activitySummary(row: { id: string; type: string; content: string; createdAt: Date }) {
  return { id: row.id, type: row.type, content: preview(row.content), createdAt: iso(row.createdAt) };
}

const openTaskSelect = { id: true, title: true, priority: true, dueDate: true } as const;

function taskSummary(row: { id: string; title: string; priority: string; dueDate: Date | null }) {
  return { id: row.id, title: row.title, priority: row.priority, dueDate: iso(row.dueDate) };
}

// ---------------------------------------------------------------------------

// A due date as YYYY-MM-DD (stored as that day, like the staff form's date
// field) or a full ISO date-time.
function dueDateArg(args: Record<string, unknown>): Date | null {
  const patch = optionalString(args, "dueDate", 40);
  if (!patch.set || patch.value === null) return null;
  const value = patch.value;
  if (!/^\d{4}-\d{2}-\d{2}([T ][\d:.]+(Z|[+-]\d{2}:?\d{2})?)?$/.test(value)) {
    throw new ToolInputError('"dueDate" must be a date like 2026-12-28, or an ISO date-time like 2026-12-28T10:00:00+08:00.');
  }
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) throw new ToolInputError('"dueDate" is not a real date.');
  return date;
}

function stringList(args: Record<string, unknown>, key: string): string[] {
  const value = args[key];
  if (value === undefined || value === null) return [];
  if (!Array.isArray(value) || !value.every((item) => typeof item === "string")) {
    throw new ToolInputError(`"${key}" must be a list of ids.`);
  }
  return [...new Set(value.map((item) => item.trim()).filter(Boolean))].slice(0, 20);
}

export function createCrmTools(db: CrmDb, onChange: OnCrmChange = () => {}, onTaskCreated: OnTaskCreated = () => {}): McpTool[] {
  async function requireCompany(id: string) {
    const company = await db.company.findUnique({ where: { id }, select: { id: true } });
    if (!company) throw new ToolInputError(`No company with id "${id}". Use search_companies to find it.`);
  }

  async function findContactDuplicates(email: string | null, phone: string | null, excludeId?: string) {
    const or: Record<string, unknown>[] = [];
    if (email) or.push({ email });
    if (phone) or.push({ phone: { contains: phoneMatchKey(phone) } });
    if (or.length === 0) return [];
    const rows = (await db.contact.findMany({
      where: { OR: or, ...(excludeId ? { id: { not: excludeId } } : {}) },
      select: contactSummarySelect,
      take: 5,
    })) as ContactSummaryRow[];
    return rows.map(contactSummary);
  }

  function contactWriteData(args: Record<string, unknown>) {
    const data: Record<string, unknown> = {};
    apply(data, "lastName", optionalString(args, "lastName"), toTitleCase);
    apply(data, "email", emailPatch(args, "email"));
    apply(data, "phone", phonePatch(args, "phone"));
    apply(data, "title", optionalString(args, "title"));
    apply(data, "notes", optionalString(args, "notes", MAX_LONG_TEXT));
    apply(data, "lifecycleStage", optionalEnum(args, "lifecycleStage", LIFECYCLE_STAGE_VALUES));
    const companyId = optionalString(args, "companyId");
    apply(data, "companyId", companyId);
    return { data, companyId };
  }

  function companyWriteData(args: Record<string, unknown>) {
    const data: Record<string, unknown> = {};
    apply(data, "domain", optionalString(args, "domain"));
    apply(data, "industry", optionalEnum(args, "industry", INDUSTRY_VALUES));
    apply(data, "phone", phonePatch(args, "phone"));
    apply(data, "address", optionalString(args, "address", 1000));
    apply(data, "notes", optionalString(args, "notes", MAX_LONG_TEXT));
    apply(data, "registrationNo", optionalString(args, "registrationNo", 100));
    apply(data, "taxRegistrationNo", optionalString(args, "taxRegistrationNo", 100));
    return data;
  }

  const contactFieldSchema = {
    lastName: { type: ["string", "null"], description: "Last name. Null clears it." },
    email: { type: ["string", "null"], description: "Email address. Null clears it." },
    phone: {
      type: ["string", "null"],
      description: "Phone with country code, e.g. +60 12 345 6789. Stored as +60123456789. Null clears it.",
    },
    title: { type: ["string", "null"], description: "Job title. Null clears it." },
    companyId: { type: ["string", "null"], description: "Id of the company this contact works at (see search_companies). Null unlinks it." },
    notes: { type: ["string", "null"], description: "The contact's notes field. Replaces the whole field; use add_note to log a dated note instead. Null clears it." },
    lifecycleStage: {
      type: ["string", "null"],
      enum: [...LIFECYCLE_STAGE_VALUES, null],
      description: "Where the contact is in the customer lifecycle. Null clears it.",
    },
  };

  const companyFieldSchema = {
    domain: { type: ["string", "null"], description: "Website domain, e.g. example.com.my. Null clears it." },
    industry: { type: ["string", "null"], enum: [...INDUSTRY_VALUES, null], description: "Industry category. Null clears it." },
    phone: { type: ["string", "null"], description: "Phone with country code, e.g. +60 3 1234 5678. Null clears it." },
    address: { type: ["string", "null"], description: "Postal address. Null clears it." },
    notes: { type: ["string", "null"], description: "The company's notes field. Replaces the whole field; use add_note to log a dated note instead. Null clears it." },
    registrationNo: { type: ["string", "null"], description: "SSM / business registration number. Null clears it." },
    taxRegistrationNo: { type: ["string", "null"], description: "Tax (SST) registration number. Null clears it." },
  };

  return [
    {
      name: "search_contacts",
      title: "Search contacts",
      description:
        "Find contacts (clients and leads) in the Gotka CRM by name, email, phone, job title or company name. Every word must match some field. Returns up to `limit` contacts, most recently updated first.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words to search for. Leave out to list the most recently updated contacts." },
          companyId: { type: "string", description: "Only contacts at this company." },
          lifecycleStage: { type: "string", enum: [...LIFECYCLE_STAGE_VALUES], description: "Only contacts at this lifecycle stage." },
          limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT, description: `Default ${DEFAULT_LIMIT}.` },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async handler(args) {
        const limit = limitArg(args);
        const query = optionalString(args, "query");
        const companyId = optionalString(args, "companyId");
        const stage = optionalEnum(args, "lifecycleStage", LIFECYCLE_STAGE_VALUES);
        const and: Record<string, unknown>[] = [];
        if (query.set && query.value) {
          for (const word of searchWords(query.value)) {
            const or: Record<string, unknown>[] = [
              { firstName: { contains: word } },
              { lastName: { contains: word } },
              { email: { contains: word } },
              { phone: { contains: word } },
              { title: { contains: word } },
              { company: { is: { name: { contains: word } } } },
            ];
            const digits = phoneDigits(word);
            if (digits) or.push({ phone: { contains: digits } });
            and.push({ OR: or });
          }
        }
        if (companyId.set && companyId.value) and.push({ companyId: companyId.value });
        if (stage.set && stage.value) and.push({ lifecycleStage: stage.value });
        const rows = (await db.contact.findMany({
          where: and.length > 0 ? { AND: and } : {},
          select: contactSummarySelect,
          orderBy: { updatedAt: "desc" },
          take: limit,
        })) as ContactSummaryRow[];
        return { count: rows.length, contacts: rows.map(contactSummary) };
      },
    },
    {
      name: "get_contact",
      title: "Get contact",
      description:
        "Read one contact in full: details, notes, tags, company, deals, open tasks and the latest activity (notes, calls, emails, WhatsApp).",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", description: "The contact's id, from search_contacts." } },
        required: ["id"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async handler(args) {
        const id = requireString(args, "id");
        const row = (await db.contact.findUnique({
          where: { id },
          select: {
            ...contactSummarySelect,
            notes: true,
            createdAt: true,
            emailOptOut: true,
            tags: { select: { tag: { select: { name: true } } } },
            company: { select: { id: true, name: true, domain: true, industry: true, phone: true } },
            deals: { select: dealSelect, orderBy: { updatedAt: "desc" }, take: 20 },
            tasks: { where: { completed: false }, select: openTaskSelect, orderBy: { dueDate: "asc" }, take: 20 },
            activities: { select: activitySelect, orderBy: { createdAt: "desc" }, take: RECENT_ACTIVITY_COUNT },
          },
        })) as
          | (ContactSummaryRow & {
              notes: string | null;
              createdAt: Date;
              emailOptOut: boolean;
              tags: { tag: { name: string } }[];
              company: { id: string; name: string; domain: string | null; industry: string | null; phone: string | null } | null;
              deals: DealRow[];
              tasks: { id: string; title: string; priority: string; dueDate: Date | null }[];
              activities: { id: string; type: string; content: string; createdAt: Date }[];
            })
          | null;
        if (!row) throw new ToolInputError(`No contact with id "${id}". Use search_contacts to find it.`);
        return {
          ...contactSummary(row),
          company: row.company,
          notes: row.notes,
          tags: row.tags.map((entry) => entry.tag.name),
          unsubscribedFromNewsletters: row.emailOptOut,
          createdAt: iso(row.createdAt),
          deals: row.deals.map(dealSummary),
          openTasks: row.tasks.map(taskSummary),
          recentActivity: row.activities.map(activitySummary),
        };
      },
    },
    {
      name: "create_contact",
      title: "Create contact",
      description:
        "Add a new contact to the Gotka CRM. Checks for an existing contact with the same email or phone first and refuses with their details if one exists, unless allowDuplicate is true; update that contact instead where it's the same person.",
      inputSchema: {
        type: "object",
        properties: {
          firstName: { type: "string", description: "First name (required)." },
          ...contactFieldSchema,
          allowDuplicate: { type: "boolean", description: "Create even if a contact with the same email or phone exists." },
        },
        required: ["firstName"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      async handler(args) {
        const firstName = toTitleCase(requireString(args, "firstName"));
        const { data, companyId } = contactWriteData(args);
        if (companyId.set && companyId.value) await requireCompany(companyId.value);
        if (args.allowDuplicate !== true) {
          const duplicates = await findContactDuplicates(
            (data.email as string | null | undefined) ?? null,
            (data.phone as string | null | undefined) ?? null,
          );
          if (duplicates.length > 0) {
            throw new ToolInputError(
              `A contact with this email or phone already exists, so nothing was created: ${JSON.stringify(duplicates)}. ` +
                "Use update_contact on it, or call create_contact again with allowDuplicate: true if this really is a different person.",
            );
          }
        }
        const row = (await db.contact.create({
          data: { firstName, ...data },
          select: contactSummarySelect,
        })) as ContactSummaryRow;
        onChange(["/system/contacts", "/system", ...(row.company ? [`/system/companies/${row.company.id}`] : [])]);
        return { created: contactSummary(row) };
      },
    },
    {
      name: "update_contact",
      title: "Update contact",
      description:
        "Change fields on an existing contact. Only the fields you pass change; pass null to clear a field. To log what happened (a call, a meeting, a remark), use add_note rather than overwriting notes.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "The contact's id, from search_contacts." },
          firstName: { type: "string", description: "First name. Can't be cleared." },
          ...contactFieldSchema,
        },
        required: ["id"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      async handler(args) {
        const id = requireString(args, "id");
        const previous = (await db.contact.findUnique({ where: { id }, select: { companyId: true } })) as { companyId: string | null } | null;
        if (!previous) throw new ToolInputError(`No contact with id "${id}". Use search_contacts to find it.`);
        const { data, companyId } = contactWriteData(args);
        if ("firstName" in args) data.firstName = toTitleCase(requireString(args, "firstName"));
        if (Object.keys(data).length === 0) throw new ToolInputError("Pass at least one field to change.");
        if (companyId.set && companyId.value) await requireCompany(companyId.value);
        const row = (await db.contact.update({ where: { id }, data: data, select: contactSummarySelect })) as ContactSummaryRow;
        onChange(
          [
            "/system/contacts",
            `/system/contacts/${id}`,
            previous.companyId ? `/system/companies/${previous.companyId}` : "",
            row.company ? `/system/companies/${row.company.id}` : "",
          ].filter(Boolean),
        );
        return { updated: contactSummary(row), changedFields: Object.keys(data) };
      },
    },
    {
      name: "search_companies",
      title: "Search companies",
      description:
        "Find companies (client businesses) in the Gotka CRM by name, domain, phone or address. Every word must match some field. Returns up to `limit` companies, most recently updated first.",
      inputSchema: {
        type: "object",
        properties: {
          query: { type: "string", description: "Words to search for. Leave out to list the most recently updated companies." },
          industry: { type: "string", enum: [...INDUSTRY_VALUES], description: "Only companies in this industry." },
          limit: { type: "integer", minimum: 1, maximum: MAX_LIMIT, description: `Default ${DEFAULT_LIMIT}.` },
        },
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async handler(args) {
        const limit = limitArg(args);
        const query = optionalString(args, "query");
        const industry = optionalEnum(args, "industry", INDUSTRY_VALUES);
        const and: Record<string, unknown>[] = [];
        if (query.set && query.value) {
          for (const word of searchWords(query.value)) {
            const or: Record<string, unknown>[] = [
              { name: { contains: word } },
              { domain: { contains: word } },
              { phone: { contains: word } },
              { address: { contains: word } },
            ];
            const digits = phoneDigits(word);
            if (digits) or.push({ phone: { contains: digits } });
            and.push({ OR: or });
          }
        }
        if (industry.set && industry.value) and.push({ industry: industry.value });
        const rows = (await db.company.findMany({
          where: and.length > 0 ? { AND: and } : {},
          select: companySummarySelect,
          orderBy: { updatedAt: "desc" },
          take: limit,
        })) as CompanySummaryRow[];
        return { count: rows.length, companies: rows.map(companySummary) };
      },
    },
    {
      name: "get_company",
      title: "Get company",
      description: "Read one company in full: details, notes, its contacts, deals, open tasks and the latest activity.",
      inputSchema: {
        type: "object",
        properties: { id: { type: "string", description: "The company's id, from search_companies." } },
        required: ["id"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async handler(args) {
        const id = requireString(args, "id");
        const row = (await db.company.findUnique({
          where: { id },
          select: {
            ...companySummarySelect,
            notes: true,
            registrationNo: true,
            taxRegistrationNo: true,
            createdAt: true,
            contacts: { select: contactSummarySelect, orderBy: { updatedAt: "desc" }, take: 50 },
            deals: { select: dealSelect, orderBy: { updatedAt: "desc" }, take: 20 },
            tasks: { where: { completed: false }, select: openTaskSelect, orderBy: { dueDate: "asc" }, take: 20 },
            activities: { select: activitySelect, orderBy: { createdAt: "desc" }, take: RECENT_ACTIVITY_COUNT },
          },
        })) as
          | (CompanySummaryRow & {
              notes: string | null;
              registrationNo: string | null;
              taxRegistrationNo: string | null;
              createdAt: Date;
              contacts: ContactSummaryRow[];
              deals: DealRow[];
              tasks: { id: string; title: string; priority: string; dueDate: Date | null }[];
              activities: { id: string; type: string; content: string; createdAt: Date }[];
            })
          | null;
        if (!row) throw new ToolInputError(`No company with id "${id}". Use search_companies to find it.`);
        return {
          ...companySummary(row),
          notes: row.notes,
          registrationNo: row.registrationNo,
          taxRegistrationNo: row.taxRegistrationNo,
          createdAt: iso(row.createdAt),
          contacts: row.contacts.map(contactSummary),
          deals: row.deals.map(dealSummary),
          openTasks: row.tasks.map(taskSummary),
          recentActivity: row.activities.map(activitySummary),
        };
      },
    },
    {
      name: "create_company",
      title: "Create company",
      description:
        "Add a new company to the Gotka CRM. Refuses if a company with the same name already exists, unless allowDuplicate is true; update that company instead where it's the same business.",
      inputSchema: {
        type: "object",
        properties: {
          name: { type: "string", description: "Company name (required)." },
          ...companyFieldSchema,
          allowDuplicate: { type: "boolean", description: "Create even if a company with the same name exists." },
        },
        required: ["name"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      async handler(args) {
        const name = requireString(args, "name");
        const data = companyWriteData(args);
        if (args.allowDuplicate !== true) {
          const existing = (await db.company.findMany({
            where: { name },
            select: companySummarySelect,
            take: 5,
          })) as CompanySummaryRow[];
          if (existing.length > 0) {
            throw new ToolInputError(
              `A company named "${name}" already exists, so nothing was created: ${JSON.stringify(existing.map(companySummary))}. ` +
                "Use update_company on it, or call create_company again with allowDuplicate: true if this really is a different business.",
            );
          }
        }
        const row = (await db.company.create({ data: { name, ...data }, select: companySummarySelect })) as CompanySummaryRow;
        onChange(["/system/companies", "/system"]);
        return { created: companySummary(row) };
      },
    },
    {
      name: "update_company",
      title: "Update company",
      description:
        "Change fields on an existing company. Only the fields you pass change; pass null to clear a field. To log what happened, use add_note rather than overwriting notes.",
      inputSchema: {
        type: "object",
        properties: {
          id: { type: "string", description: "The company's id, from search_companies." },
          name: { type: "string", description: "Company name. Can't be cleared." },
          ...companyFieldSchema,
        },
        required: ["id"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: true, openWorldHint: false },
      async handler(args) {
        const id = requireString(args, "id");
        await requireCompany(id);
        const data = companyWriteData(args);
        if ("name" in args) data.name = requireString(args, "name");
        if (Object.keys(data).length === 0) throw new ToolInputError("Pass at least one field to change.");
        const row = (await db.company.update({ where: { id }, data: data, select: companySummarySelect })) as CompanySummaryRow;
        onChange(["/system/companies", `/system/companies/${id}`]);
        return { updated: companySummary(row), changedFields: Object.keys(data) };
      },
    },
    {
      name: "list_team_members",
      title: "List team members",
      description: "List the CRM's staff logins (not partners), with their ids, so a task can be assigned to someone with create_task.",
      inputSchema: { type: "object", properties: {}, additionalProperties: false },
      annotations: { readOnlyHint: true, openWorldHint: false },
      async handler() {
        const rows = (await db.user.findMany({
          where: { role: { not: "PARTNER" } },
          select: { id: true, name: true, email: true, role: true },
          orderBy: { name: "asc" },
        })) as { id: string; name: string; email: string; role: string }[];
        return { count: rows.length, members: rows };
      },
    },
    {
      name: "create_task",
      title: "Create task",
      description:
        "Add a task (a call, follow-up, meeting and so on) to the CRM's Tasks list, optionally linked to a contact and/or company, with a due date and assignees. It shows on the Tasks page and on the linked record. Assignees get it on their linked Google Calendar if they connected one, as with the staff form, but no WhatsApp or email notification is sent.",
      inputSchema: {
        type: "object",
        properties: {
          title: { type: "string", description: "What to do, e.g. \"Call Elizabeth about a website\" (required)." },
          description: { type: "string", description: "More detail." },
          type: { type: "string", enum: [...TASK_TYPE_VALUES], description: "Default OTHER." },
          priority: { type: "string", enum: [...TASK_PRIORITY_VALUES], description: "Default MEDIUM." },
          dueDate: { type: "string", description: "YYYY-MM-DD, or an ISO date-time with offset (Malaysia is +08:00)." },
          contactId: { type: "string", description: "The contact it's about." },
          companyId: { type: "string", description: "The company it's about." },
          assigneeIds: { type: "array", items: { type: "string" }, description: "Ids from list_team_members of who's responsible." },
        },
        required: ["title"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      async handler(args) {
        const title = requireString(args, "title");
        const description = optionalString(args, "description", MAX_LONG_TEXT);
        const type = optionalEnum(args, "type", TASK_TYPE_VALUES);
        const priority = optionalEnum(args, "priority", TASK_PRIORITY_VALUES);
        const dueDate = dueDateArg(args);
        const contactId = optionalString(args, "contactId");
        const companyId = optionalString(args, "companyId");
        const assigneeIds = stringList(args, "assigneeIds");
        const contact = contactId.set && contactId.value ? contactId.value : null;
        const company = companyId.set && companyId.value ? companyId.value : null;
        if (contact) {
          const found = await db.contact.findUnique({ where: { id: contact }, select: { id: true } });
          if (!found) throw new ToolInputError(`No contact with id "${contact}".`);
        }
        if (company) await requireCompany(company);
        if (assigneeIds.length > 0) {
          const staff = (await db.user.findMany({
            where: { id: { in: assigneeIds }, role: { not: "PARTNER" } },
            select: { id: true },
          })) as { id: string }[];
          const missing = assigneeIds.filter((id) => !staff.some((user) => user.id === id));
          if (missing.length > 0) {
            throw new ToolInputError(`Not a team member: ${missing.join(", ")}. Use list_team_members for valid ids.`);
          }
        }
        const row = (await db.task.create({
          data: {
            title,
            description: description.set ? description.value : null,
            type: (type.set && type.value) || "OTHER",
            priority: (priority.set && priority.value) || "MEDIUM",
            dueDate,
            contactId: contact,
            companyId: company,
            assignees: { create: assigneeIds.map((userId) => ({ userId })) },
          },
          select: {
            id: true,
            title: true,
            type: true,
            priority: true,
            dueDate: true,
            contact: { select: { id: true, firstName: true, lastName: true } },
            company: { select: { id: true, name: true } },
            assignees: { select: { user: { select: { id: true, name: true } } } },
          },
        })) as {
          id: string;
          title: string;
          type: string;
          priority: string;
          dueDate: Date | null;
          contact: { id: string; firstName: string; lastName: string | null } | null;
          company: { id: string; name: string } | null;
          assignees: { user: { id: string; name: string } }[];
        };
        await onTaskCreated(row.id);
        onChange(
          [
            "/system/tasks",
            "/system",
            `/system/tasks/${row.id}`,
            contact ? `/system/contacts/${contact}` : "",
            company ? `/system/companies/${company}` : "",
          ].filter(Boolean),
        );
        return {
          created: {
            id: row.id,
            title: row.title,
            type: row.type,
            priority: row.priority,
            dueDate: iso(row.dueDate),
            contact: row.contact ? { id: row.contact.id, name: fullName(row.contact.firstName, row.contact.lastName) } : null,
            company: row.company,
            assignees: row.assignees.map((entry) => entry.user),
          },
        };
      },
    },
    {
      name: "add_note",
      title: "Add note",
      description:
        "Log a dated note, call or meeting on a contact or a company. It appears in that record's activity timeline in the CRM. Doesn't message anyone.",
      inputSchema: {
        type: "object",
        properties: {
          contactId: { type: "string", description: "The contact to log it on." },
          companyId: { type: "string", description: "The company to log it on. Pass this or contactId, or both." },
          content: { type: "string", description: "What to record." },
          type: { type: "string", enum: [...NOTE_TYPE_VALUES], description: "Default NOTE." },
        },
        required: ["content"],
        additionalProperties: false,
      },
      annotations: { readOnlyHint: false, destructiveHint: false, idempotentHint: false, openWorldHint: false },
      async handler(args) {
        const content = requireString(args, "content", MAX_LONG_TEXT);
        const type = optionalEnum(args, "type", NOTE_TYPE_VALUES);
        const contactId = optionalString(args, "contactId");
        const companyId = optionalString(args, "companyId");
        const contact = contactId.set && contactId.value ? contactId.value : null;
        const company = companyId.set && companyId.value ? companyId.value : null;
        if (!contact && !company) throw new ToolInputError("Pass contactId or companyId.");
        if (contact) {
          const found = await db.contact.findUnique({ where: { id: contact }, select: { id: true } });
          if (!found) throw new ToolInputError(`No contact with id "${contact}".`);
        }
        if (company) await requireCompany(company);
        const row = (await db.activity.create({
          data: { type: (type.set && type.value) || "NOTE", content, contactId: contact, companyId: company },
          select: activitySelect,
        })) as { id: string; type: string; content: string; createdAt: Date };
        onChange([contact ? `/system/contacts/${contact}` : "", company ? `/system/companies/${company}` : ""].filter(Boolean));
        return { logged: { ...activitySummary(row), contactId: contact, companyId: company } };
      },
    },
  ];
}
