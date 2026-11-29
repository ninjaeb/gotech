"use server";

import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import { z } from "zod";
import { db } from "@/lib/db";
import { ActivityType, type LeadSource } from "@/generated/prisma/client";
import { stageGateError } from "@/lib/deal-hygiene";
import { ensureProjectForWonDeal } from "@/app/actions/projects";
import { applyPipelineTaskTemplate } from "@/app/actions/pipelines";
import { ensureTestimonialRequestForWonDeal } from "@/app/actions/testimonials";
import { requireSalesAction } from "@/lib/auth/dal";
import { syncReferralCommissionForDeal } from "@/lib/referrals";
import { syncProjectAllocationForDeal } from "@/lib/profit-sharing/sync";
import { withFlash } from "@/lib/utils";

// Only a quote the client actually received counts toward the Won gate —
// drafts, withdrawn quotes and revisions that were replaced don't.
const ISSUED_QUOTE_WHERE = { number: { not: null }, withdrawnAt: null, supersededById: null } as const;

const dealSchema = z.object({
  title: z.string().trim().min(1, "Deal title is required"),
  value: z.coerce.number().min(0, "Value must be zero or more").default(0),
  pipelineId: z.string().trim().min(1, "Pick a pipeline"),
  pipelineStageId: z.string().trim().min(1, "Pick a stage"),
  expectedCloseDate: z.string().trim().optional(),
  companyId: z.string().trim().optional(),
  contactId: z.string().trim().optional(),
  ownerId: z.string().trim().optional(),
  rateCardId: z.string().trim().optional(),
  notes: z.string().trim().optional(),
  source: z.string().trim().optional(),
});

function parseDealForm(formData: FormData) {
  const parsed = dealSchema.safeParse({
    title: formData.get("title"),
    value: formData.get("value") || 0,
    pipelineId: formData.get("pipelineId"),
    pipelineStageId: formData.get("pipelineStageId"),
    expectedCloseDate: formData.get("expectedCloseDate"),
    companyId: formData.get("companyId"),
    contactId: formData.get("contactId"),
    ownerId: formData.get("ownerId"),
    rateCardId: formData.get("rateCardId"),
    notes: formData.get("notes"),
    source: formData.get("source"),
  });
  if (!parsed.success) {
    throw new Error(parsed.error.issues[0]?.message ?? "Invalid deal data");
  }
  const data = parsed.data;
  return {
    title: data.title,
    value: data.value,
    pipelineId: data.pipelineId,
    pipelineStageId: data.pipelineStageId,
    expectedCloseDate: data.expectedCloseDate
      ? new Date(data.expectedCloseDate)
      : null,
    companyId: data.companyId || null,
    contactId: data.contactId || null,
    ownerId: data.ownerId || null,
    rateCardId: data.rateCardId || null,
    notes: data.notes || null,
    source: (data.source || null) as LeadSource | null,
  };
}

// The stage a deal form submits has to actually belong to the pipeline it
// also submits — a mismatched pair would otherwise silently leave the deal
// pointing at another pipeline's stage.
async function resolveTargetStage(pipelineId: string, pipelineStageId: string) {
  const stage = await db.pipelineStage.findUnique({ where: { id: pipelineStageId } });
  if (!stage || stage.pipelineId !== pipelineId) {
    throw new Error("That stage doesn't belong to the selected pipeline — try again.");
  }
  return stage;
}

// A won deal is the strongest possible signal that its contact is now a
// paying customer. Never regresses a contact already past that point
// (CUSTOMER or EVANGELIST) — a repeat sale from an existing customer
// shouldn't downgrade someone who's already an advocate.
async function markContactAsCustomer(contactId: string | null) {
  if (!contactId) return;
  const contact = await db.contact.findUnique({ where: { id: contactId }, select: { lifecycleStage: true } });
  if (!contact || contact.lifecycleStage === "CUSTOMER" || contact.lifecycleStage === "EVANGELIST") return;
  await db.contact.update({ where: { id: contactId }, data: { lifecycleStage: "CUSTOMER" } });
}

function revalidateDealPaths(dealId: string, companyId?: string | null, contactId?: string | null) {
  revalidatePath("/system/deals");
  revalidatePath(`/system/deals/${dealId}`);
  revalidatePath("/system");
  if (companyId) revalidatePath(`/system/companies/${companyId}`);
  if (contactId) revalidatePath(`/system/contacts/${contactId}`);
}

export type DealFormState = { error: string } | undefined;

export async function createDeal(_prevState: DealFormState, formData: FormData): Promise<DealFormState> {
  const currentUser = await requireSalesAction();
  let data;
  try {
    data = parseDealForm(formData);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid deal data" };
  }

  let targetStage;
  try {
    targetStage = await resolveTargetStage(data.pipelineId, data.pipelineStageId);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid stage" };
  }

  // A brand-new deal can't have a quote yet — attempting to create one
  // straight into a Won stage always fails the gate below, which is
  // correct: that workflow has to go through an earlier stage first.
  const gateError = stageGateError({ ...data, quoteCount: 0 }, targetStage);
  if (gateError) return { error: gateError };

  const deal = await db.deal.create({ data });
  // Seeds the new deal with its pipeline's standard checklist, if it has
  // one — a no-op when the pipeline carries no template items.
  await applyPipelineTaskTemplate(deal, { id: currentUser.id, name: currentUser.name });
  revalidateDealPaths(deal.id, data.companyId, data.contactId);
  redirect(`/system/deals/${deal.id}`);
}

export async function updateDeal(
  id: string,
  _prevState: DealFormState,
  formData: FormData,
): Promise<DealFormState> {
  await requireSalesAction();
  let data;
  try {
    data = parseDealForm(formData);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid deal data" };
  }

  let targetStage;
  try {
    targetStage = await resolveTargetStage(data.pipelineId, data.pipelineStageId);
  } catch (error) {
    return { error: error instanceof Error ? error.message : "Invalid stage" };
  }

  const previous = await db.deal.findUniqueOrThrow({
    where: { id },
    include: { pipelineStage: true, _count: { select: { quotes: { where: ISSUED_QUOTE_WHERE } } } },
  });

  const gateError = stageGateError({ ...data, quoteCount: previous._count.quotes }, targetStage);
  if (gateError) return { error: gateError };

  const stageChanged = previous.pipelineStageId !== data.pipelineStageId;
  await db.deal.update({
    where: { id },
    data: stageChanged ? { ...data, wonAt: targetStage.isWon ? new Date() : null } : data,
  });

  if (stageChanged) {
    await db.activity.create({
      data: {
        type: ActivityType.STAGE_CHANGE,
        content: `Stage changed from ${previous.pipelineStage.name} to ${targetStage.name}`,
        dealId: id,
      },
    });
  }
  if (targetStage.isWon) {
    await ensureProjectForWonDeal({ id, title: data.title });
    await markContactAsCustomer(data.contactId);
    await ensureTestimonialRequestForWonDeal(data.contactId);
  }
  // Every edit, not just a stage change: a won deal's value is often filled
  // in after the fact, and a still-pending commission re-prices from it.
  await syncReferralCommissionForDeal(id, targetStage.isWon);
  await syncProjectAllocationForDeal(id, targetStage.isWon);

  revalidateDealPaths(id, previous.companyId, previous.contactId);
  revalidateDealPaths(id, data.companyId, data.contactId);
  redirect(`/system/deals/${id}`);
}

export async function changeDealStage(id: string, pipelineStageId: string): Promise<{ error: string } | undefined> {
  await requireSalesAction();
  const previous = await db.deal.findUniqueOrThrow({
    where: { id },
    include: { pipelineStage: true, _count: { select: { quotes: { where: ISSUED_QUOTE_WHERE } } } },
  });
  if (previous.pipelineStageId === pipelineStageId) return;

  const targetStage = await db.pipelineStage.findUnique({ where: { id: pipelineStageId } });
  if (!targetStage || targetStage.pipelineId !== previous.pipelineId) {
    return { error: "That stage doesn't belong to this deal's pipeline." };
  }

  const gateError = stageGateError(
    { value: Number(previous.value), companyId: previous.companyId, contactId: previous.contactId, quoteCount: previous._count.quotes },
    targetStage,
  );
  if (gateError) return { error: gateError };

  await db.deal.update({
    where: { id },
    data: { pipelineStageId, wonAt: targetStage.isWon ? new Date() : null },
  });
  await db.activity.create({
    data: {
      type: ActivityType.STAGE_CHANGE,
      content: `Stage changed from ${previous.pipelineStage.name} to ${targetStage.name}`,
      dealId: id,
    },
  });
  if (targetStage.isWon) {
    await ensureProjectForWonDeal({ id, title: previous.title });
    await markContactAsCustomer(previous.contactId);
    await ensureTestimonialRequestForWonDeal(previous.contactId);
  }
  await syncReferralCommissionForDeal(id, targetStage.isWon);
  await syncProjectAllocationForDeal(id, targetStage.isWon);

  revalidateDealPaths(id, previous.companyId, previous.contactId);
}

export async function deleteDeal(id: string, formData: FormData) {
  void formData;
  await requireSalesAction();
  const deal = await db.deal.findUniqueOrThrow({
    where: { id },
    include: { _count: { select: { quotes: { where: { number: { not: null } } } } } },
  });
  // A numbered quote is a document the client may hold — deleting the deal
  // would cascade it away and leave a gap in the sequence.
  if (deal._count.quotes > 0) {
    redirect(withFlash(`/system/deals/${id}`, "This deal has issued quotes on record — withdraw them and keep the deal, or mark it Lost."));
  }
  await db.deal.delete({ where: { id } });
  revalidateDealPaths(id, deal.companyId, deal.contactId);
  redirect("/system/deals");
}
