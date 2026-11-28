"use client";

import Link from "next/link";
import {
  Apple, Brush, ChefHat, CupSoda, Droplets, Lamp, type LucideIcon, Pill, Shirt, ShoppingBasket, Smartphone, SprayCan, Tag, Wrench,
} from "lucide-react";

/** Icon by the words a category name usually contains; anything else gets a tag. */
const ICONS: [RegExp, LucideIcon][] = [
  [/v[ií]ver|abarrote|despensa|mercado/i, ShoppingBasket],
  [/fresc|fruta|verdura|carne|charcuter/i, Apple],
  [/bebida|licor|refresco|jugo/i, CupSoda],
  [/cocina|utensilio/i, ChefHat],
  [/hogar|decoraci|mueble/i, Lamp],
  [/perfum|fragancia/i, SprayCan],
  [/maquillaje|belleza/i, Brush],
  [/piel|cuidado|higiene|limpieza/i, Droplets],
  [/farmacia|salud|medic/i, Pill],
  [/ropa|moda|calzado/i, Shirt],
  [/tecnolog|electr|celular/i, Smartphone],
  [/ferreter|herramienta/i, Wrench],
];
const iconFor = (name: string) => ICONS.find(([re]) => re.test(name))?.[1] ?? Tag;

type CategoryBarProps = {
  /** Real categories of the published products, most used first. */
  categories: string[];
  activeCategory?: string;
  query?: string;
  location?: string;
  hasAnyFilter?: boolean;
  compact?: boolean;
};

export function CategoryBar({ categories, activeCategory, query, location, hasAnyFilter, compact = false }: CategoryBarProps) {
  if (categories.length === 0) return null;

  const buildCategoryUrl = (label: string) => {
    const params = new URLSearchParams();
    // Clicking the active category again removes the filter.
    if (label && label.toLowerCase() !== activeCategory?.toLowerCase()) params.set("category", label);
    if (query) params.set("q", query);
    if (location) params.set("location", location);
    const qs = params.toString();
    return qs ? `/?${qs}` : "/";
  };

  return (
    <div className={`flex items-center justify-between gap-3 ${compact ? "py-1.5" : "mt-6 max-w-[57.5rem] mx-auto"}`}>
      <div className="hide-scrollbar flex gap-2 overflow-x-auto whitespace-nowrap pb-1">
        {categories.map((label) => {
          const Icon = iconFor(label);
          const isActive = activeCategory?.toLowerCase() === label.toLowerCase();
          return (
            <Link
              key={label}
              href={buildCategoryUrl(label)}
              className={`inline-flex shrink-0 items-center gap-2 rounded-full border transition-all duration-200 ${
                compact ? "px-3 py-1.5 text-xs font-medium" : "px-4 py-2 text-sm font-medium"
              } ${
                isActive
                  ? "border-ink-900 bg-ink-900 text-white shadow-sm"
                  : "border-ink-200 bg-surface/90 text-ink-700 hover:border-ink-400 hover:bg-ink-100"
              }`}
            >
              <Icon className={compact ? "h-3.5 w-3.5" : "h-4 w-4"} />
              <span>{label}</span>
            </Link>
          );
        })}
      </div>

      {hasAnyFilter ? (
        <Link
          href="/"
          className={`inline-flex shrink-0 items-center gap-1.5 rounded-full border border-ink-300 text-ink-700 hover:bg-ink-100 transition ${
            compact ? "px-3 py-1.5 text-xs font-medium" : "px-4 py-2 text-sm font-medium"
          }`}
        >
          Limpiar filtros
        </Link>
      ) : null}
    </div>
  );
}
