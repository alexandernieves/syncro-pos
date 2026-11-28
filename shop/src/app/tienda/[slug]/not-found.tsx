import Link from "next/link";
import { Store } from "lucide-react";

export default function StoreNotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
      <Store className="h-14 w-14 text-ink-300" strokeWidth={1.3} />
      <h1 className="text-2xl font-bold text-ink-900">Esta tienda no está disponible</h1>
      <p className="text-ink-600">Puede que el enlace no sea correcto o que la tienda ya no venda en Syncro Shop.</p>
      <Link href="/" className="rounded-full bg-brand-500 px-6 py-3 font-semibold text-white hover:bg-brand-600">Ver otras tiendas</Link>
    </main>
  );
}
