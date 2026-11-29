"use client";

import { useActionState } from "react";
import { updateProfitSharingSettings } from "@/app/actions/profit-sharing-settings";
import { Label, Select } from "@/components/ui/field";
import { Button } from "@/components/ui/button";
import { useActionToast } from "@/components/ui/toast";

const SALES_MODEL_LABEL: Record<string, string> = {
  OWNER_FLAT: "Owner (flat rate)",
  COMMISSION_ONLY: "Commission-only rep",
  SALARIED: "Salaried rep",
};

export function ProfitSharingSettingsForm({
  ctoUserId,
  defaultSalesModel,
  users,
}: {
  ctoUserId: string | null;
  defaultSalesModel: string;
  users: { id: string; name: string }[];
}) {
  const [state, formAction, pending] = useActionState(updateProfitSharingSettings, undefined);
  useActionToast(state, "Saved.", { toastErrors: false });

  return (
    <form action={formAction} className="space-y-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <div>
          <Label htmlFor="ctoUserId">CTO</Label>
          <Select id="ctoUserId" name="ctoUserId" defaultValue={ctoUserId ?? ""}>
            <option value="">Not set</option>
            {users.map((user) => (
              <option key={user.id} value={user.id}>
                {user.name}
              </option>
            ))}
          </Select>
          <p className="mt-1 text-xs text-slate-400">Who every won deal&apos;s CTO fee payable is owed to.</p>
        </div>
        <div>
          <Label htmlFor="defaultSalesModel">Default sales commission model</Label>
          <Select id="defaultSalesModel" name="defaultSalesModel" defaultValue={defaultSalesModel}>
            {Object.entries(SALES_MODEL_LABEL).map(([value, label]) => (
              <option key={value} value={value}>
                {label}
              </option>
            ))}
          </Select>
          <p className="mt-1 text-xs text-slate-400">
            Used when a deal&apos;s owner has no model of their own set (Settings → Team).
          </p>
        </div>
      </div>
      {state && "error" in state && <p className="text-sm text-rose-600 dark:text-rose-400">{state.error}</p>}
      <Button type="submit" disabled={pending}>
        {pending ? "Saving…" : "Save"}
      </Button>
    </form>
  );
}
