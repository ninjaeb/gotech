import { requireAdmin } from "@/lib/auth/dal";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { RateCardForm } from "@/components/settings/rate-card-form";

export default async function NewRateCardPage() {
  await requireAdmin();

  return (
    <div>
      <PageHeader
        breadcrumbs={[
          { label: "Settings", href: "/system/settings" },
          { label: "Profit sharing", href: "/system/settings/profit-sharing" },
          { label: "Rate cards", href: "/system/settings/profit-sharing/rate-cards" },
          { label: "New" },
        ]}
        title="New rate card"
      />
      <Card>
        <CardBody>
          <RateCardForm />
        </CardBody>
      </Card>
    </div>
  );
}
