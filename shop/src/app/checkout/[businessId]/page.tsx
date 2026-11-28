export const dynamic = "force-dynamic";

import { notFound } from "next/navigation";
import { prisma } from "@/lib/prisma";
import { getPublicCheckout } from "@/lib/pos-api";
import { CartCheckout } from "./cart-checkout";
import { getCurrentUser } from "@/lib/auth";

export const metadata = { title: "Finalizar compra | Syncro Shop" };

export default async function CheckoutPage({ params }: { params: Promise<{ businessId: string }> }) {
  const { businessId } = await params;
  const [checkout, business] = await Promise.all([
    getPublicCheckout(businessId),
    prisma.business.findUnique({
      where: { id: businessId },
      select: { name: true, StoreProfile: { select: { displayName: true, showBolivares: true } }, Setting: { select: { exchangeRate: true }, take: 1 } },
    }),
  ]);
  if (!checkout || !business) notFound();
  const customer = await getCurrentUser();

  const showBs = business.StoreProfile?.showBolivares ?? true;
  return (
    <CartCheckout
      businessId={businessId}
      storeName={business.StoreProfile?.displayName || business.name}
      checkout={checkout}
      exchangeRate={showBs ? business.Setting[0]?.exchangeRate ?? 0 : 0}
      initialValues={customer ? { name: customer.name, email: customer.email, ...(customer.phone ? { phone: customer.phone } : {}) } : undefined}
    />
  );
}
