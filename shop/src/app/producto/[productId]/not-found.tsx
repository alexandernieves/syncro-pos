import Link from "next/link";
import { PackageX } from "lucide-react";

export default function ProductNotFound() {
  return (
    <main className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
      <PackageX className="h-14 w-14 text-ink-300" strokeWidth={1.3} />
      <h1 className="text-2xl font-bold text-ink-900">Este producto no está disponible</h1>
      <p className="text-ink-600">Puede que el vendedor lo haya retirado de Syncro Shop o que el enlace no sea correcto.</p>
      <Link href="/" className="rounded-full bg-brand-500 px-6 py-3 font-semibold text-white hover:bg-brand-600">
        Ver otros productos
      </Link>
    </main>
  );
}
