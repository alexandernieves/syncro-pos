import { prisma } from "@/lib/prisma";

export type StoreSchedule = Record<string, [string, string] | null>;

export type ProductSpecification = { label: string; value: string };

export type StorefrontVariant = {
  id: string;
  name: string;
  price: number;
  promoPrice: number | null;
  stock: number;
};

export type StorefrontStore = {
  businessId: string;
  name: string;
  slug: string | null;
  logo: string | null;
  description: string | null;
  address: string | null;
  latitude: number | null;
  longitude: number | null;
  whatsapp: string | null;
  phone: string | null;
  schedule: StoreSchedule | null;
  pickupEnabled: boolean;
  deliveryEnabled: boolean;
  deliveryCost: number;
  freeDeliveryFrom: number | null;
  deliveryTime: string | null;
  returnPolicy: string | null;
  showBolivares: boolean;
  exchangeRate: number;
};

export type StorefrontProduct = {
  id: string;
  name: string;
  description: string | null;
  category: string | null;
  isWeighable: boolean;
  images: string[];
  variants: StorefrontVariant[];
  specifications: ProductSpecification[];
  landingBlocks: unknown[];
  rating: { average: number; count: number };
  store: StorefrontStore;
};

/**
 * Price the buyer pays. The POS always adds the business tax rate on top of the
 * product price when selling, so Syncro Shop shows the same final price (IVA included).
 */
export function withTax(price: number, taxRate: number) {
  return Math.round(price * (1 + taxRate / 100) * 100) / 100;
}

/** Stock a published product can sell: its publication branch, or the variant total if it has none. */
function variantStock(
  variant: { stock: number; Inventory: { branchId: string; quantity: number }[] },
  branchId: string | null,
) {
  if (!branchId) return variant.stock;
  const inventory = variant.Inventory.find((inv) => inv.branchId === branchId);
  return inventory ? inventory.quantity : 0;
}

function parseSpecifications(value: unknown): ProductSpecification[] {
  if (!Array.isArray(value)) return [];
  return value
    .map((s: { label?: unknown; value?: unknown } | null) => ({ label: String(s?.label ?? "").trim(), value: String(s?.value ?? "").trim() }))
    .filter((s) => s.label && s.value);
}

/**
 * Product as shown in Syncro Shop, or null when it is not published or the
 * business is not an active vendor.
 */
export async function getStorefrontProduct(id: string): Promise<StorefrontProduct | null> {
  const product = await prisma.product.findFirst({
    where: { id, isPublishedOnSyncroShop: true },
    include: {
      Category: { select: { name: true } },
      ProductImage: { orderBy: { position: "asc" } },
      ProductVariant: {
        where: { showOnSyncroShop: true },
        orderBy: { createdAt: "asc" },
        include: { Inventory: { select: { branchId: true, quantity: true } } },
      },
      Business: { include: { StoreProfile: true, Setting: true } },
    },
  });
  if (!product || !product.Business || product.ProductVariant.length === 0) return null;

  const setting = product.Business.Setting[0];
  if (!setting?.isSyncroVendor) return null;
  const profile = product.Business.StoreProfile;

  const taxRate = setting.taxRate ?? 16;
  const reviews = await prisma.productReview.aggregate({
    where: { productId: id, isHidden: false },
    _avg: { rating: true },
    _count: { _all: true },
  });

  const images = product.ProductImage.map((img) => img.url);
  if (images.length === 0 && product.image) images.push(product.image);

  return {
    id: product.id,
    name: product.name,
    description: product.description,
    category: product.Category?.name ?? null,
    isWeighable: product.isWeighable,
    images,
    variants: product.ProductVariant.map((v) => ({
      id: v.id,
      name: v.name,
      price: withTax(v.price, taxRate),
      promoPrice: v.promoPrice && v.promoPrice > 0 && v.promoPrice < v.price ? withTax(v.promoPrice, taxRate) : null,
      stock: Math.max(0, variantStock(v, product.syncroShopBranchId)),
    })),
    specifications: parseSpecifications(product.specifications),
    landingBlocks: Array.isArray(product.landingBlocks) ? product.landingBlocks : [],
    rating: { average: reviews._avg.rating ?? 0, count: reviews._count._all },
    store: {
      businessId: product.Business.id,
      name: profile?.displayName || product.Business.name,
      slug: profile?.slug ?? null,
      logo: profile?.logo || product.Business.logo || null,
      description: profile?.description ?? null,
      address: profile?.address || setting.businessAddress || product.Business.address || null,
      latitude: profile?.latitude ?? null,
      longitude: profile?.longitude ?? null,
      whatsapp: profile?.whatsapp || null,
      phone: profile?.phone || setting.businessPhone || product.Business.phone || null,
      schedule: (profile?.schedule as StoreSchedule | null) ?? null,
      pickupEnabled: profile?.pickupEnabled ?? true,
      deliveryEnabled: profile?.deliveryEnabled ?? false,
      deliveryCost: profile?.deliveryCost ?? 0,
      freeDeliveryFrom: profile?.freeDeliveryFrom ?? null,
      deliveryTime: profile?.deliveryTime ?? null,
      returnPolicy: profile?.returnPolicy ?? null,
      showBolivares: profile?.showBolivares ?? true,
      exchangeRate: setting.exchangeRate || 0,
    },
  };
}

const DAY_KEYS = ["dom", "lun", "mar", "mie", "jue", "vie", "sab"] as const;
export const DAY_LABELS: Record<(typeof DAY_KEYS)[number], string> = {
  lun: "Lunes", mar: "Martes", mie: "Miércoles", jue: "Jueves", vie: "Viernes", sab: "Sábado", dom: "Domingo",
};

/** Whether the store is open now, using Venezuela time. */
export function isStoreOpenNow(schedule: StoreSchedule | null, now = new Date()): boolean | null {
  if (!schedule) return null;
  const local = new Date(now.toLocaleString("en-US", { timeZone: "America/Caracas" }));
  const hours = schedule[DAY_KEYS[local.getDay()]];
  if (!hours) return false;
  const minutes = local.getHours() * 60 + local.getMinutes();
  const toMinutes = (hhmm: string) => {
    const [h, m] = hhmm.split(":").map(Number);
    return h * 60 + (m || 0);
  };
  return minutes >= toMinutes(hours[0]) && minutes < toMinutes(hours[1]);
}
