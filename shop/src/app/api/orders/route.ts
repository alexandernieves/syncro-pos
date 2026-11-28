import { NextResponse, type NextRequest } from "next/server";
import { POS_API_URL } from "@/lib/pos-api";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";

/** Guest order: forwarded to the POS backend, which validates prices, stock and the form. */
export async function POST(request: NextRequest) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ message: "Pedido inválido" }, { status: 400 });
  }

  // The backend limits orders per buyer IP, so pass along the real one.
  const buyerIp = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || request.headers.get("x-real-ip") || "";

  try {
    const res = await fetch(`${POS_API_URL}/storefront/public/orders`, {
      method: "POST",
      headers: { "Content-Type": "application/json", ...(buyerIp ? { "X-Forwarded-For": buyerIp } : {}) },
      body: JSON.stringify(body),
      cache: "no-store",
    });
    const data = await res.json().catch(() => ({}));
    // Orders placed while signed in show up in "Mis pedidos". Linked here, by the
    // shop server, so nobody can attach orders to someone else's account.
    if (res.ok && data?.code) {
      const customer = await getCurrentUser();
      if (customer) await prisma.shopOrder.update({ where: { code: data.code }, data: { shopCustomerId: customer.id } }).catch(() => {});
    }
    return NextResponse.json(data, { status: res.status });
  } catch {
    return NextResponse.json({ message: "No pudimos conectar con la tienda. Intenta de nuevo en unos minutos." }, { status: 503 });
  }
}
