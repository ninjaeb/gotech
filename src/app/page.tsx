import { redirect } from "next/navigation";
import { IS_STAGING } from "@/lib/base-path";

// The proxy (src/proxy.ts) normally answers "/" itself, sending visitors to
// the directory. A staging copy's own root (crm.gotka.com/staging) can reach
// the app without passing through that redirect, so it lands here instead:
// staff go straight to the CRM, everyone else to the directory as on live.
export default function RootPage() {
  redirect(IS_STAGING ? "/system" : "/en/business");
}
