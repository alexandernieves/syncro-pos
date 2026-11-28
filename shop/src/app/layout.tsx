import type { Metadata } from "next";
import "./globals.css";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { CartProvider } from "@/context/cart-context";
import { FavoritesProvider } from "@/context/favorites-context";
import { CartDrawer } from "@/components/cart-drawer";
import { MobileTabBar } from "@/components/mobile-tab-bar";

const siteUrl = process.env.NEXT_PUBLIC_SITE_URL || "https://syncro.shop";

export const metadata: Metadata = {
  metadataBase: new URL(siteUrl),
  title: {
    default: "Syncro Shop · Compra directo en comercios de tu ciudad",
    template: "%s | Syncro Shop",
  },
  description:
    "Explora tiendas locales con inventario real sincronizado desde Syncro POS. Pide con delivery o retiro en tienda y paga al recibir.",
  openGraph: {
    type: "website",
    siteName: "Syncro Shop",
    locale: "es_VE",
    title: "Syncro Shop · Compra directo en comercios de tu ciudad",
    description:
      "Inventario real en vivo desde Syncro POS. Delivery o retiro en tienda, paga al recibir.",
    images: ["/images/syncshop.png"],
  },
  twitter: {
    card: "summary_large_image",
  },
  icons: {
    icon: "/images/syncshop.png",
    shortcut: "/images/syncshop.png",
    apple: "/images/syncshop.png",
  },
};

export default function RootLayout({ children }: Readonly<{
  children: React.ReactNode;
}>) {
  return (
    <html lang="es" suppressHydrationWarning>
      <body className="antialiased flex flex-col min-h-screen" suppressHydrationWarning>
        <CartProvider>
          <FavoritesProvider>
            <Navbar />
            <div className="flex-1">{children}</div>
            <Footer />
            <CartDrawer />
            <MobileTabBar />
          </FavoritesProvider>
        </CartProvider>
      </body>
    </html>
  );
}
