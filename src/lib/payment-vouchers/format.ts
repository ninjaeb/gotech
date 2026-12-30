// Pure helpers for payment vouchers — no Prisma, no server-only — so the
// server actions, the CSV export, the form's live total and the tests all
// share one implementation (see scripts/test-payment-vouchers.ts).
import { toCents } from "@/lib/documents/money";

export const VOUCHER_PREFIX = "PV";
export const MAX_UPLOAD_BYTES = 5 * 1024 * 1024; // per file
export const MAX_UPLOADS_PER_VOUCHER = 5;
export const MAX_LINE_ITEMS = 30;

export const ALLOWED_UPLOAD_TYPES = ["application/pdf", "image/png", "image/jpeg", "image/webp"] as const;
export type AllowedUploadType = (typeof ALLOWED_UPLOAD_TYPES)[number];

export function sequenceKeyForYear(year: number): string {
  return `${VOUCHER_PREFIX}-${year}`;
}

export function formatVoucherNumber(year: number, sequence: number): string {
  return `${VOUCHER_PREFIX}-${year}-${String(sequence).padStart(3, "0")}`;
}

export function sumItemCents(amounts: string[]): number {
  return amounts.reduce((sum, amount) => sum + toCents(amount), 0);
}

const ONES = ["Zero", "One", "Two", "Three", "Four", "Five", "Six", "Seven", "Eight", "Nine", "Ten", "Eleven", "Twelve", "Thirteen", "Fourteen", "Fifteen", "Sixteen", "Seventeen", "Eighteen", "Nineteen"];
const TENS = ["", "", "Twenty", "Thirty", "Forty", "Fifty", "Sixty", "Seventy", "Eighty", "Ninety"];
const SCALES: [number, string][] = [
  [1_000_000_000, "Billion"],
  [1_000_000, "Million"],
  [1_000, "Thousand"],
];

function underThousand(n: number): string {
  const parts: string[] = [];
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  if (hundreds) parts.push(`${ONES[hundreds]} Hundred`);
  if (rest) {
    if (rest < 20) parts.push(ONES[rest]);
    else parts.push(TENS[Math.floor(rest / 10)] + (rest % 10 ? `-${ONES[rest % 10]}` : ""));
  }
  return parts.join(" ");
}

function integerInWords(n: number): string {
  if (n === 0) return "Zero";
  const parts: string[] = [];
  let rest = n;
  for (const [size, name] of SCALES) {
    const chunk = Math.floor(rest / size);
    if (chunk) parts.push(`${underThousand(chunk)} ${name}`);
    rest %= size;
  }
  if (rest) parts.push(underThousand(rest));
  return parts.join(" ");
}

// "Ringgit Malaysia One Thousand Two Hundred Fifty and Cents Thirty Only" —
// the wording Malaysian cheques and vouchers use.
export function amountInWords(cents: number): string {
  if (!Number.isSafeInteger(cents) || cents < 0) throw new Error("Amount must be a non-negative whole number of cents");
  const ringgit = Math.floor(cents / 100);
  const sen = cents % 100;
  const words = `Ringgit Malaysia ${integerInWords(ringgit)}`;
  return sen ? `${words} and Cents ${integerInWords(sen)} Only` : `${words} Only`;
}

// One CSV cell. Quotes when needed, and prefixes a leading = + - @ (or tab /
// CR) with an apostrophe so a spreadsheet never runs a cell as a formula.
export function csvField(value: string | number | null | undefined): string {
  if (value === null || value === undefined) return "";
  let text = String(value);
  if (typeof value === "string" && /^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[",\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// The file's real type from its first bytes — the browser-sent MIME type and
// file name are only what the uploader claims.
export function detectUploadType(bytes: Uint8Array): AllowedUploadType | null {
  const b = Buffer.from(bytes.subarray(0, 16));
  if (b.length >= 5 && b.subarray(0, 5).toString("latin1") === "%PDF-") return "application/pdf";
  if (b.length >= 8 && b.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return "image/png";
  if (b.length >= 3 && b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return "image/jpeg";
  if (b.length >= 12 && b.subarray(0, 4).toString("latin1") === "RIFF" && b.subarray(8, 12).toString("latin1") === "WEBP") return "image/webp";
  return null;
}
