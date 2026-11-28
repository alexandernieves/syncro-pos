import type { Metadata } from "next";
import "./globals.css";
import { Navbar } from "@/components/navbar";
import { Footer } from "@/components/footer";
import { CartProvider } from "@/context/cart-context";
import { CartDrawer } from "@/components/cart-drawer";

export const metadata: Metadata = {
    title: "Syncro Shop",
    description: "Compra en los comercios de tu ciudad y paga al recibir.",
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
            <Navbar />
            <div className="flex-1">{children}</div>
            <Footer />
            <CartDrawer />
          </CartProvider>
        </body>
      </html>
    );
}
