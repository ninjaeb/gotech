import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { CommissionPlanForm } from "@/components/settings/commission-plan-form";
import type { SalesCommissionModel } from "@/generated/prisma/client";

const MODELS: { value: SalesCommissionModel; label: string; description: string }[] = [
  { value: "OWNER_FLAT", label: "Owner (flat rate)", description: "You close the deal yourself — usually one band covering everything." },
  { value: "COMMISSION_ONLY", label: "Commission-only rep", description: "A hired rep with no base salary — usually higher rates than salaried." },
  { value: "SALARIED", label: "Salaried rep", description: "A rep with base pay — usually lower commission rates than commission-only." },
];

export default async function CommissionPlansPage() {
  await requireAdmin();
  const plans = await db.commissionPlan.findMany({
    where: { archivedAt: null },
    include: { bands: { orderBy: { sortOrder: "asc" } } },
  });
  const planByModel = new Map(plans.map((plan) => [plan.model, plan]));

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[
          { label: "Settings", href: "/system/settings" },
          { label: "Profit sharing", href: "/system/settings/profit-sharing" },
          { label: "Commission plans" },
        ]}
        title="Commission plans"
        description="Stepped bands by contract value, like a tax bracket — each band's rate only applies to the slice of the deal's value inside it."
      />
      {MODELS.map(({ value, label, description }) => {
        const plan = planByModel.get(value);
        return (
          <Card key={value}>
            <CardHeader>
              <CardTitle>{label}</CardTitle>
              <p className="text-sm text-slate-500 dark:text-slate-400">{description}</p>
            </CardHeader>
            <CardBody>
              <CommissionPlanForm
                model={value}
                initialBands={
                  plan?.bands.map((band) => ({
                    minAmount: String(Number(band.minAmount)),
                    maxAmount: band.maxAmount === null ? "" : String(Number(band.maxAmount)),
                    rate: String(Number(band.rate)),
                  })) ?? []
                }
              />
            </CardBody>
          </Card>
        );
      })}
    </div>
  );
}
