import { notFound, redirect } from "next/navigation";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { getBillingSettings } from "@/lib/settings";
import { orgToday, toDateInput } from "@/lib/documents/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { VoucherForm } from "@/components/payment-vouchers/voucher-form";
import { loadVoucherFormOptions } from "@/lib/payment-vouchers/form-options";

export default async function EditPaymentVoucherPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const [settings, options, voucher] = await Promise.all([
    getBillingSettings(),
    loadVoucherFormOptions(),
    db.paymentVoucher.findUnique({ where: { id }, include: { items: { orderBy: { position: "asc" } } } }),
  ]);
  if (!voucher) notFound();
  if (voucher.status === "VOID") redirect(`/system/payment-vouchers/${id}`);
  return (
    <div className="space-y-6">
      <PageHeader title={`Edit ${voucher.number}`} breadcrumbs={[{ label: "Payment vouchers", href: "/system/payment-vouchers" }, { label: voucher.number, href: `/system/payment-vouchers/${id}` }, { label: "Edit" }]} />
      <Card>
        <CardBody>
          <VoucherForm
            today={toDateInput(orgToday(settings.utcOffsetMinutes))}
            currency={settings.currency}
            {...options}
            voucher={{
              ...voucher,
              voucherDate: toDateInput(voucher.voucherDate),
              transferDate: toDateInput(voucher.transferDate),
              items: voucher.items.map((i) => ({ description: i.description, projectOrClient: i.projectOrClient, amount: i.amount.toString() })),
            }}
          />
        </CardBody>
      </Card>
    </div>
  );
}
