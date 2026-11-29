"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { requireAdminAction } from "@/lib/auth/dal";
import { setProfitSharingSettings } from "@/lib/settings";

const settingsSchema = z.object({
  ctoUserId: z.string().trim().optional(),
  defaultSalesModel: z.enum(["OWNER_FLAT", "COMMISSION_ONLY", "SALARIED"]),
});

export type ProfitSharingSettingsFormState = { error: string } | undefined;

export async function updateProfitSharingSettings(
  _prevState: ProfitSharingSettingsFormState,
  formData: FormData,
): Promise<ProfitSharingSettingsFormState> {
  await requireAdminAction();
  const parsed = settingsSchema.safeParse({
    ctoUserId: formData.get("ctoUserId"),
    defaultSalesModel: formData.get("defaultSalesModel"),
  });
  if (!parsed.success) return { error: parsed.error.issues[0]?.message ?? "Invalid settings" };

  await setProfitSharingSettings({
    ctoUserId: parsed.data.ctoUserId || null,
    defaultSalesModel: parsed.data.defaultSalesModel,
  });

  revalidatePath("/system/settings/profit-sharing");
  return undefined;
}
