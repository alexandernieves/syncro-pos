export const SORT_OPTIONS = [
  { value: "suggested", label: "Sugerencias", short: "Sugerencias" },
  { value: "distance", label: "Distancia: más cerca", short: "Más cerca" },
  { value: "newest", label: "Fecha de publicación: más recientes", short: "Más recientes" },
  { value: "price_asc", label: "Precio: más bajo", short: "Precio más bajo" },
  { value: "price_desc", label: "Precio: más alto", short: "Precio más alto" },
] as const;

export const STOCK_OPTIONS = [
  { value: "all", label: "Todos" },
  { value: "available", label: "Disponible" },
  { value: "soldout", label: "Agotado" },
] as const;

export const PUBLISHED_OPTIONS = [
  { value: "all", label: "Todo", hours: 0 },
  { value: "24h", label: "Últimas 24 horas", hours: 24 },
  { value: "7d", label: "Últimos 7 días", hours: 24 * 7 },
  { value: "30d", label: "Últimos 30 días", hours: 24 * 30 },
] as const;

export type SortOption = (typeof SORT_OPTIONS)[number]["value"];
export type StockOption = (typeof STOCK_OPTIONS)[number]["value"];
export type PublishedOption = (typeof PUBLISHED_OPTIONS)[number]["value"];
