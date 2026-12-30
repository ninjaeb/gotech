"use client";

import { useActionState, useMemo, useState } from "react";
import { Plus, Trash2 } from "lucide-react";
import { createPaymentVoucher, updatePaymentVoucher, type PaymentVoucherFormState } from "@/app/actions/payment-vouchers";
import { Label, Input, Select, Textarea, RequiredMark } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { amountInWords, sumItemCents, MAX_LINE_ITEMS } from "@/lib/payment-vouchers/format";
import { MONEY_RE } from "@/lib/documents/money";

export type PayeeOption = {
  key: string;
  label: string;
  payeeName: string;
  payeeIcNo?: string | null;
  payeeRole?: string | null;
  payeeBankName?: string | null;
  payeeBankAccountNo?: string | null;
  payeeBankAccountName?: string | null;
  contactId?: string | null;
  freelancerId?: string | null;
};

export type VoucherFormValues = {
  id: string;
  voucherDate: string;
  payeeName: string;
  payeeIcNo: string | null;
  payeeRole: string | null;
  payeeBankName: string | null;
  payeeBankAccountNo: string | null;
  payeeBankAccountName: string | null;
  paymentMethod: string;
  transferDate: string;
  bankReference: string | null;
  notes: string | null;
  contactId: string | null;
  freelancerId: string | null;
  items: { description: string; projectOrClient: string | null; amount: string }[];
};

type Line = { key: number; description: string; projectOrClient: string; amount: string };
type Payee = Omit<PayeeOption, "key" | "label">;


export function VoucherForm({
  voucher,
  today,
  payeeOptions,
  contactOptions,
  projectSuggestions,
  currency,
}: {
  voucher?: VoucherFormValues;
  today: string;
  payeeOptions: PayeeOption[];
  contactOptions: { id: string; label: string }[];
  projectSuggestions: string[];
  currency: string;
}) {
  const action = voucher ? updatePaymentVoucher.bind(null, voucher.id) : createPaymentVoucher;
  const [state, formAction, pending] = useActionState<PaymentVoucherFormState, FormData>(action, undefined);

  const [payee, setPayee] = useState<Payee>({
    payeeName: voucher?.payeeName ?? "",
    payeeIcNo: voucher?.payeeIcNo ?? "",
    payeeRole: voucher?.payeeRole ?? "",
    payeeBankName: voucher?.payeeBankName ?? "",
    payeeBankAccountNo: voucher?.payeeBankAccountNo ?? "",
    payeeBankAccountName: voucher?.payeeBankAccountName ?? "",
    contactId: voucher?.contactId ?? "",
    freelancerId: voucher?.freelancerId ?? "",
  });
  const [lines, setLines] = useState<Line[]>(() =>
    voucher?.items.length
      ? voucher.items.map((item, i) => ({ key: i, description: item.description, projectOrClient: item.projectOrClient ?? "", amount: item.amount }))
      : [{ key: 0, description: "", projectOrClient: "", amount: "" }],
  );
  const [nextKey, setNextKey] = useState(lines.length);

  const totalCents = useMemo(() => {
    const valid = lines.map((l) => l.amount.replace(/,/g, "").trim()).filter((a) => MONEY_RE.test(a));
    return sumItemCents(valid);
  }, [lines]);

  function fillFrom(key: string) {
    const option = payeeOptions.find((o) => o.key === key);
    if (!option) return;
    setPayee({
      payeeName: option.payeeName,
      payeeIcNo: option.payeeIcNo ?? "",
      payeeRole: option.payeeRole ?? "",
      payeeBankName: option.payeeBankName ?? "",
      payeeBankAccountNo: option.payeeBankAccountNo ?? "",
      payeeBankAccountName: option.payeeBankAccountName ?? "",
      contactId: option.contactId ?? "",
      freelancerId: option.freelancerId ?? "",
    });
  }

  const set = (field: keyof Payee) => (event: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
    setPayee((p) => ({ ...p, [field]: event.target.value }));

  function updateLine(key: number, field: keyof Omit<Line, "key">, value: string) {
    setLines((current) => current.map((l) => (l.key === key ? { ...l, [field]: value } : l)));
  }

  return (
    <form action={formAction} className="space-y-6">
      {state?.error && (
        <p role="alert" className="rounded-md bg-rose-50 px-3 py-2 text-sm text-rose-700 ring-1 ring-rose-200 dark:bg-rose-950/40 dark:text-rose-300 dark:ring-rose-900">
          {state.error}
        </p>
      )}

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="voucherDate">Voucher date<RequiredMark /></Label>
          <Input id="voucherDate" name="voucherDate" type="date" required defaultValue={voucher?.voucherDate ?? today} />
          {!voucher && <p className="mt-1 text-xs text-slate-400">The voucher number (PV-year-number) is given when you save.</p>}
        </div>
      </div>

      <fieldset className="space-y-4">
        <legend className="text-sm font-semibold text-slate-800 dark:text-slate-200">Paid to</legend>
        {payeeOptions.length > 0 && (
          <div>
            <Label htmlFor="fillPayee">Fill from a saved payee</Label>
            <Select id="fillPayee" defaultValue="" onChange={(e) => fillFrom(e.target.value)}>
              <option value="">Choose a freelancer or an earlier payee…</option>
              {payeeOptions.map((o) => (
                <option key={o.key} value={o.key}>{o.label}</option>
              ))}
            </Select>
          </div>
        )}
        <div className="grid gap-4 sm:grid-cols-2">
          {(
            [
              ["payeeName", "Name", true, ""],
              ["payeeIcNo", "IC no.", false, "e.g. 900101-14-5678"],
              ["payeeRole", "Role", false, "e.g. CTO, Developer, Sales"],
              ["payeeBankName", "Bank", false, "e.g. Maybank"],
              ["payeeBankAccountName", "Account name", false, ""],
              ["payeeBankAccountNo", "Account no.", false, ""],
            ] as const
          ).map(([field, label, required, placeholder]) => (
            <div key={field}>
              <Label htmlFor={field}>{label}{required && <RequiredMark />}</Label>
              <Input id={field} name={field} required={required} placeholder={placeholder} value={payee[field] ?? ""} onChange={set(field)} autoComplete="off" />
            </div>
          ))}
          <div>
            <Label htmlFor="contactId">Link to CRM contact</Label>
            <Select id="contactId" name="contactId" value={payee.contactId ?? ""} onChange={set("contactId")}>
              <option value="">Not linked</option>
              {contactOptions.map((c) => (
                <option key={c.id} value={c.id}>{c.label}</option>
              ))}
            </Select>
          </div>
          <input type="hidden" name="freelancerId" value={payee.freelancerId ?? ""} />
        </div>
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="text-sm font-semibold text-slate-800 dark:text-slate-200">Payment details</legend>
        <datalist id="voucherProjects">
          {projectSuggestions.map((p) => <option key={p} value={p} />)}
        </datalist>
        {lines.map((line, index) => (
          <div key={line.key} className="grid gap-2 rounded-md p-3 ring-1 ring-slate-200 sm:grid-cols-[1fr_14rem_9rem_auto] sm:items-end dark:ring-neutral-800">
            <div>
              <Label htmlFor={`desc-${line.key}`}>Description {index + 1}</Label>
              <Input id={`desc-${line.key}`} name="itemDescription" value={line.description} onChange={(e) => updateLine(line.key, "description", e.target.value)} placeholder="e.g. Development work" />
            </div>
            <div>
              <Label htmlFor={`proj-${line.key}`}>Project / client</Label>
              <Input id={`proj-${line.key}`} name="itemProject" list="voucherProjects" value={line.projectOrClient} onChange={(e) => updateLine(line.key, "projectOrClient", e.target.value)} placeholder="e.g. Corporate Synergy" />
            </div>
            <div>
              <Label htmlFor={`amt-${line.key}`}>Amount ({currency})</Label>
              <Input id={`amt-${line.key}`} name="itemAmount" inputMode="decimal" value={line.amount} onChange={(e) => updateLine(line.key, "amount", e.target.value)} placeholder="0.00" />
            </div>
            <Button type="button" variant="ghost" size="sm" aria-label={`Remove line ${index + 1}`} disabled={lines.length === 1} onClick={() => setLines((c) => c.filter((l) => l.key !== line.key))}>
              <Trash2 className="h-4 w-4" />
            </Button>
          </div>
        ))}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <Button type="button" variant="secondary" size="sm" disabled={lines.length >= MAX_LINE_ITEMS} onClick={() => { setLines((c) => [...c, { key: nextKey, description: "", projectOrClient: "", amount: "" }]); setNextKey((k) => k + 1); }}>
            <Plus className="h-4 w-4" /> Add a line
          </Button>
          <div className="text-right text-sm">
            <p className="font-semibold text-slate-900 dark:text-slate-100" data-testid="voucher-total">Total: {currency} {(totalCents / 100).toLocaleString("en-MY", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</p>
            <p className="text-xs text-slate-500">{amountInWords(totalCents)}</p>
          </div>
        </div>
      </fieldset>

      <fieldset className="grid gap-4 sm:grid-cols-3">
        <legend className="mb-2 text-sm font-semibold text-slate-800 dark:text-slate-200">How it was paid</legend>
        <div>
          <Label htmlFor="paymentMethod">Method</Label>
          <Input id="paymentMethod" name="paymentMethod" defaultValue={voucher?.paymentMethod ?? "Bank transfer"} list="voucherMethods" />
          <datalist id="voucherMethods"><option value="Bank transfer" /><option value="DuitNow" /><option value="Cheque" /><option value="Cash" /></datalist>
        </div>
        <div>
          <Label htmlFor="transferDate">Transfer date</Label>
          <Input id="transferDate" name="transferDate" type="date" defaultValue={voucher?.transferDate ?? ""} />
        </div>
        <div>
          <Label htmlFor="bankReference">Bank reference no.</Label>
          <Input id="bankReference" name="bankReference" defaultValue={voucher?.bankReference ?? ""} />
        </div>
      </fieldset>

      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="attachments">Bank slip or invoice</Label>
          <input id="attachments" name="attachments" type="file" multiple accept="application/pdf,image/png,image/jpeg,image/webp" className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium dark:text-slate-300 dark:file:bg-neutral-800" />
          <p className="mt-1 text-xs text-slate-400">PDF, PNG, JPG or WEBP, up to 5 MB each.</p>
        </div>
        <div>
          <Label htmlFor="notes">Notes</Label>
          <Textarea id="notes" name="notes" rows={3} defaultValue={voucher?.notes ?? ""} />
        </div>
      </div>

      <div className="flex justify-end">
        <Button type="submit" disabled={pending}>{pending ? "Saving…" : voucher ? "Save changes" : "Save voucher"}</Button>
      </div>
    </form>
  );
}

