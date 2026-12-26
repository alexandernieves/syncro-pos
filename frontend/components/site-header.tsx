import { Separator } from "@/components/ui/separator";
import { useSyncroTheme } from "@/components/theme-sync";
import { XmasGarland } from "@/components/xmas/xmas-garland";
import { SidebarTrigger } from "@/components/ui/sidebar";
import { BranchSwitcher } from "./branch-switcher";
import { NotificationBell } from "./notification-bell";
import { CopRateButton } from "./cop-rate-button";
import { useCurrency } from "@/context/CurrencyContext";
import { cn } from "@/lib/utils";
import { isPosOnlyUser } from "@/lib/auth-helpers";
import { IconRefresh, IconChevronDown, IconHistory } from "@tabler/icons-react";
import Link from "next/link";
import { useState } from "react";
import { toast } from "sonner";
import { Button } from "./ui/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function SiteHeader() {
  const { currency, setCurrency, exchangeRate, eurExchangeRate, bcvDate, syncBcvDashboard, currencies } = useCurrency();
  const [isSyncing, setIsSyncing] = useState(false);

  const userStr = typeof window !== 'undefined' ? localStorage.getItem("user") : null;
  let user = null;
  try {
    user = userStr ? JSON.parse(userStr) : null;
  } catch (e) {
    console.error("Error parsing user from localStorage", e);
  }
  const isSyncro = user?.role === "syncropos";
  const { theme: colourTheme } = useSyncroTheme();
  const santa = colourTheme.id === "santa";

  const handleSync = async () => {
    setIsSyncing(true);
    try {
      const ok = await syncBcvDashboard();
      if (ok) {
        toast.success("Tasas BCV actualizadas correctamente");
      } else {
        toast.error("No se pudo obtener la tasa oficial");
      }
    } catch (e) {
      toast.error("Error de conexión con el servidor");
    } finally {
      setIsSyncing(false);
    }
  };

  return (
    <header className="min-h-(--header-height) bg-background border-b px-2.5 sm:px-4 lg:px-6 py-1.5 flex flex-wrap items-center justify-between gap-2 sticky top-0 z-10 shrink-0">
      <div className="flex items-center gap-2 sm:gap-4">
        <SidebarTrigger className="-ml-1" />
        <Separator
          orientation="vertical"
          className="hidden sm:block mx-2 data-[orientation=vertical]:h-4"
        />
        
        <div className="flex items-center gap-2">
           {/* Removed incorrect system name */}
        </div>
      </div>

      {/* Santa theme: baubles hanging in the free space of the bar */}
      {santa && <XmasGarland className="mx-4 hidden sm:block flex-1 self-stretch" />}

      <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-3 ml-auto">
        {/* FECHA VALOR STACKED (AS REQUESTED) */}
        {!isSyncro && (
          <div className="hidden lg:flex flex-col items-end mr-2">
            <p className="text-[10px] text-muted-foreground font-semibold tracking-tight leading-none opacity-50">Fecha valor</p>
            <p className="text-[11px] font-bold text-foreground/80 leading-none mt-1.5">{bcvDate || "No disponible"}</p>
          </div>
        )}

        {!isSyncro && (
          <div className="flex items-center gap-1 sm:gap-1.5">
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-8 sm:h-9 px-2 sm:px-3 gap-1 sm:gap-2 font-semibold text-[11px] sm:text-[12px] bg-muted/20 border-border/40 hover:bg-muted/40 rounded-md transition-all shadow-none">
                  {currency} <IconChevronDown size={13} className="text-muted-foreground" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-24 border-none shadow-2xl rounded-xl p-1">
                {currencies.map((c) => (
                  <DropdownMenuItem 
                    key={c} 
                    onClick={() => setCurrency(c)}
                    className="text-[11px] font-bold py-2 rounded-lg cursor-pointer"
                  >
                    {c}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            <Button 
              variant="outline" 
              className="h-8 sm:h-9 px-2 sm:px-3 gap-1.5 sm:gap-2 font-semibold text-[11px] sm:text-[12px] bg-muted/20 border-border/40 hover:bg-muted/40 rounded-md transition-all shadow-none"
              onClick={handleSync}
              disabled={isSyncing}
              title="Actualizar tasa BCV manualmente"
            >
              <IconRefresh size={14} className={cn("text-primary", isSyncing && "animate-spin")} />
              <span>BCV: {(currency === 'EUR' ? eurExchangeRate : exchangeRate).toFixed(2)}</span>
            </Button>
            <Button
              variant="outline"
              size="icon"
              asChild
              className="hidden sm:inline-flex h-9 w-9 bg-muted/20 border-border/40 hover:bg-muted/40 rounded-md transition-all shadow-none"
              title="Histórico de tasa BCV"
            >
              <Link href="/dashboard/contabilidad/tasas" aria-label="Histórico de tasa BCV">
                <IconHistory size={15} className="text-muted-foreground" />
              </Link>
            </Button>
            {currencies.includes("COP") && <CopRateButton />}
          </div>
        )}
        
        {/* Hiding currency/sync for Syncro role */}
        
        <Separator orientation="vertical" className="hidden sm:block h-6 mx-1" />
        
        {(() => {
          const isPos = isPosOnlyUser(user);
          return !isPos && !isSyncro ? <NotificationBell /> : null;
        })()}
        {!isSyncro && <BranchSwitcher />}
        <div className="flex items-center gap-1.5">
        </div>
      </div>
    </header>
  );
}
