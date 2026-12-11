import "dotenv/config";
import { db } from "../src/lib/db";

// One-off seed, not a migration — creates one default RateCard and one
// CommissionPlan per SalesCommissionModel so syncProjectAllocationForDeal
// never hits "nothing configured" on a fresh install. Numbers are the
// source profit-sharing plan's own worked examples (see
// scripts/test-profit-sharing.ts) — an editable starting point via
// Settings → Profit sharing, not a final business decision.

async function main() {
  const existingDefault = await db.rateCard.findFirst({ where: { isDefault: true, archivedAt: null } });
  if (existingDefault) {
    console.log(`A default rate card ("${existingDefault.name}") already exists — skipping rate card seed.`);
  } else {
    const rateCard = await db.rateCard.create({
      data: {
        name: "Default rate card",
        isDefault: true,
        freelancerPercent: "40.00",
        ctoFeePercent: "12.00",
        warrantyPercent: "3.00",
        overheadPercent: "8.00",
      },
    });
    console.log(`Created default rate card: ${rateCard.name}`);
  }

  const plansToSeed: { model: "OWNER_FLAT" | "COMMISSION_ONLY" | "SALARIED"; bands: { minAmount: string; maxAmount: string | null; rate: string }[] }[] = [
    { model: "OWNER_FLAT", bands: [{ minAmount: "0", maxAmount: null, rate: "10.00" }] },
    {
      model: "COMMISSION_ONLY",
      bands: [
        { minAmount: "0", maxAmount: "50000", rate: "12.00" },
        { minAmount: "50000", maxAmount: "200000", rate: "10.00" },
        { minAmount: "200000", maxAmount: null, rate: "8.00" },
      ],
    },
    {
      model: "SALARIED",
      bands: [
        { minAmount: "0", maxAmount: "50000", rate: "5.00" },
        { minAmount: "50000", maxAmount: "200000", rate: "5.00" },
        { minAmount: "200000", maxAmount: null, rate: "4.00" },
      ],
    },
  ];

  for (const { model, bands } of plansToSeed) {
    const existingPlan = await db.commissionPlan.findFirst({ where: { model, archivedAt: null } });
    if (existingPlan) {
      console.log(`An active ${model} commission plan already exists — skipping.`);
      continue;
    }
    const plan = await db.commissionPlan.create({
      data: {
        model,
        bands: {
          create: bands.map((band, index) => ({
            sortOrder: index,
            minAmount: band.minAmount,
            maxAmount: band.maxAmount,
            rate: band.rate,
          })),
        },
      },
    });
    console.log(`Created ${model} commission plan (${bands.length} band${bands.length === 1 ? "" : "s"}): ${plan.id}`);
  }
}

main()
  .then(() => process.exit(0))
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
