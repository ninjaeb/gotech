import "server-only";

import type { Prisma } from "@/generated/prisma/client";
import { toDateOnly } from "@/lib/documents/dates";

export type VoucherFilters = { payee: string; project: string; from: string; to: string; status: string };

export function readVoucherFilters(params: Record<string, string | string[] | undefined>): VoucherFilters {
  const one = (key: string) => {
    const value = params[key];
    return (Array.isArray(value) ? value[0] : value ?? "").trim().slice(0, 191);
  };
  const status = one("status");
  return {
    payee: one("payee"),
    project: one("project"),
    from: toDateOnly(one("from")) ? one("from") : "",
    to: toDateOnly(one("to")) ? one("to") : "",
    status: status === "ISSUED" || status === "VOID" ? status : "",
  };
}

export function voucherWhere(filters: VoucherFilters): Prisma.PaymentVoucherWhereInput {
  const where: Prisma.PaymentVoucherWhereInput = {};
  if (filters.payee) where.payeeName = { contains: filters.payee };
  if (filters.project) where.items = { some: { projectOrClient: { contains: filters.project } } };
  const from = toDateOnly(filters.from);
  const to = toDateOnly(filters.to);
  if (from || to) where.voucherDate = { ...(from ? { gte: from } : {}), ...(to ? { lte: to } : {}) };
  if (filters.status === "ISSUED" || filters.status === "VOID") where.status = filters.status;
  return where;
}

export function filtersToQuery(filters: VoucherFilters): string {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(filters)) if (value) params.set(key, value);
  const text = params.toString();
  return text ? `?${text}` : "";
}

export const VOUCHER_DETAIL_INCLUDE = {
  items: { orderBy: { position: "asc" } },
  attachments: { orderBy: { createdAt: "asc" }, select: { id: true, fileName: true, mimeType: true, size: true, createdAt: true } },
  contact: { select: { id: true, firstName: true, lastName: true } },
  freelancer: { select: { id: true, name: true } },
  createdBy: { select: { name: true } },
} satisfies Prisma.PaymentVoucherInclude;
