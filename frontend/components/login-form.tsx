"use client"

import * as React from "react"
import { useState, useEffect, useId } from "react"
import { useRouter } from "next/navigation"
import { cn } from "@/lib/utils"
import { API_URL } from "@/lib/constants"
import { Button } from "@/components/ui/button"
import {
  Card,
  CardContent,
  CardDescription,
  CardHeader,
  CardTitle,
} from "@/components/ui/card"
import {
  Field,
  FieldDescription,
  FieldGroup,
  FieldLabel,
} from "@/components/ui/field"
import { Input } from "@/components/ui/input"
import { Checkbox } from "@/components/ui/checkbox"
import { takeSuspendedMessage } from "@/components/suspended-session-guard"
import { toast } from "sonner"
import { Eye, EyeOff, Trash2, ArrowLeft, ChevronRight } from "lucide-react"
import { adoptAccount, isPosOnlyUser } from "@/lib/auth-helpers"
import { type BioSupport, biometricSupport, hasBiometric, signInWithBiometric } from "@/lib/biometric"
import { FingerprintScan, type ScanState } from "@/components/fingerprint-scan"
import { GoogleAuthButton } from "@/components/google-auth-button"

interface SavedProfile {
  email: string
  name: string
  role?: string
  businessName?: string
  lastLogin: string
  /** Support messages this profile hasn't read (from the server; only the number) */
  unread?: number
}

// ── Saved profiles kept on this device too ───────────────────────────────────
// The list also lives in this computer, so the login shows it right away even when the server
// answers slowly or not at all; the server copy refreshes it.
const PROFILES_KEY = "syncro-saved-profiles"
function cachedProfiles(): SavedProfile[] {
  try {
    const list = JSON.parse(localStorage.getItem(PROFILES_KEY) || "[]")
    return Array.isArray(list) ? list.filter((p) => p && typeof p.email === "string") : []
  } catch {
    return []
  }
}
function cacheProfiles(list: SavedProfile[]) {
  try {
    localStorage.setItem(PROFILES_KEY, JSON.stringify(list))
  } catch {
    // storage blocked
  }
}

// ── Helper: get stored token regardless of PWA/browser mode ──────────────────
function getStoredToken(): string | null {
  if (typeof window === "undefined") return null
  const isPwa = window.matchMedia("(display-mode: standalone)").matches
  return isPwa ? sessionStorage.getItem("token") : localStorage.getItem("token")
}

// ── Helper: get/create clientId bound to this browser ────────────────────────
function getClientId(): string {
  if (typeof window === "undefined") return ""
  let clientId = localStorage.getItem("syncro_cid")
  if (!clientId) {
    clientId =
      typeof crypto !== "undefined" && crypto.randomUUID
        ? crypto.randomUUID()
        : Math.random().toString(36).substring(2) + Date.now().toString(36)
    localStorage.setItem("syncro_cid", clientId)
  }
  return clientId
}

/**
 * Signing in to a different business: forget what belonged to the previous one (its branch
 * above all). Otherwise the screens load with a branch of another business and come out empty.
 */
export function LoginForm({
  className,
  ...props
}: React.ComponentProps<"div">) {
  const [email, setEmail] = useState("")
  const [password, setPassword] = useState("")
  const [showPassword, setShowPassword] = useState(false)
  const [loading, setLoading] = useState(false)
  const [savedProfiles, setSavedProfiles] = useState<SavedProfile[]>([])
  const [selectedProfile, setSelectedProfile] = useState<SavedProfile | null>(null)
  const [viewMode, setViewMode] = useState<"profiles" | "password" | "classic">("classic")
  // Only save the profile on this device when the person asks for it
  const [rememberProfile, setRememberProfile] = useState(false)
  const rememberId = useId()
  const [isStandalone, setIsStandalone] = useState(false)
  const [mounted, setMounted] = useState(false)
  const [googleExchanging, setGoogleExchanging] = useState(false)
  const router = useRouter()
  const isDesktop = typeof window !== "undefined" && "electron" in window

  // ── Unique IDs for this render — defeats browser autocomplete heuristics ───
  // useId() produces a stable but unique-per-mount string like ":r0:", ":r1:", etc.
  const uid = useId()
  const emailId   = `em-${uid}`
  const passwordId = `pw-${uid}`
  const decoyId   = `dc-${uid}`

  // ── Mount ─────────────────────────────────────────────────────────────────
  useEffect(() => {
    setMounted(true)
    const suspended = takeSuspendedMessage()
    if (suspended) toast.error(suspended, { duration: 12000 })
    if (typeof window !== "undefined") {
      const standalone = window.matchMedia("(display-mode: standalone)").matches
      setIsStandalone(standalone)
      // Only load saved profiles in browser mode with a valid auth token
      if (!standalone) {
        loadSavedProfiles()
      }

      const params = new URLSearchParams(window.location.search)
      const googleCode = params.get("google_code")
      const googleError = params.get("google_error")
      if (googleCode || googleError) {
        window.history.replaceState({}, "", window.location.pathname)
      }
      if (googleError) {
        toast.error(googleError, { duration: 6000 })
      } else if (googleCode) {
        setGoogleExchanging(true)
        ;(async () => {
          try {
            const res = await fetch(`${API_URL}/auth/google/exchange`, {
              method: "POST",
              headers: { "Content-Type": "application/json" },
              body: JSON.stringify({ code: googleCode }),
            })
            const data = await res.json().catch(() => null)
            if (!res.ok || !data?.access_token || !data?.user) {
              throw new Error(data?.message || "No se pudo completar el acceso con Google")
            }
            const userEmail = String(data.user.email || "")
            const alreadySaved = cachedProfiles().some(
              (p) => p.email.toLowerCase() === userEmail.toLowerCase(),
            )
            toast.success(
              data.isNewUser
                ? "¡Cuenta creada con Google! Bienvenido a Nubi."
                : "¡Sesión iniciada con Google!",
            )
            await finishLogin(data, userEmail, Boolean(data.remember) || alreadySaved)
          } catch (err: any) {
            setGoogleExchanging(false)
            toast.error(err?.message || "Error al iniciar sesión con Google")
          }
        })()
      }
    }

    // Cleanup: clear sensitive state on unmount
    return () => {
      setEmail("")
      setPassword("")
    }
  }, [])

  // While the profiles are on screen, their unread message numbers stay fresh
  useEffect(() => {
    if (viewMode !== "profiles") return
    const refresh = async () => {
      try {
        const response = await fetch(`${API_URL}/auth/saved-profiles?clientId=${getClientId()}`, { cache: "no-store" })
        if (!response.ok) return
        const fresh = (await response.json()) as SavedProfile[]
        if (!Array.isArray(fresh)) return
        const counts = new Map(fresh.map((p) => [p.email.toLowerCase(), p.unread ?? 0]))
        setSavedProfiles((list) => list.map((p) => (counts.has(p.email.toLowerCase()) ? { ...p, unread: counts.get(p.email.toLowerCase()) } : p)))
      } catch {
        // offline: keep the last numbers
      }
    }
    const id = window.setInterval(refresh, 30_000)
    window.addEventListener("focus", refresh)
    return () => { window.clearInterval(id); window.removeEventListener("focus", refresh) }
  }, [viewMode])

  // ── Load Saved Profiles ───────────────────────────────────────────────────
  const showProfiles = (profiles: SavedProfile[]) => {
    setSavedProfiles(profiles)
    if (profiles.length > 0) setViewMode((v) => (v === "classic" ? "profiles" : v))
  }

  // First the copy on this computer (instant), then the server's, retrying while it doesn't answer
  const loadSavedProfiles = async () => {
    const clientId = getClientId()
    if (!clientId) return
    const local = cachedProfiles()
    if (local.length) showProfiles(local)
    for (const wait of [0, 1500, 4000, 8000, 15000]) {
      if (wait) await new Promise((r) => setTimeout(r, wait))
      try {
        const response = await fetch(`${API_URL}/auth/saved-profiles?clientId=${clientId}`, { cache: "no-store" })
        if (!response.ok) continue
        const profiles = (await response.json()) as SavedProfile[]
        if (!Array.isArray(profiles)) continue
        // The server lost them (or never got them): put back the ones this computer remembers
        if (profiles.length === 0 && local.length) {
          showProfiles(local)
          return
        }
        cacheProfiles(profiles)
        showProfiles(profiles)
        return
      } catch {
        // offline or server waking up: try again
      }
    }
  }

  // ── Save Profile after successful login ───────────────────────────────────
  const handleLoginSuccess = async (
    user: any,
    emailAddress: string,
    token: string,
  ) => {
    const profile: SavedProfile = {
      email: emailAddress,
      name: user.name || user.username || emailAddress.split("@")[0],
      role: user.role || "Usuario",
      businessName: user.business?.name || user.businessName || undefined,
      lastLogin: new Date().toISOString(),
    }
    // Remembered here first: the page moves on right after signing in
    cacheProfiles([profile, ...cachedProfiles().filter((p) => p.email.toLowerCase() !== emailAddress.toLowerCase())])
    try {
      const clientId = getClientId()
      await fetch(`${API_URL}/auth/saved-profiles`, {
        method: "POST",
        // keepalive: the request finishes even though the app reloads into the dashboard
        keepalive: true,
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({
          clientId,
          email: emailAddress,
          name: user.name || user.username || emailAddress.split("@")[0],
          role: user.role || "Usuario",
          businessName: user.business?.name || user.businessName || undefined,
        }),
      })
    } catch {
      // Best-effort — don't block the UX flow
    }
  }

  // ── Fingerprint for the selected saved profile ────────────────────────────
  const [bio, setBio] = useState<{ support: BioSupport; on: boolean }>({ support: null, on: false })
  const [bioScan, setBioScan] = useState<ScanState>("idle")
  useEffect(() => {
    if (viewMode !== "password" || !selectedProfile) return
    let alive = true
    setBioScan("idle")
    Promise.all([biometricSupport(), hasBiometric(selectedProfile.email)]).then(([support, on]) => { if (alive) setBio({ support, on }) })
    return () => { alive = false }
  }, [viewMode, selectedProfile])

  /** After any successful sign-in: wipe a previous account, keep the session, go in. */
  const finishLogin = async (data: { access_token: string; user: any }, targetEmail: string, refreshProfile: boolean) => {
    const token: string = data.access_token
    await adoptAccount(data.user)
    const standalone = window.matchMedia("(display-mode: standalone)").matches
    if (standalone) {
      sessionStorage.setItem("token", token)
      sessionStorage.setItem("user", JSON.stringify(data.user))
      document.cookie = `token=${token}; path=/; SameSite=Strict; Secure`
    } else {
      localStorage.setItem("token", token)
      localStorage.setItem("user", JSON.stringify(data.user))
      document.cookie = `token=${token}; path=/; max-age=28800; SameSite=Strict; Secure`
    }
    if (refreshProfile) handleLoginSuccess(data.user, targetEmail, token)
    const targetPath = isPosOnlyUser(data.user) ? "/pos" : standalone ? "/dashboard/soporte" : "/dashboard"
    setTimeout(() => window.location.assign(targetPath), 500)
  }

  const bioLogin = async () => {
    if (!selectedProfile) return
    setBioScan("scanning")
    try {
      const data = await signInWithBiometric(selectedProfile.email)
      setBioScan("done")
      toast.success("¡Inicio de sesión exitoso!")
      await finishLogin(data, selectedProfile.email, true)
    } catch (e) {
      setBioScan("error")
      const msg = (e as Error).message
      if (msg !== "cancelled") toast.error(msg)
      setTimeout(() => setBioScan("idle"), 900)
    }
  }

  // ── Handle Submit ─────────────────────────────────────────────────────────
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    setLoading(true)

    const targetEmail =
      viewMode === "password" && selectedProfile
        ? selectedProfile.email
        : email

    const loginPromise = async () => {
      const response = await fetch(`${API_URL}/auth/login`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ email: targetEmail, password }),
      })

      const data = await response.json()

      if (!response.ok) {
        throw new Error(data.message || "Error al iniciar sesión")
      }

      const token: string = data.access_token
      // Another account was used on this device: nothing of it may stay
      await adoptAccount(data.user)
      const isStandalonePwa =
        typeof window !== "undefined" &&
        window.matchMedia("(display-mode: standalone)").matches

      if (isStandalonePwa) {
        sessionStorage.setItem("token", token)
        sessionStorage.setItem("user", JSON.stringify(data.user))
        // HttpOnly-style cookie for server middleware (SameSite=Strict, Secure)
        document.cookie = `token=${token}; path=/; SameSite=Strict; Secure`
      } else {
        localStorage.setItem("token", token)
        localStorage.setItem("user", JSON.stringify(data.user))
        document.cookie = `token=${token}; path=/; max-age=28800; SameSite=Strict; Secure`
      }

      // Save the profile when asked (async, non-blocking). Signing in from a saved profile keeps it fresh.
      if (rememberProfile || (viewMode === "password" && selectedProfile)) handleLoginSuccess(data.user, targetEmail, token)

      return data
    }

    toast.promise(loginPromise(), {
      loading: "Iniciando sesión...",
      success: (data) => {
        setLoading(false)
        // Clear sensitive fields immediately after login
        setPassword("")
        setEmail("")
        const targetPath =
          isPosOnlyUser(data.user)
            ? "/pos"
            : window.matchMedia("(display-mode: standalone)").matches
            ? "/dashboard/soporte"
            : "/dashboard"
        // A full load: the new account starts with nothing in memory from the previous one
        setTimeout(() => window.location.assign(targetPath), 500)
        return "¡Inicio de sesión exitoso!"
      },
      error: (err) => {
        setLoading(false)
        return err.message
      },
    })
  }

  const selectProfile = (profile: SavedProfile) => {
    setSelectedProfile(profile)
    setPassword("")
    setViewMode("password")
  }

  const deleteProfile = async (e: React.MouseEvent, emailToDelete: string) => {
    e.stopPropagation()
    try {
      const clientId = getClientId()
      if (!clientId) return
      const response = await fetch(
        `${API_URL}/auth/saved-profiles?clientId=${clientId}&email=${encodeURIComponent(emailToDelete)}`,
        {
          method: "DELETE",
        },
      )
      if (response.ok) {
        const updated = savedProfiles.filter(
          (p) => p.email.toLowerCase() !== emailToDelete.toLowerCase(),
        )
        setSavedProfiles(updated)
        cacheProfiles(updated)
        if (updated.length === 0) setViewMode("classic")
        else if (
          viewMode === "password" &&
          selectedProfile?.email === emailToDelete
        ) {
          setViewMode("profiles")
        }
      }
    } catch {
      // Silently swallow
    }
  }

  const getInitials = (name: string) =>
    name
      .split(" ")
      .map((n) => n[0])
      .slice(0, 2)
      .join("")
      .toUpperCase()

  // ── Shared autocomplete-killing props for every input ─────────────────────
  // Multiple browser-specific attributes used together for maximum coverage:
  //   autoComplete="new-password"  → triggers the "new password" flow, not fill
  //   data-lpignore="true"         → LastPass
  //   data-form-type="other"       → Dashlane
  //   data-1p-ignore               → 1Password
  //   readOnly + onFocus handler   → Prevents initial autofill, then re-enables input
  const noFillProps = {
    autoComplete: "new-password" as const,
    "data-lpignore": "true",
    "data-form-type": "other",
    "data-1p-ignore": true,
  }

  if (!mounted) return null

  if (googleExchanging) {
    return (
      <div className={cn("flex flex-col gap-6 w-full", className)} {...props}>
        <Card className="border border-border/80 shadow-sm animate-in fade-in duration-200">
          <CardHeader className="text-center">
            <CardTitle className="text-xl font-bold">Conectando con Google</CardTitle>
            <CardDescription>
              Preparando tu cuenta de Nubi...
            </CardDescription>
          </CardHeader>
        </Card>
      </div>
    )
  }

  // ── 1️⃣ MODE: Password entry for a saved profile ──────────────────────────
  if (viewMode === "password" && selectedProfile) {
    return (
      <div className={cn("flex flex-col gap-6 w-full", className)} {...props}>
        <Card className="border border-border/80 shadow-sm relative overflow-hidden animate-in fade-in duration-200">
          <Button
            variant="ghost"
            size="icon"
            className="absolute left-4 top-4 rounded-full size-8 hover:bg-muted"
            onClick={() =>
              setViewMode(savedProfiles.length > 0 ? "profiles" : "classic")
            }
            type="button"
          >
            <ArrowLeft size={16} />
          </Button>
          <CardHeader className="text-center pb-2 pt-8">
            <div className="mx-auto size-16 rounded-full bg-primary/10 text-primary flex items-center justify-center text-xl font-bold shadow-sm mb-2 select-none">
              {getInitials(selectedProfile.name)}
            </div>
            <CardTitle className="text-xl font-bold">
              {selectedProfile.name}
            </CardTitle>
            <CardDescription className="text-xs font-mono truncate max-w-[280px] mx-auto">
              {selectedProfile.email}
            </CardDescription>
            {selectedProfile.businessName && (
              <span className="inline-flex mx-auto items-center px-2 py-0.5 rounded-full text-[10px] font-semibold bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 border border-emerald-500/25 mt-2">
                {selectedProfile.businessName}
              </span>
            )}
          </CardHeader>
          <CardContent className="pt-2">
            {bio.on && bio.support && (
              <div className="mb-5 flex flex-col items-center gap-2">
                <button
                  type="button"
                  onClick={bioLogin}
                  disabled={bioScan === "scanning" || bioScan === "done"}
                  className="rounded-full outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  aria-label={`Entrar con ${bio.support.label}`}
                >
                  <FingerprintScan state={bioScan} size={92} />
                </button>
                <p className="text-sm font-medium">{bioScan === "scanning" ? bio.support.hint : `Entrar con ${bio.support.label}`}</p>
                <div className="mt-2 flex w-full items-center gap-3 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <span className="h-px flex-1 bg-border" /> o con tu contraseña <span className="h-px flex-1 bg-border" />
                </div>
              </div>
            )}
            {/* autocomplete=off on form is ignored by modern browsers — we use per-field tricks instead */}
            <form onSubmit={handleSubmit} autoComplete="off" noValidate>
              {/* Decoy field: browsers will fill this instead of the real field */}
              <input
                id={decoyId}
                type="text"
                name="username"
                tabIndex={-1}
                aria-hidden="true"
                style={{ display: "none" }}
                autoComplete="username"
              />
              <input
                type="password"
                name="password-decoy"
                tabIndex={-1}
                aria-hidden="true"
                style={{ display: "none" }}
                autoComplete="current-password"
              />
              <FieldGroup>
                <Field>
                  <div className="flex items-center">
                    <FieldLabel htmlFor={passwordId}>Contraseña</FieldLabel>
                  </div>
                  <div className="relative">
                    <Input
                      id={passwordId}
                      name={passwordId}
                      type={showPassword ? "text" : "password"}
                      value={password}
                      onChange={(e) => setPassword(e.target.value)}
                      required
                      autoFocus={!bio.on}
                      className="pr-10"
                      {...noFillProps}
                    />
                    <button
                      type="button"
                      onClick={() => setShowPassword(!showPassword)}
                      className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                      aria-label={
                        showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
                      }
                    >
                      {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                    </button>
                  </div>
                </Field>
                <Field>
                  <Button type="submit" className="w-full" disabled={loading}>
                    {loading ? "Verificando..." : "Ingresar"}
                  </Button>
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full text-xs text-muted-foreground hover:text-foreground mt-2"
                    onClick={() => setViewMode("classic")}
                  >
                    Usar otra cuenta
                  </Button>
                </Field>
              </FieldGroup>
            </form>
          </CardContent>
        </Card>
      </div>
    )
  }

  // ── 2️⃣ MODE: Saved profiles list ─────────────────────────────────────────
  if (viewMode === "profiles" && savedProfiles.length > 0) {
    return (
      <div className={cn("flex flex-col gap-6 w-full", className)} {...props}>
        <Card className="border border-border/80 shadow-sm animate-in fade-in duration-200">
          <CardHeader className="text-center pb-2">
            <CardTitle className="text-xl font-bold">
              Selecciona tu perfil
            </CardTitle>
            <CardDescription>
              Elige una sesión guardada para ingresar rápidamente
            </CardDescription>
          </CardHeader>
          <CardContent className="space-y-4 pt-2">
            <div className="grid gap-3 max-h-[320px] overflow-y-auto pr-1">
              {savedProfiles.map((profile) => (
                <div
                  key={profile.email}
                  onClick={() => selectProfile(profile)}
                  className="group relative flex items-center justify-between p-3 rounded-xl border border-border/50 hover:border-primary/40 bg-muted/10 hover:bg-primary/5 transition-all duration-300 cursor-pointer shadow-sm hover:shadow-md"
                >
                  <div className="flex items-center gap-3">
                    <div className="relative size-10 shrink-0 rounded-full bg-primary/10 group-hover:bg-primary/20 text-primary flex items-center justify-center font-bold text-xs transition-colors shadow-inner select-none">
                      {getInitials(profile.name)}
                      {!!profile.unread && (
                        <span
                          className="absolute -right-1 -top-1 flex h-5 min-w-5 items-center justify-center rounded-full bg-destructive px-1 text-[10px] font-bold leading-none text-white ring-2 ring-background"
                          aria-label={`${profile.unread} ${profile.unread === 1 ? "mensaje" : "mensajes"} sin leer`}
                          title={`${profile.unread} ${profile.unread === 1 ? "mensaje" : "mensajes"} sin leer`}
                        >
                          {profile.unread > 99 ? "99+" : profile.unread}
                        </span>
                      )}
                    </div>
                    <div className="flex flex-col text-left max-w-[170px]">
                      <span className="font-bold text-sm tracking-tight group-hover:text-primary transition-colors truncate">
                        {profile.name}
                      </span>
                      <span className="text-[10px] text-muted-foreground font-mono truncate leading-none mt-0.5">
                        {profile.email}
                      </span>
                      {profile.businessName && (
                        <span className="text-[10px] text-emerald-600 dark:text-emerald-400 font-medium leading-none truncate mt-1">
                          {profile.businessName}
                        </span>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button
                      variant="ghost"
                      size="icon"
                      className="size-8 rounded-lg opacity-0 group-hover:opacity-100 text-muted-foreground hover:text-rose-500 hover:bg-rose-500/10 transition-all duration-300"
                      onClick={(e) => deleteProfile(e, profile.email)}
                      aria-label="Eliminar perfil"
                      type="button"
                    >
                      <Trash2 size={14} />
                    </Button>
                    <ChevronRight
                      size={16}
                      className="text-muted-foreground group-hover:text-primary group-hover:translate-x-0.5 transition-all duration-300"
                    />
                  </div>
                </div>
              ))}
            </div>

            <div className="flex flex-col gap-2 pt-2 border-t border-border/40">
              <Button
                type="button"
                variant="outline"
                className="w-full"
                onClick={() => setViewMode("classic")}
              >
                Usar otra cuenta
              </Button>
            </div>
          </CardContent>
        </Card>
      </div>
    )
  }

  // ── 3️⃣ MODE: Classic login form ──────────────────────────────────────────
  return (
    <div className={cn("flex flex-col gap-6 w-full", className)} {...props}>
      <Card className="border border-border/80 shadow-sm animate-in fade-in duration-200">
        <CardHeader className="text-center">
          <CardTitle className="text-xl font-bold">Bienvenido de nuevo</CardTitle>
          <CardDescription>
            Ingresa con tu correo electrónico para acceder
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleSubmit} autoComplete="off" noValidate>
            {/* ── Decoy fields that browsers fill instead of the real ones ── */}
            <div aria-hidden="true" style={{ display: "none" }}>
              <input
                id={decoyId}
                type="text"
                name="username"
                tabIndex={-1}
                autoComplete="username"
              />
              <input
                type="password"
                name="password-decoy"
                tabIndex={-1}
                autoComplete="current-password"
              />
            </div>
            <FieldGroup>
              <Field>
                <FieldLabel htmlFor={emailId}>Correo electrónico</FieldLabel>
                <Input
                  id={emailId}
                  name={emailId}
                  type="email"
                  placeholder="ejemplo@correo.com"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  required
                  {...noFillProps}
                />
              </Field>
              <Field>
                <div className="flex items-center">
                  <FieldLabel htmlFor={passwordId}>Contraseña</FieldLabel>
                  <a
                    href="#"
                    className="ml-auto text-xs text-muted-foreground hover:text-foreground underline-offset-4 hover:underline"
                  >
                    ¿Olvidaste tu contraseña?
                  </a>
                </div>
                <div className="relative">
                  <Input
                    id={passwordId}
                    name={passwordId}
                    type={showPassword ? "text" : "password"}
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    required
                    className="pr-10"
                    {...noFillProps}
                  />
                  <button
                    type="button"
                    onClick={() => setShowPassword(!showPassword)}
                    className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground transition-colors"
                    aria-label={
                      showPassword ? "Ocultar contraseña" : "Mostrar contraseña"
                    }
                  >
                    {showPassword ? <EyeOff size={18} /> : <Eye size={18} />}
                  </button>
                </div>
              </Field>
              <div className="flex items-center gap-2">
                <Checkbox id={rememberId} checked={rememberProfile} onCheckedChange={(v) => setRememberProfile(v === true)} />
                <label htmlFor={rememberId} className="cursor-pointer select-none text-sm text-muted-foreground">
                  Guardar mi perfil en este equipo
                </label>
              </div>
              <Field>
                <Button type="submit" className="w-full" disabled={loading}>
                  {loading ? "Iniciando sesión..." : "Iniciar sesión"}
                </Button>
                <div className="my-2 flex w-full items-center gap-3 text-[11px] uppercase tracking-wide text-muted-foreground">
                  <span className="h-px flex-1 bg-border" /> o <span className="h-px flex-1 bg-border" />
                </div>
                <GoogleAuthButton remember={rememberProfile} disabled={loading} />
                {savedProfiles.length > 0 && (
                  <Button
                    type="button"
                    variant="ghost"
                    className="w-full text-xs text-muted-foreground hover:text-foreground mt-2"
                    onClick={() => setViewMode("profiles")}
                  >
                    Ver perfiles guardados ({savedProfiles.length})
                  </Button>
                )}
                {!isStandalone && (
                  <FieldDescription className="text-center mt-2">
                    ¿No tienes una cuenta?{" "}
                    <a
                      href="/register"
                      className="underline font-medium hover:text-foreground"
                    >
                      Regístrate
                    </a>
                  </FieldDescription>
                )}
              </Field>
            </FieldGroup>
          </form>
        </CardContent>
      </Card>
      <FieldDescription className="px-6 text-center">
        Al hacer clic en continuar, aceptas nuestros{" "}
        <a
          href="#"
          className="underline underline-offset-4 hover:text-primary"
        >
          términos de servicio
        </a>{" "}
        y nuestra{" "}
        <a
          href="#"
          className="underline underline-offset-4 hover:text-primary"
        >
          política de privacidad
        </a>
        .
      </FieldDescription>
    </div>
  )
}
