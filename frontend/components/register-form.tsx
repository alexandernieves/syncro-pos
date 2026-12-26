"use client";

import * as React from "react";
import { useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { useTheme } from "next-themes";
import { motion } from "framer-motion";
import { API_URL } from "@/lib/constants";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DotField } from "@/components/reactbits/dot-field";
import { toast } from "sonner";
import {
  IconBuildingStore,
  IconLock,
  IconShieldCheck,
  IconMail,
} from "@tabler/icons-react";
import { Eye, EyeOff } from "lucide-react";
import { adoptAccount } from "@/lib/auth-helpers";
import { PhoneField } from "@/components/forms/contact-fields";
import { GoogleAuthButton } from "@/components/google-auth-button";

const COUNTRIES = ["Venezuela"];

const VENEZUELA_STATES = [
  "Amazonas",
  "Anzoátegui",
  "Apure",
  "Aragua",
  "Barinas",
  "Bolívar",
  "Carabobo",
  "Cojedes",
  "Delta Amacuro",
  "Distrito Capital",
  "Falcón",
  "Guárico",
  "Lara",
  "Mérida",
  "Miranda",
  "Monagas",
  "Nueva Esparta",
  "Portuguesa",
  "Sucre",
  "Táchira",
  "Trujillo",
  "Vargas (La Guaira)",
  "Yaracuy",
  "Zulia",
];


export function RegisterForm() {
  /*
   * Registration is a single step now.
   *
   * It used to open by asking which trade the shop was in, and that answer
   * decided which modules got switched on. The same base serves a bodega, a
   * minimarket, a hardware store and a boutique, so the question bought
   * nothing and cost a screen. Every account starts with everything enabled
   * and trims it from Configuración.
   */
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [phoneValid, setPhoneValid] = useState(true);
  const [password, setPassword] = useState("");
  const [country, setCountry] = useState("Venezuela");
  const [city, setCity] = useState("");
  const [showPassword, setShowPassword] = useState(false);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const router = useRouter();
  const { resolvedTheme } = useTheme();
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const isDark = mounted && resolvedTheme === "dark";

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);
    if (!name.trim()) { setErrorMsg("Ingresa el nombre o razón social de tu negocio"); return toast.error("Ingresa el nombre o razón social de tu negocio"); }
    if (!email.trim()) { setErrorMsg("Ingresa tu correo electrónico"); return toast.error("Ingresa tu correo electrónico"); }
    if (!phone.trim() || !phoneValid) { setErrorMsg("Ingresa un número de WhatsApp válido (ej. 412 1234567)"); return toast.error("Ingresa un número de WhatsApp válido"); }
    if (!country) { setErrorMsg("Seleccione su país"); return toast.error("Seleccione su país"); }
    if (!city.trim()) { setErrorMsg("Seleccione su estado o ciudad"); return toast.error("Seleccione su estado o ciudad"); }
    if (password.length < 6) { setErrorMsg("La contraseña debe tener al menos 6 caracteres"); return toast.error("La contraseña debe tener al menos 6 caracteres"); }

    setLoading(true);

    const registerPromise = async () => {
      // 1. Register. No trade is sent: the backend gives every new business
      // the same full set of modules.
      const registerRes = await fetch(`${API_URL}/auth/register`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name: name.trim(),
          businessName: name.trim(),
          email: email.trim().toLowerCase(),
          phone: phone.trim(),
          password,
          country,
          city: city.trim(),
          role: "ownerpos",
        }),
      });

      const regData = await registerRes.json();
      if (!registerRes.ok) {
        throw new Error(regData.message || "Error al crear la cuenta");
      }

      // 2. Auto-login to provide instant onboarding
      try {
        const loginRes = await fetch(`${API_URL}/auth/login`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            email: email.trim().toLowerCase(),
            password,
          }),
        });

        if (loginRes.ok) {
          const loginData = await loginRes.json();
          const token: string = loginData.access_token;
          // A new account: nothing of whoever used this device before may stay
          await adoptAccount(loginData.user);
          const isStandalonePwa =
            typeof window !== "undefined" &&
            window.matchMedia("(display-mode: standalone)").matches;

          if (isStandalonePwa) {
            sessionStorage.setItem("token", token);
            sessionStorage.setItem("user", JSON.stringify(loginData.user));
            document.cookie = `token=${token}; path=/; SameSite=Strict; Secure`;
          } else {
            localStorage.setItem("token", token);
            localStorage.setItem("user", JSON.stringify(loginData.user));
            document.cookie = `token=${token}; path=/; max-age=28800; SameSite=Strict; Secure`;
          }

          return { autoLogin: true, user: loginData.user };
        }
      } catch {
        // Fallback if auto-login network fails
      }

      return { autoLogin: false };
    };

    toast.promise(registerPromise(), {
      loading: "Configurando tu terminal y espacio de trabajo...",
      success: (data) => {
        setLoading(false);
        if (data?.autoLogin) {
          window.location.assign("/dashboard");
          return "Espacio configurado. Ya puedes empezar a vender.";
        } else {
          router.push("/login");
          return "Cuenta registrada. Inicia sesión para acceder a tu terminal.";
        }
      },
      error: (err) => {
        setLoading(false);
        const msg = err?.message || "Error al registrarse";
        setErrorMsg(msg);
        return msg;
      },
    });
  };

  return (
    <div
      className="h-dvh w-full text-foreground flex flex-col overflow-hidden selection:bg-primary/20"
      style={{
        background: isDark
          ? "radial-gradient(ellipse 90% 70% at 15% 0%, #351a10 0%, #22120b 38%, #0f0906 100%)"
          : "radial-gradient(ellipse 90% 70% at 15% 0%, #fdebe4 0%, #f7eae4 42%, #f6f5f2 100%)",
      }}
    >
      {/* Ambient background — warm orange brand gradient with interactive dot field */}
      <div className="fixed inset-0 pointer-events-none">
        <DotField
          dotRadius={2.8}
          dotSpacing={16}
          cursorRadius={380}
          bulgeOnly
          bulgeStrength={85}
          glowRadius={240}
          gradientFrom={isDark ? "rgba(242, 107, 58, 0.7)" : "rgba(230, 95, 45, 0.55)"}
          gradientTo={isDark ? "rgba(242, 107, 58, 0.4)" : "rgba(210, 80, 35, 0.35)"}
          glowColor={isDark ? "#4d2215" : "#fcd8c9"}
        />
      </div>

      {/* Slim corporate header */}
      <header className="relative z-10 shrink-0 w-full px-6 py-3.5">
        <div className="max-w-5xl mx-auto flex items-center justify-between">
          <a href="/" className="flex items-center gap-2.5">
            <div className="size-8 rounded-lg overflow-hidden flex items-center justify-center shadow-xs">
              <img src="/finance-nubi-512.png" alt="Nubi" className="size-full object-cover" />
            </div>
            <span className="font-bold text-sm tracking-tight text-foreground">Nubi</span>
          </a>


          <div className="flex items-center gap-2 text-xs">
            <span className="text-muted-foreground hidden sm:inline">¿Ya tienes cuenta?</span>
            <a
              href="/login"
              className="font-semibold text-foreground hover:underline underline-offset-4"
            >
              Iniciar sesión
            </a>
          </div>
        </div>
      </header>

      {/* Main content — fixed viewport, no scroll */}
      <main className="relative z-10 flex-1 min-h-0 overflow-y-auto flex items-start justify-center px-4 sm:px-6 py-4">
        <motion.div
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.35, ease: [0.22, 1, 0.36, 1] }}
          className="w-full max-w-sm my-auto"
        >
              <div className="rounded-xl border border-border/80 bg-card p-6 shadow-sm">
                <h2 className="text-lg font-bold tracking-tight text-foreground mb-4">
                  Crea tu cuenta
                </h2>

                <div className="mb-4 space-y-3">
                  <GoogleAuthButton remember disabled={loading} />
                  <div className="flex w-full items-center gap-3 text-[11px] uppercase tracking-wide text-muted-foreground">
                    <span className="h-px flex-1 bg-border" /> o con correo <span className="h-px flex-1 bg-border" />
                  </div>
                </div>

                <form onSubmit={handleSubmit} className="space-y-3">
                  <div className="space-y-1.5">
                    <Label htmlFor="name" className="text-xs font-medium text-foreground">
                      Nombre del negocio
                    </Label>
                    <div className="relative">
                      <IconBuildingStore className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                      <Input
                        id="name"
                        placeholder="Ej. Bodega la esquina"
                        value={name}
                        onChange={(e) => setName(e.target.value)}
                        className="pl-9 h-9 text-sm"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="email" className="text-xs font-medium text-foreground">
                      Correo electrónico
                    </Label>
                    <div className="relative">
                      <IconMail className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                      <Input
                        id="email"
                        type="email"
                        placeholder="admin@tunegocio.com"
                        value={email}
                        onChange={(e) => setEmail(e.target.value)}
                        className="pl-9 h-9 text-sm"
                        required
                      />
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="whatsapp" className="text-xs font-medium text-foreground">
                      WhatsApp (para activación VIP)
                    </Label>
                    <PhoneField
                      id="whatsapp"
                      value={phone}
                      accountCountry={country}
                      onChange={({ value, valid }) => {
                        setPhone(value);
                        setPhoneValid(valid);
                      }}
                    />
                  </div>

                  <div className="grid grid-cols-2 gap-2.5">
                    <div className="space-y-1.5">
                      <Label htmlFor="country" className="text-xs font-medium text-foreground">
                        País
                      </Label>
                      <select
                        id="country"
                        value={country}
                        onChange={(e) => setCountry(e.target.value)}
                        className="flex h-9 w-full rounded-md border border-input bg-background text-foreground px-3 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                        required
                      >
                        {COUNTRIES.map((c) => (
                          <option key={c} value={c}>
                            {c}
                          </option>
                        ))}
                      </select>
                    </div>

                    <div className="space-y-1.5">
                      <Label htmlFor="city" className="text-xs font-medium text-foreground">
                        Estado
                      </Label>
                      <select
                        id="city"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        className="flex h-9 w-full rounded-md border border-input bg-background text-foreground px-3 text-sm shadow-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                        required
                      >
                        <option value="" disabled>
                          Selecciona...
                        </option>
                        {VENEZUELA_STATES.map((s) => (
                          <option key={s} value={s}>
                            {s}
                          </option>
                        ))}
                      </select>
                    </div>
                  </div>

                  <div className="space-y-1.5">
                    <Label htmlFor="password" className="text-xs font-medium text-foreground">
                      Contraseña
                    </Label>
                    <div className="relative">
                      <IconLock className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
                      <Input
                        id="password"
                        type={showPassword ? "text" : "password"}
                        placeholder="Mínimo 6 caracteres"
                        value={password}
                        onChange={(e) => setPassword(e.target.value)}
                        className="pl-9 pr-9 h-9 text-sm"
                        required
                      />
                      <button
                        type="button"
                        onClick={() => setShowPassword(!showPassword)}
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                      >
                        {showPassword ? <EyeOff size={15} /> : <Eye size={15} />}
                      </button>
                    </div>
                  </div>

                  {errorMsg && (
                    <div
                      role="alert"
                      className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs font-medium text-destructive"
                    >
                      {errorMsg}
                    </div>
                  )}

                  <Button
                    type="submit"
                    className="w-full h-9.5 text-sm font-semibold mt-2"
                    disabled={loading}
                  >
                    {loading ? "Configurando..." : "Crear cuenta"}
                  </Button>

                  <div className="pt-1 flex items-center justify-center gap-1.5 text-[11px] text-muted-foreground">
                    <IconShieldCheck className="size-3.5 shrink-0" />
                    <span>Datos cifrados y aislados por comercio</span>
                  </div>
                </form>
              </div>
        </motion.div>
      </main>

      <footer className="relative z-10 shrink-0 w-full px-6 py-2.5 text-center text-[11px] text-muted-foreground">
        Nubi © {new Date().getFullYear()}
      </footer>
    </div>
  );
}
