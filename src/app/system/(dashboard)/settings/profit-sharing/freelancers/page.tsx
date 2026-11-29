import Link from "next/link";
import { Pencil, Plus, Trash2 } from "lucide-react";
import { db } from "@/lib/db";
import { archiveFreelancer } from "@/app/actions/freelancers";
import { requireAdmin } from "@/lib/auth/dal";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { buttonClasses } from "@/components/ui/button";
import { ConfirmSubmitButton } from "@/components/ui/confirm-submit-button";

export default async function FreelancersPage() {
  await requireAdmin();
  const freelancers = await db.freelancer.findMany({ where: { archivedAt: null }, orderBy: { name: "asc" } });

  return (
    <div>
      <PageHeader
        breadcrumbs={[
          { label: "Settings", href: "/system/settings" },
          { label: "Profit sharing", href: "/system/settings/profit-sharing" },
          { label: "Freelancers" },
        ]}
        title="Freelancers"
        description="People paid per-project on a fixed price — no CRM login, just someone a payable can be owed to."
        actions={
          <Link href="/system/settings/profit-sharing/freelancers/new" className={buttonClasses()}>
            <Plus className="h-4 w-4" />
            Add freelancer
          </Link>
        }
      />
      <Card>
        <CardBody>
          {freelancers.length === 0 ? (
            <EmptyState title="No freelancers yet" description="Add one to start assigning them a project's stage payables." />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
              {freelancers.map((freelancer) => (
                <li key={freelancer.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="truncate font-medium text-slate-800 dark:text-slate-200">{freelancer.name}</p>
                    <p className="truncate text-xs text-slate-400">
                      {[freelancer.email, freelancer.phone, freelancer.skillTags].filter(Boolean).join(" · ") || "No details yet"}
                    </p>
                  </div>
                  <div className="flex items-center gap-1">
                    <Link
                      href={`/system/settings/profit-sharing/freelancers/${freelancer.id}`}
                      title="Edit"
                      aria-label="Edit"
                      className={buttonClasses("secondary", "sm")}
                    >
                      <Pencil className="h-3.5 w-3.5" />
                    </Link>
                    <form action={archiveFreelancer.bind(null, freelancer.id)}>
                      <ConfirmSubmitButton confirmMessage={`Archive ${freelancer.name}? Their payout history stays intact.`} size="sm">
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
