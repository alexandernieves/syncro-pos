import { NextResponse, type NextRequest } from "next/server";
import { POS_API_URL } from "@/lib/pos-api";

/** Order status for the buyer; requires the phone used in the order. */
export async function GET(request: NextRequest, { params }: { params: Promise<{ code: string }> }) {
  const { code } = await params;
  const phone = request.nextUrl.searchParams.get("phone") || "";
  try {
    const res = await fetch(
      `${POS_API_URL}/storefront/public/orders/${encodeURIComponent(code)}?phone=${encodeURIComponent(phone)}`,
      { cache: "no-store" },
    );
    const data = await res.json().catch(() => ({}));
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ message: "No pudimos consultar el pedido" }, { status: 503 });
  }
}
