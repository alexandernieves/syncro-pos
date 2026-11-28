import Link from "next/link";
import { Globe, ShieldCheck, Store } from "lucide-react";

export function Footer() {
  return (
    <footer className="w-full border-t border-ink-200 bg-[#FAF6F1] pb-20 text-ink-800 md:pb-0">
      <div className="mx-auto max-w-[1920px] px-4 py-12 sm:px-8 md:px-12 lg:px-16 xl:px-24">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 md:grid-cols-3">
          {/* Column 1: Compradores */}
          <div className="space-y-3">
            <h3 className="text-sm font-extrabold text-ink-900">Compradores</h3>
            <ul className="space-y-2.5 text-sm text-ink-700">
              <li><Link href="/" className="hover:text-brand-600 hover:underline">Explorar portada</Link></li>
              <li><Link href="/stores" className="hover:text-brand-600 hover:underline">Directorio de tiendas</Link></li>
              <li><Link href="/?offers=1" className="hover:text-brand-600 hover:underline">Ofertas del día</Link></li>
              <li><Link href="/favoritos" className="hover:text-brand-600 hover:underline">Mis favoritos</Link></li>
              <li><Link href="/cart" className="hover:text-brand-600 hover:underline">Mi carrito</Link></li>
              <li><Link href="/mis-pedidos" className="hover:text-brand-600 hover:underline">Mis pedidos</Link></li>
            </ul>
          </div>

          {/* Column 2: Comercios */}
          <div className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-ink-900">
              <Store className="h-4 w-4 text-brand-500" />
              Comercios con Syncro POS
            </h3>
            <ul className="space-y-2.5 text-sm text-ink-700">
              <li>Publica tu catálogo en Syncro Shop sin duplicar inventario</li>
              <li className="text-ink-500">Stock sincronizado en vivo por sucursal</li>
              <li className="text-ink-500">Recibe y aprueba pedidos directo desde tu caja POS</li>
              <li><Link href="/register" className="font-semibold text-brand-600 hover:underline">Crear cuenta de cliente →</Link></li>
            </ul>
          </div>

          {/* Column 3: Confianza */}
          <div className="space-y-3">
            <h3 className="flex items-center gap-1.5 text-sm font-extrabold text-ink-900">
              <ShieldCheck className="h-4 w-4 text-emerald-600" />
              Compra segura
            </h3>
            <p className="text-sm leading-relaxed text-ink-600">
              Syncro Shop conecta directamente a compradores con comercios reales que operan con Syncro POS. Pides en segundos y pagas directo al comercio al recibir o retirar.
            </p>
          </div>
        </div>

        <div className="mt-10 border-t border-ink-200/80 pt-6">
          <div className="flex flex-col gap-4 text-xs text-ink-600 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span className="font-semibold text-ink-800">© {new Date().getFullYear()} Syncro Shop</span>
              <span>·</span>
              <span>Impulsado por Syncro POS</span>
            </div>

            <div className="flex flex-wrap items-center gap-5 font-semibold text-ink-800">
              <span className="inline-flex items-center gap-1.5">
                <Globe className="h-4 w-4 text-brand-500" />
                Español (VE)
              </span>
              <span>USD · Bs (BCV)</span>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
