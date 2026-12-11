"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdminAction } from "@/lib/auth/dal";
import { MONEY_RE, PERCENT_RE, normalizeMoney } from "@/lib/documents/money";
import type { SalesCommissionModel } from "@/generated/prisma/client";

const HUB_PATH = "/system/settings/profit-sharing/commission-plans";

const bandSchema = z.object({
  minAmount: z.string().trim().regex(MONEY_RE, "Enter an amount with at most 2 decimals"),
  // Empty/omitted means open-ended — only valid on the last band.
  maxAmount: z.string().trim().regex(MONEY_RE, "Enter an amount with at most 2 decimals").optional(),
  rate: z.string().trim().regex(PERCENT_RE, "Enter a percent with at most 2 decimals"),
});

const commissionPlanSchema = z.object({
  model: z.enum(["OWNER_FLAT", "COMMISSION_ONLY", "SALARIED"]),
  bands: z.array(bandSchema).min(1, "Add at least one band"),
});

export type CommissionPlanFormState = { error: string } | undefined;

function parseBandsJson(formData: FormData): unknown {
  try {
    return JSON.parse(String(formData.get("bandsJson") || "[]"));
  } catch {
    throw new Error("Commission bands could not be read — try again.");
  }
}

// Bands must cover [0, ∞) with no gap or overlap: sorted by minAmount
// ascending, each one's minAmount equal to the previous one's maxAmount,
// the first starting at 0, and only the last left open-ended — see
// computeSteppedCommissionCents in src/lib/profit-sharing/commission.ts,
// which trusts this shape rather than re-validating it.
function parseCommissionPlanForm(formData: FormData) {
  const parsed = commissionPlanSchema.safeParse({
    model: formData.get("model"),
    bands: parseBandsJson(formData),
  });
  if (!parsed.success) throw new Error(parsed.error.issues[0]?.message ?? "Invalid commission plan");

  const sorted = [...parsed.data.bands].sort((a, b) => Number(a.minAmount) - Number(b.minAmount));
  if (Number(sorted[0].minAmount) !== 0) throw new Error("The first band must start at 0.");
  for (let i = 0; i < sorted.length; i++) {
    const isLast = i === sorted.length - 1;
    if (!isLast && !sorted[i].maxAmount) throw new Error("Only the last band may be left open-ended.");
    if (!isLast && Number(sorted[i].maxAmount) !== Number(sorted[i + 1].minAmount)) {
      throw new Error("Bands must be contiguous — each one's upper amount must match the next one's lower amount.");
    }
  }

  return {
    model: parsed.data.model as SalesCommissionModel,
    bands: sorted.map((band, index) => ({
      sortOrder: index,
      minAmount: normalizeMoney(band.minAmount),
      maxAmount: band.maxAmount ? normalizeMoney(band.maxAmount) : null,
      rate: normalizeMoney(band.rate),
    })),
  };
}

// Doubles as "edit the active plan for this model" — there's only ever one
// active plan per model, so archiving it and creating a new one (same
// versioning as updateRateCard in src/app/actions/rate-cards.ts) is the
// whole of what an edit needs. A Won deal's ProjectAllocation already
// snapshotted whichever plan was active at calc time, so this never changes
// that deal's numbers.
export async function createCommissionPlan(_prevState: CommissionPlanFormState, formData: FormData): Promise<CommissionPlanFormState> {
  await requireAdminAction();
  let data;
  try {
    data = parseCommissionPlanForm(formData);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid commission plan" };
  }

  await db.$transaction(async (tx) => {
    await tx.commissionPlan.updateMany({ where: { model: data.model, archivedAt: null }, data: { archivedAt: new Date() } });
    await tx.commissionPlan.create({ data: { model: data.model, bands: { create: data.bands } } });
  });

  revalidatePath(HUB_PATH);
  return undefined;
}

export async function archiveCommissionPlan(id: string) {
  await requireAdminAction();
  await db.commissionPlan.update({ where: { id }, data: { archivedAt: new Date() } });
  revalidatePath(HUB_PATH);
}
