import { amountInWords } from "@/lib/payment-vouchers/format";
import { toCents } from "@/lib/documents/money";
import { formatDocumentDate, formatDocumentMoney } from "@/lib/format";
import { cn } from "@/lib/utils";

export type VoucherSheetData = {
  number: string;
  status: "ISSUED" | "VOID";
  voucherDate: Date;
  payeeName: string;
  payeeIcNo: string | null;
  payeeRole: string | null;
  payeeBankName: string | null;
  payeeBankAccountNo: string | null;
  payeeBankAccountName: string | null;
  paymentMethod: string;
  transferDate: Date | null;
  bankReference: string | null;
  total: string;
  notes: string | null;
  voidReason: string | null;
  items: { id: string; description: string; projectOrClient: string | null; amount: string }[];
  attachmentNames: string[];
};

export type VoucherBusiness = { businessName: string; businessRegistrationNo: string | null; businessAddress: string | null; currency: string };

function Row({ label, value }: { label: string; value: React.ReactNode }) {
  return (
    <tr className="border-b border-slate-200 last:border-0">
      <th scope="row" className="w-44 py-1.5 pr-3 text-left align-top font-medium text-slate-500">{label}</th>
      <td className="py-1.5 align-top text-slate-900">{value || <span className="text-slate-300">—</span>}</td>
    </tr>
  );
}

// The voucher as it prints — the same sheet on the voucher page and on the
// print page that "Save as PDF" uses. Laid out after Eugene's template.
export function VoucherSheet({ voucher, business, approverName, className }: { voucher: VoucherSheetData; business: VoucherBusiness; approverName: string; className?: string }) {
  const money = (value: string) => formatDocumentMoney(value, business.currency);
  const bank = [voucher.payeeBankName, voucher.payeeBankAccountName, voucher.payeeBankAccountNo].filter(Boolean).join(" · ");
  return (
    <article className={cn("relative rounded-lg bg-white p-8 text-sm text-slate-800 shadow-sm ring-1 ring-slate-200 print:rounded-none print:p-0 print:shadow-none print:ring-0", className)}>
      {voucher.status === "VOID" && (
        <p className="mb-4 rounded-md bg-rose-50 px-3 py-2 text-sm font-semibold text-rose-700 ring-1 ring-rose-200">
          VOID{voucher.voidReason ? `: ${voucher.voidReason}` : ""}
        </p>
      )}
      <header className="flex flex-wrap items-start justify-between gap-6 border-b border-slate-300 pb-4">
        <div>
          <p className="text-lg font-semibold text-slate-900">{business.businessName || "Your business name (Settings → Billing)"}</p>
          {business.businessRegistrationNo && <p className="text-slate-600">Business registration no.: {business.businessRegistrationNo}</p>}
          {business.businessAddress && <p className="whitespace-pre-line text-slate-600">{business.businessAddress}</p>}
        </div>
        <div className="text-right">
          <h1 className="text-xl font-bold uppercase tracking-wide text-slate-900">Payment voucher</h1>
          <p className="mt-1"><span className="text-slate-500">Voucher no.</span> <span className="font-semibold">{voucher.number}</span></p>
          <p><span className="text-slate-500">Date</span> {formatDocumentDate(voucher.voucherDate)}</p>
        </div>
      </header>

      <section className="mt-5">
        <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Paid to</h2>
        <table className="w-full"><tbody>
          <Row label="Name" value={voucher.payeeName} />
          <Row label="IC no." value={voucher.payeeIcNo} />
          <Row label="Role" value={voucher.payeeRole} />
          <Row label="Bank and account" value={bank} />
        </tbody></table>
      </section>

      <section className="mt-5">
        <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Payment details</h2>
        <table className="w-full border-collapse">
          <thead>
            <tr className="border-b border-slate-300 text-left text-slate-500">
              <th className="py-1.5 pr-3 font-medium">Description</th>
              <th className="py-1.5 pr-3 font-medium">Project / client</th>
              <th className="py-1.5 text-right font-medium">Amount ({business.currency})</th>
            </tr>
          </thead>
          <tbody>
            {voucher.items.map((item) => (
              <tr key={item.id} className="border-b border-slate-200 align-top">
                <td className="whitespace-pre-line py-1.5 pr-3">{item.description}</td>
                <td className="py-1.5 pr-3">{item.projectOrClient}</td>
                <td className="py-1.5 text-right tabular-nums">{money(item.amount)}</td>
              </tr>
            ))}
            <tr className="font-semibold">
              <td className="py-2 pr-3" colSpan={2}>Total</td>
              <td className="py-2 text-right tabular-nums">{money(voucher.total)}</td>
            </tr>
          </tbody>
        </table>
        <p className="mt-2"><span className="text-slate-500">Amount in words:</span> <span className="font-medium">{amountInWords(toCents(voucher.total))}</span></p>
      </section>

      <section className="mt-5">
        <h2 className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">How it was paid</h2>
        <table className="w-full"><tbody>
          <Row label="Method" value={voucher.paymentMethod} />
          <Row label="Transfer date" value={voucher.transferDate ? formatDocumentDate(voucher.transferDate) : null} />
          <Row label="Bank reference no." value={voucher.bankReference} />
          <Row label="Supporting documents" value={voucher.attachmentNames.join(", ")} />
          {voucher.notes && <Row label="Notes" value={<span className="whitespace-pre-line">{voucher.notes}</span>} />}
        </tbody></table>
      </section>

      <section className="mt-8 grid grid-cols-2 gap-8 break-inside-avoid">
        {[
          { title: "Approved by", name: approverName },
          { title: "Received by", name: voucher.payeeName },
        ].map((sig) => (
          <div key={sig.title}>
            <h2 className="text-xs font-semibold uppercase tracking-wide text-slate-500">{sig.title}</h2>
            <div className="mt-12 border-b border-slate-400" aria-hidden="true" />
            <p className="mt-1">Signature</p>
            <p className="mt-2"><span className="text-slate-500">Name:</span> {sig.name}</p>
            <p className="mt-1"><span className="text-slate-500">Date:</span></p>
          </div>
        ))}
      </section>
    </article>
  );
}
