import { NextResponse, type NextRequest } from "next/server";
import { z } from "zod";
import { prisma } from "@/lib/prisma";
import { getCurrentUser } from "@/lib/auth";
import { hasDeliveredPurchase } from "@/lib/reviews";

const reviewSchema = z.object({
  productId: z.string().min(1),
  rating: z.number().int().min(1, "Elige de 1 a 5 estrellas").max(5, "Elige de 1 a 5 estrellas"),
  comment: z.string().trim().max(1000, "El comentario puede tener hasta 1000 caracteres").optional(),
});

/** Creates or updates the signed-in customer's review of a product (one per product). */
export async function POST(request: NextRequest) {
  const customer = await getCurrentUser();
  if (!customer) return NextResponse.json({ message: "Inicia sesión para dejar una reseña" }, { status: 401 });

  const parsed = reviewSchema.safeParse(await request.json().catch(() => null));
  if (!parsed.success) return NextResponse.json({ message: parsed.error.issues[0]?.message ?? "Reseña inválida" }, { status: 400 });

  const product = await prisma.product.findFirst({ where: { id: parsed.data.productId, isPublishedOnSyncroShop: true }, select: { id: true } });
  if (!product) return NextResponse.json({ message: "Este producto ya no está disponible" }, { status: 404 });

  const isVerifiedPurchase = await hasDeliveredPurchase(product.id, customer);
  const comment = parsed.data.comment || null;
  const review = await prisma.productReview.upsert({
    where: { productId_customerId: { productId: product.id, customerId: customer.id } },
    create: { productId: product.id, customerId: customer.id, rating: parsed.data.rating, comment, isVerifiedPurchase },
    // Editing a review that the store hid keeps it hidden.
    update: { rating: parsed.data.rating, comment, isVerifiedPurchase },
  });
  return NextResponse.json({ id: review.id, isVerifiedPurchase, isHidden: review.isHidden });
}
