import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';

export type AdSlotId =
  | 'hero-left'
  | 'center-top'
  | 'center-bottom-left'
  | 'center-bottom-right'
  | 'right-tall';

export type AdFontFamily = 'sans' | 'serif' | 'display' | 'mono' | 'rounded' | 'italic';
export type AdGradientDirection = 'to-b' | 'to-t' | 'to-r' | 'to-l' | 'radial';
export type AdTitleSize = 'sm' | 'md' | 'lg' | 'xl';

export type ShopAdBanner = {
  id: AdSlotId;
  slotLabel: string;
  visible: boolean;
  eyebrow: string;
  title: string;
  ctaLabel: string;
  ctaStyle: 'pill' | 'link';
  href: string;
  badgeText: string;
  badgeColor: string;
  imageUrl: string;
  imageOpacity: number; // 0..100
  bgColor: string;
  gradientEnabled: boolean;
  gradientDirection: AdGradientDirection;
  gradientColor: string;
  gradientStrength: number; // 0..100
  fontFamily: AdFontFamily;
  titleSize: AdTitleSize;
  textColor: string;
  textAlign: 'left' | 'center' | 'right';
  verticalAlign: 'top' | 'center' | 'bottom';
};

export type ShopAdsConfig = {
  enabled: boolean;
  cards: ShopAdBanner[];
  updatedAt?: string;
};

export const SHOP_ADS_SCOPE = 'global:syncro-shop-ads';

export const DEFAULT_SHOP_ADS: ShopAdsConfig = {
  enabled: true,
  cards: [
    {
      id: 'hero-left',
      slotLabel: 'Banner Principal (Izquierda)',
      visible: true,
      eyebrow: 'Ahorra hasta $250 en 3 artículos',
      title: 'Envío y ensamble de muebles gratis*',
      ctaLabel: 'Comprar',
      ctaStyle: 'pill',
      href: '/',
      badgeText: 'The Baby Event',
      badgeColor: '#ff5e50',
      imageUrl: '/images/promo/promo-furniture.png',
      imageOpacity: 100,
      bgColor: '#f6e9e1',
      gradientEnabled: true,
      gradientDirection: 'to-b',
      gradientColor: '#f6e9e1',
      gradientStrength: 85,
      fontFamily: 'sans',
      titleSize: 'xl',
      textColor: '#0d2146',
      textAlign: 'left',
      verticalAlign: 'top',
    },
    {
      id: 'center-top',
      slotLabel: 'Banner Centro Superior',
      visible: true,
      eyebrow: 'Decoración, comida y más',
      title: 'Consigue todo para el otoño, rápido',
      ctaLabel: 'Comprar',
      ctaStyle: 'link',
      href: '/',
      badgeText: '',
      badgeColor: '#f26b3a',
      imageUrl: '/images/promo/promo-fall-coffee.png',
      imageOpacity: 100,
      bgColor: '#f5e8dd',
      gradientEnabled: true,
      gradientDirection: 'to-r',
      gradientColor: '#f5e8dd',
      gradientStrength: 90,
      fontFamily: 'sans',
      titleSize: 'md',
      textColor: '#0d2146',
      textAlign: 'left',
      verticalAlign: 'top',
    },
    {
      id: 'center-bottom-left',
      slotLabel: 'Cuadro Centro Abajo (Izq)',
      visible: true,
      eyebrow: '',
      title: 'Arma una canasta de miedo',
      ctaLabel: 'Comprar',
      ctaStyle: 'link',
      href: '/',
      badgeText: '',
      badgeColor: '#f26b3a',
      imageUrl: '/images/promo/promo-halloween-basket.png',
      imageOpacity: 100,
      bgColor: '#FF5500',
      gradientEnabled: true,
      gradientDirection: 'to-b',
      gradientColor: '#FF5500',
      gradientStrength: 88,
      fontFamily: 'sans',
      titleSize: 'sm',
      textColor: '#ffffff',
      textAlign: 'left',
      verticalAlign: 'top',
    },
    {
      id: 'center-bottom-right',
      slotLabel: 'Cuadro Centro Abajo (Der)',
      visible: true,
      eyebrow: '',
      title: 'Esenciales para tus invitados de temporada',
      ctaLabel: 'Comprar',
      ctaStyle: 'link',
      href: '/',
      badgeText: '',
      badgeColor: '#f26b3a',
      imageUrl: '/images/promo/promo-pumpkins-basket.png',
      imageOpacity: 100,
      bgColor: '#ece3d9',
      gradientEnabled: true,
      gradientDirection: 'to-b',
      gradientColor: '#ece3d9',
      gradientStrength: 92,
      fontFamily: 'sans',
      titleSize: 'sm',
      textColor: '#0d2146',
      textAlign: 'left',
      verticalAlign: 'top',
    },
    {
      id: 'right-tall',
      slotLabel: 'Banner Vertical (Derecha)',
      visible: true,
      eyebrow: 'Clásicos de otoño y nuevos favoritos',
      title: '¡Todo lo que tiene sabor a calabaza está de regreso!',
      ctaLabel: 'Comprar',
      ctaStyle: 'link',
      href: '/',
      badgeText: '',
      badgeColor: '#f26b3a',
      imageUrl: '/images/promo/promo-pumpkin-treats-tall.png',
      imageOpacity: 100,
      bgColor: '#f5f1ec',
      gradientEnabled: true,
      gradientDirection: 'to-b',
      gradientColor: '#f5f1ec',
      gradientStrength: 90,
      fontFamily: 'sans',
      titleSize: 'md',
      textColor: '#0d2146',
      textAlign: 'left',
      verticalAlign: 'top',
    },
  ],
};

const VALID_FONTS = new Set<AdFontFamily>(['sans', 'serif', 'display', 'mono', 'rounded', 'italic']);
const VALID_DIRS = new Set<AdGradientDirection>(['to-b', 'to-t', 'to-r', 'to-l', 'radial']);
const VALID_SIZES = new Set<AdTitleSize>(['sm', 'md', 'lg', 'xl']);
const VALID_ALIGN = new Set(['left', 'center', 'right']);
const VALID_VALIGN = new Set(['top', 'center', 'bottom']);

const clamp = (val: unknown, fallback: number, min = 0, max = 100) => {
  const n = Number(val);
  return Number.isFinite(n) ? Math.max(min, Math.min(max, Math.round(n))) : fallback;
};

const safeStr = (val: unknown, fallback: string, max = 240) =>
  typeof val === 'string' ? val.trim().slice(0, max) : fallback;

const safeColor = (val: unknown, fallback: string) =>
  typeof val === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(val.trim()) ? val.trim() : fallback;

const safeUrl = (val: unknown, fallback: string) => {
  if (typeof val !== 'string') return fallback;
  const s = val.trim().slice(0, 600);
  if (!s) return '';
  if (s.startsWith('/') || /^https?:\/\//i.test(s)) return s;
  return fallback;
};

export function normalizeShopAdsConfig(raw: any): ShopAdsConfig {
  const inputCards = Array.isArray(raw?.cards) ? raw.cards : [];
  const cards: ShopAdBanner[] = DEFAULT_SHOP_ADS.cards.map((def) => {
    const found = inputCards.find((c: any) => c?.id === def.id) ?? {};
    return {
      id: def.id,
      slotLabel: def.slotLabel,
      visible: typeof found.visible === 'boolean' ? found.visible : def.visible,
      eyebrow: safeStr(found.eyebrow, def.eyebrow, 120),
      title: safeStr(found.title, def.title, 180),
      ctaLabel: safeStr(found.ctaLabel, def.ctaLabel, 40),
      ctaStyle: found.ctaStyle === 'pill' || found.ctaStyle === 'link' ? found.ctaStyle : def.ctaStyle,
      href: safeUrl(found.href, def.href) || '/',
      badgeText: safeStr(found.badgeText, def.badgeText, 40),
      badgeColor: safeColor(found.badgeColor, def.badgeColor),
      imageUrl: safeUrl(found.imageUrl, def.imageUrl),
      imageOpacity: clamp(found.imageOpacity, def.imageOpacity, 0, 100),
      bgColor: safeColor(found.bgColor, def.bgColor),
      gradientEnabled: typeof found.gradientEnabled === 'boolean' ? found.gradientEnabled : def.gradientEnabled,
      gradientDirection: VALID_DIRS.has(found.gradientDirection) ? found.gradientDirection : def.gradientDirection,
      gradientColor: safeColor(found.gradientColor, def.gradientColor),
      gradientStrength: clamp(found.gradientStrength, def.gradientStrength, 0, 100),
      fontFamily: VALID_FONTS.has(found.fontFamily) ? found.fontFamily : def.fontFamily,
      titleSize: VALID_SIZES.has(found.titleSize) ? found.titleSize : def.titleSize,
      textColor: safeColor(found.textColor, def.textColor),
      textAlign: VALID_ALIGN.has(found.textAlign) ? found.textAlign : def.textAlign,
      verticalAlign: VALID_VALIGN.has(found.verticalAlign) ? found.verticalAlign : def.verticalAlign,
    };
  });

  return {
    enabled: typeof raw?.enabled === 'boolean' ? raw.enabled : DEFAULT_SHOP_ADS.enabled,
    cards,
    updatedAt: typeof raw?.updatedAt === 'string' ? raw.updatedAt : undefined,
  };
}

export async function getShopAdsConfig(prisma: PrismaService): Promise<ShopAdsConfig> {
  const row = await prisma.centralFinancePlan.findUnique({ where: { scope: SHOP_ADS_SCOPE } });
  if (!row?.data) return DEFAULT_SHOP_ADS;
  return normalizeShopAdsConfig(row.data);
}

export async function saveShopAdsConfig(prisma: PrismaService, input: any): Promise<ShopAdsConfig> {
  const normalized = normalizeShopAdsConfig(input);
  const payload: ShopAdsConfig = { ...normalized, updatedAt: new Date().toISOString() };
  await prisma.centralFinancePlan.upsert({
    where: { scope: SHOP_ADS_SCOPE },
    create: { scope: SHOP_ADS_SCOPE, data: payload as unknown as Prisma.InputJsonObject },
    update: { data: payload as unknown as Prisma.InputJsonObject },
  });
  return payload;
}

