import Link from "next/link";
import { notFound } from "next/navigation";
import { FileText, Pencil, Printer, Trash2 } from "lucide-react";
import { requireAdmin } from "@/lib/auth/dal";
import { voidPaymentVoucher, uploadPaymentVoucherFiles, removePaymentVoucherFile } from "@/app/actions/payment-vouchers";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { Button, buttonClasses } from "@/components/ui/button";
import { ConfirmSubmitButton } from "@/components/ui/confirm-submit-button";
import { Input, Label } from "@/components/ui/field";
import { VoucherSheet } from "@/components/payment-vouchers/voucher-sheet";
import { loadVoucherForSheet } from "@/lib/payment-vouchers/sheet";
import { MAX_UPLOADS_PER_VOUCHER } from "@/lib/payment-vouchers/format";
import { withBasePath } from "@/lib/base-path";
import { fullName, formatDateTime } from "@/lib/format";

export default async function PaymentVoucherPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const loaded = await loadVoucherForSheet(id);
  if (!loaded) notFound();
  const { voucher, sheet, business, approverName } = loaded;
  const isVoid = voucher.status === "VOID";

  return (
    <div className="space-y-6">
      <PageHeader
        title={voucher.number}
        breadcrumbs={[{ label: "Payment vouchers", href: "/system/payment-vouchers" }, { label: voucher.number }]}
        actions={
          <div className="flex flex-wrap gap-2">
            <a href={withBasePath(`/pv/${voucher.id}/print`)} target="_blank" rel="noopener noreferrer" className={buttonClasses("secondary")}>
              <Printer className="h-4 w-4" /> Print / Save PDF
            </a>
            {!isVoid && (
              <Link href={`/system/payment-vouchers/${voucher.id}/edit`} className={buttonClasses("primary")}>
                <Pencil className="h-4 w-4" /> Edit
              </Link>
            )}
          </div>
        }
      />

      <div className="grid gap-6 lg:grid-cols-[1fr_20rem]">
        <VoucherSheet voucher={sheet} business={business} approverName={approverName} className="dark:bg-white" />

        <div className="space-y-6">
          <Card>
            <CardHeader><CardTitle>Bank slip and invoice</CardTitle></CardHeader>
            <CardBody className="space-y-3 text-sm">
              {voucher.attachments.length === 0 ? (
                <p className="text-slate-500">No files yet.</p>
              ) : (
                <ul className="space-y-2">
                  {voucher.attachments.map((a) => (
                    <li key={a.id} className="flex items-center justify-between gap-2">
                      <a href={withBasePath(`/api/payment-vouchers/attachments/${a.id}`)} target="_blank" rel="noopener noreferrer" className="flex min-w-0 items-center gap-1.5 text-indigo-600 hover:underline dark:text-indigo-400">
                        <FileText className="h-4 w-4 shrink-0" /><span className="truncate">{a.fileName}</span>
                      </a>
                      <form action={removePaymentVoucherFile.bind(null, a.id)}>
                        <ConfirmSubmitButton confirmMessage={`Remove ${a.fileName} from this voucher?`} variant="ghost" size="sm">
                          <Trash2 className="h-4 w-4" /><span className="sr-only">Remove {a.fileName}</span>
                        </ConfirmSubmitButton>
                      </form>
                    </li>
                  ))}
                </ul>
              )}
              {voucher.attachments.length < MAX_UPLOADS_PER_VOUCHER && (
                <form action={uploadPaymentVoucherFiles.bind(null, voucher.id)} className="space-y-2">
                  <Label htmlFor="attachments">Add a file</Label>
                  <input id="attachments" name="attachments" type="file" multiple accept="application/pdf,image/png,image/jpeg,image/webp" className="block w-full text-sm text-slate-600 file:mr-3 file:rounded-md file:border-0 file:bg-slate-100 file:px-3 file:py-2 file:text-sm file:font-medium dark:text-slate-300 dark:file:bg-neutral-800" />
                  <p className="text-xs text-slate-400">PDF, PNG, JPG or WEBP, up to 5 MB each.</p>
                  <Button type="submit" variant="secondary" size="sm">Upload</Button>
                </form>
              )}
            </CardBody>
          </Card>

          <Card>
            <CardHeader><CardTitle>Record</CardTitle></CardHeader>
            <CardBody className="space-y-1 text-sm text-slate-600 dark:text-slate-400">
              <p>Created {formatDateTime(voucher.createdAt)}{voucher.createdBy ? ` by ${voucher.createdBy.name}` : ""}</p>
              {voucher.contact && (
                <p>CRM contact: <Link href={`/system/contacts/${voucher.contact.id}`} className="text-indigo-600 hover:underline dark:text-indigo-400">{fullName(voucher.contact.firstName, voucher.contact.lastName)}</Link></p>
              )}
              {voucher.freelancer && <p>Freelancer: {voucher.freelancer.name}</p>}
              {isVoid && voucher.voidedAt && <p className="text-rose-600">Voided {formatDateTime(voucher.voidedAt)}</p>}
            </CardBody>
          </Card>

          {!isVoid && (
            <Card>
              <CardHeader><CardTitle>Void this voucher</CardTitle></CardHeader>
              <CardBody>
                <form action={voidPaymentVoucher.bind(null, voucher.id)} className="space-y-2 text-sm">
                  <p className="text-slate-500">The number stays used and the voucher stays on record, marked void.</p>
                  <Label htmlFor="reason">Reason</Label>
                  <Input id="reason" name="reason" required maxLength={1000} placeholder="e.g. Entered twice" />
                  <ConfirmSubmitButton confirmMessage={`Mark ${voucher.number} as void? This can't be undone.`}>Mark void</ConfirmSubmitButton>
                </form>
              </CardBody>
            </Card>
          )}
        </div>
      </div>
    </div>
  );
}
