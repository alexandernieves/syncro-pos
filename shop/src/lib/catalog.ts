import { prisma } from "@/lib/prisma";
import { isStoreOpenNow, withTax, type StoreSchedule } from "@/lib/storefront";
import { PUBLISHED_OPTIONS } from "@/lib/search-filters";
import { getRatingsFor } from "@/lib/reviews";

/** Product as shown in cards: home shelves, store pages and search results. */
export type CatalogCard = {
  id: string;
  name: string;
  image: string | null;
  category: string | null;
  price: number;
  promoPrice: number | null;
  variantId: string;
  variantCount: number;
  stock: number;
  isWeighable: boolean;
  isFeatured: boolean;
  publishedAt: string;
  businessId: string;
  storeName: string;
  storeSlug: string | null;
  storeCity: string | null;
  rating: number;
  ratingCount: number;
};

export type CatalogFilters = {
  q?: string;
  location?: string;
  category?: string;
  sort?: string;
  minPrice?: string;
  maxPrice?: string;
  stock?: string;
  published?: string;
  offers?: string;
};

export const SHELF_SIZE = 5;
export const PAGE_SIZE = 24;

const productInclude = {
  Category: { select: { name: true } },
  ProductVariant: {
    where: { showOnSyncroShop: true },
    orderBy: { createdAt: "asc" as const },
    include: { Inventory: { select: { branchId: true, quantity: true } } },
  },
  Business: {
    select: {
      id: true,
      name: true,
      address: true,
      StoreProfile: { select: { displayName: true, slug: true, address: true } },
      Setting: { select: { taxRate: true }, take: 1 },
    },
  },
};

type ProductRow = Awaited<ReturnType<typeof findProducts>>[number];

function findProducts(where: object, take?: number) {
  return prisma.product.findMany({
    where: { isPublishedOnSyncroShop: true, Business: { Setting: { some: { isSyncroVendor: true } } }, ...where },
    orderBy: [{ isFeaturedOnSyncroShop: "desc" }, { createdAt: "desc" }],
    include: productInclude,
    ...(take ? { take } : {}),
  });
}

function toCard(p: ProductRow): CatalogCard | null {
  const variant = p.ProductVariant[0];
  if (!variant || !p.Business) return null;
  const taxRate = p.Business.Setting[0]?.taxRate ?? 16;
  const branchId = p.syncroShopBranchId;
  const stock = branchId ? (variant.Inventory.find((i) => i.branchId === branchId)?.quantity ?? 0) : variant.stock;
  const profile = p.Business.StoreProfile;
  const address = profile?.address || p.Business.address || null;
  return {
    id: p.id,
    name: p.name,
    image: p.image,
    category: p.Category?.name ?? null,
    price: withTax(variant.price, taxRate),
    promoPrice: variant.promoPrice && variant.promoPrice > 0 && variant.promoPrice < variant.price ? withTax(variant.promoPrice, taxRate) : null,
    variantId: variant.id,
    variantCount: p.ProductVariant.length,
    stock: Math.max(0, stock),
    isWeighable: p.isWeighable,
    isFeatured: p.isFeaturedOnSyncroShop,
    publishedAt: p.createdAt.toISOString(),
    businessId: p.Business.id,
    storeName: profile?.displayName || p.Business.name,
    storeSlug: profile?.slug ?? null,
    // Last part of the address is usually the city or state
    storeCity: address ? address.split(",").slice(-2).join(",").trim() : null,
    rating: 0,
    ratingCount: 0,
  };
}

/** Fills in the review average of each card. */
async function withRatings(cards: CatalogCard[]) {
  const ratings = await getRatingsFor(cards.map((c) => c.id));
  for (const card of cards) {
    const r = ratings.get(card.id);
    if (r) {
      card.rating = r.average;
      card.ratingCount = r.count;
    }
  }
  return cards;
}

function toCards(rows: ProductRow[]) {
  return withRatings(rows.map(toCard).filter((c): c is CatalogCard => c !== null));
}

const effectivePrice = (c: CatalogCard) => c.promoPrice ?? c.price;

/** Applies the search bar filters (same params as the header search) and sorting. */
export function applyFilters(cards: CatalogCard[], filters: CatalogFilters): CatalogCard[] {
  const q = filters.q?.trim().toLowerCase();
  const location = filters.location?.trim().toLowerCase();
  const category = filters.category?.trim().toLowerCase();
  const parse = (v?: string) => (v && Number.isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : null);
  const min = parse(filters.minPrice);
  const max = parse(filters.maxPrice);
  const hours = PUBLISHED_OPTIONS.find((o) => o.value === filters.published)?.hours ?? 0;
  const since = hours > 0 ? Date.now() - hours * 3_600_000 : null;

  const result = cards.filter((c) =>
    (!q || c.name.toLowerCase().includes(q) || c.storeName.toLowerCase().includes(q) || (c.category ?? "").toLowerCase().includes(q)) &&
    (!location || (c.storeCity ?? "").toLowerCase().includes(location) || c.storeName.toLowerCase().includes(location)) &&
    (!category || (c.category ?? "").toLowerCase() === category) &&
    (min === null || effectivePrice(c) >= min) &&
    (max === null || effectivePrice(c) <= max) &&
    (filters.stock !== "available" || c.stock > 0) &&
    (filters.stock !== "soldout" || c.stock <= 0) &&
    (filters.offers !== "1" || c.promoPrice !== null) &&
    (since === null || new Date(c.publishedAt).getTime() >= since),
  );

  // "suggested" and "distance" keep the database order (featured first, newest next).
  if (filters.sort === "price_asc") result.sort((a, b) => effectivePrice(a) - effectivePrice(b));
  if (filters.sort === "price_desc") result.sort((a, b) => effectivePrice(b) - effectivePrice(a));
  if (filters.sort === "newest") result.sort((a, b) => b.publishedAt.localeCompare(a.publishedAt));
  return result;
}

export function hasActiveFilters(filters: CatalogFilters) {
  return Boolean(filters.q || filters.location || filters.category || filters.sort || filters.minPrice || filters.maxPrice || filters.stock || filters.published || filters.offers);
}

export type StoreShelf = {
  businessId: string;
  storeName: string;
  storeSlug: string | null;
  logo: string | null;
  totalProducts: number;
  products: CatalogCard[];
};

/**
 * One shelf per vendor for the home page: its featured products (max 5),
 * completed with the newest ones when it has fewer than 5 featured (R10).
 */
export async function getHomeShelves(): Promise<StoreShelf[]> {
  const rows = await findProducts({});
  const byStore = new Map<string, { cards: CatalogCard[]; logo: string | null }>();
  for (const card of await toCards(rows)) {
    const entry = byStore.get(card.businessId) ?? { cards: [], logo: null };
    entry.cards.push(card);
    byStore.set(card.businessId, entry);
  }
  const profiles = await prisma.storeProfile.findMany({
    where: { businessId: { in: [...byStore.keys()] } },
    select: { businessId: true, logo: true },
  });
  const shelves: StoreShelf[] = [];
  for (const [businessId, { cards }] of byStore) {
    // Rows are already ordered featured first, newest next.
    const shelf = cards.slice(0, SHELF_SIZE);
    shelves.push({
      businessId,
      storeName: cards[0].storeName,
      storeSlug: cards[0].storeSlug,
      logo: profiles.find((p) => p.businessId === businessId)?.logo ?? null,
      totalProducts: cards.length,
      products: shelf,
    });
  }
  // Stores with featured products first, then the ones with more products.
  return shelves.sort((a, b) =>
    Number(b.products.some((p) => p.isFeatured)) - Number(a.products.some((p) => p.isFeatured)) || b.totalProducts - a.totalProducts,
  );
}

/** Search across every vendor (home page with filters). */
export async function searchCatalog(filters: CatalogFilters): Promise<CatalogCard[]> {
  const rows = await findProducts({});
  return applyFilters(await toCards(rows), filters);
}

export type StorePage = {
  businessId: string;
  name: string;
  slug: string;
  logo: string | null;
  banner: string | null;
  description: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  whatsapp: string | null;
  phone: string | null;
  socials: Record<string, string> | null;
  schedule: StoreSchedule | null;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  deliveryCost: number;
  deliveryCostMode: string;
  freeDeliveryFrom: number | null;
  deliveryTime: string | null;
  minOrderAmount: number;
  returnPolicy: string | null;
  categories: string[];
  products: CatalogCard[];
};

/** A vendor's public page, or null if the store does not exist or is not active. */
export async function getStorePage(slug: string): Promise<StorePage | null> {
  const profile = await prisma.storeProfile.findUnique({
    where: { slug },
    include: { Business: { select: { id: true, name: true, logo: true, Setting: { select: { isSyncroVendor: true }, take: 1 } } } },
  });
  if (!profile || !profile.Business.Setting[0]?.isSyncroVendor) return null;
  const rows = await findProducts({ businessId: profile.businessId });
  const products = await toCards(rows);
  return {
    businessId: profile.businessId,
    name: profile.displayName || profile.Business.name,
    slug: profile.slug,
    logo: profile.logo || profile.Business.logo,
    banner: profile.banner,
    description: profile.description,
    address: profile.address,
    latitude: profile.latitude,
    longitude: profile.longitude,
    whatsapp: profile.whatsapp,
    phone: profile.phone,
    socials: (profile.socials as Record<string, string> | null) ?? null,
    schedule: (profile.schedule as StoreSchedule | null) ?? null,
    pickupEnabled: profile.pickupEnabled,
    deliveryEnabled: profile.deliveryEnabled,
    deliveryCost: profile.deliveryCost,
    deliveryCostMode: profile.deliveryCostMode,
    freeDeliveryFrom: profile.freeDeliveryFrom,
    deliveryTime: profile.deliveryTime,
    minOrderAmount: profile.minOrderAmount,
    returnPolicy: profile.returnPolicy,
    categories: [...new Set(products.map((p) => p.category).filter((c): c is string => Boolean(c)))].sort(),
    products,
  };
}

export type HomeStoreSummary = {
  businessId: string;
  name: string;
  slug: string | null;
  logo: string | null;
  city: string | null;
  deliveryEnabled: boolean;
  pickupEnabled: boolean;
  freeDeliveryFrom: number | null;
  isOpenNow: boolean | null;
  productCount: number;
};

export type HomeShowcaseData = {
  shelves: StoreShelf[];
  offers: CatalogCard[];
  stores: HomeStoreSummary[];
  stats: { storeCount: number; productCount: number; offerCount: number };
};

/** Single-pass home loader: shelves, real discounted offers, verified store cards and live counts. */
export async function getHomeShowcaseData(): Promise<HomeShowcaseData> {
  const rows = await findProducts({});
  const allCards = await toCards(rows);
  const byStore = new Map<string, CatalogCard[]>();
  for (const card of allCards) {
    const list = byStore.get(card.businessId) ?? [];
    list.push(card);
    byStore.set(card.businessId, list);
  }
  const profiles = await prisma.storeProfile.findMany({
    where: { businessId: { in: [...byStore.keys()] } },
    select: {
      businessId: true,
      logo: true,
      slug: true,
      displayName: true,
      address: true,
      schedule: true,
      deliveryEnabled: true,
      pickupEnabled: true,
      freeDeliveryFrom: true,
    },
  });
  const profileMap = new Map(profiles.map((p) => [p.businessId, p]));

  const shelves: StoreShelf[] = [];
  const stores: HomeStoreSummary[] = [];
  for (const [businessId, cards] of byStore) {
    const profile = profileMap.get(businessId);
    shelves.push({
      businessId,
      storeName: cards[0].storeName,
      storeSlug: cards[0].storeSlug,
      logo: profile?.logo ?? null,
      totalProducts: cards.length,
      products: cards.slice(0, SHELF_SIZE),
    });
    stores.push({
      businessId,
      name: profile?.displayName || cards[0].storeName,
      slug: profile?.slug ?? cards[0].storeSlug,
      logo: profile?.logo ?? null,
      city: cards[0].storeCity,
      deliveryEnabled: profile?.deliveryEnabled ?? false,
      pickupEnabled: profile?.pickupEnabled ?? true,
      freeDeliveryFrom: profile?.freeDeliveryFrom ?? null,
      isOpenNow: isStoreOpenNow((profile?.schedule as StoreSchedule | null) ?? null),
      productCount: cards.length,
    });
  }

  shelves.sort(
    (a, b) =>
      Number(b.products.some((p) => p.isFeatured)) - Number(a.products.some((p) => p.isFeatured)) ||
      b.totalProducts - a.totalProducts,
  );
  stores.sort(
    (a, b) =>
      Number(b.isOpenNow === true) - Number(a.isOpenNow === true) || b.productCount - a.productCount,
  );

  const offers = allCards
    .filter((c) => c.promoPrice !== null && c.stock > 0)
    .sort((a, b) => {
      const pctA = a.promoPrice ? (a.price - a.promoPrice) / a.price : 0;
      const pctB = b.promoPrice ? (b.price - b.promoPrice) / b.price : 0;
      return pctB - pctA;
    });

  return {
    shelves,
    offers: offers.slice(0, 6),
    stores: stores.slice(0, 12),
    stats: {
      storeCount: shelves.length,
      productCount: allCards.length,
      offerCount: offers.length,
    },
  };
}

/** Other published products of a store, for "Más de esta tienda" on the product page. */
export async function getMoreFromStoreCards(businessId: string, excludeId: string, take = 8): Promise<CatalogCard[]> {
  const rows = await findProducts({ businessId, id: { not: excludeId } }, take);
  return toCards(rows);
}
