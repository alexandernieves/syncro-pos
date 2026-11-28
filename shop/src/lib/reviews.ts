import { prisma } from "@/lib/prisma";

export type ReviewView = {
  id: string;
  rating: number;
  comment: string | null;
  author: string;
  isVerifiedPurchase: boolean;
  createdAt: string;
  updatedAt: string;
  isOwn: boolean;
};

export type ProductReviewsData = {
  average: number;
  count: number;
  /** distribution[4] = number of 5-star reviews, distribution[0] = 1-star. */
  distribution: number[];
  reviews: ReviewView[];
  ownReview: ReviewView | null;
};

/** "María Rodríguez" → "María R." so buyers are not fully exposed. */
function shortName(name: string) {
  const [first, ...rest] = name.trim().split(/\s+/);
  return rest.length ? `${first} ${rest[rest.length - 1][0].toUpperCase()}.` : first;
}

export async function getProductReviews(productId: string, customerId?: string | null, take = 20): Promise<ProductReviewsData> {
  const [rows, grouped] = await Promise.all([
    prisma.productReview.findMany({
      where: { productId, isHidden: false },
      orderBy: [{ isVerifiedPurchase: "desc" }, { updatedAt: "desc" }],
      take,
      include: { ShopCustomer: { select: { name: true } } },
    }),
    prisma.productReview.groupBy({ by: ["rating"], where: { productId, isHidden: false }, _count: { _all: true } }),
  ]);
  const distribution = [0, 0, 0, 0, 0];
  for (const g of grouped) distribution[g.rating - 1] = g._count._all;
  const count = distribution.reduce((a, b) => a + b, 0);
  const average = count ? distribution.reduce((sum, n, i) => sum + n * (i + 1), 0) / count : 0;

  const toView = (r: (typeof rows)[number]): ReviewView => ({
    id: r.id,
    rating: r.rating,
    comment: r.comment,
    author: shortName(r.ShopCustomer.name),
    isVerifiedPurchase: r.isVerifiedPurchase,
    createdAt: r.createdAt.toISOString(),
    updatedAt: r.updatedAt.toISOString(),
    isOwn: Boolean(customerId && r.customerId === customerId),
  });

  // The customer's own review, even if hidden by the store, so they can edit it.
  let ownReview: ReviewView | null = null;
  if (customerId) {
    const own = await prisma.productReview.findUnique({
      where: { productId_customerId: { productId, customerId } },
      include: { ShopCustomer: { select: { name: true } } },
    });
    if (own) ownReview = { ...toView(own), isOwn: true };
  }

  return { average, count, distribution, reviews: rows.map(toView), ownReview };
}

/** Average rating and count per product, for product cards. */
export async function getRatingsFor(productIds: string[]) {
  if (productIds.length === 0) return new Map<string, { average: number; count: number }>();
  const grouped = await prisma.productReview.groupBy({
    by: ["productId"],
    where: { productId: { in: productIds }, isHidden: false },
    _avg: { rating: true },
    _count: { _all: true },
  });
  return new Map(grouped.map((g) => [g.productId, { average: g._avg.rating ?? 0, count: g._count._all }]));
}

/**
 * A purchase is verified when the customer has a delivered order with the
 * product, placed while signed in or with the same email or phone.
 */
export async function hasDeliveredPurchase(productId: string, customer: { id: string; email: string; phone: string | null }) {
  const digits = (v: string | null) => (v ?? "").replace(/\D/g, "");
  const phoneTail = digits(customer.phone).slice(-7);
  const orders = await prisma.shopOrder.findMany({
    where: { status: "ENTREGADO", ShopOrderItem: { some: { productId } } },
    select: { shopCustomerId: true, customerEmail: true, customerPhone: true },
    take: 500,
  });
  // Phones are stored as typed ("0416 222 3344"), so compare digits only.
  return orders.some((o) =>
    o.shopCustomerId === customer.id ||
    (o.customerEmail && o.customerEmail.toLowerCase() === customer.email.toLowerCase()) ||
    (phoneTail.length === 7 && digits(o.customerPhone).endsWith(phoneTail)),
  );
}
