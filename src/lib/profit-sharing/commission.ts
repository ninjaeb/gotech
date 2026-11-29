// Pure, dependency-free — no Prisma — same reasoning as src/lib/documents/
// money.ts: the exact arithmetic should run identically wherever it's
// needed (the allocation engine, a settings-page preview, tests) without
// pulling in a database client.
import { percentOfCents, type Numeric } from "@/lib/documents/money";

export type CommissionBandInput = {
  minAmountCents: number;
  // null = open-ended — only valid on the last band of a plan, enforced by
  // the CommissionPlan/CommissionBand CRUD (src/app/actions/commission-plans.ts).
  maxAmountCents: number | null;
  rate: Numeric;
};

// Progressive-bracket style, like a tax bracket: sums rate% of each slice
// of dealValueCents that falls inside [minAmountCents, maxAmountCents).
// Bands must already be sorted by minAmountCents ascending and contiguous
// — this function trusts that, it doesn't validate it. A flat-rate plan
// (OWNER_FLAT) is just one band, minAmountCents 0, maxAmountCents null.
//
// Matches the source plan's "Test 3: stepped commission" worked examples,
// e.g. a 250,000 contract on commission-only bands (0-50k @12%, 50k-200k
// @10%, 200k+ @8%) comes out to 6,000 + 15,000 + 4,000 = 25,000.
export function computeSteppedCommissionCents(dealValueCents: number, bands: CommissionBandInput[]): number {
  let totalCents = 0;
  for (const band of bands) {
    const upperCents = band.maxAmountCents === null ? dealValueCents : Math.min(dealValueCents, band.maxAmountCents);
    const sliceCents = upperCents - band.minAmountCents;
    if (sliceCents <= 0) continue;
    totalCents += percentOfCents(sliceCents, band.rate);
  }
  return totalCents;
}
