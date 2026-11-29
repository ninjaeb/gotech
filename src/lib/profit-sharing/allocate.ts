// Pure, dependency-free — same reasoning as commission.ts alongside it.
import { toCents, fromCents, percentOfCents, type Numeric } from "@/lib/documents/money";
import { computeSteppedCommissionCents, type CommissionBandInput } from "./commission";

export type AllocationInput = {
  dealValue: Numeric;
  rateCard: {
    freelancerPercent: Numeric;
    ctoFeePercent: Numeric;
    warrantyPercent: Numeric;
    overheadPercent: Numeric;
  };
  // Empty when the deal has no owner to resolve a sales-commission model
  // from — salesCommissionAmount then comes out 0 and that slice of the
  // deal value folds into net profit instead (see sync.ts).
  commissionBands: CommissionBandInput[];
};

export type AllocationResult = {
  freelancerBudget: number;
  ctoFeeAmount: number;
  salesCommissionAmount: number;
  warrantyAmount: number;
  overheadAmount: number;
  netProfitAmount: number;
};

// The six-layer split of a Won deal's value — see the source plan's
// section 2.1 (rate card) and 2.2 (stepped sales commission). Net profit is
// always the remainder, never its own percentage, so a rate card's four
// percentages don't need to sum to anything in particular — they just
// determine how big a slice is left for net profit.
//
// Matches the source plan's "Test 1" (30,000, 40/12/10/3/8 → net profit
// 8,100) and "Test 2" (6,000, 45/10/12/3/10 → net profit 1,200) worked
// examples.
export function computeAllocation(input: AllocationInput): AllocationResult {
  const dealValueCents = toCents(input.dealValue);
  const freelancerCents = percentOfCents(dealValueCents, input.rateCard.freelancerPercent);
  const ctoFeeCents = percentOfCents(dealValueCents, input.rateCard.ctoFeePercent);
  const warrantyCents = percentOfCents(dealValueCents, input.rateCard.warrantyPercent);
  const overheadCents = percentOfCents(dealValueCents, input.rateCard.overheadPercent);
  const commissionCents = computeSteppedCommissionCents(dealValueCents, input.commissionBands);
  const netProfitCents = dealValueCents - freelancerCents - ctoFeeCents - warrantyCents - overheadCents - commissionCents;

  return {
    freelancerBudget: fromCents(freelancerCents),
    ctoFeeAmount: fromCents(ctoFeeCents),
    salesCommissionAmount: fromCents(commissionCents),
    warrantyAmount: fromCents(warrantyCents),
    overheadAmount: fromCents(overheadCents),
    netProfitAmount: fromCents(netProfitCents),
  };
}
