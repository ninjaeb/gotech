import "server-only";

import { db } from "@/lib/db";
import { getBillingSettings } from "@/lib/settings";
import { VOUCHER_DETAIL_INCLUDE } from "@/lib/payment-vouchers/query";
import type { VoucherBusiness, VoucherSheetData } from "@/components/payment-vouchers/voucher-sheet";

// The approver line defaults to the business owner named on the template.
const DEFAULT_APPROVER = "Eugene Boon";

export async function loadVoucherForSheet(id: string) {
  const [settings, voucher] = await Promise.all([
    getBillingSettings(),
    db.paymentVoucher.findUnique({ where: { id }, include: VOUCHER_DETAIL_INCLUDE }),
  ]);
  if (!voucher) return null;
  const sheet: VoucherSheetData = {
    ...voucher,
    total: voucher.total.toString(),
    items: voucher.items.map((i) => ({ id: i.id, description: i.description, projectOrClient: i.projectOrClient, amount: i.amount.toString() })),
    attachmentNames: voucher.attachments.map((a) => a.fileName),
  };
  const business: VoucherBusiness = {
    businessName: settings.businessName,
    businessRegistrationNo: settings.businessRegistrationNo,
    businessAddress: settings.businessAddress,
    currency: settings.currency,
  };
  return { voucher, sheet, business, approverName: DEFAULT_APPROVER };
}
