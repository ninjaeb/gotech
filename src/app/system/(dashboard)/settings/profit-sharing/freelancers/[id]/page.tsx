import { notFound } from "next/navigation";
import { db } from "@/lib/db";
import { requireAdmin } from "@/lib/auth/dal";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody } from "@/components/ui/card";
import { FreelancerForm } from "@/components/settings/freelancer-form";

export default async function EditFreelancerPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const freelancer = await db.freelancer.findUnique({ where: { id } });
  if (!freelancer) notFound();

  return (
    <div>
      <PageHeader
        breadcrumbs={[
          { label: "Settings", href: "/system/settings" },
          { label: "Profit sharing", href: "/system/settings/profit-sharing" },
          { label: "Freelancers", href: "/system/settings/profit-sharing/freelancers" },
          { label: freelancer.name },
        ]}
        title={freelancer.name}
      />
      <Card>
        <CardBody>
          <FreelancerForm freelancer={freelancer} />
        </CardBody>
      </Card>
    </div>
  );
}
