import "server-only";

import { db } from "@/lib/db";
import { fullName } from "@/lib/format";
import type { PayeeOption } from "@/components/payment-vouchers/voucher-form";

// Everything the voucher form offers to pick from: active freelancers (with
// their saved bank details), each earlier payee's latest details, CRM
// contacts to link to, and project/client names already used.
export async function loadVoucherFormOptions() {
  const [freelancers, recent, contacts, projects, itemProjects] = await Promise.all([
    db.freelancer.findMany({
      where: { archivedAt: null },
      orderBy: { name: "asc" },
      select: { id: true, name: true, bankName: true, bankAccountNo: true, bankAccountName: true },
    }),
    db.paymentVoucher.findMany({
      orderBy: { createdAt: "desc" },
      take: 200,
      select: { payeeName: true, payeeIcNo: true, payeeRole: true, payeeBankName: true, payeeBankAccountNo: true, payeeBankAccountName: true, contactId: true, freelancerId: true },
    }),
    db.contact.findMany({
      orderBy: [{ firstName: "asc" }, { lastName: "asc" }],
      take: 2000,
      select: { id: true, firstName: true, lastName: true, company: { select: { name: true } } },
    }),
    db.project.findMany({ orderBy: { createdAt: "desc" }, take: 200, select: { name: true } }),
    db.paymentVoucherItem.findMany({ where: { projectOrClient: { not: null } }, distinct: ["projectOrClient"], take: 200, select: { projectOrClient: true } }),
  ]);

  const payeeOptions: PayeeOption[] = [];
  const seen = new Set<string>();
  for (const v of recent) {
    const key = v.payeeName.trim().toLowerCase();
    if (seen.has(key)) continue;
    seen.add(key);
    payeeOptions.push({ key: `prev:${payeeOptions.length}`, label: `${v.payeeName}${v.payeeRole ? ` (${v.payeeRole})` : ""} · earlier voucher`, ...v });
  }
  for (const f of freelancers) {
    payeeOptions.push({
      key: `fl:${f.id}`,
      label: `${f.name} · freelancer`,
      payeeName: f.name,
      payeeBankName: f.bankName,
      payeeBankAccountNo: f.bankAccountNo,
      payeeBankAccountName: f.bankAccountName,
      freelancerId: f.id,
    });
  }

  const contactOptions = contacts.map((c) => ({ id: c.id, label: `${fullName(c.firstName, c.lastName)}${c.company?.name ? ` · ${c.company.name}` : ""}` }));
  const projectSuggestions = [...new Set([...itemProjects.map((p) => p.projectOrClient!).filter(Boolean), ...projects.map((p) => p.name)])].slice(0, 300);

  return { payeeOptions, contactOptions, projectSuggestions };
}
