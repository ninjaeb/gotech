"use client";

import { useActionState } from "react";
import { Plus } from "lucide-react";
import {
  addFreelancerStagePayable,
  markPayablePaid,
  markPayableHeld,
  releasePayableHeld,
  voidPayable,
  type PayableFormState,
} from "@/app/actions/payables";
import { Button } from "@/components/ui/button";
import { ConfirmSubmitButton } from "@/components/ui/confirm-submit-button";
import { Badge } from "@/components/ui/badge";
import { Input, Label, Select } from "@/components/ui/field";
import { formatCurrencyExact, formatDate } from "@/lib/format";
import { PAYABLE_STATUS_BADGE_CLASSES, PAYABLE_STATUS_LABELS } from "@/lib/labels";
import { cn } from "@/lib/utils";

type PayableRow = {
  id: string;
  status: "PENDING" | "DUE" | "HELD" | "PAID" | "VOID";
  label: string;
  amount: number;
  dueDate: Date | null;
  paidAt: Date | null;
  payeeName: string | null;
};

type FreelancerOption = { id: string; name: string };

export function ProjectProfitPanel({
  projectId,
  allocation,
  payables,
  freelancers,
  currency,
  canManage,
}: {
  projectId: string;
  allocation: {
    allocatedDealValue: number;
    freelancerBudget: number;
    ctoFeeAmount: number;
    salesCommissionAmount: number;
    warrantyAmount: number;
    overheadAmount: number;
    netProfitAmount: number;
  } | null;
  payables: PayableRow[];
  freelancers: FreelancerOption[];
  currency: string;
  canManage: boolean;
}) {
  if (!allocation) {
    return (
      <p className="text-sm text-slate-500 dark:text-slate-400">
        No profit split yet — it&apos;s created automatically once this project&apos;s deal is marked Won.
      </p>
    );
  }

  return (
    <div className="space-y-5">
      <div className="grid gap-3 sm:grid-cols-3">
        <LayerStat label="Freelancer budget" amount={allocation.freelancerBudget} currency={currency} />
        <LayerStat label="CTO fee" amount={allocation.ctoFeeAmount} currency={currency} />
        <LayerStat label="Sales commission" amount={allocation.salesCommissionAmount} currency={currency} />
        <LayerStat label="Warranty buffer" amount={allocation.warrantyAmount} currency={currency} />
        <LayerStat label="Overhead" amount={allocation.overheadAmount} currency={currency} />
        <LayerStat label="Net profit" amount={allocation.netProfitAmount} currency={currency} emphasize />
      </div>

      <div>
        <p className="mb-2 text-xs font-medium text-slate-500 dark:text-slate-400">Payables</p>
        {payables.length === 0 ? (
          <p className="text-sm text-slate-500 dark:text-slate-400">No payables yet.</p>
        ) : (
          <ul className="divide-y divide-slate-100 dark:divide-neutral-800">
            {payables.map((payable) => (
              <PayableRowItem key={payable.id} payable={payable} currency={currency} canManage={canManage} />
            ))}
          </ul>
        )}
      </div>

      {canManage && <AddFreelancerStageForm projectId={projectId} freelancers={freelancers} />}
    </div>
  );
}

function LayerStat({
  label,
  amount,
  currency,
  emphasize = false,
}: {
  label: string;
  amount: number;
  currency: string;
  emphasize?: boolean;
}) {
  return (
    <div className="rounded-md bg-slate-50 px-3 py-2 dark:bg-neutral-800/60">
      <p className="text-xs text-slate-500 dark:text-slate-400">{label}</p>
      <p
        className={cn(
          "mt-0.5 text-sm font-semibold",
          emphasize ? "text-emerald-600 dark:text-emerald-400" : "text-slate-800 dark:text-slate-200",
        )}
      >
        {formatCurrencyExact(amount, currency)}
      </p>
    </div>
  );
}

function PayableRowItem({
  payable,
  currency,
  canManage,
}: {
  payable: PayableRow;
  currency: string;
  canManage: boolean;
}) {
  const isOpen = payable.status === "PENDING" || payable.status === "DUE";

  return (
    <li className="space-y-2 py-2.5 text-sm">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="min-w-0">
          <p className="font-medium text-slate-800 dark:text-slate-200">
            {payable.label} · {formatCurrencyExact(payable.amount, currency)}
          </p>
          <p className="text-xs text-slate-400">
            {payable.payeeName ?? "No payee"}
            {payable.dueDate && ` · Due ${formatDate(payable.dueDate)}`}
            {payable.paidAt && ` · Paid ${formatDate(payable.paidAt)}`}
          </p>
        </div>
        <Badge className={PAYABLE_STATUS_BADGE_CLASSES[payable.status]}>{PAYABLE_STATUS_LABELS[payable.status]}</Badge>
      </div>
      {canManage && isOpen && (
        <form className="flex flex-wrap items-center gap-2">
          <Input name="payoutReference" placeholder="Payout reference (optional)" className="!h-8 max-w-xs text-xs" />
          <Button type="submit" size="sm" formAction={markPayablePaid.bind(null, payable.id)}>
            Mark paid
          </Button>
          {payable.status === "PENDING" ? (
            <Button type="submit" size="sm" variant="secondary" formAction={markPayableHeld.bind(null, payable.id)}>
              Hold
            </Button>
          ) : null}
          <ConfirmSubmitButton
            confirmMessage={`Void this ${formatCurrencyExact(payable.amount, currency)} payable?`}
            variant="ghost"
            size="sm"
            className="text-rose-500 hover:text-rose-600 dark:text-rose-400 dark:hover:text-rose-300"
            formAction={voidPayable.bind(null, payable.id)}
          >
            Void
          </ConfirmSubmitButton>
        </form>
      )}
      {canManage && payable.status === "HELD" && (
        <form action={releasePayableHeld.bind(null, payable.id)}>
          <Button type="submit" size="sm" variant="secondary">
            Release buffer
          </Button>
        </form>
      )}
    </li>
  );
}

function AddFreelancerStageForm({
  projectId,
  freelancers,
}: {
  projectId: string;
  freelancers: FreelancerOption[];
}) {
  const [state, formAction, pending] = useActionState<PayableFormState, FormData>(
    addFreelancerStagePayable.bind(null, projectId),
    undefined,
  );

  if (freelancers.length === 0) {
    return (
      <p className="text-xs text-slate-400">
        Add a freelancer in Settings → Profit sharing before recording a stage payment here.
      </p>
    );
  }

  return (
    <form action={formAction} className="space-y-2 border-t border-slate-100 pt-4 dark:border-neutral-800">
      <Label className="text-xs">Add freelancer stage payable</Label>
      <div className="grid gap-2 sm:grid-cols-4">
        <Select name="freelancerId" defaultValue="" required>
          <option value="" disabled>
            Freelancer
          </option>
          {freelancers.map((freelancer) => (
            <option key={freelancer.id} value={freelancer.id}>
              {freelancer.name}
            </option>
          ))}
        </Select>
        <Select name="stage" defaultValue="DEPOSIT">
          <option value="DEPOSIT">Deposit</option>
          <option value="MIDPOINT">Midpoint</option>
          <option value="BALANCE">Balance</option>
        </Select>
        <Input name="amount" type="number" min="0" step="0.01" placeholder="Amount" required />
        <Input name="dueDate" type="date" />
      </div>
      {state?.error && <p className="text-sm text-rose-600 dark:text-rose-400">{state.error}</p>}
      <Button type="submit" size="sm" variant="secondary" disabled={pending}>
        <Plus className="h-3.5 w-3.5" />
        {pending ? "Adding…" : "Add payable"}
      </Button>
    </form>
  );
}
