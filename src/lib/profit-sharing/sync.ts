import { revalidatePath } from "next/cache";
import { db } from "@/lib/db";
import { normalizeMoney } from "@/lib/documents/money";
import { addDays } from "@/lib/documents/dates";
import { getProfitSharingSettings } from "@/lib/settings";
import { computeAllocation } from "./allocate";
import type { CommissionBandInput } from "./commission";
import type { PayableLayer, PayableStatus } from "@/generated/prisma/client";

// The four Payable rows this function owns outright — created, replaced, or
// voided here on every deal save. A freelancer's own stage payables (added
// by hand via addFreelancerStagePayable, see src/app/actions/payables.ts)
// are never touched by this function.
const AUTO_LAYERS: PayableLayer[] = ["CTO_FEE", "SALES_COMMISSION", "WARRANTY", "OVERHEAD"];

// CTO_FEE/SALES_COMMISSION are created PENDING (owed, not yet paid);
// WARRANTY/OVERHEAD are created HELD (buffers, not owed to anyone yet) —
// see the createMany below. "Untouched" means still sitting at whichever
// of those two statuses it started at, so the recalc guard doesn't treat
// a HELD warranty/overhead buffer as if someone had already acted on it.
const INITIAL_STATUS: Record<PayableLayer, PayableStatus> = {
  FREELANCER: "PENDING",
  CTO_FEE: "PENDING",
  SALES_COMMISSION: "PENDING",
  WARRANTY: "HELD",
  OVERHEAD: "HELD",
};

// Called whenever a deal lands in (or leaves) a won stage — see
// src/app/actions/deals.ts, right alongside syncReferralCommissionForDeal,
// which this mirrors almost exactly:
//   - won, project exists, nothing moved yet → (re)compute the split from
//     the deal's current rate card/value and replace the 4 auto payables
//   - won, something already moved (DUE/HELD/PAID/VOID)  → leave it alone,
//     an admin decision (or a payment) has already happened
//   - not won, everything still PENDING (or nothing exists) → void the 4
//     auto payables — the deal was reopened before anyone acted on them
//   - not won, anything else                              → leave it alone
// No project yet (deal has never been Won) is a no-op throughout — there's
// nothing to attach a ProjectAllocation/Payable to.
export async function syncProjectAllocationForDeal(dealId: string, isWon: boolean): Promise<void> {
  const deal = await db.deal.findUnique({
    where: { id: dealId },
    select: {
      id: true,
      value: true,
      wonAt: true,
      rateCardId: true,
      ownerId: true,
      owner: { select: { salesCommissionModel: true } },
      project: { select: { id: true } },
    },
  });
  if (!deal?.project) return;
  const projectId = deal.project.id;

  const existingAuto = await db.payable.findMany({
    where: { projectId, layer: { in: AUTO_LAYERS } },
    select: { id: true, status: true, layer: true },
  });
  const isUntouched = (payable: { status: PayableStatus; layer: PayableLayer }) =>
    payable.status === INITIAL_STATUS[payable.layer];

  if (!isWon) {
    if (existingAuto.length > 0 && existingAuto.every(isUntouched)) {
      await db.payable.updateMany({
        where: { id: { in: existingAuto.map((payable) => payable.id) } },
        data: { status: "VOID" },
      });
    }
    return;
  }

  if (existingAuto.some((payable) => !isUntouched(payable))) return;

  const rateCard = deal.rateCardId
    ? await db.rateCard.findUnique({ where: { id: deal.rateCardId } })
    : await db.rateCard.findFirst({ where: { isDefault: true, archivedAt: null } });
  // Nothing configured yet — an admin needs to set up a rate card
  // (Settings → Profit sharing) before this can run. Silently skipping
  // (rather than throwing) keeps marking a deal Won from failing outright
  // over a Settings gap unrelated to the deal itself.
  if (!rateCard) return;

  const settings = await getProfitSharingSettings();
  const salesModel = deal.owner?.salesCommissionModel ?? settings.defaultSalesModel;
  // No owner to resolve a model from → no commission plan → empty bands →
  // computeAllocation naturally prices sales commission at 0, which folds
  // that slice of the deal value into net profit instead.
  const commissionPlan = deal.ownerId
    ? await db.commissionPlan.findFirst({
        where: { model: salesModel, archivedAt: null },
        include: { bands: { orderBy: { sortOrder: "asc" } } },
      })
    : null;

  const commissionBands: CommissionBandInput[] = (commissionPlan?.bands ?? []).map((band) => ({
    minAmountCents: Math.round(Number(band.minAmount) * 100),
    maxAmountCents: band.maxAmount === null ? null : Math.round(Number(band.maxAmount) * 100),
    rate: Number(band.rate),
  }));

  const result = computeAllocation({
    dealValue: Number(deal.value),
    rateCard: {
      freelancerPercent: Number(rateCard.freelancerPercent),
      ctoFeePercent: Number(rateCard.ctoFeePercent),
      warrantyPercent: Number(rateCard.warrantyPercent),
      overheadPercent: Number(rateCard.overheadPercent),
    },
    commissionBands,
  });

  const dueDate = addDays(deal.wonAt ?? new Date(), rateCard.ctoFeeDueDays);

  await db.$transaction(async (tx) => {
    await tx.projectAllocation.upsert({
      where: { projectId },
      create: {
        projectId,
        allocatedDealValue: normalizeMoney(Number(deal.value)),
        freelancerBudget: normalizeMoney(result.freelancerBudget),
        ctoFeeAmount: normalizeMoney(result.ctoFeeAmount),
        salesCommissionAmount: normalizeMoney(result.salesCommissionAmount),
        warrantyAmount: normalizeMoney(result.warrantyAmount),
        overheadAmount: normalizeMoney(result.overheadAmount),
        netProfitAmount: normalizeMoney(result.netProfitAmount),
        rateCardId: rateCard.id,
        commissionPlanId: commissionPlan?.id ?? null,
      },
      update: {
        allocatedDealValue: normalizeMoney(Number(deal.value)),
        freelancerBudget: normalizeMoney(result.freelancerBudget),
        ctoFeeAmount: normalizeMoney(result.ctoFeeAmount),
        salesCommissionAmount: normalizeMoney(result.salesCommissionAmount),
        warrantyAmount: normalizeMoney(result.warrantyAmount),
        overheadAmount: normalizeMoney(result.overheadAmount),
        netProfitAmount: normalizeMoney(result.netProfitAmount),
        rateCardId: rateCard.id,
        commissionPlanId: commissionPlan?.id ?? null,
      },
    });

    await tx.payable.deleteMany({ where: { projectId, layer: { in: AUTO_LAYERS } } });

    await tx.payable.createMany({
      data: [
        {
          projectId,
          layer: "CTO_FEE",
          label: "CTO fee",
          amount: normalizeMoney(result.ctoFeeAmount),
          payeeId: settings.ctoUserId,
          dueDate,
        },
        { projectId, layer: "WARRANTY", label: "Warranty buffer", amount: normalizeMoney(result.warrantyAmount), status: "HELD" },
        { projectId, layer: "OVERHEAD", label: "Overhead", amount: normalizeMoney(result.overheadAmount), status: "HELD" },
        // Skipped when the deal has no owner — there's no one to pay, and
        // the amount (0, per computeAllocation above) is already folded
        // into net profit rather than sitting as an orphaned payable.
        ...(deal.ownerId
          ? [
              {
                projectId,
                layer: "SALES_COMMISSION" as const,
                label: "Sales commission",
                amount: normalizeMoney(result.salesCommissionAmount),
                payeeId: deal.ownerId,
                dueDate: deal.wonAt,
              },
            ]
          : []),
      ],
    });
  });

  revalidatePath(`/system/deals/${dealId}`);
  revalidatePath(`/system/projects/${projectId}`);
  revalidatePath("/system/payables");
  revalidatePath("/system/profit");
}
