export const dynamic = "force-dynamic";

import Link from "next/link";
import { ChevronRight, Package } from "lucide-react";
import { prisma } from "@/lib/prisma";
import { requireUser } from "@/lib/auth";
import { formatUSD } from "@/lib/format";

export const metadata = { title: "Mis pedidos | Syncro Shop" };

const STATUS: Record<string, { label: string; className: string }> = {
  PENDIENTE: { label: "Recibido", className: "bg-amber-50 text-amber-700" },
  PROCESANDO: { label: "Recibido", className: "bg-amber-50 text-amber-700" },
  APROBADO: { label: "Confirmado", className: "bg-blue-50 text-blue-700" },
  EN_CAMINO: { label: "En camino", className: "bg-violet-50 text-violet-700" },
  ENTREGADO: { label: "Entregado", className: "bg-emerald-50 text-emerald-700" },
  RECHAZADO: { label: "No disponible", className: "bg-red-50 text-red-700" },
  CANCELADO: { label: "Cancelado", className: "bg-ink-100 text-ink-600" },
};

export default async function MyOrdersPage() {
  const customer = await requireUser("/mis-pedidos");
  // Also orders placed as a guest with the same email.
  const orders = await prisma.shopOrder.findMany({
    where: { OR: [{ shopCustomerId: customer.id }, { customerEmail: customer.email }] },
    orderBy: { createdAt: "desc" },
    take: 100,
    include: {
      ShopOrderItem: { select: { productName: true, image: true } },
      Business: { select: { name: true, StoreProfile: { select: { displayName: true } } } },
    },
  });

  return (
    <main className="mx-auto min-h-screen max-w-3xl px-4 py-10">
      <h1 className="text-2xl font-bold text-ink-900">Mis pedidos</h1>
      <p className="mt-1 text-sm text-ink-500">Los pedidos que hiciste con tu cuenta o con el correo {customer.email}.</p>

      {orders.length === 0 ? (
        <div className="mt-8 flex flex-col items-center gap-3 rounded-3xl border border-dashed border-ink-300 py-16 text-center">
          <Package className="h-10 w-10 text-ink-300" strokeWidth={1.4} />
          <p className="font-semibold text-ink-900">Todavía no tienes pedidos</p>
          <Link href="/" className="text-sm font-semibold text-brand-600">Explorar tiendas</Link>
        </div>
      ) : (
        <ul className="mt-6 space-y-3">
          {orders.map((order) => {
            const status = STATUS[order.status] ?? STATUS.PENDIENTE;
            const phone = order.customerPhone.replace(/\D/g, "");
            return (
              <li key={order.id}>
                <Link href={`/pedido/${order.code}?phone=${phone}`} className="flex items-center gap-4 rounded-2xl border border-ink-200 bg-surface p-4 transition-shadow hover:shadow-md">
                  <div className="flex -space-x-3">
                    {order.ShopOrderItem.slice(0, 3).map((item, i) => (
                      <div key={i} className="h-12 w-12 overflow-hidden rounded-xl border-2 border-surface bg-white">
                        {item.image && <img src={item.image} alt="" className="h-full w-full object-contain" />}
                      </div>
                    ))}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <span className="font-mono text-sm font-bold text-ink-900">{order.code}</span>
                      <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${status.className}`}>{status.label}</span>
                    </div>
                    <p className="line-clamp-1 text-sm text-ink-600">
                      {order.Business.StoreProfile?.displayName || order.Business.name} · {order.ShopOrderItem.map((i) => i.productName).join(", ")}
                    </p>
                    <p className="text-xs text-ink-400">{order.createdAt.toLocaleDateString("es-VE", { day: "numeric", month: "long", year: "numeric" })}</p>
                  </div>
                  <span className="font-bold text-ink-900">{formatUSD(order.total)}</span>
                  <ChevronRight className="h-4 w-4 text-ink-400" />
                </Link>
              </li>
            );
          })}
        </ul>
      )}
    </main>
  );
}
