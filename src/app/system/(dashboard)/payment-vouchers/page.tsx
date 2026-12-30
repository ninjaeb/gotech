import Link from "next/link";
import { Download, Plus, ReceiptText } from "lucide-react";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { getCurrency } from "@/lib/settings";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { EmptyState } from "@/components/ui/empty-state";
import { Input, Label, Select } from "@/components/ui/field";
import { Button, buttonClasses } from "@/components/ui/button";
import { StatCard } from "@/components/ui/stat-card";
import { formatDocumentDate, formatDocumentMoney } from "@/lib/format";
import { withBasePath } from "@/lib/base-path";
import { filtersToQuery, readVoucherFilters, voucherWhere } from "@/lib/payment-vouchers/query";

export default async function PaymentVouchersPage({ searchParams }: { searchParams: Promise<Record<string, string | string[] | undefined>> }) {
  await requireAdmin();
  const filters = readVoucherFilters(await searchParams);
  const where = voucherWhere(filters);
  const [currency, vouchers, count] = await Promise.all([
    getCurrency(),
    db.paymentVoucher.findMany({
      where,
      orderBy: [{ voucherDate: "desc" }, { number: "desc" }],
      take: 200,
      include: { items: { select: { projectOrClient: true }, orderBy: { position: "asc" } } },
    }),
    db.paymentVoucher.count({ where }),
  ]);
  const paidTotal = vouchers.filter((v) => v.status === "ISSUED").reduce((sum, v) => sum + Number(v.total), 0);
  const query = filtersToQuery(filters);
  const filtered = query !== "";

  return (
    <div className="space-y-6">
      <PageHeader
        title="Payment vouchers"
        description="Numbered records of what you pay contractors, with the bank slip attached, ready for your accountant."
        actions={
          <div className="flex gap-2">
            <a href={withBasePath(`/api/payment-vouchers/export${query}`)} className={buttonClasses("secondary")}>
              <Download className="h-4 w-4" /> Export CSV
            </a>
            <Link href="/system/payment-vouchers/new" className={buttonClasses("primary")}>
              <Plus className="h-4 w-4" /> New voucher
            </Link>
          </div>
        }
      />

      <div className="grid gap-4 sm:grid-cols-2">
        <StatCard label={filtered ? "Paid (matching)" : "Paid (all vouchers)"} value={formatDocumentMoney(paidTotal, currency)} icon={ReceiptText} accent="orange" />
        <StatCard label={filtered ? "Matching vouchers" : "Vouchers"} value={count.toString()} icon={ReceiptText} accent="amber" />
      </div>

      <Card>
        <CardBody>
          <form className="grid gap-3 sm:grid-cols-[1fr_1fr_10rem_10rem_9rem_auto] sm:items-end" role="search">
            <div><Label htmlFor="f-payee">Payee</Label><Input id="f-payee" name="payee" defaultValue={filters.payee} placeholder="Name" /></div>
            <div><Label htmlFor="f-project">Project / client</Label><Input id="f-project" name="project" defaultValue={filters.project} /></div>
            <div><Label htmlFor="f-from">From</Label><Input id="f-from" name="from" type="date" defaultValue={filters.from} /></div>
            <div><Label htmlFor="f-to">To</Label><Input id="f-to" name="to" type="date" defaultValue={filters.to} /></div>
            <div>
              <Label htmlFor="f-status">Status</Label>
              <Select id="f-status" name="status" defaultValue={filters.status}>
                <option value="">All</option><option value="ISSUED">Issued</option><option value="VOID">Void</option>
              </Select>
            </div>
            <div className="flex gap-2">
              <Button type="submit" variant="secondary">Filter</Button>
              {filtered && <Link href="/system/payment-vouchers" className={buttonClasses("ghost")}>Clear</Link>}
            </div>
          </form>
        </CardBody>
      </Card>

      <Card>
        <CardBody>
          {vouchers.length === 0 ? (
            <EmptyState title={filtered ? "No vouchers match these filters." : "No payment vouchers yet."} description={filtered ? undefined : "Create one each time you pay a contractor."} />
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead>
                  <tr className="border-b border-slate-200 text-left text-slate-500 dark:border-neutral-800">
                    <th className="py-2 pr-3 font-medium">Voucher</th>
                    <th className="py-2 pr-3 font-medium">Date</th>
                    <th className="py-2 pr-3 font-medium">Payee</th>
                    <th className="py-2 pr-3 font-medium">Project / client</th>
                    <th className="py-2 text-right font-medium">Amount</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-slate-100 dark:divide-neutral-800">
                  {vouchers.map((v) => (
                    <tr key={v.id}>
                      <td className="py-2 pr-3">
                        <Link href={`/system/payment-vouchers/${v.id}`} className="font-medium text-indigo-600 hover:underline dark:text-indigo-400">{v.number}</Link>
                        {v.status === "VOID" && <Badge className="ml-2 bg-rose-100 text-rose-700 dark:bg-rose-950 dark:text-rose-300">Void</Badge>}
                      </td>
                      <td className="py-2 pr-3 whitespace-nowrap">{formatDocumentDate(v.voucherDate)}</td>
                      <td className="py-2 pr-3">{v.payeeName}{v.payeeRole && <span className="text-slate-400"> · {v.payeeRole}</span>}</td>
                      <td className="py-2 pr-3 text-slate-600 dark:text-slate-400">{[...new Set(v.items.map((i) => i.projectOrClient).filter(Boolean))].join(", ")}</td>
                      <td className={`py-2 text-right tabular-nums ${v.status === "VOID" ? "text-slate-400 line-through" : ""}`}>{formatDocumentMoney(v.total.toString(), currency)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
              {count > vouchers.length && <p className="mt-3 text-xs text-slate-400">Showing the latest {vouchers.length} of {count}. Narrow the filters or export the CSV to see all.</p>}
            </div>
          )}
        </CardBody>
      </Card>
    </div>
  );
}
