"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdminAction } from "@/lib/auth/dal";
import { isValidPhoneFormat, normalizePhone, PHONE_FORMAT_HINT } from "@/lib/phone";
import { withFlash } from "@/lib/utils";

const HUB_PATH = "/system/settings/profit-sharing/freelancers";

// Admin-only throughout (requireAdminAction below) — bank details here are
// sensitive, the same reasoning Settings → Team's own edit form uses for a
// staff member's phone number.
const freelancerSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(191),
  email: z.string().trim().email("Enter a valid email address").optional().or(z.literal("")),
  phone: z
    .string()
    .trim()
    .optional()
    .refine((value) => !value || isValidPhoneFormat(value), { message: PHONE_FORMAT_HINT }),
  skillTags: z.string().trim().max(500).optional(),
  payoutMethod: z.string().trim().max(191).optional(),
  bankName: z.string().trim().max(191).optional(),
  bankAccountNo: z.string().trim().max(191).optional(),
  bankAccountName: z.string().trim().max(191).optional(),
  notes: z.string().trim().max(10000).optional(),
});

export type FreelancerFormState = { error: string } | undefined;

function parseFreelancerForm(formData: FormData) {
  const parsed = freelancerSchema.safeParse({
    name: formData.get("name"),
    email: formData.get("email"),
    phone: formData.get("phone"),
    skillTags: formData.get("skillTags"),
    payoutMethod: formData.get("payoutMethod"),
    bankName: formData.get("bankName"),
    bankAccountNo: formData.get("bankAccountNo"),
    bankAccountName: formData.get("bankAccountName"),
    notes: formData.get("notes"),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Invalid freelancer details");
  const data = parsed.data;
  return {
    name: data.name,
    email: data.email || null,
    phone: data.phone ? normalizePhone(data.phone) : null,
    skillTags: data.skillTags || null,
    payoutMethod: data.payoutMethod || null,
    bankName: data.bankName || null,
    bankAccountNo: data.bankAccountNo || null,
    bankAccountName: data.bankAccountName || null,
    notes: data.notes || null,
  };
}

export async function createFreelancer(_prevState: FreelancerFormState, formData: FormData): Promise<FreelancerFormState> {
  await requireAdminAction();
  let data;
  try {
    data = parseFreelancerForm(formData);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid freelancer details" };
  }

  await db.freelancer.create({ data });
  revalidatePath(HUB_PATH);
  redirect(withFlash(HUB_PATH, "Freelancer added."));
}

export async function updateFreelancer(id: string, _prevState: FreelancerFormState, formData: FormData): Promise<FreelancerFormState> {
  await requireAdminAction();
  let data;
  try {
    data = parseFreelancerForm(formData);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid freelancer details" };
  }

  await db.freelancer.update({ where: { id }, data });
  revalidatePath(HUB_PATH);
  revalidatePath(`${HUB_PATH}/${id}`);
  redirect(withFlash(HUB_PATH, "Freelancer updated."));
}

// Soft-disable, not a delete — Payable rows FK to this record, and keeping
// payment history intact matters more than tidying the list.
export async function archiveFreelancer(id: string) {
  await requireAdminAction();
  await db.freelancer.update({ where: { id }, data: { archivedAt: new Date() } });
  revalidatePath(HUB_PATH);
  redirect(withFlash(HUB_PATH, "Freelancer archived."));
}
