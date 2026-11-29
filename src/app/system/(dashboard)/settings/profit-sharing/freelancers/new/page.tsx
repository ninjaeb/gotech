import { requireAdmin } from "@/lib/auth/dal";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { FreelancerForm } from "@/components/settings/freelancer-form";

export default async function NewFreelancerPage() {
  await requireAdmin();

  return (
    <div>
      <PageHeader
        breadcrumbs={[
          { label: "Settings", href: "/system/settings" },
          { label: "Profit sharing", href: "/system/settings/profit-sharing" },
          { label: "Freelancers", href: "/system/settings/profit-sharing/freelancers" },
          { label: "New" },
        ]}
        title="Add freelancer"
      />
      <Card>
        <CardBody>
          <FreelancerForm />
        </CardBody>
      </Card>
    </div>
  );
}
