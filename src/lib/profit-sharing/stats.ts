import "server-only";
import { db } from "@/lib/db";

export type ProfitStats = {
  netProfitYtd: number;
  netProfitAllTime: number;
  dealValueYtd: number;
  owed: number; // PENDING + DUE payables, not yet paid
  held: number; // warranty/overhead buffers not yet released
  paidYtd: number;
  owedByPayee: { name: string; amount: number }[];
};

// Mirrors getPartnerStats in src/lib/referrals.ts — one rollup function the
// dashboard page calls for its stat tiles, with the recent-allocations
// table itself queried directly in the page the way referrals/page.tsx
// queries its own partner/withdrawal lists alongside getPartnerStats.
export async function getProfitStats(): Promise<ProfitStats> {
  const startOfYear = new Date(new Date().getFullYear(), 0, 1);

  const [allocationsYtd, allocationsAllTime, payables] = await Promise.all([
    db.projectAllocation.aggregate({
      where: { allocatedAt: { gte: startOfYear } },
      _sum: { netProfitAmount: true, allocatedDealValue: true },
    }),
    db.projectAllocation.aggregate({ _sum: { netProfitAmount: true } }),
    db.payable.findMany({
      select: {
        status: true,
        amount: true,
        paidAmount: true,
        paidAt: true,
        payee: { select: { name: true } },
        freelancer: { select: { name: true } },
      },
    }),
  ]);

  const stats: ProfitStats = {
    netProfitYtd: Number(allocationsYtd._sum.netProfitAmount ?? 0),
    netProfitAllTime: Number(allocationsAllTime._sum.netProfitAmount ?? 0),
    dealValueYtd: Number(allocationsYtd._sum.allocatedDealValue ?? 0),
    owed: 0,
    held: 0,
    paidYtd: 0,
    owedByPayee: [],
  };

  const owedByPayeeMap = new Map<string, number>();
  for (const payable of payables) {
    const amount = Number(payable.amount);
    if (payable.status === "PENDING" || payable.status === "DUE") {
      stats.owed += amount;
      const name = payable.payee?.name ?? payable.freelancer?.name ?? "Unassigned";
      owedByPayeeMap.set(name, (owedByPayeeMap.get(name) ?? 0) + amount);
    } else if (payable.status === "HELD") {
      stats.held += amount;
    } else if (payable.status === "PAID" && payable.paidAt && payable.paidAt >= startOfYear) {
      stats.paidYtd += Number(payable.paidAmount ?? payable.amount);
    }
  }
  stats.owedByPayee = Array.from(owedByPayeeMap.entries())
    .map(([name, amount]) => ({ name, amount }))
    .sort((a, b) => b.amount - a.amount);

  return stats;
}
