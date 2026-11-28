"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { signIn } from "next-auth/react";
import { registerCustomer, type RegisterResult } from "@/app/account-actions";

const inputClass = "w-full rounded-xl border border-ink-300 px-3.5 py-2.5 text-ink-800 outline-none ring-brand-300 focus:ring-2";

/** Creates the account and signs the customer in right away. */
export function RegisterForm({ callbackUrl = "/" }: { callbackUrl?: string }) {
  const [state, formAction, pending] = useActionState<RegisterResult | null, FormData>(registerCustomer, null);
  const credentials = useRef<{ email: string; password: string } | null>(null);
  const [signingIn, setSigningIn] = useState(false);

  useEffect(() => {
    if (state?.ok && credentials.current) {
      setSigningIn(true);
      signIn("credentials", { ...credentials.current, redirect: true, callbackUrl });
    }
  }, [state, callbackUrl]);

  return (
    <form
      action={(formData) => {
        credentials.current = { email: String(formData.get("email")), password: String(formData.get("password")) };
        formAction(formData);
      }}
      className="mt-5 space-y-3"
    >
      <input name="name" required autoComplete="name" placeholder="Nombre y apellido" className={inputClass} />
      <input name="email" type="email" required autoComplete="email" placeholder="Correo electrónico" className={inputClass} />
      <input name="phone" type="tel" autoComplete="tel" placeholder="Teléfono (opcional)" className={inputClass} />
      <input name="password" type="password" minLength={8} required autoComplete="new-password" placeholder="Contraseña (mínimo 8 caracteres)" className={inputClass} />
      {state && !state.ok && <p role="alert" className="text-sm text-red-600">{state.error}</p>}
      <button disabled={pending || signingIn} className="w-full rounded-xl bg-brand-500 px-4 py-2.5 font-semibold text-white hover:bg-brand-600 disabled:opacity-70">
        {signingIn ? "Entrando..." : pending ? "Creando tu cuenta..." : "Crear cuenta"}
      </button>
    </form>
  );
}
