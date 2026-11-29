import { db } from "@/lib/db";
import { createDeal } from "@/app/actions/deals";
import { DealForm } from "@/components/deals/deal-form";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { getCurrency } from "@/lib/settings";
import { getPipelinesWithStages, getDefaultPipeline } from "@/lib/pipelines";
import { requireSales } from "@/lib/auth/dal";

export default async function NewDealPage({
  searchParams,
}: {
  searchParams: Promise<{ companyId?: string; contactId?: string; pipelineId?: string }>;
}) {
  const { companyId, contactId, pipelineId } = await searchParams;
  const currentUser = await requireSales();
  const [currency, companies, contacts, pipelines, defaultPipeline, users, rateCards] = await Promise.all([
    getCurrency(),
    db.company.findMany({ orderBy: { name: "asc" } }),
    db.contact.findMany({
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      select: { id: true, firstName: true, lastName: true, companyId: true },
    }),
    getPipelinesWithStages(),
    getDefaultPipeline(),
    db.user.findMany({ where: { role: { not: "PARTNER" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
    db.rateCard.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <div>
      <PageHeader
        breadcrumbs={[{ label: "Deals", href: "/system/deals" }, { label: "New deal" }]}
        title="New deal"
      />
      <Card>
        <CardBody>
          <DealForm
            action={createDeal}
            companies={companies}
            contacts={contacts}
            pipelines={pipelines}
            users={users}
            rateCards={rateCards}
            defaultCompanyId={companyId}
            defaultContactId={contactId}
            defaultPipelineId={pipelineId ?? defaultPipeline.id}
            defaultOwnerId={currentUser.id}
            submitLabel="Create deal"
            currency={currency}
          />
        </CardBody>
      </Card>
    </div>
  );
}
