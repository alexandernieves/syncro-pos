import { NextRequest, NextResponse } from "next/server";
import { searchCatalog } from "@/lib/catalog";
import { prisma } from "@/lib/prisma";

export async function GET(req: NextRequest) {
  const q = (req.nextUrl.searchParams.get("q") ?? "").trim();
  const limit = Math.min(12, Math.max(1, Number(req.nextUrl.searchParams.get("limit")) || 6));

  if (q.length < 2) {
    return NextResponse.json({ products: [], stores: [] });
  }

  try {
    const [products, stores] = await Promise.all([
      searchCatalog({ q }),
      prisma.storeProfile.findMany({
        where: {
          Business: { Setting: { some: { isSyncroVendor: true } } },
          OR: [
            { displayName: { contains: q, mode: "insensitive" } },
            { address: { contains: q, mode: "insensitive" } },
            { Business: { name: { contains: q, mode: "insensitive" } } },
          ],
        },
        select: {
          businessId: true,
          displayName: true,
          slug: true,
          logo: true,
          address: true,
          Business: { select: { name: true } },
        },
        take: 4,
      }),
    ]);

    return NextResponse.json({
      products: products.slice(0, limit).map((p) => ({
        id: p.id,
        name: p.name,
        image: p.image,
        price: p.price,
        promoPrice: p.promoPrice,
        storeName: p.storeName,
        stock: p.stock,
      })),
      stores: stores.map((s) => ({
        businessId: s.businessId,
        name: s.displayName || s.Business.name,
        slug: s.slug,
        logo: s.logo,
        city: s.address ? s.address.split(",").slice(-2).join(",").trim() : null,
      })),
    });
  } catch {
    return NextResponse.json({ products: [], stores: [] });
  }
}

