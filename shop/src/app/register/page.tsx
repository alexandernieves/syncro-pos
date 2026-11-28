import Link from "next/link";
import { MessageSquareText, Package, ShieldCheck } from "lucide-react";
import { RegisterForm } from "@/components/register-form";

export default async function RegisterPage({ searchParams }: { searchParams: Promise<{ callbackUrl?: string }> }) {
  const { callbackUrl: requested } = await searchParams;
  const callbackUrl = requested && requested.startsWith("/") && !requested.startsWith("//") ? requested : "/";
  return (
    <main className="mx-auto flex min-h-[88vh] max-w-5xl items-center px-4 py-8 md:px-8">
      <section className="grid w-full overflow-hidden rounded-3xl border border-ink-200 bg-surface shadow-sm md:grid-cols-2">
        <div className="bg-gradient-to-br from-brand-100 via-brand-50 to-white p-8 md:p-10">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">Únete a Syncro Shop</p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-ink-900">Crea tu cuenta de comprador</h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-600">
            Puedes comprar sin cuenta. Con una cuenta ves todos tus pedidos juntos y puedes calificar los productos.
          </p>
          <div className="mt-8 space-y-3 text-sm text-ink-700">
            <p className="flex items-center gap-2"><Package className="h-4 w-4 text-brand-500" /> Historial de tus pedidos</p>
            <p className="flex items-center gap-2"><MessageSquareText className="h-4 w-4 text-brand-500" /> Reseñas con estrellas</p>
            <p className="flex items-center gap-2"><ShieldCheck className="h-4 w-4 text-brand-500" /> Tus datos protegidos</p>
          </div>
        </div>
        <div className="p-8 md:p-10">
          <h2 className="text-2xl font-semibold text-ink-900">Crear cuenta</h2>
          <p className="mt-1 text-sm text-ink-600">Solo te toma un minuto.</p>
          <RegisterForm callbackUrl={callbackUrl} />
          <p className="mt-5 text-sm text-ink-600">
            ¿Ya tienes cuenta?{" "}
            <Link href={`/login?callbackUrl=${encodeURIComponent(callbackUrl)}`} className="font-semibold text-brand-600 hover:text-brand-700">Inicia sesión</Link>
          </p>
        </div>
      </section>
    </main>
  );
}
