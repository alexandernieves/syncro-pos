import { Suspense } from "react";
import { getCurrentUser } from "@/lib/auth";
import { prisma } from "@/lib/prisma";
import { HeaderClient } from "@/components/header-client";

/** Categories that have published products in active stores, most used first. */
async function getShopCategories() {
  try {
    const grouped = await prisma.product.groupBy({
      by: ["categoryId"],
      where: { isPublishedOnSyncroShop: true, categoryId: { not: null }, Business: { Setting: { some: { isSyncroVendor: true } } } },
      _count: { _all: true },
    });
    const ids = grouped.sort((a, b) => b._count._all - a._count._all).map((g) => g.categoryId!);
    const categories = await prisma.category.findMany({ where: { id: { in: ids } }, select: { id: true, name: true } });
    // Different stores can have a category with the same name: show it once.
    const names = ids.map((id) => categories.find((c) => c.id === id)?.name).filter((n): n is string => Boolean(n));
    return [...new Map(names.map((n) => [n.toLowerCase(), n])).values()].slice(0, 14);
  } catch {
    return [];
  }
}

export async function Navbar() {
  const [user, categories] = await Promise.all([getCurrentUser(), getShopCategories()]);

  return (
    <Suspense fallback={
      <header className="sticky top-0 z-40 w-full bg-gradient-to-b from-[#FFF2EB] via-[#FAF5EE]/95 to-transparent pb-4 pt-3 backdrop-blur-md">
        <div className="mx-auto max-w-[1920px] px-8 py-3" />
      </header>
    }>
      <HeaderClient user={user} categories={categories} />
    </Suspense>
  );
}
