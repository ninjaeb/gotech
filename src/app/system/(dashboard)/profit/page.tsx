import Link from "next/link";
import { Banknote, PiggyBank, TrendingUp, Vault } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { getProfitStats } from "@/lib/profit-sharing/stats";
import { getCurrency } from "@/lib/settings";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { EmptyState } from "@/components/ui/empty-state";
import { StatCard } from "@/components/ui/stat-card";
import { formatCurrencyExact, formatDate } from "@/lib/format";

export default async function ProfitPage() {
  await requireAdmin();
  const [currency, stats, recentAllocations] = await Promise.all([
    getCurrency(),
    getProfitStats(),
    db.projectAllocation.findMany({
      orderBy: { allocatedAt: "desc" },
      take: 10,
      include: { project: { select: { id: true, name: true, deal: { select: { title: true } } } } },
    }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader title="Profit" description="Net profit and what's owed across every won deal's split, year to date." />

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <StatCard label="Net profit (YTD)" value={formatCurrencyExact(stats.netProfitYtd, currency)} icon={PiggyBank} accent="emerald" />
        <StatCard label="Net profit (all time)" value={formatCurrencyExact(stats.netProfitAllTime, currency)} icon={TrendingUp} accent="indigo" />
        <StatCard label="Owed now" value={formatCurrencyExact(stats.owed, currency)} icon={Banknote} accent="amber" description="Pending + due payables" href="/system/payables" />
        <StatCard label="Held buffers" value={formatCurrencyExact(stats.held, currency)} icon={Vault} accent="sky" description="Warranty + overhead, not yet released" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Owed by payee</CardTitle>
        </CardHeader>
        <CardBody>
          {stats.owedByPayee.length === 0 ? (
            <EmptyState title="Nothing owed right now." />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
              {stats.owedByPayee.map((row) => (
                <li key={row.name} className="flex items-center justify-between py-2 text-sm">
                  <span className="font-medium text-slate-800 dark:text-slate-200">{row.name}</span>
                  <span className="text-slate-600 dark:text-slate-400">{formatCurrencyExact(row.amount, currency)}</span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Recent allocations</CardTitle>
        </CardHeader>
        <CardBody>
          {recentAllocations.length === 0 ? (
            <EmptyState title="No deal has split its profit yet." description="A split appears here the moment a deal with a project is marked Won." />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
              {recentAllocations.map((allocation) => (
                <li key={allocation.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <Link
                      href={`/system/projects/${allocation.project.id}`}
                      className="truncate font-medium text-slate-800 hover:text-indigo-600 dark:text-slate-200"
                    >
                      {allocation.project.deal.title}
                    </Link>
                    <p className="text-xs text-slate-400">
                      Deal value {formatCurrencyExact(Number(allocation.allocatedDealValue), currency)} · allocated{" "}
                      {formatDate(allocation.allocatedAt)}
                    </p>
                  </div>
                  <span className="shrink-0 font-medium text-emerald-600 dark:text-emerald-400">
                    {formatCurrencyExact(Number(allocation.netProfitAmount), currency)} net
                  </span>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
