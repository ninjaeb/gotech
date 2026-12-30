import { NextResponse, type NextRequest } from "next/server";
import { verifySession } from "@/lib/auth/dal";
import { db } from "@/lib/db";
import { getCurrency } from "@/lib/settings";
import { csvField } from "@/lib/payment-vouchers/format";
import { readVoucherFilters, voucherWhere } from "@/lib/payment-vouchers/query";
import { toDateInput } from "@/lib/documents/dates";

// CSV of the vouchers matching the list page's filters — one row per line
// item, so an accountant can total by project. Admins only.
export async function GET(request: NextRequest) {
  let userId: string;
  try {
    ({ userId } = await verifySession());
  } catch {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (user?.role !== "ADMIN") return NextResponse.json({ error: "Admins only." }, { status: 403 });

  const filters = readVoucherFilters(Object.fromEntries(request.nextUrl.searchParams));
  const [currency, vouchers] = await Promise.all([
    getCurrency(),
    db.paymentVoucher.findMany({
      where: voucherWhere(filters),
      orderBy: [{ voucherDate: "asc" }, { number: "asc" }],
      include: { items: { orderBy: { position: "asc" } }, _count: { select: { attachments: true } } },
    }),
  ]);

  const header = ["Voucher no.", "Status", "Voucher date", "Payee", "IC no.", "Role", "Bank", "Account name", "Account no.", "Description", "Project / client", `Line amount (${currency})`, `Voucher total (${currency})`, "Payment method", "Transfer date", "Bank reference", "Files attached", "Void reason"];
  const rows = [header.map(csvField).join(",")];
  for (const v of vouchers) {
    for (const item of v.items) {
      rows.push(
        [v.number, v.status, toDateInput(v.voucherDate), v.payeeName, v.payeeIcNo, v.payeeRole, v.payeeBankName, v.payeeBankAccountName, v.payeeBankAccountNo, item.description, item.projectOrClient, item.amount.toString(), v.total.toString(), v.paymentMethod, toDateInput(v.transferDate), v.bankReference, v._count.attachments, v.voidReason]
          .map(csvField)
          .join(","),
      );
    }
  }

  const stamp = new Date().toISOString().slice(0, 10);
  // BOM so Excel opens the UTF-8 file with the right characters.
  return new NextResponse(`\uFEFF${rows.join("\r\n")}\r\n`, {
    headers: {
      "Content-Type": "text/csv; charset=utf-8",
      "Content-Disposition": `attachment; filename="payment-vouchers-${stamp}.csv"`,
      "Cache-Control": "private, no-store",
    },
  });
}
