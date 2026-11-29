"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { requireAdminAction, requireTechnicalAction } from "@/lib/auth/dal";
import { MONEY_RE, normalizeMoney } from "@/lib/documents/money";
import type { FreelancerStageKind } from "@/generated/prisma/client";

function revalidatePayablePaths(projectId: string) {
  revalidatePath(`/system/projects/${projectId}`);
  revalidatePath("/system/payables");
  revalidatePath("/system/profit");
}

const freelancerStagePayableSchema = z.object({
  freelancerId: z.string().trim().min(1, "Pick a freelancer"),
  stage: z.enum(["DEPOSIT", "MIDPOINT", "BALANCE"]),
  amount: z.string().trim().regex(MONEY_RE, "Enter an amount with at most 2 decimals"),
  dueDate: z.string().trim().optional(),
  note: z.string().trim().max(2000).optional(),
});

export type PayableFormState = { error: string } | undefined;

const STAGE_LABEL: Record<FreelancerStageKind, string> = {
  DEPOSIT: "Deposit",
  MIDPOINT: "Midpoint",
  BALANCE: "Balance",
};

// A delivery-side action (same auth level as updating a project's own
// status/budget) rather than admin-only — the people running a project day
// to day are the ones who know when a freelancer's stage is actually done.
export async function addFreelancerStagePayable(
  projectId: string,
  _prevState: PayableFormState,
  formData: FormData,
): Promise<PayableFormState> {
  await requireTechnicalAction();
  const parsed = freelancerStagePayableSchema.safeParse({
    freelancerId: formData.get("freelancerId"),
    stage: formData.get("stage"),
    amount: formData.get("amount"),
    dueDate: formData.get("dueDate"),
    note: formData.get("note"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid payable" };
  const data = parsed.data;

  await db.payable.create({
    data: {
      projectId,
      layer: "FREELANCER",
      label: `${STAGE_LABEL[data.stage]} — freelancer stage`,
      amount: normalizeMoney(data.amount),
      freelancerId: data.freelancerId,
      freelancerStage: data.stage,
      dueDate: data.dueDate ? new Date(data.dueDate) : null,
      note: data.note || null,
    },
  });

  revalidatePayablePaths(projectId);
  return undefined;
}

// Mirrors markReferralWithdrawalPaid's shape — a plain form action (no
// useActionState) since there's nothing here worth round-tripping a
// validation error for; an unparseable paidAmount just falls back to the
// payable's own amount, same as leaving the field blank.
export async function markPayablePaid(id: string, formData: FormData): Promise<void> {
  await requireAdminAction();
  const payable = await db.payable.findUniqueOrThrow({ where: { id }, select: { projectId: true, amount: true } });
  const paidAmountInput = String(formData.get("paidAmount") ?? "").trim();
  const payoutReference = String(formData.get("payoutReference") ?? "").trim();
  const note = String(formData.get("note") ?? "").trim();

  await db.payable.update({
    where: { id },
    data: {
      status: "PAID",
      paidAt: new Date(),
      paidAmount: normalizeMoney(MONEY_RE.test(paidAmountInput) ? paidAmountInput : Number(payable.amount)),
      payoutReference: payoutReference || null,
      note: note || undefined,
    },
  });

  revalidatePayablePaths(payable.projectId);
}

export async function voidPayable(id: string) {
  await requireAdminAction();
  const payable = await db.payable.findUniqueOrThrow({ where: { id }, select: { projectId: true } });
  await db.payable.update({ where: { id }, data: { status: "VOID" } });
  revalidatePayablePaths(payable.projectId);
}

// WARRANTY/OVERHEAD only in practice — these start HELD (not owed to
// anyone) and an admin releases the buffer once it's actually due, e.g. the
// warranty period elapsed with no rework needed. Due today, not a chosen
// future date — nothing in the UI needs to backdate or schedule this.
export async function releasePayableHeld(id: string) {
  await requireAdminAction();
  const payable = await db.payable.findUniqueOrThrow({ where: { id }, select: { projectId: true } });
  await db.payable.update({ where: { id }, data: { status: "DUE", dueDate: new Date() } });
  revalidatePayablePaths(payable.projectId);
}

export async function markPayableHeld(id: string) {
  await requireAdminAction();
  const payable = await db.payable.findUniqueOrThrow({ where: { id }, select: { projectId: true } });
  await db.payable.update({ where: { id }, data: { status: "HELD" } });
  revalidatePayablePaths(payable.projectId);
}
