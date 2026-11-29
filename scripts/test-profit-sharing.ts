import { test } from "node:test";
import assert from "node:assert/strict";
import { toCents } from "../src/lib/documents/money";
import { computeSteppedCommissionCents, type CommissionBandInput } from "../src/lib/profit-sharing/commission";
import { computeAllocation } from "../src/lib/profit-sharing/allocate";

// Worked examples straight from the source profit-sharing plan (section 5)
// — kept as automated tests exactly as that document suggested.

test("Test 1: 30K all-in system project, owner closed, fully paid", () => {
  const ownerFlat10: CommissionBandInput[] = [{ minAmountCents: 0, maxAmountCents: null, rate: "10.00" }];
  const result = computeAllocation({
    dealValue: 30000,
    rateCard: { freelancerPercent: "40.00", ctoFeePercent: "12.00", warrantyPercent: "3.00", overheadPercent: "8.00" },
    commissionBands: ownerFlat10,
  });
  assert.deepEqual(result, {
    freelancerBudget: 12000,
    ctoFeeAmount: 3600,
    salesCommissionAmount: 3000,
    warrantyAmount: 900,
    overheadAmount: 2400,
    netProfitAmount: 8100,
  });
});

test("Test 2: 6K small project", () => {
  const flat12: CommissionBandInput[] = [{ minAmountCents: 0, maxAmountCents: null, rate: "12.00" }];
  const result = computeAllocation({
    dealValue: 6000,
    rateCard: { freelancerPercent: "45.00", ctoFeePercent: "10.00", warrantyPercent: "3.00", overheadPercent: "10.00" },
    commissionBands: flat12,
  });
  assert.deepEqual(result, {
    freelancerBudget: 2700,
    ctoFeeAmount: 600,
    salesCommissionAmount: 720,
    warrantyAmount: 180,
    overheadAmount: 600,
    netProfitAmount: 1200,
  });
});

test("Test 3: stepped commission bands", () => {
  const commissionOnly: CommissionBandInput[] = [
    { minAmountCents: 0, maxAmountCents: 50000_00, rate: "12.00" },
    { minAmountCents: 50000_00, maxAmountCents: 200000_00, rate: "10.00" },
    { minAmountCents: 200000_00, maxAmountCents: null, rate: "8.00" },
  ];
  const salaried: CommissionBandInput[] = [
    { minAmountCents: 0, maxAmountCents: 50000_00, rate: "5.00" },
    { minAmountCents: 50000_00, maxAmountCents: 200000_00, rate: "5.00" },
    { minAmountCents: 200000_00, maxAmountCents: null, rate: "4.00" },
  ];

  const cents = (amount: number, bands: CommissionBandInput[]) => computeSteppedCommissionCents(toCents(amount), bands) / 100;

  assert.equal(cents(30000, commissionOnly), 3600);
  assert.equal(cents(30000, salaried), 1500);
  assert.equal(cents(100000, commissionOnly), 6000 + 5000);
  assert.equal(cents(100000, salaried), 5000);
  assert.equal(cents(250000, commissionOnly), 6000 + 15000 + 4000);
  assert.equal(cents(250000, salaried), 10000 + 2000);
});
