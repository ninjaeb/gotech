import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { RateCardForm } from "@/components/settings/rate-card-form";

export default async function EditRateCardPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const rateCard = await db.rateCard.findUnique({ where: { id } });
  if (!rateCard) notFound();

  return (
    <div>
      <PageHeader
        breadcrumbs={[
          { label: "Settings", href: "/system/settings" },
          { label: "Profit sharing", href: "/system/settings/profit-sharing" },
          { label: "Rate cards", href: "/system/settings/profit-sharing/rate-cards" },
          { label: rateCard.name },
        ]}
        title={rateCard.name}
      />
      <Card>
        <CardBody>
          <RateCardForm
            rateCard={{
              id: rateCard.id,
              name: rateCard.name,
              isDefault: rateCard.isDefault,
              freelancerPercent: Number(rateCard.freelancerPercent),
              ctoFeePercent: Number(rateCard.ctoFeePercent),
              warrantyPercent: Number(rateCard.warrantyPercent),
              overheadPercent: Number(rateCard.overheadPercent),
              ctoFeeDueDays: rateCard.ctoFeeDueDays,
            }}
          />
        </CardBody>
      </Card>
    </div>
  );
}
