export const dynamic = "force-dynamic";

import type { Metadata } from "next";
import Link from "next/link";
import { notFound } from "next/navigation";
import { ChevronRight } from "lucide-react";
import { getStorefrontProduct } from "@/lib/storefront";
import { getMoreFromStoreCards } from "@/lib/catalog";
import { ProductCard } from "@/components/store/product-card";
import { parseLandingBlocks } from "@/lib/landing-blocks";
import { ProductGallery } from "@/components/product/product-gallery";
import { ProductPurchasePanel } from "@/components/product/product-purchase-panel";
import { ProductLandingBlocks } from "@/components/product/product-landing-blocks";
import { ShopifyFullPageClone } from "@/components/product/shopify-full-page-clone";
import { StoreInfoCard } from "@/components/product/store-info-card";
import { getPublicCheckout } from "@/lib/pos-api";
import { getCurrentUser } from "@/lib/auth";
import { getProductReviews } from "@/lib/reviews";
import { ProductReviews } from "@/components/product/product-reviews";

type ProductPageProps = {
  params: Promise<{ productId: string }>;
};

export async function generateMetadata({ params }: ProductPageProps): Promise<Metadata> {
  const { productId } = await params;
  const product = await getStorefrontProduct(productId);
  if (!product) return { title: "Producto no disponible" };
  const first = product.variants[0];
  const price = first ? (first.promoPrice ?? first.price) : null;
  const priceLabel = price != null ? ` · $${price.toFixed(2)}` : "";
  const title = `${product.name}${priceLabel} — ${product.store.name}`;
  const description =
    product.description?.slice(0, 155) ||
    `Compra ${product.name}${priceLabel} en ${product.store.name} con stock real en Syncro Shop.`;
  return {
    title,
    description,
    openGraph: {
      type: "website",
      siteName: "Syncro Shop",
      title,
      description,
      images: product.images.slice(0, 1),
    },
    twitter: {
      card: "summary_large_image",
      title,
      description,
      images: product.images.slice(0, 1),
    },
  };
}

export default async function ProductPage({ params }: ProductPageProps) {
  const { productId } = await params;
  const product = await getStorefrontProduct(productId);
  if (!product) notFound();

  const customer = await getCurrentUser();
  const [moreFromStore, checkout, reviews] = await Promise.all([
    getMoreFromStoreCards(product.store.businessId, product.id),
    getPublicCheckout(product.store.businessId),
    getProductReviews(product.id, customer?.id),
  ]);
  // A long embedded form does not fit in a sticky column.
  const stickyPanel = checkout?.form.mode !== "embedded";
  const landingBlocks = parseLandingBlocks(product.landingBlocks);
  const shopifyClone = landingBlocks.find(
    (b): b is Extract<(typeof landingBlocks)[number], { type: "shopifyClone" }> => b.type === "shopifyClone",
  );

  // Full-page Shopify clone mode: ONLY keep Syncro Shop's Header & Footer,
  // rendering the exact cloned Shopify <main> in between with native COD modal on buy!
  if (shopifyClone) {
    return (
      <ShopifyFullPageClone
        html={shopifyClone.html}
        images={shopifyClone.images && shopifyClone.images.length > 0 ? shopifyClone.images : product.images}
        accentColor={shopifyClone.accentColor}
        fontStyle={shopifyClone.fontStyle}
        orderModal={shopifyClone.orderModal}
        stickyBar={shopifyClone.stickyBar}
        productId={product.id}
        productName={product.name}
        productImage={product.images[0] ?? null}
        variants={product.variants}
        store={{
          businessId: product.store.businessId,
          name: product.store.name,
        }}
        checkout={checkout}
        customer={customer}
      />
    );
  }

  return (
    <main id="top" className="mx-auto min-h-screen max-w-7xl scroll-mt-28 px-4 pb-28 pt-5 md:px-8 md:pb-16 md:pt-8">
      <nav aria-label="Ruta" className="mb-5 flex flex-wrap items-center gap-1 text-sm text-ink-500">
        <Link href="/" className="hover:text-ink-800">Inicio</Link>
        <ChevronRight className="h-4 w-4" />
        {product.store.slug ? (
          <Link href={`/tienda/${product.store.slug}`} className="hover:text-ink-800">{product.store.name}</Link>
        ) : (
          <span>{product.store.name}</span>
        )}
        <ChevronRight className="h-4 w-4" />
        <span className="line-clamp-1 text-ink-800">{product.name}</span>
      </nav>

      <div className="grid items-start gap-8 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-12">
        <div className="lg:sticky lg:top-28 lg:self-start">
          <ProductGallery images={product.images} alt={product.name} />
        </div>

        <div className={stickyPanel ? "lg:sticky lg:top-28 lg:self-start" : ""}>
          <div className="rounded-3xl border border-ink-200 bg-surface p-5 shadow-sm md:p-7">
            <ProductPurchasePanel
              productId={product.id}
              name={product.name}
              category={product.category}
              image={product.images[0] ?? null}
              isWeighable={product.isWeighable}
              variants={product.variants}
              rating={product.rating}
              store={{
                businessId: product.store.businessId,
                name: product.store.name,
                showBolivares: product.store.showBolivares,
                exchangeRate: product.store.exchangeRate,
              }}
              checkout={checkout}
              customer={customer}
            />
          </div>
        </div>
      </div>

      <div className="mt-10 grid gap-6 lg:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] lg:gap-12">
        <section className="rounded-3xl border border-ink-200 bg-surface p-5 shadow-sm md:p-7">
          <h2 className="mb-3 text-xl font-bold text-ink-900">Descripción</h2>
          {product.description ? (
            <p className="whitespace-pre-line leading-relaxed text-ink-700">{product.description}</p>
          ) : (
            <p className="text-ink-500">El vendedor todavía no agregó una descripción para este producto.</p>
          )}
        </section>

        {product.specifications.length > 0 && (
          <section className="rounded-3xl border border-ink-200 bg-surface p-5 shadow-sm md:p-7">
            <h2 className="mb-3 text-xl font-bold text-ink-900">Especificaciones</h2>
            <dl className="divide-y divide-ink-100 overflow-hidden rounded-2xl border border-ink-200">
              {product.specifications.map((spec) => (
                <div key={spec.label} className="grid grid-cols-[minmax(0,2fr)_minmax(0,3fr)] gap-4 px-4 py-3 text-sm odd:bg-ink-50/60">
                  <dt className="font-semibold text-ink-700">{spec.label}</dt>
                  <dd className="text-ink-900">{spec.value}</dd>
                </div>
              ))}
            </dl>
          </section>
        )}
      </div>

      {landingBlocks.length > 0 && (
        <div className="mt-14">
          <ProductLandingBlocks blocks={landingBlocks} buyHref={checkout?.form.mode === "embedded" ? "#comprar" : "#top"} />
        </div>
      )}

      <div className="mt-14">
        <ProductReviews productId={product.id} data={reviews} isLoggedIn={Boolean(customer)} />
      </div>

      <div className="mt-14">
        <StoreInfoCard store={product.store} productName={product.name} />
      </div>

      {moreFromStore.length > 0 && (
        <section className="mt-14">
          <div className="mb-5 flex items-end justify-between gap-4">
            <h2 className="text-xl font-bold text-ink-900 md:text-2xl">Más de {product.store.name}</h2>
            {product.store.slug && (
              <Link href={`/tienda/${product.store.slug}`} className="text-sm font-semibold text-brand-600 hover:text-brand-700">
                Ver todo
              </Link>
            )}
          </div>
          <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
            {moreFromStore.map((item) => <ProductCard key={item.id} product={item} showStore={false} />)}
          </div>
        </section>
      )}
    </main>
  );
}
