import { NextResponse, type NextRequest } from "next/server";
import { verifySession } from "@/lib/auth/dal";
import { db } from "@/lib/db";

// A voucher's bank slip or invoice — admins only (vouchers hold IC and bank
// details). Bytes were type-checked on upload; nosniff keeps the browser from
// second-guessing that type, and anything that isn't an image or PDF is
// served as a download.
export async function GET(_request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  let userId: string;
  try {
    ({ userId } = await verifySession());
  } catch {
    return NextResponse.json({ error: "Not authenticated." }, { status: 401 });
  }
  const user = await db.user.findUnique({ where: { id: userId }, select: { role: true } });
  if (user?.role !== "ADMIN") return NextResponse.json({ error: "Admins only." }, { status: 403 });

  const { id } = await params;
  const file = await db.paymentVoucherAttachment.findUnique({ where: { id }, select: { data: true, mimeType: true, fileName: true } });
  if (!file) return NextResponse.json({ error: "Not found" }, { status: 404 });

  const inline = file.mimeType === "application/pdf" || file.mimeType.startsWith("image/");
  return new NextResponse(new Uint8Array(Buffer.from(file.data, "base64")), {
    headers: {
      "Content-Type": file.mimeType,
      "Content-Disposition": `${inline ? "inline" : "attachment"}; filename="${file.fileName.replace(/[^\w.\- ]+/g, "_")}"`,
      "X-Content-Type-Options": "nosniff",
      "Cache-Control": "private, no-store",
    },
  });
}
