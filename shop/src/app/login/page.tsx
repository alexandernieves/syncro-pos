"use client";
import Link from "next/link";
import { FormEvent, useMemo, useState } from "react";
import { useSearchParams } from "next/navigation";
import { signIn } from "next-auth/react";
import { MessageSquareText, ShieldCheck, Package } from "lucide-react";
export default function LoginPage() {
    const searchParams = useSearchParams();
    const [email, setEmail] = useState("");
    const [password, setPassword] = useState("");
    const [error, setError] = useState("");
    const [isLoading, setIsLoading] = useState(false);
    const callbackUrl = useMemo(() => {
        const requested = searchParams.get("callbackUrl") ?? "/";
        if (!requested.startsWith("/") || requested.startsWith("//"))
            return "/";
        return requested;
    }, [searchParams]);
    async function onCredentialsLogin(event: FormEvent<HTMLFormElement>) {
        event.preventDefault();
        setError("");
        setIsLoading(true);
        const result = await signIn("credentials", {
            email,
            password,
            redirect: false,
            callbackUrl
        });
        if (result?.ok && !result.error) {
            window.location.href = callbackUrl;
            return;
        }
        if (result?.error || !result?.ok) {
            setError("Correo electrónico o contraseña incorrectos.");
            setIsLoading(false);
        }
    }
    return (<main className="mx-auto flex min-h-[88vh] max-w-5xl items-center px-4 py-8 md:px-8">
      <section className="grid w-full overflow-hidden rounded-3xl border border-ink-200 bg-surface shadow-sm md:grid-cols-2">
        <div className="bg-gradient-to-br from-brand-50 via-white to-brand-100 p-8 md:p-10">
          <p className="text-xs font-semibold uppercase tracking-[0.16em] text-brand-600">
            Bienvenido de nuevo
          </p>
          <h1 className="mt-3 text-3xl font-bold tracking-tight text-ink-900">
            Inicia sesión en Syncro Shop
          </h1>
          <p className="mt-3 text-sm leading-relaxed text-ink-600">
            Para comprar no necesitas cuenta. Con tu cuenta puedes ver tus pedidos en un solo lugar y dejar reseñas de lo que compraste.
          </p>
          <div className="mt-8 space-y-3 text-sm text-ink-700">
            <p className="flex items-center gap-2">
              <Package className="h-4 w-4 text-brand-500"/>
              Tus pedidos y su estado
            </p>
            <p className="flex items-center gap-2">
              <ShieldCheck className="h-4 w-4 text-brand-500"/>
              Tus datos protegidos
            </p>
            <p className="flex items-center gap-2">
              <MessageSquareText className="h-4 w-4 text-brand-500"/>
              Reseñas de los productos que compraste
            </p>
          </div>
        </div>

        <div className="p-8 md:p-10">
          <h2 className="text-2xl font-semibold text-ink-900">Iniciar sesión</h2>
          <p className="mt-1 text-sm text-ink-600">Con el correo y la contraseña de tu cuenta de Syncro Shop.</p>

          
          <form onSubmit={onCredentialsLogin} className="mt-5 space-y-3">
            <input type="email" required placeholder="Correo electrónico" value={email} onChange={(event) => setEmail(event.target.value)} className="w-full rounded-xl border border-ink-300 px-3.5 py-2.5 text-ink-800 outline-none ring-brand-300 focus:ring-2"/>
            <input type="password" required placeholder="Contraseña" value={password} onChange={(event) => setPassword(event.target.value)} className="w-full rounded-xl border border-ink-300 px-3.5 py-2.5 text-ink-800 outline-none ring-brand-300 focus:ring-2"/>
            {error ? <p className="text-sm text-brand-700">{error}</p> : null}
            <button disabled={isLoading} className="w-full rounded-xl bg-brand-500 px-4 py-2.5 font-semibold text-white hover:bg-brand-600 disabled:opacity-70">
              {isLoading ? "Iniciando sesión..." : "Iniciar sesión"}
            </button>
          </form>


          <p className="mt-5 text-sm text-ink-600">
            ¿Eres nuevo por aquí?{" "}
            <Link href={`/register?callbackUrl=${encodeURIComponent(callbackUrl)}`} className="font-semibold text-brand-600 hover:text-brand-700">
              Crear una cuenta
            </Link>
          </p>
        </div>
      </section>
    </main>);
}
