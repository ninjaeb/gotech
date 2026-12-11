import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { updateDeal } from "@/app/actions/deals";
import { DealForm } from "@/components/deals/deal-form";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { getCurrency } from "@/lib/settings";
import { getPipelinesWithStages } from "@/lib/pipelines";
import { requireSales } from "@/lib/auth/dal";

export default async function EditDealPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  await requireSales();
  const { id } = await params;
  const [currency, deal, companies, contacts, pipelines, users, rateCards] = await Promise.all([
    getCurrency(),
    db.deal.findUnique({ where: { id } }),
    db.company.findMany({ orderBy: { name: "asc" } }),
    db.contact.findMany({
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: { id: true, firstName: true, lastName: true, companyId: true },
    }),
    getPipelinesWithStages(),
    db.user.findMany({ where: { role: { not: "PARTNER" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.rateCard.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);
  if (!deal) notFound();

  return (
    <div>
      <PageHeader
        breadcrumbs={[
          { label: "Deals", href: "/system/deals" },
          { label: deal.title, href: `/system/deals/${deal.id}` },
          { label: "Edit" },
        ]}
        title={`Edit ${deal.title}`}
      />
      <Card>
        <CardBody>
          <DealForm
            action={updateDeal.bind(null, deal.id)}
            deal={{ ...deal, value: Number(deal.value) }}
            companies={companies}
            contacts={contacts}
            pipelines={pipelines}
            users={users}
            rateCards={rateCards}
            submitLabel="Save changes"
            currency={currency}
          />
        </CardBody>
      </Card>
    </div>
  );
}
