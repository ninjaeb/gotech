import { requireAdmin } from "@/lib/auth/dal";
import { getBillingSettings } from "@/lib/settings";
import { orgToday, toDateInput } from "@/lib/documents/dates";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { VoucherForm } from "@/components/payment-vouchers/voucher-form";
import { loadVoucherFormOptions } from "@/lib/payment-vouchers/form-options";

export default async function NewPaymentVoucherPage() {
  await requireAdmin();
  const [settings, options] = await Promise.all([getBillingSettings(), loadVoucherFormOptions()]);
  return (
    <div className="space-y-6">
      <PageHeader title="New payment voucher" breadcrumbs={[{ label: "Payment vouchers", href: "/system/payment-vouchers" }, { label: "New" }]} />
      <Card>
        <CardBody>
          <VoucherForm today={toDateInput(orgToday(settings.utcOffsetMinutes))} currency={settings.currency} {...options} />
        </CardBody>
      </Card>
    </div>
  );
}
