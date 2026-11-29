import Link from "next/link";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { archiveRateCard } from "@/app/actions/rate-cards";
import { requireAdmin } from "@/lib/auth/dal";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { Badge } from "@/components/ui/badge";
import { buttonClasses } from "@/components/ui/button";
import { ConfirmSubmitButton } from "@/components/ui/confirm-submit-button";

export default async function RateCardsPage() {
  await requireAdmin();
  const rateCards = await db.rateCard.findMany({ where: { archivedAt: null }, orderBy: [{ isDefault: "desc" }, { name: "asc" }] });

  return (
    <div>
      <PageHeader
        breadcrumbs={[
          { label: "Settings", href: "/system/settings" },
          { label: "Profit sharing", href: "/system/settings/profit-sharing" },
          { label: "Rate cards" },
        ]}
        title="Rate cards"
        description="The four layer percentages applied to a won deal's value — pick one per deal, or fall back to the default."
        actions={
          <Link href="/system/settings/profit-sharing/rate-cards/new" className={buttonClasses()}>
            <Plus className="h-4 w-4" />
            New rate card
          </Link>
        }
      />
      <Card>
        <CardBody>
          {rateCards.length === 0 ? (
            <EmptyState title="No rate cards yet" description="Create one so a won deal has something to split by." />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
              {rateCards.map((rateCard) => (
                <li key={rateCard.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="flex items-center gap-2 truncate font-medium text-slate-800 dark:text-slate-200">
                      {rateCard.name}
                      {rateCard.isDefault && <Badge>Default</Badge>}
                    </p>
                    <p className="truncate text-xs text-slate-400">
                      Freelancer {Number(rateCard.freelancerPercent)}% · CTO {Number(rateCard.ctoFeePercent)}% · Warranty{" "}
                      {Number(rateCard.warrantyPercent)}% · Overhead {Number(rateCard.overheadPercent)}%
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Link
                      href={`/system/settings/profit-sharing/rate-cards/${rateCard.id}`}
                      title="Edit"
                      aria-label="Edit"
                      className={buttonClasses("secondary", "sm")}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Link>
                    <form action={archiveRateCard.bind(null, rateCard.id)}>
                      <ConfirmSubmitButton confirmMessage={`Archive "${rateCard.name}"? Deals already using it keep their numbers.`} size="sm">
                        <Trash2 className="h-3.5 w-3.5" />
                      </ConfirmSubmitButton>
                    </form>
                  </div>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
