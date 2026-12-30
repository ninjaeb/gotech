"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdminAction } from "@/lib/auth/dal";
import { MONEY_RE, normalizeMoney, toCents, fromCents } from "@/lib/documents/money";
import { toDateOnly } from "@/lib/documents/dates";
import { ensureSequenceRow, withIssueRetry } from "@/lib/documents/numbering";
import {
  ALLOWED_UPLOAD_TYPES,
  MAX_LINE_ITEMS,
  MAX_UPLOAD_BYTES,
  MAX_UPLOADS_PER_VOUCHER,
  detectUploadType,
  formatVoucherNumber,
  sequenceKeyForYear,
} from "@/lib/payment-vouchers/format";
import { withFlash } from "@/lib/utils";

const HUB = "/system/payment-vouchers";

// Admin-only throughout: a voucher holds the payee's IC and bank details.
const optionalText = (max: number) => z.string().trim().max(max).optional().transform((v) => v || null);

const voucherSchema = z.object({
  voucherDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Pick the voucher date"),
  payeeName: z.string().trim().min(1, "Payee name is required").max(191),
  payeeIcNo: optionalText(40),
  payeeRole: optionalText(100),
  payeeBankName: optionalText(100),
  payeeBankAccountNo: optionalText(40),
  payeeBankAccountName: optionalText(191),
  paymentMethod: z.string().trim().min(1).max(100).default("Bank transfer"),
  transferDate: z
    .string()
    .trim()
    .optional()
    .refine((v) => !v || /^\d{4}-\d{2}-\d{2}$/.test(v), "Transfer date is not a valid date")
    .transform((v) => v || null),
  bankReference: optionalText(191),
  notes: optionalText(5000),
  contactId: optionalText(191),
  freelancerId: optionalText(191),
});

const itemSchema = z.object({
  description: z.string().trim().min(1, "Each line needs a description").max(2000),
  projectOrClient: optionalText(191),
  amount: z.string().trim().regex(MONEY_RE, "Amounts must be numbers like 1500 or 1500.50"),
});

export type PaymentVoucherFormState = { error: string } | undefined;

function str(formData: FormData, key: string) {
  const value = formData.get(key);
  return typeof value === "string" ? value : undefined;
}

function parseVoucherForm(formData: FormData) {
  const parsed = voucherSchema.safeParse({
    voucherDate: str(formData, "voucherDate"),
    payeeName: str(formData, "payeeName"),
    payeeIcNo: str(formData, "payeeIcNo"),
    payeeRole: str(formData, "payeeRole"),
    payeeBankName: str(formData, "payeeBankName"),
    payeeBankAccountNo: str(formData, "payeeBankAccountNo"),
    payeeBankAccountName: str(formData, "payeeBankAccountName"),
    paymentMethod: str(formData, "paymentMethod") || undefined,
    transferDate: str(formData, "transferDate"),
    bankReference: str(formData, "bankReference"),
    notes: str(formData, "notes"),
    contactId: str(formData, "contactId"),
    freelancerId: str(formData, "freelancerId"),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Check the voucher details");

  const descriptions = formData.getAll("itemDescription").map(String);
  const projects = formData.getAll("itemProject").map(String);
  const amounts = formData.getAll("itemAmount").map(String);
  const rows = descriptions
    .map((description, i) => ({ description, projectOrClient: projects[i] ?? "", amount: (amounts[i] ?? "").replace(/,/g, "") }))
    // A completely blank row (an unused spare line in the form) is skipped.
    .filter((row) => row.description.trim() || row.projectOrClient.trim() || row.amount.trim());
  if (rows.length === 0) throw new Error("Add at least one line with a description and an amount");
  if (rows.length > MAX_LINE_ITEMS) throw new Error(`A voucher can have at most ${MAX_LINE_ITEMS} lines`);

  const items = rows.map((row, position) => {
    const item = itemSchema.safeParse(row);
    if (!item.success) throw new Error(item.error.issues[0]?.message ?? "Check the line items");
    return { position, description: item.data.description, projectOrClient: item.data.projectOrClient, amount: normalizeMoney(item.data.amount) };
  });
  const totalCents = items.reduce((sum, item) => sum + toCents(item.amount), 0);
  if (totalCents <= 0) throw new Error("The total must be more than zero");

  const voucherDate = toDateOnly(parsed.data.voucherDate);
  if (!voucherDate) throw new Error("Pick the voucher date");
  const transferDate = parsed.data.transferDate ? toDateOnly(parsed.data.transferDate) : null;

  return {
    data: { ...parsed.data, voucherDate, transferDate, total: normalizeMoney(fromCents(totalCents)) },
    items,
  };
}

// Links are optional, but a link that names a record that doesn't exist is
// dropped rather than failing the save on a foreign key.
async function checkedLinks(contactId: string | null, freelancerId: string | null) {
  const [contact, freelancer] = await Promise.all([
    contactId ? db.contact.findUnique({ where: { id: contactId }, select: { id: true } }) : null,
    freelancerId ? db.freelancer.findUnique({ where: { id: freelancerId }, select: { id: true } }) : null,
  ]);
  return { contactId: contact?.id ?? null, freelancerId: freelancer?.id ?? null };
}

type ParsedUpload = { fileName: string; mimeType: string; size: number; data: string };

async function parseUploads(formData: FormData, alreadyAttached: number): Promise<ParsedUpload[]> {
  const files = formData.getAll("attachments").filter((f): f is File => f instanceof File && f.size > 0);
  if (alreadyAttached + files.length > MAX_UPLOADS_PER_VOUCHER) {
    throw new Error(`A voucher can hold at most ${MAX_UPLOADS_PER_VOUCHER} files`);
  }
  const uploads: ParsedUpload[] = [];
  for (const file of files) {
    if (file.size > MAX_UPLOAD_BYTES) throw new Error(`${file.name} is larger than 5 MB`);
    const bytes = new Uint8Array(await file.arrayBuffer());
    const mimeType = detectUploadType(bytes);
    if (!mimeType || !(ALLOWED_UPLOAD_TYPES as readonly string[]).includes(mimeType)) {
      throw new Error(`${file.name} isn't a PDF, PNG, JPG or WEBP file`);
    }
    // Keep only a plain, safe file name for display and download.
    const fileName = (file.name || "file").replace(/[^\w.\- ]+/g, "_").slice(0, 150) || "file";
    uploads.push({ fileName, mimeType, size: file.size, data: Buffer.from(bytes).toString("base64") });
  }
  return uploads;
}

export async function createPaymentVoucher(_prev: PaymentVoucherFormState, formData: FormData): Promise<PaymentVoucherFormState> {
  const user = await requireAdminAction();
  let parsed;
  let uploads: ParsedUpload[];
  try {
    parsed = parseVoucherForm(formData);
    uploads = await parseUploads(formData, 0);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Check the voucher details" };
  }
  const { data, items } = parsed;
  const links = await checkedLinks(data.contactId, data.freelancerId);
  const year = data.voucherDate.getUTCFullYear();
  const key = sequenceKeyForYear(year) as `PV-${number}`;
  await ensureSequenceRow(key);

  const voucher = await withIssueRetry(() =>
    db.$transaction(async (tx) => {
      // Same allocator as quotes and invoices: the UPDATE row-locks this
      // year's counter until commit, so numbers are gap-free and unique.
      const row = await tx.documentSequence.update({ where: { key }, data: { nextNumber: { increment: 1 } }, select: { nextNumber: true } });
      const number = formatVoucherNumber(year, row.nextNumber - 1);
      return tx.paymentVoucher.create({
        data: {
          ...data,
          ...links,
          number,
          createdById: user.id,
          items: { create: items },
          attachments: { create: uploads },
        },
        select: { id: true, number: true },
      });
    }),
  );

  revalidatePath(HUB);
  redirect(withFlash(`${HUB}/${voucher.id}`, `Voucher ${voucher.number} saved.`));
}

export async function updatePaymentVoucher(id: string, _prev: PaymentVoucherFormState, formData: FormData): Promise<PaymentVoucherFormState> {
  await requireAdminAction();
  const existing = await db.paymentVoucher.findUnique({ where: { id }, select: { status: true, voucherDate: true, _count: { select: { attachments: true } } } });
  if (!existing) return { error: "That voucher no longer exists." };
  if (existing.status === "VOID") return { error: "A void voucher can't be edited." };

  let parsed;
  let uploads: ParsedUpload[];
  try {
    parsed = parseVoucherForm(formData);
    uploads = await parseUploads(formData, existing._count.attachments);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Check the voucher details" };
  }
  const { data, items } = parsed;
  // The number carries the year it was issued in, so the date can't move to
  // another year once numbered.
  if (data.voucherDate.getUTCFullYear() !== existing.voucherDate.getUTCFullYear()) {
    return { error: `This voucher was numbered for ${existing.voucherDate.getUTCFullYear()}, so its date has to stay in that year.` };
  }
  const links = await checkedLinks(data.contactId, data.freelancerId);

  await db.$transaction([
    db.paymentVoucherItem.deleteMany({ where: { voucherId: id } }),
    db.paymentVoucher.update({
      where: { id },
      data: { ...data, ...links, items: { create: items }, attachments: { create: uploads } },
    }),
  ]);

  revalidatePath(HUB);
  revalidatePath(`${HUB}/${id}`);
  redirect(withFlash(`${HUB}/${id}`, "Voucher updated."));
}

// Void, never delete: the number stays used and on record, with the reason.
export async function voidPaymentVoucher(id: string, formData: FormData) {
  await requireAdminAction();
  const reason = String(formData.get("reason") ?? "").trim().slice(0, 1000);
  if (!reason) throw new Error("Say why the voucher is void.");
  await db.paymentVoucher.updateMany({ where: { id, status: "ISSUED" }, data: { status: "VOID", voidReason: reason, voidedAt: new Date() } });
  revalidatePath(HUB);
  revalidatePath(`${HUB}/${id}`);
  redirect(withFlash(`${HUB}/${id}`, "Voucher marked void."));
}

export async function uploadPaymentVoucherFiles(id: string, formData: FormData) {
  await requireAdminAction();
  const voucher = await db.paymentVoucher.findUnique({ where: { id }, select: { _count: { select: { attachments: true } } } });
  if (!voucher) throw new Error("That voucher no longer exists.");
  let uploads: ParsedUpload[];
  try {
    uploads = await parseUploads(formData, voucher._count.attachments);
  } catch (error) {
    redirect(withFlash(`${HUB}/${id}`, error instanceof Error ? error.message : "Upload failed."));
  }
  if (uploads.length) await db.paymentVoucherAttachment.createMany({ data: uploads.map((u) => ({ ...u, voucherId: id })) });
  revalidatePath(`${HUB}/${id}`);
  redirect(withFlash(`${HUB}/${id}`, uploads.length ? "File added." : "Choose a file first."));
}

export async function removePaymentVoucherFile(attachmentId: string) {
  await requireAdminAction();
  const attachment = await db.paymentVoucherAttachment.findUnique({ where: { id: attachmentId }, select: { voucherId: true } });
  if (!attachment) return;
  await db.paymentVoucherAttachment.delete({ where: { id: attachmentId } });
  revalidatePath(`${HUB}/${attachment.voucherId}`);
  redirect(withFlash(`${HUB}/${attachment.voucherId}`, "File removed."));
}
