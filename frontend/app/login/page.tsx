"use client"

import { useEffect, useState } from "react"
import { useRouter } from "next/navigation"
import { useTheme } from "next-themes"
import { useSyncroTheme } from "@/components/theme-sync"
import { LoginForm } from "@/components/login-form"
import { DotField } from "@/components/reactbits/dot-field"

/** The JWT hasn't expired and the saved user is readable. */
function sessionStillValid(token: string) {
  try {
    const payload = JSON.parse(atob(token.split(".")[1].replace(/-/g, "+").replace(/_/g, "/")))
    JSON.parse(localStorage.getItem("user") || "")
    return typeof payload.exp !== "number" || payload.exp * 1000 > Date.now() + 60_000
  } catch {
    return false
  }
}

export default function LoginPage() {
  const router = useRouter()
  const { resolvedTheme } = useTheme()
  const [mounted, setMounted] = useState(false)

  useEffect(() => {
    setMounted(true)
    const clientToken = localStorage.getItem("client_token")
    const adminToken = localStorage.getItem("token")
    // Still signed in: straight to the panel. An expired session stays here to sign in again.
    if (adminToken && sessionStillValid(adminToken)) router.replace("/dashboard")
    else if (clientToken) router.push("/portal")
  }, [router])

  // Follows the theme picked in Configuración → Temas (on this computer)
  const { theme } = useSyncroTheme()
  const isDark = mounted && (theme.mode === "dark" || resolvedTheme === "dark")
  const festive = mounted && (theme.id === "navidad" || theme.id === "santa")

  return (
    <div
      className="login-bg relative flex min-h-svh flex-col items-center justify-center gap-6 p-6 md:p-10 overflow-hidden selection:bg-primary/20"
    >
      {/* Ambient background — warm orange brand gradient with interactive dot field */}
      <div className="fixed inset-0 pointer-events-none z-0">
        <DotField
          dotRadius={2.8}
          dotSpacing={16}
          cursorRadius={380}
          bulgeOnly
          bulgeStrength={85}
          glowRadius={240}
          gradientFrom={festive ? "rgba(195, 48, 44, 0.55)" : isDark ? "rgba(242, 107, 58, 0.7)" : "rgba(230, 95, 45, 0.55)"}
          gradientTo={festive ? "rgba(46, 122, 78, 0.45)" : isDark ? "rgba(242, 107, 58, 0.4)" : "rgba(210, 80, 35, 0.35)"}
          glowColor={festive ? "#f6d3cf" : isDark ? "#4d2215" : "#fcd8c9"}
        />
      </div>

      {/* The default palette is fixed here; a dark theme (Configuración → Temas) brings its own.
          Decided by CSS from the attribute the theme sets before painting, so nothing flashes. */}
      <style>{`
        .login-bg { background: radial-gradient(ellipse 90% 70% at 15% 0%, #fdebe4 0%, #f7eae4 42%, #f6f5f2 100%); }
        html[data-mode="dark"] .login-bg { background: radial-gradient(ellipse 90% 70% at 15% 0%, #351a10 0%, #22120b 38%, #0f0906 100%); }
        html[data-syncro-theme="atardecer"] .login-bg { background: radial-gradient(ellipse 90% 70% at 15% 0%, #4a2a1c 0%, #362720 40%, #25221f 100%); }
        html[data-syncro-theme="minimarket-ph"] .login-bg { background: radial-gradient(ellipse 85% 65% at 85% 5%, rgba(216, 68, 174, 0.09) 0%, transparent 55%), radial-gradient(ellipse 85% 65% at 15% 0%, #151A38 0%, #0B0E21 42%, #050718 100%); }
        html[data-syncro-theme="santa"] .login-bg,
        html[data-syncro-theme="navidad"] .login-bg { background: radial-gradient(ellipse 90% 70% at 15% 0%, #fbe1dc 0%, #f6ece2 42%, #eef3ea 100%); }
        html:root:not([data-syncro-theme]), html:root.dark:not([data-syncro-theme]), html:root:not([data-syncro-theme]) body, html:root:not([data-syncro-theme]) body[class*="theme-"] {
          color-scheme: light !important;
          --background: #F6F5F2;
          --foreground: #16140F;
          --card: #FAF7F2;
          --card-foreground: #16140F;
          --popover: #FAF7F2;
          --popover-foreground: #16140F;
          --primary: #F26B3A;
          --primary-foreground: #FFFFFF;
          --secondary: #F3F1EC;
          --secondary-foreground: #16140F;
          --muted: #F3F1EC;
          --muted-foreground: #6B665B;
          --accent: #F3F1EC;
          --accent-foreground: #16140F;
          --border: #E8E5DE;
          --input: #E8E5DE;
          --ring: #F26B3A;
        }
      `}</style>

      <div className="relative z-10 flex w-full max-w-sm flex-col gap-6">
        <a href="/" className="flex items-center gap-2.5 self-center font-bold text-sm tracking-tight text-foreground">
          <div className="flex size-8 items-center justify-center overflow-hidden rounded-lg shadow-xs">
            <img
              src="/finance-nubi-512.png"
              alt="Nubi"
              className="size-full object-cover"
            />
          </div>
          Nubi
        </a>
        <LoginForm />
      </div>
    </div>
  )
}
