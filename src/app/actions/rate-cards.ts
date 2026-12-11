"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdminAction } from "@/lib/auth/dal";
import { PERCENT_RE } from "@/lib/documents/money";
import { withFlash } from "@/lib/utils";

const HUB_PATH = "/system/settings/profit-sharing/rate-cards";

const rateCardSchema = z.object({
  name: z.string().trim().min(1, "Name is required").max(191),
  isDefault: z.boolean().default(false),
  freelancerPercent: z.string().trim().regex(PERCENT_RE, "Enter a percent with at most 2 decimals"),
  ctoFeePercent: z.string().trim().regex(PERCENT_RE, "Enter a percent with at most 2 decimals"),
  warrantyPercent: z.string().trim().regex(PERCENT_RE, "Enter a percent with at most 2 decimals"),
  overheadPercent: z.string().trim().regex(PERCENT_RE, "Enter a percent with at most 2 decimals"),
  ctoFeeDueDays: z.coerce.number().int().min(0).default(30),
});

export type RateCardFormState = { error: string } | undefined;

function parseRateCardForm(formData: FormData) {
  const parsed = rateCardSchema.safeParse({
    name: formData.get("name"),
    isDefault: formData.get("isDefault") === "on",
    freelancerPercent: formData.get("freelancerPercent"),
    ctoFeePercent: formData.get("ctoFeePercent"),
    warrantyPercent: formData.get("warrantyPercent"),
    overheadPercent: formData.get("overheadPercent"),
    ctoFeeDueDays: formData.get("ctoFeeDueDays") || 30,
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Invalid rate card");
  return parsed.data;
}

// Unsetting every other default is app-level, not a DB constraint — MySQL
// has no partial unique index to express "unique where archivedAt IS NULL".
async function clearOtherDefaults(excludeId?: string) {
  await db.rateCard.updateMany({
    where: { isDefault: true, ...(excludeId ? { id: { not: excludeId } } : {}) },
    data: { isDefault: false },
  });
}

export async function createRateCard(_prevState: RateCardFormState, formData: FormData): Promise<RateCardFormState> {
  await requireAdminAction();
  let data;
  try {
    data = parseRateCardForm(formData);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid rate card" };
  }

  if (data.isDefault) await clearOtherDefaults();
  await db.rateCard.create({ data });

  revalidatePath(HUB_PATH);
  redirect(withFlash(HUB_PATH, "Rate card created."));
}

// Never mutates the row a Won deal's ProjectAllocation already snapshotted
// — archives the old one and creates a fresh row with the edited values, so
// an already-Won deal's split can't drift later. Deals still pointing at
// the old (now archived) row keep working: Deal.rateCardId isn't moved, it
// just stops showing up in new pickers.
export async function updateRateCard(id: string, _prevState: RateCardFormState, formData: FormData): Promise<RateCardFormState> {
  await requireAdminAction();
  let data;
  try {
    data = parseRateCardForm(formData);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid rate card" };
  }

  await db.$transaction(async (tx) => {
    await tx.rateCard.update({ where: { id }, data: { archivedAt: new Date() } });
    if (data.isDefault) {
      await tx.rateCard.updateMany({ where: { isDefault: true, id: { not: id } }, data: { isDefault: false } });
    }
    await tx.rateCard.create({ data });
  });

  revalidatePath(HUB_PATH);
  redirect(withFlash(HUB_PATH, "Rate card saved as a new version — deals already using the old one keep their original numbers."));
}

export async function archiveRateCard(id: string) {
  await requireAdminAction();
  await db.rateCard.update({ where: { id }, data: { archivedAt: new Date(), isDefault: false } });
  revalidatePath(HUB_PATH);
  redirect(withFlash(HUB_PATH, "Rate card archived."));
}
