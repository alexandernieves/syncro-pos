import Link from "next/link";
import { Globe } from "lucide-react";

export function Footer() {
  return (
    <footer className="w-full border-t border-ink-200 bg-[#f7f7f7] text-ink-800">
      <div className="mx-auto max-w-[1920px] px-8 sm:px-12 md:px-16 lg:px-20 xl:px-24 2xl:px-28 py-12">
        <div className="grid grid-cols-1 gap-8 sm:grid-cols-2 md:grid-cols-3 lg:grid-cols-3">
          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-ink-900">Compradores</h3>
            <ul className="space-y-2.5 text-sm text-ink-700">
              <li><Link href="/" className="hover:underline">Explorar tiendas</Link></li>
              <li><Link href="/cart" className="hover:underline">Mi carrito</Link></li>
              <li><Link href="/mis-pedidos" className="hover:underline">Mis pedidos</Link></li>
              <li><Link href="/register" className="hover:underline">Crear una cuenta</Link></li>
              <li><span className="text-ink-500">Pagas al recibir tu pedido</span></li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-ink-900">Comercios</h3>
            <ul className="space-y-2.5 text-sm text-ink-700">
              <li><span>Vende en Syncro Shop con tu Syncro POS</span></li>
              <li><span className="text-ink-500">Tu inventario y tus ventas en un solo lugar</span></li>
              <li><span className="text-ink-500">Recibe pedidos y apruébalos desde el POS</span></li>
            </ul>
          </div>

          <div className="space-y-3">
            <h3 className="text-sm font-semibold text-ink-900 flex items-center gap-2">
              Syncro Shop
            </h3>
            <ul className="space-y-2.5 text-sm text-ink-700">
              <li><Link href="#" className="hover:underline">Novedades 2026</Link></li>
              <li><Link href="#" className="hover:underline">Sala de prensa</Link></li>
              <li><Link href="#" className="hover:underline">Empleo e Innovación</Link></li>
              <li><Link href="#" className="hover:underline">Inversores</Link></li>
              <li><Link href="#" className="hover:underline">Iniciativa Syncro.org</Link></li>
            </ul>
          </div>
        </div>

        <div className="mt-12 border-t border-ink-200 pt-6">
          <div className="flex flex-col gap-4 text-xs text-ink-700 sm:flex-row sm:items-center sm:justify-between">
            <div className="flex flex-wrap items-center gap-x-2 gap-y-1">
              <span>© {new Date().getFullYear()} Syncro Shop, Inc.</span>
              <span>·</span>
              <Link href="#" className="hover:underline">Privacidad</Link>
              <span>·</span>
              <Link href="#" className="hover:underline">Términos</Link>
              <span>·</span>
              <Link href="#" className="hover:underline">Información de la compañía</Link>
            </div>

            <div className="flex flex-wrap items-center gap-6 font-medium text-ink-900">
              <div className="flex items-center gap-1.5 cursor-pointer hover:underline">
                <Globe className="h-4 w-4" />
                <span>Español (MX)</span>
              </div>
              <div className="flex items-center gap-1.5 cursor-pointer hover:underline font-semibold">
                <span>$ USD</span>
              </div>
              <div className="flex items-center gap-4 text-ink-800">
                <a href="#" aria-label="Facebook" className="hover:text-brand-600 transition-colors">
                  <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24">
                    <path d="M24 12.073c0-6.627-5.373-12-12-12s-12 5.373-12 12c0 5.99 4.388 10.954 10.125 11.854v-8.385H7.078v-3.47h3.047V9.43c0-3.007 1.792-4.669 4.533-4.669 1.312 0 2.686.235 2.686.235v2.953H15.83c-1.491 0-1.956.925-1.956 1.874v2.25h3.328l-.532 3.47h-2.796v8.385C19.612 23.027 24 18.062 24 12.073z" />
                  </svg>
                </a>
                <a href="#" aria-label="Twitter / X" className="hover:text-brand-600 transition-colors">
                  <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24">
                    <path d="M18.244 2.25h3.308l-7.227 8.26 8.502 11.24H16.17l-5.214-6.817L4.99 21.75H1.68l7.73-8.835L1.254 2.25H8.08l4.713 6.231zm-1.161 17.52h1.833L7.084 4.126H5.117z" />
                  </svg>
                </a>
                <a href="#" aria-label="Instagram" className="hover:text-brand-600 transition-colors">
                  <svg className="h-4 w-4 fill-current" viewBox="0 0 24 24">
                    <path d="M12 2.163c3.204 0 3.584.012 4.85.07 3.252.148 4.771 1.691 4.919 4.919.058 1.265.069 1.645.069 4.849 0 3.205-.012 3.584-.069 4.849-.149 3.225-1.664 4.771-4.919 4.919-1.266.058-1.644.07-4.85.07-3.204 0-3.584-.012-4.849-.07-3.26-.149-4.771-1.699-4.919-4.92-.058-1.265-.07-1.644-.07-4.849 0-3.204.013-3.583.07-4.849.149-3.227 1.664-4.771 4.919-4.919 1.266-.057 1.645-.069 4.849-.069zm0-2.163c-3.259 0-3.667.014-4.947.072-4.358.2-6.78 2.618-6.98 6.98-.059 1.281-.073 1.689-.073 4.948 0 3.259.014 3.668.072 4.948.2 4.358 2.618 6.78 6.98 6.98 1.281.058 1.689.072 4.948.072 3.259 0 3.668-.014 4.948-.072 4.354-.2 6.782-2.618 6.979-6.98.059-1.28.073-1.689.073-4.948 0-3.259-.014-3.667-.072-4.947-.196-4.354-2.617-6.78-6.979-6.98-1.281-.059-1.69-.073-4.949-.073zm0 5.838c-3.403 0-6.162 2.759-6.162 6.162s2.759 6.163 6.162 6.163 6.162-2.759 6.162-6.163c0-3.403-2.759-6.162-6.162-6.162zm0 10.162c-2.209 0-4-1.79-4-4 0-2.209 1.791-4 4-4s4 1.791 4 4c0 2.21-1.791 4-4 4zm6.406-11.845c-.796 0-1.441.645-1.441 1.44s.645 1.44 1.441 1.44c.795 0 1.439-.645 1.439-1.44s-.644-1.44-1.439-1.44z" />
                  </svg>
                </a>
              </div>
            </div>
          </div>
        </div>
      </div>
    </footer>
  );
}
