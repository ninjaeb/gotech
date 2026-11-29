import { requireAdmin } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getProfitSharingSettings } from "@/lib/settings";
import { PageHeader } from "@/components/ui/page-header";
import { Card, CardBody, CardHeader, CardTitle } from "@/components/ui/card";
import { SettingsLinkCard } from "@/components/settings/settings-link-card";
import { ProfitSharingSettingsForm } from "@/components/settings/profit-sharing-settings-form";

export default async function ProfitSharingSettingsPage() {
  await requireAdmin();
  const [settings, users] = await Promise.all([
    getProfitSharingSettings(),
    db.user.findMany({ where: { role: { not: "PARTNER" } }, orderBy: { name: "asc" }, select: { id: true, name: true } }),
  ]);

  return (
    <div className="space-y-6">
      <PageHeader
        breadcrumbs={[{ label: "Settings", href: "/system/settings" }, { label: "Profit sharing" }]}
        title="Profit sharing"
        description="How a won deal's value splits between freelancers, the CTO, sales commission, warranty/overhead buffers, and net profit"
      />
      <Card>
        <CardHeader>
          <CardTitle>Defaults</CardTitle>
        </CardHeader>
        <CardBody>
          <ProfitSharingSettingsForm ctoUserId={settings.ctoUserId} defaultSalesModel={settings.defaultSalesModel} users={users} />
        </CardBody>
      </Card>
      <SettingsLinkCard
        href="/system/settings/profit-sharing/rate-cards"
        title="Rate cards"
        description="The four layer percentages (freelancer budget, CTO fee, warranty, overhead) applied to a won deal's value — one per project type."
      />
      <SettingsLinkCard
        href="/system/settings/profit-sharing/commission-plans"
        title="Commission plans"
        description="Stepped commission bands for each sales model (owner, commission-only rep, salaried rep) — applied to whoever closed the deal."
      />
      <SettingsLinkCard
        href="/system/settings/profit-sharing/freelancers"
        title="Freelancers"
        description="The directory of people paid per-project on a fixed price — no CRM login, just someone a payable can be owed to."
      />
    </div>
  );
}
