import Link from "next/link";
import { Banknote } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { markPayablePaid, markPayableHeld, releasePayableHeld, voidPayable } from "@/app/actions/payables";
import { getCurrency } from "@/lib/settings";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { ConfirmSubmitButton } from "@/components/ui/confirm-submit-button";
import { EmptyState } from "@/components/ui/empty-state";
import { Input } from "@/components/ui/field";
import { StatCard } from "@/components/ui/stat-card";
import { formatCurrencyExact, formatDate } from "@/lib/format";
import { PAYABLE_LAYER_LABELS, PAYABLE_STATUS_BADGE_CLASSES, PAYABLE_STATUS_LABELS } from "@/lib/labels";

export default async function PayablesPage() {
  await requireAdmin();
  const [currency, openPayables, heldPayables] = await Promise.all([
    getCurrency(),
    db.payable.findMany({
      where: { status: { in: ["PENDING", "DUE"] } },
      orderBy: [{ dueDate: "asc" }, { createdAt: "asc" }],
      include: {
        project: { select: { id: true, name: true } },
        payee: { select: { name: true } },
        freelancer: { select: { name: true } },
      },
    }),
    db.payable.findMany({
      where: { status: "HELD" },
      orderBy: { createdAt: "asc" },
      include: { project: { select: { id: true, name: true } } },
    }),
  ]);

  const totalOwed = openPayables.reduce((sum, payable) => sum + Number(payable.amount), 0);
  const overdueCount = openPayables.filter((payable) => payable.dueDate && payable.dueDate < new Date()).length;

  return (
    <div className="space-y-6">
      <PageHeader title="Payables" description="Who's owed money across every won deal's profit split, and when." />

      <div className="grid gap-4 sm:grid-cols-3">
        <StatCard label="Owed" value={formatCurrencyExact(totalOwed, currency)} icon={Banknote} accent="orange" />
        <StatCard label="Open payables" value={openPayables.length.toString()} icon={Banknote} accent="amber" />
        <StatCard label="Overdue" value={overdueCount.toString()} icon={Banknote} accent="rose" />
      </div>

      <Card>
        <CardHeader>
          <CardTitle>Pending &amp; due</CardTitle>
        </CardHeader>
        <CardBody>
          {openPayables.length === 0 ? (
            <EmptyState title="Nothing owed right now." />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
              {openPayables.map((payable) => {
                // Overdue-ness is computed here from dueDate, not a stored
                // status — PENDING rows past their due date are just as
                // overdue as DUE ones (see payables.ts: nothing promotes
                // PENDING to DUE on its own).
                const overdue = payable.dueDate !== null && payable.dueDate < new Date();
                return (
                  <li key={payable.id} className="space-y-2 py-3 text-sm">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="min-w-0">
                        <p className="font-medium text-slate-800 dark:text-slate-200">
                          {payable.payee?.name ?? payable.freelancer?.name ?? "No payee"} ·{" "}
                          {formatCurrencyExact(Number(payable.amount), currency)}
                        </p>
                        <p className="truncate text-xs text-slate-400">
                          {PAYABLE_LAYER_LABELS[payable.layer]} · {payable.label} ·{" "}
                          <Link href={`/system/projects/${payable.project.id}`} className="text-indigo-600 hover:underline dark:text-indigo-400">
                            {payable.project.name}
                          </Link>
                          {payable.dueDate && ` · Due ${formatDate(payable.dueDate)}`}
                        </p>
                      </div>
                      <Badge className={overdue ? "bg-rose-50 text-rose-700 ring-rose-600/20 dark:bg-rose-950 dark:text-rose-300 dark:ring-rose-500/30" : PAYABLE_STATUS_BADGE_CLASSES[payable.status]}>
                        {overdue ? "Overdue" : PAYABLE_STATUS_LABELS[payable.status]}
                      </Badge>
                    </div>
                    <form className="flex flex-wrap items-center gap-2">
                      <Input name="payoutReference" placeholder="Payout reference (optional)" className="!h-8 max-w-xs text-xs" />
                      <Button type="submit" size="sm" formAction={markPayablePaid.bind(null, payable.id)}>
                        Mark paid
                      </Button>
                      {payable.status === "PENDING" && (
                        <Button type="submit" size="sm" variant="secondary" formAction={markPayableHeld.bind(null, payable.id)}>
                          Hold
                        </Button>
                      )}
                      <ConfirmSubmitButton
                        confirmMessage={`Void this ${formatCurrencyExact(Number(payable.amount), currency)} payable?`}
                        variant="ghost"
                        size="sm"
                        className="text-rose-500 hover:text-rose-600 dark:text-rose-400 dark:hover:text-rose-300"
                        formAction={voidPayable.bind(null, payable.id)}
                      >
                        Void
                      </ConfirmSubmitButton>
                    </form>
                  </li>
                );
              })}
            </ul>
          )}
        </CardBody>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Held buffers ({heldPayables.length})</CardTitle>
        </CardHeader>
        <CardBody>
          {heldPayables.length === 0 ? (
            <EmptyState title="No warranty/overhead buffers waiting." />
          ) : (
            <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
              {heldPayables.map((payable) => (
                <li key={payable.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                  <div className="min-w-0">
                    <p className="font-medium text-slate-800 dark:text-slate-200">
                      {PAYABLE_LAYER_LABELS[payable.layer]} · {formatCurrencyExact(Number(payable.amount), currency)}
                    </p>
                    <p className="truncate text-xs text-slate-400">
                      <Link href={`/system/projects/${payable.project.id}`} className="text-indigo-600 hover:underline dark:text-indigo-400">
                        {payable.project.name}
                      </Link>
                    </p>
                  </div>
                  <form action={releasePayableHeld.bind(null, payable.id)}>
                    <Button type="submit" size="sm" variant="secondary">
                      Release
                    </Button>
                  </form>
                </li>
              ))}
            </ul>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
