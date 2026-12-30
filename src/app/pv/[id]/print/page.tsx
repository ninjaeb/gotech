import { notFound } from "next/navigation";
import { requireAdmin } from "@/lib/auth/dal";
import { PrintButton } from "@/components/documents/print-button";
import { VoucherSheet } from "@/components/payment-vouchers/voucher-sheet";
import { loadVoucherForSheet } from "@/lib/payment-vouchers/sheet";

// Just the sheet on white, no navigation — what "Save as PDF" prints.
export default async function PrintPaymentVoucherPage({ params }: { params: Promise<{ id: string }> }) {
  await requireAdmin();
  const { id } = await params;
  const loaded = await loadVoucherForSheet(id);
  if (!loaded) notFound();
  return (
    <div className="min-h-full bg-white px-6 py-8 print:p-0">
      <div className="mx-auto w-full max-w-3xl space-y-4">
        <div className="flex justify-end print:hidden"><PrintButton /></div>
        <VoucherSheet voucher={loaded.sheet} business={loaded.business} approverName={loaded.approverName} className="shadow-none ring-0" />
      </div>
    </div>
  );
}
