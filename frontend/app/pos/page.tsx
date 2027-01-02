"use client";

import { ClientPicker, type DirectoryClient } from "@/components/pos/client-picker";
import { DocumentField, PhoneField } from "@/components/forms/contact-fields";
import { verifySupervisorPin } from "@/lib/supervisor-pin";
import { ClientDataPrompt, clientIsMissingData } from "@/components/pos/client-data-prompt";
import { CreditLimitOverride } from "@/components/pos/credit-limit-override";
import { LinkBarcodeDialog } from "@/components/pos/link-barcode-dialog";
import { PosReceiveDialog } from "@/components/pos/pos-receive-dialog";
import { validateLinearBarcode, variantMatchesQuery } from "@/lib/barcodes";
import { playScanErrorSound } from "@/lib/ui-sounds";
import { ReceiptPrinter, type ReceiptData } from "@/components/pos/receipt-printer";
import { normalizeInvoiceDesign } from "@/lib/invoice/design";
import { resolveInvoiceBusiness } from "@/lib/invoice/render";
import { WhatsAppInvoiceError, copyImageDataUrlToBrowserClipboard, openInvoiceInWhatsApp, saleToInvoiceData, sendInvoiceWhatsApp } from "@/lib/invoice/whatsapp";
import { SyncroShopBadges } from "@/components/syncro-shop/syncro-shop-badges";
import React, { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { API_URL } from "@/lib/constants";
import { useRouter } from "next/navigation";
import {
  DropdownMenu,
  DropdownMenuTrigger,
  DropdownMenuContent,
  DropdownMenuItem,
} from "@/components/ui/dropdown-menu";
import {
  Card, CardContent, CardHeader, CardTitle, CardDescription
} from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Tooltip, TooltipContent, TooltipTrigger } from "@/components/ui/tooltip";
import { Input } from "@/components/ui/input";
import { BranchSwitcher } from "@/components/branch-switcher";
import { ModeSwitcher } from "@/components/mode-switcher";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  IconShoppingCart, IconTrash, IconWallet, IconSearch, IconCash, IconCreditCard,
  IconPlus, IconMinus, IconUser, IconChevronRight, IconChevronDown, IconUserPlus, IconX, IconBox,
  IconArrowLeft, IconLogout, IconDeviceDesktop, IconDevices, IconCalculator, IconRefresh, IconReceiptTax,
  IconEye, IconPencil, IconScan, IconCamera, IconBarcode, IconAlertCircle, IconCircleCheckFilled, IconCheck, IconAlertTriangle,
  IconHexagon, IconWorld, IconBuilding, IconHistory, IconReceipt, IconFilter, IconArrowBackUp, IconBan,
  IconPlayerPause, IconReceiptOff, IconList, IconFingerprint, IconCalendar as IconCalendarTabler, IconKeyboard,
  IconPackage, IconPackageImport, IconScale, IconLock, IconDiscount, IconInfoCircle, IconShieldCheck, IconShieldLock, IconBuildingStore, IconBrandWhatsapp, IconGripVertical
} from "@tabler/icons-react";
import { DndContext, PointerSensor, closestCenter, useSensor, useSensors, type DragEndEvent } from "@dnd-kit/core";
import { restrictToVerticalAxis } from "@dnd-kit/modifiers";
import { SortableContext, arrayMove, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { formatWhatsAppNumber } from "@/lib/phone-countries";
import { playUiSound } from "@/lib/ui-sounds";
import { format } from "date-fns";
import { es } from "date-fns/locale";
import { Calendar } from "@/components/ui/calendar";
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from "@/components/ui/popover";
import { QRCodeSVG } from "qrcode.react";
import { connectSocket } from "@/lib/socket";
import type { Socket } from "socket.io-client";
import { toast } from "sonner";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";
import { Label } from "@/components/ui/label";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter
} from "@/components/ui/dialog";
import { Switch } from "@/components/ui/switch";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { cn } from "@/lib/utils";
import { useSyncroTheme } from "@/components/theme-sync";
import { XmasGarland } from "@/components/xmas/xmas-garland";
import { db, saveLocalCache, readLocalCache, enqueueOfflineAction, applyLocalStockChanges } from "@/lib/db";
import { useSync } from "@/hooks/useSync";
import { useCurrency } from "@/context/CurrencyContext";
import { FinanceWidget, categoryOf } from "@/components/finance-widget";
import { SupportChatWidget } from "@/components/support-chat-widget";
import { SupportNotifier } from "@/components/support-notifier";
import { RemoteAssistHost } from "@/components/remote/remote-assist-host";
import { MascotPet } from "@/components/mascot/mascot-pet";
import { PosAccountMenu } from "@/components/pos/pos-account-menu";
import { LoanDisburseButton } from "@/components/pos/loan-disburse-dialog";
import { PosProductQuickEdit, type QuickEditProduct } from "@/components/pos/pos-product-quick-edit";
import { isPosOnlyUser, signOutAndReload } from "@/lib/auth-helpers";
import { type Currency as CashCurrency, CURRENCY_META, cashChange, cashDue, formatMoney, fromUsd, toUsd } from "@/lib/currency";

const API = API_URL;

type Product = {
  id: string;
  name: string;
  totalStock: number;
  isPublishedOnSyncroShop?: boolean;
  isFeaturedOnSyncroShop?: boolean;
  variants: Array<{
    id: string;
    name: string;
    price: number;
    cost?: number | null;
    stock: number;
    minStock?: number;
    sku: string;
    barcode?: string;
    secondaryBarcodes?: string[];
    promoPrice?: number | null;
    bulkPrice?: number | null;
    showOnSyncroShop?: boolean;
  }>;
  image?: string;
  images?: Array<{ url: string; position?: number }>;
  category?: { name: string };
  isWeighable?: boolean;
};

type Client = {
  id: string;
  _id?: string;
  name: string;
  documentId?: string;
  phone?: string | null;
  walletBalance?: number;
  creditLimit?: number;
  currentDebt?: number;
  creditScore?: number;
  downPaymentPercentage?: number;
  hasAccount?: boolean;
  isSuspended?: boolean;
};

type CartProduct = {
  id: string;
  variantId?: string;
  waitlistId?: string;
  name: string;
  price: number;
  stock: number;
  sku?: string;
  barcode?: string;
};

type ProductWaitlist = {
  id: string;
  name: string;
  price: number;
  stock: number;
  barcode: string;
  status: string;
  branchId?: string;
  createdAt: string;
  branch?: { name: string };
};

type CartItem = {
  product: CartProduct;
  quantity: number;
  discount?: { type: 'pct' | 'amt', value: number };
};

type Shift = {
  id: string;
  status: 'OPEN' | 'CLOSED';
  openingBalance: number;
  closingBalance?: number;
  openedAt: string;
  closedAt?: string;
  userId: string;
  branchId: string;
  expectedTotals?: {
    CASH: number;
    CARD: number;
    TRANSFER: number;
    PAGO_MOVIL: number;
    BINANCE: number;
    ZINLI: number;
    PAYPAL: number;
  };
};

function SortableCheckoutButton({
  id,
  children,
  className,
  ...props
}: Omit<React.ComponentProps<"button">, "id"> & { id: string }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id });
  return (
    <button
      ref={setNodeRef}
      type="button"
      style={{ transform: CSS.Transform.toString(transform), transition }}
      {...attributes}
      {...listeners}
      {...props}
      className={cn(
        "touch-none select-none cursor-grab active:cursor-grabbing",
        className,
        isDragging && "z-30 opacity-95 shadow-xl ring-2 ring-primary/45"
      )}
    >
      {children}
    </button>
  );
}

// Credit Status Radial component
const CreditRadial = ({ client }: { client: any }) => {
  const limit = client?.creditLimit || 0;
  const debt = client?.currentDebt || 0;
  const available = Math.max(0, limit - debt);
  const score = client?.creditScore || 0;

  // Calculate percentage (default to 100% if limit is 0)
  const percentage = limit > 0 ? (available / limit) * 100 : 100;

  // SVG circular progress settings
  const radius = 28;
  const circumference = 2 * Math.PI * radius;
  const strokeDashoffset = circumference - (percentage / 100) * circumference;

  // Determine colors based on available credit percent
  let strokeColor = "stroke-emerald-500 dark:stroke-emerald-400";
  let textColor = "text-emerald-600 dark:text-emerald-400";
  let bgLight = "bg-emerald-500/5 border-emerald-500/10 dark:bg-emerald-500/10 dark:border-emerald-500/20";

  if (percentage < 30) {
    strokeColor = "stroke-red-500 dark:stroke-red-400";
    textColor = "text-red-600 dark:text-red-400";
    bgLight = "bg-red-500/5 border-red-500/10 dark:bg-red-500/10 dark:border-red-500/20";
  } else if (percentage < 75) {
    strokeColor = "stroke-amber-500 dark:stroke-amber-400";
    textColor = "text-amber-600 dark:text-amber-400";
    bgLight = "bg-amber-500/5 border-amber-500/10 dark:bg-amber-500/10 dark:border-amber-500/20";
  }

  return (
    <div className={`p-4 rounded-xl border ${bgLight} flex items-center justify-between gap-3 transition-all duration-300 font-sans shadow-sm`}>
      <div className="flex flex-col gap-1 flex-1 min-w-0">
        <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1">
          <IconCreditCard size={13} className={textColor} stroke={2.5} /> SyncroCredit activo
        </span>
        <div className="flex flex-col">
          <span className="text-xs font-medium text-muted-foreground leading-none">Cupo disponible:</span>
          <span className="text-lg font-bold text-foreground tabular-nums mt-1">${available.toFixed(2)}</span>
        </div>
        <div className="flex items-center gap-3 mt-1 pt-2 border-t border-border/40 text-xs font-semibold text-muted-foreground">
          <div className="flex flex-col">
            <span className="text-xs font-medium text-muted-foreground leading-none">Límite</span>
            <span className="text-foreground mt-0.5 tabular-nums">${limit.toFixed(2)}</span>
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-medium text-muted-foreground leading-none">Deuda</span>
            <span className="text-amber-600 mt-0.5 tabular-nums">${debt.toFixed(2)}</span>
          </div>
          <div className="flex flex-col">
            <span className="text-xs font-medium text-muted-foreground leading-none">Score</span>
            <span className="text-blue-500 mt-0.5 tabular-nums">{score.toFixed(0)} pts</span>
          </div>
        </div>
      </div>
      <div className="relative size-16 flex items-center justify-center shrink-0">
        {/* SVG radial progress */}
        <svg className="size-full -rotate-90">
          {/* Background circle */}
          <circle
            cx="32"
            cy="32"
            r={radius}
            className="stroke-muted-foreground/15"
            strokeWidth="5"
            fill="transparent"
          />
          {/* Active progress circle */}
          <circle
            cx="32"
            cy="32"
            r={radius}
            className={`${strokeColor} transition-all duration-500 ease-out`}
            strokeWidth="5"
            fill="transparent"
            strokeDasharray={circumference}
            strokeDashoffset={strokeDashoffset}
            strokeLinecap="round"
          />
        </svg>
        {/* Inside circle text */}
        <div className="absolute flex flex-col items-center justify-center text-center w-full px-1">
          <span className="text-xs font-bold text-foreground tabular-nums leading-none">{Math.round(percentage)}%</span>
        </div>
      </div>
    </div>
  );
};

// Ticket View for Printing
/** Rounds a money amount to cents (avoids 0.1 + 0.2 style leftovers). */
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function roundCents(value: number) {
  return Math.round((value + Number.EPSILON) * 100) / 100;
}

function PosNumpad({ onClose, onEnter, initialValue = "" }: { onClose: () => void, onEnter: (val: string) => void, initialValue?: string }) {
  const [display, setDisplay] = useState(initialValue);
  useEffect(() => {
    if (initialValue) setDisplay(initialValue);
  }, [initialValue]);
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  useEffect(() => {
    setPosition({ x: window.innerWidth / 2 - 140, y: window.innerHeight / 2 - 200 });
    const active = document.activeElement as HTMLElement | null;
    if (active && !(active instanceof HTMLInputElement) && !(active instanceof HTMLTextAreaElement)) {
      active.blur?.();
    }
  }, []);

  const handlePointerDown = (e: React.PointerEvent) => {
    setIsDragging(true);
    setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isDragging) {
      setPosition({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDragging(false);
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const handleNum = (num: string) => setDisplay(prev => prev + num);
  const handleClear = () => setDisplay("");
  const handleBackspace = () => setDisplay(prev => prev.slice(0, -1));
  const handleSubmit = () => {
    if (display) {
      onEnter(display);
      setDisplay("");
    }
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement
      ) {
        if (e.key === "Escape") onClose();
        return;
      }

      const key = e.key;
      if (/^[0-9]$/.test(key)) {
        e.preventDefault();
        e.stopPropagation();
        handleNum(key);
      } else if (key === "Enter") {
        e.preventDefault();
        e.stopPropagation();
        handleSubmit();
      } else if (key === "Escape") {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      } else if (key === "Backspace") {
        e.preventDefault();
        e.stopPropagation();
        handleBackspace();
      } else if (key === "Delete" || key.toLowerCase() === "c") {
        e.preventDefault();
        e.stopPropagation();
        handleClear();
      }
    };

    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [display, onClose]);

  return (
    <div
      className="fixed z-40 w-[280px] bg-background border border-border/60 rounded-3xl shadow-xl flex flex-col overflow-hidden"
      style={{ left: position.x, top: position.y, touchAction: 'none' }}
    >
      <div
        className="h-10 bg-muted/40 w-full cursor-grab active:cursor-grabbing flex items-center justify-between px-4 border-b border-border/30"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <span className="text-xs font-bold text-muted-foreground flex items-center gap-2"><IconKeyboard size={14} /> Teclado numérico</span>
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
          className="p-1 hover:bg-muted rounded-md text-muted-foreground hover:text-foreground transition-colors"
          title="Cerrar (Esc)"
        >
          <IconX size={14} />
        </button>
      </div>

      <div className="p-4 flex flex-col gap-3">
        <div className="bg-muted/30 p-3 rounded-xl text-right overflow-hidden shadow-inner border border-muted/50 flex items-center min-h-[60px]">
          <span className="text-2xl font-mono font-bold tracking-tighter truncate block w-full">{display || "0"}</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          <Button variant="outline" className="h-14 font-bold text-rose-500 bg-rose-500/10 border-none hover:bg-rose-500/20 text-sm shadow-sm" onClick={handleClear}>Cls</Button>
          <Button variant="outline" className="h-14 font-bold bg-muted/50 border-none hover:bg-muted text-lg shadow-sm" onClick={handleBackspace}>←</Button>
          <Button variant="default" className="h-14 font-bold bg-primary text-primary-foreground text-sm shadow-sm" onClick={handleSubmit}>Enter</Button>

          {[7, 8, 9, 4, 5, 6, 1, 2, 3].map(num => (
            <Button key={num} variant="outline" className="h-14 font-bold text-2xl border-none bg-muted/20 hover:bg-muted/50 shadow-sm" onClick={() => handleNum(String(num))}>{num}</Button>
          ))}

          <Button variant="outline" className="h-14 font-bold text-2xl border-none bg-muted/20 hover:bg-muted/50 col-span-2 shadow-sm" onClick={() => handleNum("0")}>0</Button>
          <Button variant="outline" className="h-14 font-bold text-2xl border-none bg-muted/20 hover:bg-muted/50 shadow-sm" onClick={() => handleNum("00")}>00</Button>
        </div>
      </div>
    </div>
  );
}

function PosCalculator({ onClose }: { onClose: () => void }) {
  const [display, setDisplay] = useState("0");
  const [prev, setPrev] = useState<number | null>(null);
  const [op, setOp] = useState<string | null>(null);
  const [waitingForNewValue, setWaitingForNewValue] = useState(false);

  // Drag state
  const [position, setPosition] = useState({ x: 0, y: 0 });
  const [isDragging, setIsDragging] = useState(false);
  const [dragStart, setDragStart] = useState({ x: 0, y: 0 });

  useEffect(() => {
    setPosition({ x: window.innerWidth / 2 - 192, y: window.innerHeight / 2 - 250 });
  }, []);

  const handlePointerDown = (e: React.PointerEvent) => {
    setIsDragging(true);
    setDragStart({ x: e.clientX - position.x, y: e.clientY - position.y });
    e.currentTarget.setPointerCapture(e.pointerId);
  };

  const handlePointerMove = (e: React.PointerEvent) => {
    if (isDragging) {
      setPosition({ x: e.clientX - dragStart.x, y: e.clientY - dragStart.y });
    }
  };

  const handlePointerUp = (e: React.PointerEvent) => {
    setIsDragging(false);
    e.currentTarget.releasePointerCapture(e.pointerId);
  };

  const handleNum = (num: string) => {
    if (waitingForNewValue) {
      setDisplay(num);
      setWaitingForNewValue(false);
    } else {
      setDisplay(display === "0" ? num : display + num);
    }
  };

  const handleOp = (operator: string) => {
    if (op && !waitingForNewValue) {
      calculate();
    } else {
      setPrev(parseFloat(display));
    }
    setOp(operator);
    setWaitingForNewValue(true);
  };

  const calculate = () => {
    if (prev === null || op === null) return;
    const current = parseFloat(display);
    let result = 0;
    switch (op) {
      case "+": result = prev + current; break;
      case "-": result = prev - current; break;
      case "*": result = prev * current; break;
      case "/": result = prev / current; break;
    }
    // Round to 4 decimal places to avoid JS floating point issues
    result = Math.round(result * 10000) / 10000;
    setDisplay(String(result));
    setPrev(result);
    setOp(null);
    setWaitingForNewValue(true);
  };

  const handleClear = () => {
    setDisplay("0");
    setPrev(null);
    setOp(null);
    setWaitingForNewValue(false);
  };

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Ignorar si el usuario está escribiendo en algún input (ej. barra de búsqueda)
      if (
        document.activeElement instanceof HTMLInputElement ||
        document.activeElement instanceof HTMLTextAreaElement
      ) {
        if (e.key === "Escape") onClose();
        return;
      }

      const key = e.key;
      if (/[0-9]/.test(key)) {
        handleNum(key);
      } else if (key === "+" || key === "-") {
        handleOp(key);
      } else if (key === "*" || key.toLowerCase() === "x") {
        handleOp("*");
      } else if (key === "/") {
        e.preventDefault();
        handleOp("/");
      } else if (key === "Enter" || key === "=") {
        e.preventDefault();
        calculate();
      } else if (key === "Escape") {
        onClose();
      } else if (key === "Backspace" || key === "Delete" || key.toLowerCase() === "c") {
        handleClear();
      } else if (key === "." || key === ",") {
        if (!display.includes(".")) handleNum(".");
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [display, prev, op, waitingForNewValue, onClose]);


  return (
    <div
      className="fixed z-40 w-[384px] bg-background border border-border/60 rounded-3xl shadow-xl flex flex-col overflow-hidden"
      style={{ left: position.x, top: position.y, touchAction: 'none' }}
    >
      <div
        className="h-10 bg-muted/40 w-full cursor-grab active:cursor-grabbing flex items-center justify-between px-4 border-b border-border/30"
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerUp}
      >
        <span className="text-xs font-bold text-muted-foreground flex items-center gap-2"><IconCalculator size={14} /> Calculadora</span>
        <button
          onPointerDown={(e) => e.stopPropagation()}
          onClick={onClose}
          className="p-1 hover:bg-muted rounded-md text-muted-foreground hover:text-foreground transition-colors"
          title="Cerrar (Esc)"
        >
          <IconX size={14} />
        </button>
      </div>

      <div className="p-5 flex flex-col gap-4">
        <div className="bg-muted/30 p-4 rounded-xl text-right overflow-hidden shadow-inner border border-muted/50 flex flex-col justify-end min-h-[80px]">
          <div className="h-4 mb-1 text-xs text-muted-foreground font-semibold">
            {prev !== null && op && `${prev} ${op} ${waitingForNewValue ? '' : display}`}
          </div>
          <span className="text-4xl font-mono font-bold tracking-tighter truncate block">{display}</span>
        </div>
        <div className="grid grid-cols-4 gap-2">
          <Button variant="outline" className="h-14 font-bold text-rose-500 bg-rose-500/10 border-none hover:bg-rose-500/20 text-lg shadow-sm" onClick={handleClear}>C</Button>
          <Button variant="outline" className="h-14 font-bold bg-muted/50 border-none hover:bg-muted text-lg shadow-sm" onClick={() => handleOp("/")}>/</Button>
          <Button variant="outline" className="h-14 font-bold bg-muted/50 border-none hover:bg-muted text-lg shadow-sm" onClick={() => handleOp("*")}>x</Button>
          <Button variant="outline" className="h-14 font-bold bg-muted/50 border-none hover:bg-muted text-xl shadow-sm" onClick={() => { setDisplay(display.includes("-") ? display.replace("-", "") : "-" + display) }}>±</Button>

          {[7, 8, 9].map(num => (
            <Button key={num} variant="outline" className="h-14 font-bold text-xl border-none bg-muted/20 hover:bg-muted/50 shadow-sm" onClick={() => handleNum(String(num))}>{num}</Button>
          ))}
          <Button variant="outline" className="h-14 font-bold bg-muted/50 border-none hover:bg-muted text-2xl shadow-sm" onClick={() => handleOp("-")}>-</Button>

          {[4, 5, 6].map(num => (
            <Button key={num} variant="outline" className="h-14 font-bold text-xl border-none bg-muted/20 hover:bg-muted/50 shadow-sm" onClick={() => handleNum(String(num))}>{num}</Button>
          ))}
          <Button variant="outline" className="h-14 font-bold bg-muted/50 border-none hover:bg-muted text-2xl shadow-sm" onClick={() => handleOp("+")}>+</Button>

          {[1, 2, 3].map(num => (
            <Button key={num} variant="outline" className="h-14 font-bold text-xl border-none bg-muted/20 hover:bg-muted/50 shadow-sm" onClick={() => handleNum(String(num))}>{num}</Button>
          ))}
          <Button variant="default" className="h-full row-span-2 font-black text-2xl rounded-xl shadow-md bg-primary hover:bg-primary/90 text-primary-foreground" onClick={calculate}>=</Button>

          <Button variant="outline" className="h-14 font-bold text-xl border-none bg-muted/20 hover:bg-muted/50 col-span-2 shadow-sm" onClick={() => handleNum("0")}>0</Button>
          <Button variant="outline" className="h-14 font-bold text-xl border-none bg-muted/20 hover:bg-muted/50 shadow-sm" onClick={() => { if (!display.includes(".")) handleNum(".") }}>.</Button>
        </div>
      </div>
    </div>
  );
}

const POS_PRODUCT_PAGE_SIZE = 40;
const POS_HISTORY_PAGE_SIZE = 50;

const PosProductCard = React.memo(function PosProductCard({
  product,
  isSelected,
  isEditing,
  onSelect,
  onHover,
  onContextEdit,
}: {
  product: any;
  isSelected: boolean;
  isEditing?: boolean;
  onSelect: (product: any) => void;
  onHover: () => void;
  onContextEdit?: (product: any, x: number, y: number) => void;
}) {
  const [imgFailed, setImgFailed] = useState(false);
  useEffect(() => {
    setImgFailed(false);
  }, [product.image]);

  return (
    <Card
      className={cn(
        "group overflow-hidden rounded-xl border-none bg-card hover:ring-2 hover:ring-primary/40 transition-shadow cursor-pointer shadow-sm relative [content-visibility:auto] [contain-intrinsic-size:210px] [contain:layout_style]",
        product.totalStock <= 0 && "opacity-60",
        isSelected && "ring-2 ring-primary",
        isEditing && "ring-2 ring-primary",
      )}
      onMouseEnter={onHover}
      onClick={() => onSelect(product)}
      onContextMenu={(e) => {
        if (!onContextEdit) return;
        e.preventDefault();
        e.stopPropagation();
        onContextEdit(product, e.clientX, e.clientY);
      }}
    >
      {product.totalStock <= 0 && (
        <div className="absolute top-2 right-2 z-10">
          <Badge variant="destructive" className="text-xs font-semibold px-2 h-5">Agotado</Badge>
        </div>
      )}
      <SyncroShopBadges
        published={product.isPublishedOnSyncroShop}
        featured={product.isFeaturedOnSyncroShop}
        tone="solid"
        className="absolute top-2 left-2 z-10 flex-col items-start"
      />
      <div className="aspect-square relative overflow-hidden bg-muted/30">
        {product.image && !imgFailed ? (
          <img
            src={product.image}
            alt={product.name}
            loading="lazy"
            decoding="async"
            fetchPriority="low"
            onError={() => setImgFailed(true)}
            className="object-cover w-full h-full"
          />
        ) : (
          <div className="w-full h-full flex items-center justify-center text-muted-foreground/20">
            <IconBox size={40} stroke={1} />
          </div>
        )}
      </div>
      <div className="p-2 flex flex-col flex-1 justify-between gap-1">
        <div className="flex flex-col h-full">
          <p className="font-semibold text-[11px] leading-tight line-clamp-2" title={product.name}>{product.name}</p>
          <div className="flex items-end justify-between mt-auto pt-2">
            <span className="font-bold text-xs">${(product.variants?.[0]?.price || 0).toFixed(2)}</span>
            <div className="flex flex-col items-end gap-0.5 mt-1 text-right shrink-0">
              <p className="text-[9px] font-mono text-muted-foreground leading-none" title="SKU interno">
                {product.variants?.[0]?.sku || "S/SKU"}
              </p>
              {product.variants?.[0]?.barcode && (
                <p className="text-[8.5px] font-mono text-muted-foreground/60 flex items-center justify-end gap-1 leading-none" title="Código de barras">
                  <IconBarcode size={10} stroke={1.5} />
                  {product.variants[0].barcode}
                </p>
              )}
            </div>
          </div>
        </div>
      </div>
    </Card>
  );
});

export default function POSPage() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [clients, setClients] = useState<Client[]>([]);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState("");
  const deferredSearchTerm = React.useDeferredValue(searchTerm);
  const [productLimit, setProductLimit] = useState(POS_PRODUCT_PAGE_SIZE);
  const [selectedClientId, setSelectedClientId] = useState<string>("consumidor-final");

  const selectedClient = useMemo(
    () => clients.find(c => (c.id || (c as any)._id) === selectedClientId),
    [clients, selectedClientId],
  );

  const [cart, setCart] = useState<CartItem[]>([]);
  const [quickEditTarget, setQuickEditTarget] = useState<{ product: QuickEditProduct; anchor: { x: number; y: number } } | null>(null);
  const [processing, setProcessing] = useState(false);
  const { theme: colourTheme } = useSyncroTheme();
  const santaTheme = colourTheme.id === "santa";
  const isProcessingRef = useRef(false);
  const [taxRate, setTaxRate] = useState(16);
  const [isSaleSuccessModalOpen, setIsSaleSuccessModalOpen] = useState(false);

  const [activeShift, setActiveShift] = useState<Shift | null>(null);
  const [initialLoading, setInitialLoading] = useState(true);
  const [openingBalance, setOpeningBalance] = useState<string>("0");
  const [initialCashRows, setInitialCashRows] = useState<Array<{ id: string; amount: string; currency: CashCurrency }>>([
    { id: "1", amount: "", currency: "USD" },
  ]);

  // The branch's currencies (Táchira adds COP); read at render time, after the currency context
  const CURRENCY_LABELS: Record<CashCurrency, string> = { USD: "USD ($)", VES: "VES (Bs)", EUR: "EUR (€)", COP: "COP (pesos)" };
  const allCurrencies = () => branchCurrencyList.map((code) => ({ code, label: CURRENCY_LABELS[code] }));

  const getAvailableCurrenciesForRow = (rowId: string) => {
    const selectedInOtherRows = new Set(
      initialCashRows.filter((r) => r.id !== rowId).map((r) => r.currency)
    );
    return allCurrencies().filter((c) => !selectedInOtherRows.has(c.code));
  };

  const calculateTotalOpeningBalance = (rows: Array<{ id: string; amount: string; currency: CashCurrency }>) => {
    let totalUSD = 0;
    rows.forEach((row) => {
      const val = parseFloat(row.amount) || 0;
      if (val <= 0) return;
      totalUSD += toUsd(val, row.currency, cashRates);
    });
    return totalUSD;
  };

  const handleAddCashRow = () => {
    const usedCurrencies = new Set(initialCashRows.map((r) => r.currency));
    const nextAvailable = allCurrencies().find((c) => !usedCurrencies.has(c.code));
    if (!nextAvailable) return;

    const newRow = {
      id: Math.random().toString(36).substring(2, 9),
      amount: "",
      currency: nextAvailable.code,
    };
    const updated = [...initialCashRows, newRow];
    setInitialCashRows(updated);
  };

  const handleRemoveCashRow = (id: string) => {
    if (initialCashRows.length <= 1) return;
    const updated = initialCashRows.filter((r) => r.id !== id);
    setInitialCashRows(updated);
    const total = calculateTotalOpeningBalance(updated);
    setOpeningBalance(total > 0 ? total.toFixed(2) : "0");
  };

  const handleCashRowChange = (id: string, field: "amount" | "currency", value: string) => {
    const updated = initialCashRows.map((r) => {
      if (r.id === id) {
        return { ...r, [field]: value };
      }
      return r;
    });
    setInitialCashRows(updated);
    const total = calculateTotalOpeningBalance(updated);
    setOpeningBalance(total > 0 ? total.toFixed(2) : "0");
  };
  const [isClosingShift, setIsClosingShift] = useState(false);
  const [closingBalance, setClosingBalance] = useState<string>("0");
  const [closeSummary, setCloseSummary] = useState<{ expected: number; reported: number; difference: number; isBlind?: boolean; rows?: { currency: CashCurrency; expected: number; counted: number }[] } | null>(null);
  const [isCloseSummaryOpen, setIsCloseSummaryOpen] = useState(false);
  const [cashBreakdown, setCashBreakdown] = useState({ b1: 0, b5: 0, b10: 0, b20: 0, b50: 0, b100: 0 });
  const [posBatch, setPosBatch] = useState<string>("0");
  const [pagoMovilBatch, setPagoMovilBatch] = useState<string>("0");
  const [cashBs, setCashBs] = useState<string>("0");
  // Cash counted per currency at the close ("" = not counted yet)
  const [countedCash, setCountedCash] = useState<Record<string, string>>({});
  const [countBills, setCountBills] = useState(false);

  // Payment Modal State
  const [isPaymentModalOpen, setIsPaymentModalOpen] = useState(false);
  const [paymentMethod, setPaymentMethod] = useState<"CASH" | "CARD">("CASH");
  const [amountReceived, setAmountReceived] = useState<string>("0");

  // Abono Modal State
  const [isPaymentModalAbonoOpen, setIsPaymentModalAbonoOpen] = useState(false);
  const [abonoAmount, setAbonoAmount] = useState<string>("");
  const [abonoPaymentMethod, setAbonoPaymentMethod] = useState<string>("CASH");
  const [abonoNotes, setAbonoNotes] = useState<string>("");
  const [isSubmittingAbono, setIsSubmittingAbono] = useState(false);

  // Quick Client State
  const [mobilePosTab, setMobilePosTab] = useState<"catalog" | "cart">("catalog");
  const [isQuickClientOpen, setIsQuickClientOpen] = useState(false);
  const [newClient, setNewClient] = useState({ name: "", documentId: "", phone: "" });
  const [newClientDocValid, setNewClientDocValid] = useState(true);
  const [newClientPhoneValid, setNewClientPhoneValid] = useState(true);
  const [savingClient, setSavingClient] = useState(false);

  // Client document search
  const [clientDocSearch, setClientDocSearch] = useState("");
  const [searchingClient, setSearchingClient] = useState(false);

  // Advanced Payment State
  type PosPaymentMethod = "CASH" | "CARD" | "TRANSFER" | "PAGO_MOVIL" | "BINANCE" | "ZINLI" | "PAYPAL" | "WALLET" | "CREDIT";
  const [addedPayments, setAddedPayments] = useState<any[]>([]);
  const [showSplitPaymentForm, setShowSplitPaymentForm] = useState(false);
  const [tempPaymentMethod, setTempPaymentMethod] = useState<PosPaymentMethod | null>(null);
  const [isCustomTempAmount, setIsCustomTempAmount] = useState(false);
  const [isCustomTempCurrency, setIsCustomTempCurrency] = useState(false);
  const [saveChangeToWallet, setSaveChangeToWallet] = useState(false);
  const [printReceipt, setPrintReceipt] = useState(true);
  // Send the invoice to the client's WhatsApp after the sale (remembered on this device)
  const [sendWhatsAppInvoice, setSendWhatsAppInvoice] = useState(true);
  useEffect(() => {
    try {
      setSendWhatsAppInvoice(localStorage.getItem("syncro-send-invoice-whatsapp") !== "off");
    } catch {}
  }, []);
  const toggleSendWhatsAppInvoice = (value: boolean) => {
    setSendWhatsAppInvoice(value);
    try {
      localStorage.setItem("syncro-send-invoice-whatsapp", value ? "on" : "off");
    } catch {}
  };
  // Animated ticket shown after a sale when "Imprimir factura" is on
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [clientPickerOpen, setClientPickerOpen] = useState(false);
  const [generatingPwaCode, setGeneratingPwaCode] = useState(false);
  const [creditType, setCreditType] = useState<"traditional" | "syncrocredit">("traditional");
  const [togglingSuspension, setTogglingSuspension] = useState(false);
  const [deletingAccount, setDeletingAccount] = useState(false);
  const [updatingLimit, setUpdatingLimit] = useState(false);
  const [showPwaCodeModal, setShowPwaCodeModal] = useState(false);
  const [generatedPwaCode, setGeneratedPwaCode] = useState("");
  // The code goes to the client's WhatsApp; the POS only sees where it was sent
  const [pwaCodeSentTo, setPwaCodeSentTo] = useState<string | null>(null);
  const [pwaCodeFallbackReason, setPwaCodeFallbackReason] = useState<string | null>(null);
  const [pwaClientName, setPwaClientName] = useState("");
  const [pwaClientDocument, setPwaClientDocument] = useState("");
  const [selectedFrequencyDays, setSelectedFrequencyDays] = useState<number>(15);
  const [showPinAuthModal, setShowPinAuthModal] = useState(false);
  const [generatedPinCode, setGeneratedPinCode] = useState<string | null>(null);
  const [isGeneratingPin, setIsGeneratingPin] = useState(false);
  const [isPollingPin, setIsPollingPin] = useState(false);
  const [pendingSaleData, setPendingSaleData] = useState<any>(null);
  const [checkingActivation, setCheckingActivation] = useState(false);
  const [tempAmount, setTempAmount] = useState<string>("0");
  const [tempReference, setTempReference] = useState<string>("");
  const [syncingBcv, setSyncingBcv] = useState(false);
  const [settings, setSettings] = useState<any>(null);
  const { currency, setCurrency, exchangeRate: bcvRate, eurExchangeRate: bcvEurRate, bcvDate, refreshRates, formatPrice, currencies: branchCurrencyList, cashRates } = useCurrency();
  const [baseCurrency, setBaseCurrency] = useState<"USD" | "EUR">("USD");
  const [useWalletBalance, setUseWalletBalance] = useState(false);
  const [tempCurrency, setTempCurrency] = useState<CashCurrency | null>(null);
  const [paymentMethodOrder, setPaymentMethodOrder] = useState<PosPaymentMethod[]>([]);
  const [paymentCurrencyOrder, setPaymentCurrencyOrder] = useState<CashCurrency[]>([]);
  useEffect(() => {
    try {
      const savedMethods = localStorage.getItem("pos_payment_method_order");
      if (savedMethods) {
        const parsed = JSON.parse(savedMethods);
        if (Array.isArray(parsed)) setPaymentMethodOrder(parsed);
      }
      const savedCurrencies = localStorage.getItem("pos_payment_currency_order");
      if (savedCurrencies) {
        const parsed = JSON.parse(savedCurrencies);
        if (Array.isArray(parsed)) setPaymentCurrencyOrder(parsed);
      }
    } catch {}
  }, []);
  const orderedCurrencyList = useMemo(() => {
    if (!paymentCurrencyOrder.length) return branchCurrencyList;
    return [...branchCurrencyList].sort((a, b) => {
      const ia = paymentCurrencyOrder.indexOf(a);
      const ib = paymentCurrencyOrder.indexOf(b);
      if (ia === -1 && ib === -1) return 0;
      if (ia === -1) return 1;
      if (ib === -1) return -1;
      return ia - ib;
    });
  }, [branchCurrencyList, paymentCurrencyOrder]);
  const paymentCardSensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
  );
  // Currency the change is handed back in (null = the one of the last cash payment)
  const [changeCurrency, setChangeCurrency] = useState<CashCurrency | null>(null);

  // Sync global currency with POS base currency
  useEffect(() => {
    if (currency === "EUR") setBaseCurrency("EUR");
    else setBaseCurrency("USD");
  }, [currency]);

  useEffect(() => {
    if (isPaymentModalOpen) {
      setCreditType("traditional");
      const limit = selectedClient?.creditLimit || 0;
      const debt = selectedClient?.currentDebt || 0;
      const available = limit - debt;
      const isBlocked = selectedClient?.hasAccount && (available <= 0.01 && debt > 0);
      if (isBlocked && tempPaymentMethod === 'CREDIT') {
        setTempPaymentMethod(null);
      }
    }
  }, [isPaymentModalOpen, selectedClient, tempPaymentMethod]);

  // Alerta de selección de cliente bloqueado
  useEffect(() => {
    if (selectedClientId && selectedClientId !== "consumidor-final") {
      const client = clients.find(c => (c.id || (c as any)._id) === selectedClientId);
      if (client) {
        const available = (client.creditLimit || 0) - (client.currentDebt || 0);
        if (client.hasAccount && available <= 0.01 && (client.currentDebt || 0) > 0) {
          toast.warning(
            `El cliente ${client.name} tiene el cupo de crédito agotado y deudas activas. No se le permite fiar, por favor realice un abono a su deuda.`,
            { duration: 5000 }
          );
        }
      }
    }
  }, [selectedClientId, clients]);

  // Scanner & Waitlist State
  const [scannerOpen, setScannerOpen] = useState(false);
  const [isReceiveModalOpen, setIsReceiveModalOpen] = useState(false);
  const [useCamera, setUseCamera] = useState(false);
  const [mobileScannerSession, setMobileScannerSession] = useState<{
    token: string;
    businessName: string;
    branchName: string;
    userName: string;
    expiresAt: number;
  } | null>(null);
  const [mobileScannerLoading, setMobileScannerLoading] = useState(false);
  const [mobileScannerError, setMobileScannerError] = useState<string | null>(null);
  const [mobilePhoneConnected, setMobilePhoneConnected] = useState(false);
  const [lastRemoteScanCode, setLastRemoteScanCode] = useState<string | null>(null);
  const processedMobileScanIdsRef = useRef<Set<string>>(new Set());
  const [waitlistOpen, setWaitlistOpen] = useState(false);
  /** A code the scanner read that no product has: the cashier links it to one (or creates it) */
  const [linkCode, setLinkCode] = useState<string | null>(null);
  const [waitlistData, setWaitlistData] = useState({ name: "", price: "", stock: "1", barcode: "" });
  const [savingWaitlist, setSavingWaitlist] = useState(false);

  // View state for toggling between POS and History
  const [view, setView] = useState<'pos' | 'history'>('pos');
  const [salesHistory, setSalesHistory] = useState<any[]>([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historySearchTerm, setHistorySearchTerm] = useState("");
  const deferredHistorySearchTerm = React.useDeferredValue(historySearchTerm);
  const [historyLimit, setHistoryLimit] = useState(POS_HISTORY_PAGE_SIZE);

  useEffect(() => {
    setHistoryLimit(POS_HISTORY_PAGE_SIZE);
  }, [deferredHistorySearchTerm]);

  const filteredSalesHistory = React.useMemo(() => {
    const query = deferredHistorySearchTerm.toLowerCase().trim();
    if (!query) return salesHistory;
    return salesHistory.filter((sale) => {
      return (
        sale.id?.toLowerCase().includes(query) ||
        sale.client?.name?.toLowerCase().includes(query) ||
        (sale.client?.documentId && sale.client.documentId.toLowerCase().includes(query)) ||
        (typeof sale.client === "string" && sale.client.toLowerCase().includes(query))
      );
    });
  }, [salesHistory, deferredHistorySearchTerm]);

  // Payment confirmation states
  const [isConfirmPaymentOpen, setIsConfirmPaymentOpen] = useState(false);
  const [paymentConfirmationSummary, setPaymentConfirmationSummary] = useState("");
  const [paymentConfirmationWarning, setPaymentConfirmationWarning] = useState("");
  const [paymentsToProcess, setPaymentsToProcess] = useState<any[] | null>(null);

  // Calculator State
  const [isCalculatorOpen, setIsCalculatorOpen] = useState(false);

  // Numpad State
  const [isNumpadOpen, setIsNumpadOpen] = useState(false);
  const [numpadInitialValue, setNumpadInitialValue] = useState("");

  // Weighable Product State
  const [isWeightModalOpen, setIsWeightModalOpen] = useState(false);

  // Discount State
  const [globalDiscount, setGlobalDiscount] = useState<{ type: 'pct' | 'amt', value: number } | null>(null);
  const [isDiscountModalOpen, setIsDiscountModalOpen] = useState(false);
  // targetDiscountId === 'GLOBAL' (discount ticket) o targetDiscountId === 'product_id' (discount item)
  const [targetDiscountId, setTargetDiscountId] = useState<string | null>(null);
  const [discountType, setDiscountType] = useState<'pct' | 'amt'>('pct');
  const [discountValueInput, setDiscountValueInput] = useState('');

  // PIN Verification State
  const [isPinModalOpen, setIsPinModalOpen] = useState(false);
  const [pinInput, setPinInput] = useState("");
  const [pinError, setPinError] = useState("");
  const [pinCallback, setPinCallback] = useState<((pinUsed?: string) => void) | null>(null);
  const pinInputRef = React.useRef<HTMLInputElement>(null);

  const openPinVerification = (onSuccess: (pinUsed?: string) => void) => {
    if (!settings?.hasDiscountPin) {
      // No PIN configured, allow directly
      onSuccess();
      return;
    }
    setPinInput("");
    setPinError("");
    setPinCallback(() => onSuccess);
    setIsPinModalOpen(true);
    setTimeout(() => pinInputRef.current?.focus(), 100);
  };

  const handlePinConfirm = async () => {
    // Checked on the server: the PIN never reaches the browser
    let valid = false;
    try { valid = await verifySupervisorPin(pinInput); } catch (e) { setPinError((e as Error).message); return; }
    if (valid) {
      const pinUsed = pinInput;
      setIsPinModalOpen(false);
      setPinInput("");
      setPinError("");
      pinCallback?.(pinUsed);
      setPinCallback(null);
    } else {
      setPinError("PIN incorrecto. Inténtelo de nuevo.");
      setPinInput("");
    }
  };

  const handleApplyDiscount = () => {
    const val = parseFloat(discountValueInput);
    if (isNaN(val) || val < 0) {
      toast.error('Ingrese un valor válido');
      return;
    }
    if (discountType === 'pct' && val > 100) {
      toast.error('El porcentaje no puede ser mayor a 100');
      return;
    }

    if (targetDiscountId === 'GLOBAL') {
      if (val === 0) {
        setGlobalDiscount(null);
      } else {
        setGlobalDiscount({ type: discountType, value: val });
      }
    } else if (targetDiscountId) {
      setCart(prev => prev.map(item => {
        if (item.product.id === targetDiscountId) {
          if (val === 0) {
            const { discount, ...rest } = item;
            return rest;
          }
          return { ...item, discount: { type: discountType, value: val } };
        }
        return item;
      }));
    }
    setIsDiscountModalOpen(false);
    setDiscountValueInput('');
  };
  const [weighableProduct, setWeighableProduct] = useState<Product | null>(null);
  const [editingCartItemId, setEditingCartItemId] = useState<string | null>(null);
  const [editingCartItemPrice, setEditingCartItemPrice] = useState<number>(0);
  const [weightUnit, setWeightUnit] = useState<'kg' | 'ud'>('ud');
  const [editingCartItemName, setEditingCartItemName] = useState<string>("");
  const [weightValue, setWeightValue] = useState("");
  const weightInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (isWeightModalOpen) {
      setTimeout(() => weightInputRef.current?.focus(), 100);
    }
  }, [isWeightModalOpen]);

  const handleConfirmWeight = () => {
    const weight = parseFloat(weightValue);
    if (isNaN(weight) || weight <= 0) {
      toast.error("Ingrese un peso o cantidad válida");
      return;
    }

    if (editingCartItemId) {
      setCart(prev => prev.map(item => {
        if (item.product.id === editingCartItemId) {
          return { ...item, quantity: weight };
        }
        return item;
      }));
      setIsWeightModalOpen(false);
      setWeightValue("");
      setEditingCartItemId(null);
      setEditingCartItemName("");
    } else if (weighableProduct) {
      addToCart(weighableProduct, weight);
      setIsWeightModalOpen(false);
      setWeightValue("");
      setWeighableProduct(null);
    }
  };

  // Función helper para comparar códigos de barras de forma inteligente (resuelve discrepancias de ceros o dígitos iniciales como EAN-13 vs UPC-A)
  const matchBarcodes = (barcodeA: string | undefined, barcodeB: string) => {
    if (!barcodeA || !barcodeB) return false;
    const cleanA = barcodeA.trim().replace(/^0+/, ''); // Quitar ceros a la izquierda
    const cleanB = barcodeB.trim().replace(/^0+/, ''); // Quitar ceros a la izquierda
    if (cleanA === cleanB) return true;

    // Si uno de los códigos tiene 12 dígitos y el otro 13 (ej. EAN-13 vs UPC-A),
    // o si uno es sufijo del otro por diferencia de dígitos de control/país.
    if (cleanA.length >= 12 && cleanB.length >= 12) {
      return cleanA.endsWith(cleanB) || cleanB.endsWith(cleanA);
    }
    return false;
  };

  /** The product and the exact variant a code belongs to (any of its codes, or its SKU) */
  const findByCode = (code: string) => {
    for (const p of products) {
      const v = p.variants?.find(v =>
        matchBarcodes(v.barcode, code) ||
        v.sku === code ||
        v.secondaryBarcodes?.some(sb => matchBarcodes(sb, code))
      );
      if (v) return { product: p, variantId: v.id };
    }
    return null;
  };

  const handleNumpadEnter = (rawCode: string) => {
    const code = rawCode.trim();
    if (!code) return;
    const found = findByCode(code);
    if (found) {
      addToCart(found.product, undefined, found.variantId);
      toast.success(`Agregado al carrito: ${found.product.name}`);
      return;
    }
    const check = validateLinearBarcode(code);
    if (!check.ok) {
      playScanErrorSound();
      toast.error(check.reason);
      return;
    }
    setIsNumpadOpen(false);
    setWaitlistData(prev => ({ ...prev, barcode: check.code }));
    setWaitlistOpen(true);
  };

  const [mounted, setMounted] = useState(false);
  const [token, setToken] = useState<string>("");
  const [user, setUser] = useState<any>(null);

  // Return Modal State
  const [isReturnModalOpen, setIsReturnModalOpen] = useState(false);
  const [selectedSaleForReturn, setSelectedSaleForReturn] = useState<any>(null);

  // Cancel Sale Modal State
  const [saleToCancel, setSaleToCancel] = useState<any>(null);
  const [cancelReason, setCancelReason] = useState("");
  const [cancelPin, setCancelPin] = useState("");
  const [cancellingSale, setCancellingSale] = useState(false);

  // Order Detail Modal State
  const [selectedSale, setSelectedSale] = useState<any>(null);
  const [isDetailModalOpen, setIsDetailModalOpen] = useState(false);
  const [clientHistory, setClientHistory] = useState<any[]>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);

  // Helper to format raw sale objects from POS backend
  const formatSaleObject = (s: any) => {
    if (!s) return null;
    return {
      id: s.id,
      client: s.client?.name || "Consumidor Final",
      clientId: s.clientId,
      clientDocument: s.client?.documentId || null,
      total: s.total,
      subtotal: s.subtotal,
      taxAmount: s.taxAmount,
      igtfAmount: s.igtfAmount,
      discountAmt: s.discountAmt,
      status: s.status || "COMPLETED",
      branch: s.branch?.name || "N/A",
      date: s.createdAt,
      seller: s.user?.name || "Desconocido",
      payments: (s.payments || []).map((p: any) => ({
        method: p.method,
        amount: p.amount
      })),
      items: (s.items || []).map((item: any) => ({
        id: item.id,
        name: item.variant?.product?.name || item.description || "Producto Desconocido",
        variantName: item.variant?.name || "",
        quantity: item.quantity,
        price: item.price,
        subtotal: item.subtotal
      }))
    };
  };

  // Fetch client history when selectedSale changes
  useEffect(() => {
    if (!selectedSale || !selectedSale.clientId) {
      setClientHistory([]);
      return;
    }

    const fetchClientHistory = async () => {
      setLoadingHistory(true);
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(`${API}/clients/${selectedSale.clientId}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok) {
          const clientData = await res.json();
          const salesHistory = (clientData.sales || []).map((s: any) => ({
            id: s.id,
            client: clientData.name || "Consumidor Final",
            clientId: s.clientId || clientData.id,
            clientDocument: clientData.documentId || null,
            total: s.total,
            subtotal: s.subtotal,
            taxAmount: s.taxAmount,
            igtfAmount: s.igtfAmount,
            discountAmt: s.discountAmt,
            status: s.status || "COMPLETED",
            branch: s.branch?.name || "N/A",
            date: s.createdAt,
            payments: s.payments.map((p: any) => ({
              method: p.method,
              amount: p.amount
            })),
            items: s.items.map((item: any) => ({
              id: item.id,
              name: item.variant?.product?.name || item.description || "Producto Desconocido",
              variantName: item.variant?.name || "",
              quantity: item.quantity,
              price: item.price,
              subtotal: item.subtotal
            }))
          }));
          setClientHistory(salesHistory);
        }
      } catch (err) {
        console.error("Error loading client history", err);
      } finally {
        setLoadingHistory(false);
      }
    };

    fetchClientHistory();
  }, [selectedSale?.clientId]);
  const [returnQuantities, setReturnQuantities] = useState<Record<string, number>>({});
  const [returnReason, setReturnReason] = useState("");
  const [processingReturn, setProcessingReturn] = useState(false);
  const [fetchingSaleDetails, setFetchingSaleDetails] = useState(false);

  // Waitlist State
  const [waitlist, setWaitlist] = useState<ProductWaitlist[]>([]);
  const [isWaitlistOpen, setIsWaitlistOpen] = useState(false);
  const [loadingWaitlist, setLoadingWaitlist] = useState(false);

  // Parked Tickets State
  const [parkedTickets, setParkedTickets] = useState<any[]>([]);
  const [isParkedModalOpen, setIsParkedModalOpen] = useState(false);
  const [promisedPaymentDate, setPromisedPaymentDate] = useState<Date | undefined>(new Date());
  const [showOnlyInStock, setShowOnlyInStock] = useState(false);

  const scannerInputRef = React.useRef<HTMLInputElement>(null);

  // Auto-focus hidden input for laser scanner
  useEffect(() => {
    if (scannerOpen && !useCamera) {
      const timer = setTimeout(() => {
        scannerInputRef.current?.focus();
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [scannerOpen, useCamera]);

  const { isOnline, pendingCount, refreshPendingCount, syncPendingSales, pullRemoteData } = useSync();

  const isDesktop = typeof window !== 'undefined' && 'electron' in window;
  const canAccessDashboard = user?.permissions?.includes("dashboard") || user?.role === "ownerpos" || user?.role === "admin";
  const headers = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };
  const currentExchangeRate = baseCurrency === "USD" ? bcvRate : bcvEurRate;

  const checkShift = useCallback(async () => {
    let hadCachedShift = false;
    try {
      const cachedShift = await readLocalCache("active-shift");
      if (cachedShift && cachedShift.status === "OPEN") {
        setActiveShift(cachedShift);
        setInitialLoading(false);
        hadCachedShift = true;
      }
    } catch {}

    if (!navigator.onLine) {
      setInitialLoading(false);
      return;
    }

    const controller = new AbortController();
    const timer = window.setTimeout(() => controller.abort(), 5000);
    try {
      const currentToken = localStorage.getItem("token") || "";
      const h = { Authorization: `Bearer ${currentToken}`, "Content-Type": "application/json" };
      const res = await fetch(`${API}/shifts/active`, { headers: h, signal: controller.signal });
      const data = await res.json();
      if (res.ok && data && data.status === "OPEN") {
        setActiveShift(data);
        void saveLocalCache("active-shift", data);
      } else if (res.ok) {
        setActiveShift(null);
        void saveLocalCache("active-shift", null);
      }
    } catch (error) {
      if (!hadCachedShift) console.error("Error checking shift:", error);
    } finally {
      window.clearTimeout(timer);
      setInitialLoading(false);
    }
  }, []);

  // Notification for due payments
  useEffect(() => {
    if (clients.length > 0 && activeShift) {
      const today = new Date().toISOString().split('T')[0];
      const dueClients = clients.filter((c: any) => {
        if (!c.nextPaymentDate || (c.currentDebt || 0) <= 0) return false;
        const dueDate = new Date(c.nextPaymentDate).toISOString().split('T')[0];
        return dueDate <= today;
      });

      if (dueClients.length > 0) {
        toast.info(`Cobranza pendiente: ${dueClients.length} clientes deben pagar hoy.`, {
          description: "Revise el módulo de clientes para más detalles.",
          duration: 10000,
          icon: <IconAlertCircle className="text-amber-500" />
        });
      }
    }
  }, [clients, activeShift]);

  const loadData = useCallback(async () => {
    setLoading(true);
    let hasLocal = false;

    // First, load from LOCAL DB + cache for an instant offline-ready UI
    try {
      const [localProducts, localClients, cachedSettings, cachedHistory, cachedWaitlist] = await Promise.all([
        db.products.toArray(),
        db.clients.toArray(),
        readLocalCache("pos-settings"),
        readLocalCache<any[]>("pos-sales-history"),
        readLocalCache<ProductWaitlist[]>("pos-waitlist"),
      ]);

      if (localProducts.length > 0) {
        setProducts(localProducts as any);
        hasLocal = true;
      }
      if (localClients.length > 0) {
        setClients(localClients as any);
      }
      if (cachedSettings) {
        setSettings(cachedSettings);
        if (cachedSettings.taxRate !== undefined && cachedSettings.taxRate !== null) {
          setTaxRate(Number(cachedSettings.taxRate));
        }
      }
      if (Array.isArray(cachedHistory) && cachedHistory.length > 0) {
        setSalesHistory(cachedHistory);
      }
      if (Array.isArray(cachedWaitlist) && cachedWaitlist.length > 0) {
        setWaitlist(cachedWaitlist);
      }
    } catch (e) {
      console.error("Local load error", e);
    } finally {
      if (hasLocal) setLoading(false);
    }

    // Then, pull from remote + settings in parallel to update local DB and refresh UI
    if (navigator.onLine) {
      const currentToken = localStorage.getItem("token") || "";
      const h = { Authorization: `Bearer ${currentToken}`, "Content-Type": "application/json" };
      const settingsController = new AbortController();
      const settingsTimer = window.setTimeout(() => settingsController.abort(), 7000);
      const [, sRes] = await Promise.all([
        pullRemoteData(),
        fetch(`${API}/settings`, { headers: h, signal: settingsController.signal }).catch(() => null),
      ]).finally(() => window.clearTimeout(settingsTimer));

      const [updatedProducts, updatedClients] = await Promise.all([
        db.products.toArray(),
        db.clients.toArray(),
      ]);
      setProducts(updatedProducts as any);
      setClients(updatedClients as any);

      if (sRes?.ok) {
        try {
          const sData = await sRes.json();
          setSettings(sData);
          void saveLocalCache("pos-settings", sData);
          if (sData && sData.taxRate !== undefined && sData.taxRate !== null) {
            setTaxRate(Number(sData.taxRate));
          }
        } catch {}
      }
    }

    setLoading(false);
  }, [pullRemoteData]);

  // SyncroCredit limit policy: the owner's initial limit, or another one with the supervisor PIN
  const [showLimitOverride, setShowLimitOverride] = useState(false);
  const [showManageLimit, setShowManageLimit] = useState(false);
  const isOwnerUser = ["ownerpos", "owner", "admin", "superadmin"].includes(String(user?.role || "").toLowerCase());

  const activateSyncroCredit = async (customLimit?: number, supervisorPin?: string) => {
    if (!selectedClientId || selectedClientId === "consumidor-final") return;
    setGeneratingPwaCode(true);
    try {
      const res = await fetch(`${API}/clients/${selectedClientId}/activation-code`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` },
        body: JSON.stringify(customLimit ? { creditLimit: customLimit, supervisorPin } : {}),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.message || "No se pudo activar SyncroCredit");
      setGeneratedPwaCode(data.activationCode || "");
      setPwaCodeSentTo(data.sent ? data.sentTo : null);
      setPwaCodeFallbackReason(data.sent ? null : data.reason || null);
      setPwaClientName(selectedClient?.name || "Cliente");
      setPwaClientDocument(selectedClient?.documentId || "");
      setShowPwaCodeModal(true);
      setShowLimitOverride(false);
      toast.success(data.sent ? "Código enviado al WhatsApp del cliente" : "Código de activación generado");
    } catch {
      toast.error("Error de conexión al activar SyncroCredit");
    } finally {
      setGeneratingPwaCode(false);
    }
  };

  const updateClientLimit = async (newLimit: number, supervisorPin?: string) => {
    if (newLimit < 0) return;
    setUpdatingLimit(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/clients/${selectedClientId}`, {
        method: "PATCH",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({ creditLimit: newLimit, supervisorPin })
      });
      if (res.ok) {
        const updatedClient = await res.json();
        setClients(prev => prev.map(c => c.id === updatedClient.id ? { ...c, ...updatedClient } : c));
        // Save to IndexedDB
        await db.clients.put({ ...updatedClient, _id: updatedClient.id });
        toast.success(`Límite de crédito actualizado a $${newLimit}`);
      } else {
        toast.error("Error al actualizar límite de crédito");
      }
    } catch (err) {
      toast.error("Error de conexión");
    } finally {
      setUpdatingLimit(false);
    }
  };

  const clientMissingData = selectedClientId !== "consumidor-final" && clientIsMissingData(selectedClient);
  // Why the pay button is off, shown in a tooltip over it
  const payBlockedReason = (() => {
    if (cart.length === 0 || processing || !clientMissingData) return null;
    return "Agrega la cédula o RIF del cliente para procesar el pago";
  })();

  const handleClientDataSaved = (patch: { phone?: string; documentId?: string }, updated: any) => {
    setClients(prev => prev.map(c => ((c.id || (c as any)._id) === selectedClientId ? { ...c, ...updated, ...patch } : c)));
    db.clients.put({ ...updated, ...patch, _id: updated.id }).catch(() => {});
  };

  const refreshSelectedClient = async () => {
    if (!selectedClientId || selectedClientId === "consumidor-final") return;
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/clients/${selectedClientId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (res.ok) {
        const updatedClient = await res.json();
        setClients(prev => prev.map(c => c.id === updatedClient.id ? { ...c, ...updatedClient } : c));
        // Save to IndexedDB
        await db.clients.put({ ...updatedClient, _id: updatedClient.id });
      }
    } catch (e) {
      console.error("Error refreshing client", e);
    }
  };

  useEffect(() => {
    setMounted(true);
    const storedToken = localStorage.getItem("token") || "";
    const storedUserStr = localStorage.getItem("user");
    if (storedUserStr) setUser(JSON.parse(storedUserStr));
    setToken(storedToken);
  }, []);

  useEffect(() => {
    if (mounted && token) {
      checkShift();
    } else if (mounted && !token) {
      router.push("/login");
    }
  }, [mounted, token, checkShift, router]);

  useEffect(() => {
    if (activeShift) {
      loadData();
      fetchWaitlist();
    }
  }, [activeShift, loadData]);

  // Real-time silent sync whenever Nubi executes an action in the system (no page refresh needed)
  useEffect(() => {
    if (!mounted || !token) return;
    const onNubiDataChanged = async () => {
      if (!navigator.onLine) return;
      try {
        await pullRemoteData();
        const [updatedProducts, updatedClients] = await Promise.all([
          db.products.toArray(),
          db.clients.toArray(),
        ]);
        setProducts(updatedProducts as any);
        setClients(updatedClients as any);

        const currentToken = localStorage.getItem("token") || "";
        const h = { Authorization: `Bearer ${currentToken}`, "Content-Type": "application/json" };
        const [sRes, hRes] = await Promise.all([
          fetch(`${API}/settings?t=${Date.now()}`, { headers: h }).catch(() => null),
          fetch(`${API}/sales?t=${Date.now()}`, { headers: h }).catch(() => null),
        ]);
        if (sRes?.ok) {
          const sData = await sRes.json().catch(() => null);
          if (sData) {
            setSettings(sData);
            void saveLocalCache("pos-settings", sData);
            if (sData.taxRate !== undefined && sData.taxRate !== null) {
              setTaxRate(Number(sData.taxRate));
            }
          }
        }
        if (hRes?.ok) {
          const hData = await hRes.json().catch(() => null);
          if (Array.isArray(hData)) setSalesHistory(hData);
        }
        void checkShift();
        void refreshRates?.();
        void fetchWaitlist();
      } catch {
        /* ignore background refresh failure */
      }
    };
    window.addEventListener("nubi:data-changed", onNubiDataChanged);
    return () => window.removeEventListener("nubi:data-changed", onNubiDataChanged);
  }, [mounted, token, pullRemoteData, checkShift, refreshRates]);

  // BARCODE SCANNER GLOBAL LISTENER

  // ── Laser scanner as a keyboard ─────────────────────────────────────────
  // A barcode scanner "types" the whole code in a few milliseconds and ends with Enter.
  // "Escáner siempre activo" reads it anywhere (also over the payment summary and inside
  // inputs, restoring the input afterwards); otherwise only when no field is focused.
  const [scannerAlwaysOn, setScannerAlwaysOn] = useState(false);
  useEffect(() => {
    try { setScannerAlwaysOn(localStorage.getItem("syncro-scanner-always-on") === "1"); } catch {}
  }, []);
  const toggleScannerAlwaysOn = (value: boolean) => {
    setScannerAlwaysOn(value);
    try { localStorage.setItem("syncro-scanner-always-on", value ? "1" : "0"); } catch {}
    toast.success(value ? "Escáner siempre activo: puedes escanear sin abrir esta ventana" : "Escáner siempre activo desactivado");
  };
  const processBarcodeRef = useRef<(code: string) => void>(() => {});
  const scanBuffer = useRef({ chars: "", first: 0, last: 0, field: null as HTMLInputElement | HTMLTextAreaElement | null, fieldValue: "" });

  useEffect(() => {
    const MAX_GAP_MS = 50; // between keys of the same scan
    const MAX_AVG_MS = 35; // average per character for a real scanner
    const onKeyDown = (e: KeyboardEvent) => {
      if (scannerOpen || isReceiveModalOpen || Boolean(document.querySelector('[data-quick-edit-open="true"]'))) return; // these windows handle scans themselves
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const target = e.target as HTMLElement | null;
      const field = target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement ? target : null;
      if (field && !scannerAlwaysOn) return;
      const buf = scanBuffer.current;
      const now = performance.now();

      if (e.key.length === 1) {
        if (now - buf.last > MAX_GAP_MS) {
          buf.chars = "";
          buf.first = now;
          buf.field = field;
          buf.fieldValue = field?.value ?? "";
        }
        buf.chars += e.key;
        buf.last = now;
        return;
      }
      if (e.key === "Enter") {
        const fast = buf.chars.length >= 2 && (buf.last - buf.first) / Math.max(1, buf.chars.length - 1) < MAX_AVG_MS && now - buf.last < 100;
        if (fast) {
          e.preventDefault();
          e.stopPropagation();
          // The scanner typed into a field: put back what the person had written
          if (buf.field) {
            const proto = buf.field instanceof HTMLTextAreaElement ? HTMLTextAreaElement.prototype : HTMLInputElement.prototype;
            Object.getOwnPropertyDescriptor(proto, "value")?.set?.call(buf.field, buf.fieldValue);
            buf.field.dispatchEvent(new Event("input", { bubbles: true }));
          }
          processBarcodeRef.current(buf.chars);
        }
        buf.chars = "";
        buf.last = 0;
      }
    };
    window.addEventListener("keydown", onKeyDown, true);
    return () => window.removeEventListener("keydown", onKeyDown, true);
  }, [scannerOpen, isReceiveModalOpen, scannerAlwaysOn]);

  // Typing digits (0-9) anywhere on the POS screen outside inputs/modals opens the barcode Numpad automatically,
  // regardless of whether there are items in the cart or not.
  useEffect(() => {
    const onDigitKeyDown = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || e.isComposing) return;
      if (!/^[0-9]$/.test(e.key)) return;
      if (
        isNumpadOpen ||
        isCalculatorOpen ||
        isPaymentModalOpen ||
        isConfirmPaymentOpen ||
        isReceiveModalOpen ||
        scannerOpen ||
        waitlistOpen ||
        !!linkCode ||
        isWeightModalOpen ||
        isDiscountModalOpen ||
        isQuickClientOpen ||
        isPinModalOpen ||
        showPinAuthModal ||
        !!quickEditTarget ||
        isSaleSuccessModalOpen ||
        !!receipt
      ) {
        return;
      }
      if (document.querySelector('[role="dialog"][data-state="open"], [role="alertdialog"][data-state="open"]')) {
        return;
      }
      const target = e.target as HTMLElement | null;
      const active = document.activeElement as HTMLElement | null;
      const isField = (el: HTMLElement | null) =>
        !!el && (el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement || el instanceof HTMLSelectElement || el.isContentEditable);
      if (isField(target) || isField(active)) return;

      e.preventDefault();
      e.stopPropagation();
      if (active && typeof active.blur === "function") active.blur();
      setNumpadInitialValue((prev) => prev + e.key);
      setIsNumpadOpen(true);
    };
    window.addEventListener("keydown", onDigitKeyDown);
    return () => window.removeEventListener("keydown", onDigitKeyDown);
  }, [
    isNumpadOpen,
    isCalculatorOpen,
    isPaymentModalOpen,
    isConfirmPaymentOpen,
    isReceiveModalOpen,
    scannerOpen,
    waitlistOpen,
    linkCode,
    isWeightModalOpen,
    isDiscountModalOpen,
    isQuickClientOpen,
    isPinModalOpen,
    showPinAuthModal,
    quickEditTarget,
    isSaleSuccessModalOpen,
    receipt,
  ]);

  // Calculaciones de Totales
  const originalSubtotal = cart.reduce((acc, item) => acc + (item.product.price * item.quantity), 0);
  const subtotalWithItemDiscounts = cart.reduce((acc, item) => {
    let itemTotal = item.product.price * item.quantity;
    if (item.discount) {
      if (item.discount.type === 'pct') {
        itemTotal -= itemTotal * (item.discount.value / 100);
      } else {
        itemTotal -= item.discount.value;
      }
    }
    return acc + Math.max(0, itemTotal);
  }, 0);

  let globalDiscountAmt = 0;
  if (globalDiscount) {
    if (globalDiscount.type === 'pct') {
      globalDiscountAmt = subtotalWithItemDiscounts * (globalDiscount.value / 100);
    } else {
      globalDiscountAmt = globalDiscount.value;
    }
  }

  const subtotalAfterGlobalDiscount = Math.max(0, subtotalWithItemDiscounts - globalDiscountAmt);
  const totalItemDiscounts = originalSubtotal - subtotalWithItemDiscounts;
  const totalDiscountAmt = totalItemDiscounts + globalDiscountAmt;

  // Para propósitos de retrocompatibilidad con referencias a `subtotal`
  const subtotal = originalSubtotal;

  // Every amount the cashier sees or charges is rounded to cents, so what is
  // paid and what is pending always add up (in USD and in Bs).
  const taxAmount = roundCents(subtotalAfterGlobalDiscount * (taxRate / 100));
  const updatedTotal = roundCents(subtotalAfterGlobalDiscount + taxAmount);

  // IGTF: only on foreign currency cash (dollars, euros, pesos), never on bolívares, and only
  // on the part that pays the sale, not on the change. Same rule as the server.
  const isForeignCash = (p: any) => p.method === "CASH" && (!p.currency || ["USD", "EUR", "COP"].includes(p.currency));
  const igtfRateVal = settings?.igtfRate !== undefined && settings?.igtfRate !== null ? Number(settings.igtfRate) : 3;

  // Calculate Wallet Deduction
  const availableWallet = selectedClient?.walletBalance || 0;
  const availableCredit = (selectedClient?.creditLimit || 0) - (selectedClient?.currentDebt || 0);
  const walletDeduction = useWalletBalance ? roundCents(Math.min(availableWallet, updatedTotal)) : 0;

  const computePaymentTotals = (paymentsList: any[]) => {
    const fCashPaid = paymentsList.filter(isForeignCash).reduce((acc, p) => acc + p.amount, 0);
    const oPaid = paymentsList.filter((p) => !isForeignCash(p)).reduce((acc, p) => acc + p.amount, 0) + walletDeduction;
    const mCashBase = Math.min(fCashPaid, updatedTotal);
    const mCashIgtf = roundCents(mCashBase * (igtfRateVal / 100));
    const iBase = oPaid <= roundCents(updatedTotal - mCashBase + mCashIgtf)
      ? mCashBase
      : Math.min(fCashPaid, Math.max(0, updatedTotal - oPaid));
    const iAmt = roundCents(iBase * (igtfRateVal / 100));
    const tBeforeWallet = roundCents(updatedTotal + iAmt);
    const fTotalWithIgtf = roundCents(tBeforeWallet - walletDeduction);
    return { igtfAmount: iAmt, finalTotalWithIgtf: fTotalWithIgtf };
  };

  const parsedTempAmount = Number(tempAmount);
  const previewCurrency: CashCurrency = tempCurrency ?? "USD";
  const draftUsdAmount = !isNaN(parsedTempAmount) && parsedTempAmount > 0 && cashRates[previewCurrency] > 0
    ? Math.round(toUsd(parsedTempAmount, previewCurrency, cashRates) * 10000) / 10000
    : 0;
  const draftSinglePayment = (addedPayments.length === 0 && !showSplitPaymentForm && tempPaymentMethod && tempCurrency && tempPaymentMethod !== "CREDIT" && draftUsdAmount > 0)
    ? {
        method: tempPaymentMethod,
        amount: draftUsdAmount,
        amountLocal: Math.round(draftUsdAmount * cashRates.VES * 100) / 100,
        exchangeRate: cashRates.VES,
        reference: tempPaymentMethod !== "CASH" ? tempReference : "",
        currency: tempCurrency,
        amountCurrency: parsedTempAmount,
      }
    : null;

  const effectivePaymentsForSummary = addedPayments.length > 0
    ? addedPayments
    : (draftSinglePayment ? [draftSinglePayment] : []);

  const { igtfAmount, finalTotalWithIgtf } = computePaymentTotals(effectivePaymentsForSummary);
  const totalPaid = roundCents(effectivePaymentsForSummary.reduce((acc, p) => acc + p.amount, 0));
  const remainingToPay = Math.max(0, roundCents(finalTotalWithIgtf - totalPaid));
  const changeDue = Math.max(0, roundCents(totalPaid - finalTotalWithIgtf));
  const changeDueBs = changeDue * currentExchangeRate;
  const addedPaidOnly = roundCents(addedPayments.reduce((acc, p) => acc + p.amount, 0));
  const { finalTotalWithIgtf: addedTotalWithIgtf } = computePaymentTotals(addedPayments);
  const addedRemainingToPay = Math.max(0, roundCents(addedTotalWithIgtf - addedPaidOnly));

  // Real-time preview for the status card: always reflects live amount/vueltos even before picking a method or clicking Aceptar
  const rawPreviewPaid = addedPayments.length > 0
    ? roundCents(addedPaidOnly + (isCustomTempAmount && tempPaymentMethod !== "CREDIT" ? draftUsdAmount : 0))
    : (isCustomTempAmount || (tempPaymentMethod && tempCurrency) ? draftUsdAmount : 0);
  const liveChangeDue = Math.max(0, roundCents(rawPreviewPaid - finalTotalWithIgtf));
  const livePendingUsd = addedPayments.length > 0
    ? (isCustomTempAmount && draftUsdAmount > 0 && tempPaymentMethod !== "CREDIT"
        ? Math.max(0, roundCents(finalTotalWithIgtf - rawPreviewPaid))
        : addedRemainingToPay)
    : (isCustomTempAmount && draftUsdAmount > 0 && draftUsdAmount < finalTotalWithIgtf
        ? roundCents(finalTotalWithIgtf - draftUsdAmount)
        : finalTotalWithIgtf);

  const summaryPrimaryCur: CashCurrency =
    tempCurrency ||
    (changeCurrency && liveChangeDue > 0.001 ? changeCurrency : null) ||
    (([...effectivePaymentsForSummary].reverse().find((x: any) => x?.currency) as any)?.currency as CashCurrency | undefined) ||
    "USD";

  const formatSummaryCurrency = (usdAmt: number, cur: CashCurrency, isChangeMode = false) => {
    if (cur === "VES") {
      return `Bs ${(usdAmt * currentExchangeRate).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
    }
    if (cur === "USD") return `$${usdAmt.toFixed(2)} USD`;
    if (cur === "EUR") {
      const v = isChangeMode ? cashChange(usdAmt * cashRates.EUR, "EUR") : fromUsd(usdAmt, "EUR", cashRates);
      return formatMoney(v, "EUR");
    }
    const copVal = isChangeMode ? cashChange(usdAmt * cashRates.COP, "COP") : cashDue(fromUsd(usdAmt, "COP", cashRates), "COP");
    return formatMoney(copVal, "COP");
  };

  const summarySecondaryCurs = branchCurrencyList.filter(
    (c) => c !== summaryPrimaryCur && (c === "USD" || cashRates[c] > 0),
  );

  const getRequiredAmountForSelection = (method: PosPaymentMethod | null, cur: CashCurrency | null) => {
    const resolvedCur: CashCurrency = cur ?? "USD";
    const baseUsd = addedPayments.length > 0
      ? addedRemainingToPay
      : Math.max(0, roundCents(updatedTotal - walletDeduction));
    const includesIgtf = addedPayments.length === 0 && method === "CASH" && ["USD", "EUR", "COP"].includes(resolvedCur);
    const usdTarget = includesIgtf
      ? roundCents(baseUsd + roundCents(baseUsd * (igtfRateVal / 100)))
      : baseUsd;
    const inCurrency = fromUsd(usdTarget, resolvedCur, cashRates);
    return resolvedCur === "USD" ? usdTarget.toFixed(2) : String(method === "CASH" ? cashDue(inCurrency, resolvedCur) : inCurrency);
  };

  // Sync tempAmount with currency changes while not custom-edited, and never auto-select a default method or currency
  useEffect(() => {
    if (!isPaymentModalOpen) return;

    if (!isCustomTempAmount) {
      setTempAmount(getRequiredAmountForSelection(tempPaymentMethod, tempCurrency));
    }

    const addedMethods = addedPayments.map(p => p.method);
    if (tempPaymentMethod && addedMethods.includes(tempPaymentMethod)) {
      setTempPaymentMethod(null);
    }
  }, [addedPayments, addedRemainingToPay, isPaymentModalOpen, settings, tempCurrency, tempPaymentMethod, isCustomTempAmount]); // eslint-disable-line react-hooks/exhaustive-deps

  const ensureMobileScannerSession = useCallback(async (forceNew = false) => {
    const authToken = typeof window !== "undefined" ? localStorage.getItem("token") : null;
    if (!authToken) {
      setMobileScannerError("Inicia sesión nuevamente para generar el QR.");
      return null;
    }

    if (!forceNew) {
      if (mobileScannerSession && mobileScannerSession.expiresAt > Date.now() + 60_000) {
        return mobileScannerSession;
      }
      try {
        const cachedRaw = localStorage.getItem("syncro-pos-mobile-scanner");
        if (cachedRaw) {
          const cached = JSON.parse(cachedRaw);
          if (cached?.token && cached?.expiresAt > Date.now() + 60_000) {
            const checkRes = await fetch(`${API}/pos-scanner/session/${encodeURIComponent(cached.token)}/state`, {
              method: "POST",
              headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
              body: JSON.stringify({ alwaysOn: scannerAlwaysOn, scannerOpen, themeId: colourTheme.id }),
            });
            if (checkRes.ok) {
              setMobileScannerSession(cached);
              setMobileScannerError(null);
              return cached;
            }
          }
        }
      } catch {}
    }

    setMobileScannerLoading(true);
    setMobileScannerError(null);
    try {
      const branchId = typeof window !== "undefined" ? localStorage.getItem("currentBranchId") || undefined : undefined;
      const res = await fetch(`${API}/pos-scanner/session`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${authToken}` },
        body: JSON.stringify({ branchId, alwaysOn: scannerAlwaysOn, scannerOpen, themeId: colourTheme.id }),
      });
      const data = await res.json().catch(() => null);
      if (!res.ok || !data?.token) {
        throw new Error(data?.message || "No se pudo generar el código QR.");
      }
      const nextSession = {
        token: data.token,
        businessName: data.businessName || "Mi Negocio",
        branchName: data.branchName || "Sucursal Principal",
        userName: data.userName || "Usuario",
        expiresAt: data.expiresAt || Date.now() + 12 * 60 * 60_000,
      };
      setMobileScannerSession(nextSession);
      if (forceNew) setMobilePhoneConnected(false);
      try { localStorage.setItem("syncro-pos-mobile-scanner", JSON.stringify(nextSession)); } catch {}
      return nextSession;
    } catch (err: any) {
      setMobileScannerError(err?.message || "Error al generar el QR del escáner móvil.");
      return null;
    } finally {
      setMobileScannerLoading(false);
    }
  }, [mobileScannerSession, scannerAlwaysOn, scannerOpen, colourTheme.id]);

  // Restore saved mobile scanner session if still valid so phone pairing & AI adds keep working across reloads
  useEffect(() => {
    if (mobileScannerSession || !token) return;
    try {
      const cachedRaw = localStorage.getItem("syncro-pos-mobile-scanner");
      if (!cachedRaw) return;
      const cached = JSON.parse(cachedRaw);
      if (cached?.token && cached?.expiresAt > Date.now() + 60_000) {
        setMobileScannerSession(cached);
      }
    } catch {}
  }, [mobileScannerSession, token]);

  // Create or refresh QR session whenever the user switches to Cámara tab
  useEffect(() => {
    if (scannerOpen && useCamera) {
      void ensureMobileScannerSession(false);
    }
  }, [scannerOpen, useCamera, ensureMobileScannerSession]);

  const productsRef = useRef<Product[]>(products);
  productsRef.current = products;
  const loadDataRef = useRef<() => Promise<void>>(async () => {});
  loadDataRef.current = loadData;
  const scannerAlwaysOnRef = useRef(scannerAlwaysOn);
  scannerAlwaysOnRef.current = scannerAlwaysOn;
  const scannerOpenRef = useRef(scannerOpen);
  scannerOpenRef.current = scannerOpen;
  const isReceiveModalOpenRef = useRef(isReceiveModalOpen);
  isReceiveModalOpenRef.current = isReceiveModalOpen;

  const remoteAddToCartRef = useRef<(productId: string, variantId?: string, quantity?: number) => Promise<void>>(async () => {});
  remoteAddToCartRef.current = async (productId: string, variantId?: string, quantity?: number) => {
    let product = productsRef.current.find((p) => p.id === productId);
    if (!product && token) {
      try {
        const res = await fetch(`${API}/products/${encodeURIComponent(productId)}`, {
          cache: "no-store",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (res.ok) {
          const fetched = await res.json();
          if (fetched?.id) product = fetched as Product;
        }
      } catch {}
    }
    if (!product) {
      toast.warning("No se encontró el producto en el catálogo local. Sincroniza el inventario.");
      return;
    }
    setIsNumpadOpen(false);
    addToCart(product, quantity && quantity > 1 ? quantity : undefined, variantId);
    playUiSound("tap-soft");
    toast.success(`Agregado desde teléfono: ${product.name}`, { icon: "📸" });
  };

  // Keep backend + phone synchronized with Escáner siempre activo, modal open state, Mercancía/Conteo, and active theme
  useEffect(() => {
    const sessToken = mobileScannerSession?.token;
    if (!sessToken || !token) return;
    fetch(`${API}/pos-scanner/session/${encodeURIComponent(sessToken)}/state`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
      body: JSON.stringify({
        alwaysOn: scannerAlwaysOn,
        scannerOpen: scannerOpen || isReceiveModalOpen,
        themeId: colourTheme.id,
      }),
    }).catch(() => {});
  }, [mobileScannerSession?.token, token, scannerAlwaysOn, scannerOpen, isReceiveModalOpen, colourTheme.id]);

  // Listen to wireless phone barcode scans & visual-search picks in real time via Socket.IO + HTTP poll fallback
  useEffect(() => {
    const sessToken = mobileScannerSession?.token;
    const shouldListen = Boolean(sessToken && token);
    if (!shouldListen || !sessToken || !token) return;

    let alive = true;
    let socketReady = false;
    const markProcessed = (id: string) => {
      if (processedMobileScanIdsRef.current.has(id)) return false;
      processedMobileScanIdsRef.current.add(id);
      if (processedMobileScanIdsRef.current.size > 200) {
        const first = processedMobileScanIdsRef.current.values().next().value;
        if (first) processedMobileScanIdsRef.current.delete(first);
      }
      return true;
    };

    const handleIncomingScan = (payload: { scanId?: string; code?: string }) => {
      if (!(scannerAlwaysOnRef.current || scannerOpenRef.current || isReceiveModalOpenRef.current)) return;
      const code = String(payload?.code || "").trim();
      if (!code) return;
      const id = payload?.scanId || `${code}:${Math.floor(Date.now() / 300)}`;
      if (!markProcessed(id)) return;
      setLastRemoteScanCode(code);
      const ev = new CustomEvent("syncro:barcode-scan", { detail: { code }, cancelable: true });
      window.dispatchEvent(ev);
      if (!ev.defaultPrevented) {
        processBarcodeRef.current(code);
      }
    };

    const handleIncomingAddProduct = (payload: { scanId?: string; productId?: string; variantId?: string; quantity?: number }) => {
      const productId = String(payload?.productId || "").trim();
      if (!productId) return;
      const id = payload?.scanId ? `add:${payload.scanId}` : `add:${productId}:${Math.floor(Date.now() / 300)}`;
      if (!markProcessed(id)) return;
      void remoteAddToCartRef.current(productId, payload?.variantId, payload?.quantity);
    };

    const socket: Socket = connectSocket({ auth: { token } });
    const joinRoom = () => {
      socket.emit("pos-scanner:join", { token: sessToken }, (ack: any) => {
        if (!alive) return;
        if (ack?.ok) {
          socketReady = true;
          setMobilePhoneConnected(Boolean(ack.phoneConnected));
        }
      });
    };

    socket.on("connect", joinRoom);
    if (socket.connected) joinRoom();
    socket.on("disconnect", () => { socketReady = false; });
    socket.on("pos:phone-status", (d: { connected?: boolean }) => {
      if (alive) setMobilePhoneConnected(Boolean(d?.connected));
    });
    socket.on("pos:scan", (d: { scanId?: string; code?: string }) => {
      if (alive) handleIncomingScan(d);
    });
    socket.on("pos:add-product", (d: { scanId?: string; productId?: string; variantId?: string; quantity?: number }) => {
      if (alive) handleIncomingAddProduct(d);
    });
    socket.on("pos:catalog-updated", (d: { updateId?: string }) => {
      if (!alive) return;
      const uid = d?.updateId ? `cat:${d.updateId}` : `cat:${Math.floor(Date.now() / 400)}`;
      if (!markProcessed(uid)) return;
      void loadDataRef.current();
    });

    const onVisChange = () => {
      if (document.visibilityState === "visible") {
        if (!socket.connected) socket.connect();
        else joinRoom();
      }
    };
    document.addEventListener("visibilitychange", onVisChange);

    const pollTimer = window.setInterval(async () => {
      if (!alive || (socketReady && socket.connected)) return;
      try {
        const res = await fetch(`${API}/pos-scanner/session/${encodeURIComponent(sessToken)}/poll`, {
          cache: "no-store",
          headers: { Authorization: `Bearer ${token}` },
        });
        if (!res.ok) return;
        const data = await res.json();
        if (!alive) return;
        setMobilePhoneConnected(Boolean(data?.phoneConnected));
        if (Array.isArray(data?.scans)) {
          for (const s of data.scans) handleIncomingScan(s);
        }
        if (Array.isArray(data?.addProducts)) {
          for (const p of data.addProducts) handleIncomingAddProduct(p);
        }
        if (Array.isArray(data?.catalogUpdates) && data.catalogUpdates.length > 0) {
          const lastUpd = data.catalogUpdates[data.catalogUpdates.length - 1];
          const uid = lastUpd?.updateId ? `cat:${lastUpd.updateId}` : `cat:${Math.floor(Date.now() / 400)}`;
          if (markProcessed(uid)) void loadDataRef.current();
        }
      } catch {}
    }, 1800);

    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisChange);
      window.clearInterval(pollTimer);
      socket.disconnect();
    };
  }, [mobileScannerSession?.token, token]);

  const processBarcode = (rawCode: string) => {
    const code = rawCode.trim();
    console.log("Processing Barcode:", code);
    if (!code || waitlistOpen || isReceiveModalOpen || linkCode) return;
    const found = findByCode(code);
    if (found) {
      setIsNumpadOpen(false);
      addToCart(found.product, undefined, found.variantId);
      toast.success(`Leído: ${found.product.name}`, { icon: '🔍' });
      return;
    }
    const check = validateLinearBarcode(code);
    if (!check.ok) {
      playScanErrorSound();
      toast.error(check.reason);
      return;
    }
    setIsNumpadOpen(false);
    // Primero permite vincular el código desconocido a un producto existente (o enviarlo a Lista de espera desde allí)
    playUiSound("tick");
    setLinkCode(check.code);
  };

  processBarcodeRef.current = processBarcode;

  const handleWaitlistSubmit = async () => {
    if (!waitlistData.name || !waitlistData.price) {
      return toast.error("Nombre y precio son obligatorios");
    }
    const currentBranchId = localStorage.getItem("currentBranchId");
    const payload = {
      ...waitlistData,
      price: Number(waitlistData.price),
      stock: Number(waitlistData.stock),
      branchId: currentBranchId
    };

    const saveWaitlistOffline = async () => {
      const tempId = `offline-waitlist-${Date.now()}`;
      const created = { id: tempId, ...payload };
      await enqueueOfflineAction("GENERIC_REQUEST", { path: "/products/waitlist", method: "POST", body: payload });
      void refreshPendingCount();
      const waitlistProduct: CartProduct = {
        id: `waitlist-${tempId}`,
        variantId: "",
        name: `(ESPERA) ${created.name}`,
        price: created.price,
        stock: created.stock,
      };
      setCart(prev => [...prev, { product: waitlistProduct, quantity: 1, waitlistId: tempId } as any]);
      setWaitlist(prev => {
        const next = [created as any, ...prev];
        void saveLocalCache("pos-waitlist", next);
        return next;
      });
      setWaitlistOpen(false);
      setWaitlistData({ name: "", price: "", stock: "1", barcode: "" });
      toast.success("Agregado a espera y carrito (offline)");
    };

    setSavingWaitlist(true);
    try {
      if (!navigator.onLine) {
        await saveWaitlistOffline();
        return;
      }
      const res = await fetch(`${API}/products/waitlist`, {
        method: "POST",
        headers,
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const created = await res.json();
        toast.success("Producto agregado a lista de espera y carrito");

        const waitlistProduct: CartProduct = {
          id: `waitlist-${created.id}`,
          variantId: "",
          name: `(ESPERA) ${created.name}`,
          price: created.price,
          stock: created.stock,
        };

        setCart(prev => [...prev, { product: waitlistProduct, quantity: 1, waitlistId: created.id } as any]);
        setWaitlistOpen(false);
        setWaitlistData({ name: "", price: "", stock: "1", barcode: "" });
      } else {
        const err = await res.json();
        toast.error(err.message || "Error al guardar en lista de espera");
      }
    } catch {
      await saveWaitlistOffline();
    } finally {
      setSavingWaitlist(false);
    }
  };



  const handleOpenShift = async () => {
    try {
      // Check if token is valid
      const currentToken = localStorage.getItem("token");
      if (!currentToken) {
        toast.error("No hay sesión activa. Por favor inicie sesión nuevamente.");
        router.push("/login");
        return;
      }

      const currentBranchId = localStorage.getItem("currentBranchId") || "";
      if (!currentBranchId) {
        toast.error("No hay una sucursal seleccionada");
        return;
      }

      if (openingBalance === undefined || openingBalance === null || Number(openingBalance) < 0) {
        toast.error("Monto de apertura inválido");
        return;
      }

      const payload = {
        openingBalance: Number(openingBalance),
        openingCash: Object.fromEntries(initialCashRows.filter((r) => (parseFloat(r.amount) || 0) > 0).map((r) => [r.currency, parseFloat(r.amount)])),
        branchId: currentBranchId
      };

      const openOfflineShift = async () => {
        const localShift = {
          id: `offline-shift-${Date.now()}`,
          status: "OPEN",
          openingBalance: payload.openingBalance,
          openingCash: payload.openingCash,
          branchId: currentBranchId,
          openedAt: new Date().toISOString(),
          currencies: branchCurrencyList,
          rates: cashRates,
        };
        setActiveShift(localShift as any);
        void saveLocalCache("active-shift", localShift);
        await enqueueOfflineAction("GENERIC_REQUEST", { path: "/shifts/open", method: "POST", body: payload });
        void refreshPendingCount();
        toast.success("Caja abierta en modo offline", {
          description: "Se sincronizará automáticamente al volver el internet.",
        });
      };

      if (!navigator.onLine) {
        await openOfflineShift();
        return;
      }

      const res = await fetch(`${API}/shifts/open`, {
        method: "POST",
        headers: {
          Authorization: `Bearer ${currentToken}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const data = await res.json();
        setActiveShift(data);
        void saveLocalCache("active-shift", data);
        toast.success("Caja abierta correctamente");
      } else {
        const err = await res.json();
        if (res.status === 401) {
          toast.error("Sesión expirada. Por favor inicie sesión nuevamente.");
          router.push("/login");
        } else {
          toast.error(err.message || "Error al abrir caja");
        }
      }
    } catch (error) {
      console.error("Shift open error:", error);
      const currentBranchId = localStorage.getItem("currentBranchId") || "";
      if (currentBranchId) {
        const payload = {
          openingBalance: Number(openingBalance),
          openingCash: Object.fromEntries(initialCashRows.filter((r) => (parseFloat(r.amount) || 0) > 0).map((r) => [r.currency, parseFloat(r.amount)])),
          branchId: currentBranchId
        };
        const localShift = {
          id: `offline-shift-${Date.now()}`,
          status: "OPEN",
          ...payload,
          openedAt: new Date().toISOString(),
          currencies: branchCurrencyList,
          rates: cashRates,
        };
        setActiveShift(localShift as any);
        void saveLocalCache("active-shift", localShift);
        await enqueueOfflineAction("GENERIC_REQUEST", { path: "/shifts/open", method: "POST", body: payload });
        void refreshPendingCount();
        toast.success("Caja abierta en modo offline");
      } else {
        toast.error("Error de conexión");
      }
    }
  };

  // USD counted by bills when the cashier uses the bill counter
  const billsUsd = cashBreakdown.b1 + (cashBreakdown.b5 * 5) + (cashBreakdown.b10 * 10) + (cashBreakdown.b20 * 20) + (cashBreakdown.b50 * 50) + (cashBreakdown.b100 * 100);
  const shiftCurrencies: CashCurrency[] = ((activeShift as any)?.currencies as CashCurrency[]) || branchCurrencyList;
  const shiftRates = ((activeShift as any)?.rates as Record<CashCurrency, number>) || cashRates;
  const countedValue = (c: CashCurrency) => (c === "USD" && countBills ? billsUsd : Number((countedCash[c] || "").replace(",", ".")) || 0);
  const countedOk = shiftCurrencies.every((c) => (c === "USD" && countBills) || (countedCash[c] ?? "").trim() === "" || /^\d+([.,]\d{1,2})?$/.test((countedCash[c] ?? "").trim()));
  const countedUsd = shiftCurrencies.reduce((t, c) => t + toUsd(countedValue(c), c, shiftRates), 0);

  const handleCloseShift = async () => {
    if (!activeShift) return;
    try {
      if (!activeShift.id) {
        toast.error("ID de turno no encontrado");
        return;
      }
      if (!countedOk) return toast.error("Revisa los montos contados: solo números, con hasta 2 decimales");

      const counted = Object.fromEntries(shiftCurrencies.map((c) => [c, countedValue(c)]));
      const expectedCash = ((activeShift as any).expectedCash || {}) as Partial<Record<CashCurrency, number>>;

      const isCashier = isPosOnlyUser(user);
      const isBlindClose = isCashier && (settings?.blindShiftClose !== false);

      const closeBody = {
        closingBalance: countedUsd,
        countedCash: counted,
        cashBreakdown: countBills ? cashBreakdown : undefined,
        declaredDetails: {
          cashUsd: countedValue("USD"),
          cashBs: countedValue("VES"),
          posBatch: Number(posBatch) || 0,
          pagoMovilBatch: Number(pagoMovilBatch) || 0,
          isBlindClose,
        }
      };

      const closeOffline = async () => {
        if (!String(activeShift.id).startsWith("offline-shift-")) {
          await enqueueOfflineAction("GENERIC_REQUEST", {
            path: `/shifts/close/${activeShift.id}`,
            method: "POST",
            body: closeBody,
          });
          void refreshPendingCount();
        }
        setCloseSummary({
          expected: Number((activeShift as any).expectedBalance ?? countedUsd),
          reported: countedUsd,
          difference: 0,
          isBlind: isBlindClose,
          rows: shiftCurrencies.map((c) => ({ currency: c, expected: Number(expectedCash[c] ?? countedValue(c)), counted: countedValue(c) })),
        });
        setIsCloseSummaryOpen(true);
        setIsClosingShift(false);
        setCountedCash({});
        setCountBills(false);
        void saveLocalCache("active-shift", null);
        toast.success("Caja cerrada en modo offline · se sincronizará al volver el internet");
      };

      if (!navigator.onLine) {
        await closeOffline();
        return;
      }

      const res = await fetch(`${API}/shifts/close/${activeShift.id}`, {
        method: "POST",
        headers,
        body: JSON.stringify(closeBody),
      });
      if (res.ok) {
        const closed = await res.json();
        setCloseSummary({
          expected: closed.expectedBalance,
          reported: closed.closingBalance,
          difference: closed.difference,
          isBlind: isBlindClose,
          rows: shiftCurrencies.map((c) => ({ currency: c, expected: Number(closed.expectedCash?.[c] ?? expectedCash[c] ?? 0), counted: countedValue(c) })),
        });
        setIsCloseSummaryOpen(true);
        setIsClosingShift(false);
        setCountedCash({});
        setCountBills(false);
        void saveLocalCache("active-shift", null);
        toast.success("Caja cerrada correctamente");
      } else {
        const err = await res.json();
        toast.error(err.message || "Error al cerrar caja");
      }
    } catch {
      const counted = Object.fromEntries(shiftCurrencies.map((c) => [c, countedValue(c)]));
      const expectedCash = ((activeShift as any).expectedCash || {}) as Partial<Record<CashCurrency, number>>;
      const isCashier = isPosOnlyUser(user);
      const isBlindClose = isCashier && (settings?.blindShiftClose !== false);
      if (!String(activeShift.id).startsWith("offline-shift-")) {
        await enqueueOfflineAction("GENERIC_REQUEST", {
          path: `/shifts/close/${activeShift.id}`,
          method: "POST",
          body: {
            closingBalance: countedUsd,
            countedCash: counted,
            cashBreakdown: countBills ? cashBreakdown : undefined,
            declaredDetails: {
              cashUsd: countedValue("USD"),
              cashBs: countedValue("VES"),
              posBatch: Number(posBatch) || 0,
              pagoMovilBatch: Number(pagoMovilBatch) || 0,
              isBlindClose,
            }
          },
        });
        void refreshPendingCount();
      }
      setCloseSummary({
        expected: Number((activeShift as any).expectedBalance ?? countedUsd),
        reported: countedUsd,
        difference: 0,
        isBlind: isBlindClose,
        rows: shiftCurrencies.map((c) => ({ currency: c, expected: Number(expectedCash[c] ?? countedValue(c)), counted: countedValue(c) })),
      });
      setIsCloseSummaryOpen(true);
      setIsClosingShift(false);
      setCountedCash({});
      setCountBills(false);
      void saveLocalCache("active-shift", null);
      toast.success("Caja cerrada en modo offline");
    }
  };

  const addToCart = (product: Product, customQuantity?: number, variantId?: string) => {
    if (product.isWeighable && customQuantity === undefined) {
      setWeighableProduct(product);
      setWeightValue("");
      setIsWeightModalOpen(true);
      return;
    }

    // The variant whose code was scanned; otherwise the first one
    const variant = (variantId && product.variants?.find(v => v.id === variantId)) || product.variants?.[0];
    const qtyToAdd = customQuantity || 1;

    if (!variant || variant.stock < qtyToAdd) {
      toast.error("Producto sin stock suficiente");
      return;
    }
    setCart(prev => {
      const existing = prev.find(item => item.product.variantId === variant.id);
      if (existing) {
        if (existing.quantity + qtyToAdd > variant.stock) {
          toast.error("No hay más stock disponible");
          return prev;
        }
        return prev.map(item =>
          item.product.variantId === variant.id ? { ...item, quantity: item.quantity + qtyToAdd } : item
        );
      }
      // Store dummy product with variant details for UI
      const uiProduct: CartProduct = {
        id: product.id,
        variantId: variant.id,
        name: product.name + (variant.name !== 'Principal' ? ` (${variant.name})` : ''),
        price: variant.price,
        stock: variant.stock,
        sku: variant.sku,
        barcode: variant.barcode,
      };
      return [...prev, { product: uiProduct, quantity: qtyToAdd }];
    });
  };

  const updateQuantity = (id: string, delta: number) => {
    setCart(prev => prev.map(item => {
      if (item.product.id === id) {
        const newQty = item.quantity + delta;
        if (newQty > item.product.stock) {
          toast.error("Stock insuficiente");
          return item;
        }
        return newQty > 0 ? { ...item, quantity: newQty } : item;
      }
      return item;
    }));
  };


  // ── Automatic bag (Configuración → Punto de venta): 1 unit as soon as the ticket gets its first
  // product. The cashier can raise or lower it; if they remove it, it isn't added again on that ticket.
  const bagRemoved = useRef(false);
  const bagAuto = useRef(false);
  const autoBag = settings?.autoBag?.enabled && settings.autoBag.variantId ? (settings.autoBag as { variantId: string; productId: string }) : null;

  const removeFromCart = (id: string) => {
    if (autoBag && id === autoBag.productId) bagRemoved.current = true;
    setCart(prev => prev.filter(item => item.product.id !== id));
  };

  useEffect(() => {
    if (!autoBag) return;
    if (cart.length === 0) { bagRemoved.current = false; bagAuto.current = false; return; }
    const hasBag = cart.some(i => i.product.variantId === autoBag.variantId);
    const hasOthers = cart.some(i => i.product.variantId !== autoBag.variantId);
    // Only the bag left (the rest was removed): it goes too, it was there for those products
    if (hasBag && !hasOthers) {
      if (bagAuto.current) { bagAuto.current = false; setCart(prev => prev.filter(i => i.product.variantId !== autoBag.variantId)); }
      return;
    }
    if (hasBag || !hasOthers || bagRemoved.current) return;
    const product = products.find(p => p.variants?.some(v => v.id === autoBag.variantId));
    const variant = product?.variants?.find(v => v.id === autoBag.variantId);
    if (!product || !variant) return;
    if (variant.stock < 1 && !settings?.allowNegativeStock) {
      bagRemoved.current = true;
      toast.warning("No quedan bolsas en el inventario", { description: "El ticket sigue sin bolsa. Haz el ingreso de bolsas cuando puedas." });
      return;
    }
    bagAuto.current = true;
    setCart(prev => prev.some(i => i.product.variantId === variant.id) ? prev : [...prev, {
      product: {
        id: product.id,
        variantId: variant.id,
        name: product.name + (variant.name !== 'Principal' ? ` (${variant.name})` : ''),
        price: variant.price,
        stock: Math.max(variant.stock, 1),
        sku: variant.sku,
        barcode: variant.barcode,
      },
      quantity: 1,
    }]);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cart, autoBag?.variantId, products]);

  const PAYMENT_METHOD_LABELS: Record<string, string> = {
    CASH: "EFECTIVO",
    CARD: "TARJETA",
    TRANSFER: "TRANSFERENCIA",
    PAGO_MOVIL: "PAGO MÓVIL",
    BINANCE: "BINANCE PAY",
    ZINLI: "ZINLI",
    PAYPAL: "PAYPAL",
    WALLET: "MONEDERO",
    CREDIT: "CRÉDITO / FIADO",
  };

  const creditIsBlockedForClient = Boolean(
    selectedClient?.hasAccount &&
    ((selectedClient?.creditLimit || 0) - (selectedClient?.currentDebt || 0) <= 0.01 && (selectedClient?.currentDebt || 0) > 0)
  );

  const paymentMethodOptions = useMemo(() => {
    const pmList: Array<{ name?: string; enabled?: boolean }> | null = Array.isArray(settings?.paymentMethods) && settings.paymentMethods.length > 0
      ? settings.paymentMethods
      : null;
    const normPm = (v?: string) => String(v || "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase();
    const isPmEnabled = (kw: string, fallback = true) => {
      if (!pmList) return fallback;
      const matches = pmList.filter((m) => normPm(m.name).includes(kw));
      if (matches.length === 0) return fallback;
      return matches.some((m) => m.enabled !== false);
    };

    const items: Array<{ id: PosPaymentMethod; label: string; hint: string; icon: React.ReactNode }> = [];
    if (isPmEnabled("efectivo", true)) {
      items.push({ id: "CASH", label: "Efectivo", hint: "Gaveta · físico", icon: <IconCash size={18} /> });
    }
    if (isPmEnabled("tarjeta", true)) {
      items.push({ id: "CARD", label: "Tarjeta (punto)", hint: "Punto de venta", icon: <IconCreditCard size={18} /> });
    }
    if (isPmEnabled("transferencia", true)) {
      items.push({ id: "TRANSFER", label: "Transferencia", hint: "Transferencia bancaria", icon: <IconBuilding size={18} /> });
    }
    if (settings?.pagoMovilEnabled) items.push({ id: "PAGO_MOVIL", label: "Pago móvil", hint: "Transferencia instantánea", icon: <IconDevices size={18} /> });
    if (settings?.binanceEnabled) items.push({ id: "BINANCE", label: "Binance Pay", hint: "Pago digital", icon: <IconHexagon size={18} /> });
    if (settings?.zinliEnabled) items.push({ id: "ZINLI", label: "Zinli", hint: "Pago digital", icon: <IconWorld size={18} /> });
    if (settings?.paypalEnabled) items.push({ id: "PAYPAL", label: "PayPal", hint: "Pago digital", icon: <IconBuilding size={18} /> });
    if (selectedClientId !== "consumidor-final" && availableWallet > 0) {
      items.push({ id: "WALLET", label: "Monedero", hint: `Saldo $${availableWallet.toFixed(2)}`, icon: <IconWallet size={18} /> });
    }
    items.push({
      id: "CREDIT",
      label: creditIsBlockedForClient ? "Fiado (bloqueado)" : "Crédito / fiado",
      hint: selectedClientId === "consumidor-final" ? "Requiere cliente" : "Sumar a libreta",
      icon: <IconHistory size={18} />,
    });
    const sorted = paymentMethodOrder.length
      ? [...items].sort((a, b) => {
          const ia = paymentMethodOrder.indexOf(a.id);
          const ib = paymentMethodOrder.indexOf(b.id);
          if (ia === -1 && ib === -1) return 0;
          if (ia === -1) return 1;
          if (ib === -1) return -1;
          return ia - ib;
        })
      : items;
    return sorted.map((item, idx) => ({ ...item, hotkey: idx < 9 ? String(idx + 1) : undefined }));
  }, [settings, selectedClientId, availableWallet, creditIsBlockedForClient, paymentMethodOrder]);

  const handlePaymentMethodDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const currentIds = paymentMethodOptions.map((o) => o.id);
    const oldIdx = currentIds.indexOf(active.id as PosPaymentMethod);
    const newIdx = currentIds.indexOf(over.id as PosPaymentMethod);
    if (oldIdx === -1 || newIdx === -1) return;
    const nextOrder = arrayMove(currentIds, oldIdx, newIdx);
    setPaymentMethodOrder(nextOrder);
    try { localStorage.setItem("pos_payment_method_order", JSON.stringify(nextOrder)); } catch {}
    playUiSound("tick");
  };

  const handlePaymentCurrencyDragEnd = (event: DragEndEvent) => {
    const { active, over } = event;
    if (!over || active.id === over.id) return;
    const oldIdx = orderedCurrencyList.indexOf(active.id as CashCurrency);
    const newIdx = orderedCurrencyList.indexOf(over.id as CashCurrency);
    if (oldIdx === -1 || newIdx === -1) return;
    const nextOrder = arrayMove(orderedCurrencyList, oldIdx, newIdx);
    setPaymentCurrencyOrder(nextOrder);
    try { localStorage.setItem("pos_payment_currency_order", JSON.stringify(nextOrder)); } catch {}
    playUiSound("tick");
  };

  const selectPaymentMethod = (method: PosPaymentMethod) => {
    if (method === "CREDIT" && creditIsBlockedForClient) {
      toast.warning("Este cliente tiene el cupo de crédito agotado.");
      return;
    }
    if (addedPayments.length === 1 && addedRemainingToPay <= 0.001) {
      setAddedPayments([]);
      setShowSplitPaymentForm(false);
    } else if (addedPayments.some((p) => p.method === method)) {
      return;
    }
    setTempPaymentMethod(method);
    if (tempCurrency && !isCustomTempAmount) {
      setTempAmount(getRequiredAmountForSelection(method, tempCurrency));
    }
  };

  const selectPaymentCurrency = (cur: CashCurrency) => {
    if (!tempPaymentMethod) {
      toast.warning("Elige el método de pago");
      return;
    }
    if (addedPayments.length === 1 && addedRemainingToPay <= 0.001) {
      setAddedPayments([]);
      setShowSplitPaymentForm(false);
    }
    setTempCurrency(cur);
    setIsCustomTempCurrency(true);
    setIsCustomTempAmount(false);
    setTempAmount(getRequiredAmountForSelection(tempPaymentMethod, cur));
  };

  /** Switches the active single payment method directly inside the confirmation dialog. */
  const switchConfirmPaymentMethod = (newMethod: PosPaymentMethod) => {
    if (!paymentsToProcess || paymentsToProcess.length !== 1) return;
    if (newMethod === "CREDIT" && (selectedClientId === "consumidor-final" || creditIsBlockedForClient)) return;
    const prev = paymentsToProcess[0];
    if (prev.method === newMethod) return;

    const baseDueUsd = Math.max(0, roundCents(updatedTotal - walletDeduction));
    const hasVes = branchCurrencyList.includes("VES");
    const prevCur: CashCurrency = (prev.currency || "USD") as CashCurrency;
    const nextCur: CashCurrency =
      newMethod === "CARD" || newMethod === "PAGO_MOVIL" || newMethod === "TRANSFER"
        ? (hasVes ? "VES" : "USD")
        : newMethod === "CASH"
          ? ((prev.method === "CARD" || prev.method === "PAGO_MOVIL" || prev.method === "TRANSFER") && prevCur === "VES" ? "USD" : prevCur)
          : "USD";
    const willChargeIgtf = newMethod === "CASH" && ["USD", "EUR", "COP"].includes(nextCur);
    const requiredTotalUsd = willChargeIgtf ? roundCents(baseDueUsd + roundCents(baseDueUsd * (igtfRateVal / 100))) : baseDueUsd;
    const nextUsd = newMethod === "CASH" && prev.amount > requiredTotalUsd ? prev.amount : requiredTotalUsd;
    const inCur = fromUsd(nextUsd, nextCur, cashRates);
    const nextAmtCur = nextCur === "USD" ? nextUsd : (newMethod === "CASH" ? cashDue(inCur, nextCur) : inCur);
    const nextPayment = {
      ...prev,
      method: newMethod,
      amount: nextUsd,
      amountLocal: Math.round(nextUsd * cashRates.VES * 100) / 100,
      exchangeRate: cashRates.VES,
      currency: nextCur,
      amountCurrency: nextAmtCur,
      reference: newMethod === "CASH" || newMethod === "CREDIT" ? "" : (prev.reference || ""),
      ...(newMethod === "CREDIT" ? { promisedPaymentDate } : {}),
    };
    setPaymentsToProcess([nextPayment]);
    setPaymentConfirmationSummary(`${PAYMENT_METHOD_LABELS[newMethod] || newMethod} ($${nextUsd.toFixed(2)} USD)`);
    setTempPaymentMethod(newMethod);
    setTempCurrency(nextCur);
    setTempAmount(nextCur === "USD" ? nextUsd.toFixed(2) : String(nextAmtCur));
    setIsCustomTempAmount(false);
    setIsCustomTempCurrency(false);
    if (addedPayments.length === 1) setAddedPayments([nextPayment]);
  };

  const addPaymentBtnRef = useRef<HTMLButtonElement>(null);
  const finalizeSaleBtnRef = useRef<HTMLButtonElement>(null);
  const paymentModalContentRef = useRef<HTMLDivElement>(null);
  const paymentAmountInputRef = useRef<HTMLInputElement>(null);

  const acceptPayment = () => {
    if (!tempPaymentMethod) {
      toast.warning("Elige primero un método de pago a la izquierda");
      return;
    }
    if (tempPaymentMethod !== "CREDIT" && !tempCurrency) {
      toast.warning("Selecciona la moneda en que paga (clic o 1–4)");
      return;
    }
    const chosenCurrency: CashCurrency = tempCurrency ?? "USD";
    const amountNum = Number(tempAmount);
    if (isNaN(amountNum) || amountNum <= 0) {
      toast.error("Ingresa un monto válido mayor a 0");
      return;
    }
    if (!(cashRates[chosenCurrency] > 0)) {
      toast.error("Falta la tasa del peso colombiano: configúrala en el panel, botón COP");
      return;
    }
    const usdAmount = Math.round(toUsd(amountNum, chosenCurrency, cashRates) * 10000) / 10000;
    const basePayments = (addedPayments.length === 1 && addedRemainingToPay <= 0.001) ? [] : addedPayments;
    const nextAdded = [...basePayments, {
      method: tempPaymentMethod,
      amount: usdAmount,
      amountLocal: Math.round(usdAmount * cashRates.VES * 100) / 100,
      exchangeRate: cashRates.VES,
      reference: tempPaymentMethod === "CASH" || tempPaymentMethod === "CREDIT" ? "" : tempReference,
      currency: chosenCurrency,
      amountCurrency: amountNum,
    } as any];
    const { finalTotalWithIgtf: nextTarget } = computePaymentTotals(nextAdded);
    const nextPaid = roundCents(nextAdded.reduce((acc, p) => acc + p.amount, 0));
    const hasMoreToPay = roundCents(nextTarget - nextPaid) > 0.001;
    setAddedPayments(nextAdded);
    if (hasMoreToPay || nextAdded.length > 1) {
      // Split payment flow: reset picker so cashier enters the next payment method
      setTempPaymentMethod(null);
      setTempCurrency(null);
      setIsCustomTempAmount(false);
      setIsCustomTempCurrency(false);
      setTempReference("");
      setShowSplitPaymentForm(hasMoreToPay);
      if (!hasMoreToPay) setTempAmount("0");
    } else {
      // Single payment accepted cleanly: keep the selected method/currency/amount visible in place and show Pago completado below
      setShowSplitPaymentForm(false);
    }
    paymentModalContentRef.current?.focus();
  };

  const handlePaymentModalKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
    if (document.querySelector('[data-radix-popper-content-wrapper] [data-state=open], [role=listbox]')) return;
    const target = e.target as HTMLElement | null;

    if (/^[1-9]$/.test(e.key) && !target?.matches("input, textarea, select, [contenteditable=true]")) {
      const hasCompletedSingle = addedPayments.length === 1 && addedRemainingToPay <= 0.001;
      if (!tempPaymentMethod || hasCompletedSingle) {
        const picked = paymentMethodOptions.find((m) => m.hotkey === e.key);
        if (picked) {
          e.preventDefault();
          e.stopPropagation();
          selectPaymentMethod(picked.id);
        }
      } else if (tempPaymentMethod !== "CREDIT") {
        const idx = Number(e.key) - 1;
        const cur = orderedCurrencyList[idx];
        if (cur) {
          e.preventDefault();
          e.stopPropagation();
          selectPaymentCurrency(cur);
        }
      }
      return;
    }

    if (e.key !== "Enter") return;
    // Never let Enter trigger payment method or currency buttons; only click or number keys select them
    const onSelectionBtn = !!target?.closest("[data-payment-method-btn], [data-currency-btn]");
    if (!onSelectionBtn && target?.matches("button, a[href], [role=button], textarea, select")) return;
    e.preventDefault();
    e.stopPropagation();

    // Paso 4: once payment is accepted & complete, Enter finalizes the sale immediately
    if (addedPayments.length > 0 && addedRemainingToPay <= 0.001) {
      if (finalizeSaleBtnRef.current && !finalizeSaleBtnRef.current.disabled) {
        finalizeSaleBtnRef.current.click();
      }
      return;
    }

    // Paso 3: typing in amount/ref or having method + currency picked triggers Aceptar
    const inAmountOrRef = target === paymentAmountInputRef.current || !!target?.closest("[data-ref-boxes]");
    if (inAmountOrRef) {
      acceptPayment();
      return;
    }

    if (!tempPaymentMethod) {
      toast.warning("Selecciona un método de pago con clic o con su número (1–4)");
      return;
    }
    if (tempPaymentMethod === "CREDIT") {
      if (finalizeSaleBtnRef.current && !finalizeSaleBtnRef.current.disabled) {
        finalizeSaleBtnRef.current.click();
      }
      return;
    }
    if (!tempCurrency) {
      toast.warning("Selecciona la moneda en que paga con clic o con su número (1–4)");
      return;
    }
    if (Number(tempAmount) > 0) {
      acceptPayment();
      return;
    }
    if (finalizeSaleBtnRef.current && !finalizeSaleBtnRef.current.disabled) {
      finalizeSaleBtnRef.current.click();
    }
  };

  useEffect(() => {
    if (selectedClientId === "consumidor-final") {
      setSaveChangeToWallet(false);
    }
  }, [selectedClientId]);

  const openPaymentModal = (_method?: "CASH" | "CARD") => {
    if (clientMissingData) return toast.error("Completa los datos del cliente para procesar el pago");
    setAddedPayments([]); setChangeCurrency(null); // Start fresh with NO method and NO currency preselected
    setSaveChangeToWallet(false);
    setShowSplitPaymentForm(false);
    setTempPaymentMethod(null);
    setTempCurrency(null);
    setIsCustomTempAmount(false);
    setIsCustomTempCurrency(false);
    setTempReference("");
    setTempAmount(Math.max(0, roundCents(updatedTotal - walletDeduction)).toFixed(2));
    setIsPaymentModalOpen(true);
  };

  const handleSyncBcv = async () => {
    setSyncingBcv(true);
    try {
      const res = await fetch(`${API}/settings/sync-bcv`, {
        method: "POST",
        headers,
        body: JSON.stringify({ target: "pos" })
      });
      if (res.ok) {
        await refreshRates();
        toast.success(`Tasas BCV (punto de venta) actualizadas`);
      } else {
        toast.error("No se pudo sincronizar la tasa");
      }
    } catch {
      toast.error("Error de conexión");
    } finally {
      setSyncingBcv(false);
    }
  };

  const addPayment = () => {
    const amt = Number(tempAmount);
    if (amt <= 0) return toast.error("Monto inválido");

    setAddedPayments([...addedPayments, {
      method: tempPaymentMethod,
      amount: amt,
      amountLocal: amt * currentExchangeRate,
      exchangeRate: currentExchangeRate,
      reference: tempPaymentMethod !== "CASH" ? tempReference : ""
    }]);
    setTempAmount("0");
    setTempReference("");
  };

  const handleRegisterAbono = async () => {
    if (isSubmittingAbono) return;
    if (!abonoAmount || parseFloat(abonoAmount) <= 0) {
      toast.error("Monto inválido");
      return;
    }

    const amountVal = parseFloat(abonoAmount);
    const notesVal = abonoNotes || `Abono en ${abonoPaymentMethod}`;
    const registerAbonoOffline = async () => {
      await enqueueOfflineAction("GENERIC_REQUEST", {
        path: `/clients/${selectedClientId}/payment`,
        method: "POST",
        body: {
          amount: amountVal,
          notes: notesVal,
          method: abonoPaymentMethod || "CASH",
          branchId: localStorage.getItem("currentBranchId") || undefined,
        },
      });
      void refreshPendingCount();
      setClients(prev => prev.map(c => c.id === selectedClientId ? { ...c, currentDebt: Math.max(0, Number(c.currentDebt || 0) - amountVal) } : c));
      const existing = await db.clients.get(selectedClientId);
      if (existing) {
        await db.clients.update(selectedClientId, { currentDebt: Math.max(0, Number(existing.currentDebt || 0) - amountVal) });
      }
      setIsPaymentModalAbonoOpen(false);
      setAbonoNotes("");
      setAbonoAmount("");
      toast.success("Abono registrado en modo offline", {
        description: "Se sincronizará automáticamente al volver el internet.",
      });
    };

    setIsSubmittingAbono(true);
    try {
      if (!navigator.onLine) {
        await registerAbonoOffline();
        return;
      }
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/clients/${selectedClientId}/payment`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          amount: amountVal,
          notes: notesVal,
          method: abonoPaymentMethod || "CASH",
          branchId: localStorage.getItem("currentBranchId") || undefined,
        })
      });

      if (res.ok) {
        toast.success("Pago registrado y deuda actualizada");
        setIsPaymentModalAbonoOpen(false);
        setAbonoNotes("");
        setAbonoAmount("");

        const updatedRes = await fetch(`${API}/clients`, { headers: { Authorization: `Bearer ${token}` } });
        if (updatedRes.ok) {
          const data = await updatedRes.json();
          setClients(data);
          await db.clients.clear();
          await db.clients.bulkAdd(data.map((c: any) => ({ ...c, _id: c.id })));
        }
      } else {
        toast.error("Error al registrar pago");
      }
    } catch {
      await registerAbonoOffline();
    } finally {
      setIsSubmittingAbono(false);
    }
  };

  const cancelPinAuthorization = async (pin: string) => {
    try {
      const token = localStorage.getItem("token");
      await fetch(`${API}/sales/pending-credit/reject/${pin}`, {
        method: "POST",
        headers: { Authorization: `Bearer ${token}` }
      });
    } catch (err) {
      console.error("Error canceling pending purchase:", err);
    } finally {
      setIsPollingPin(false);
      setGeneratedPinCode(null);
      setShowPinAuthModal(false);
    }
  };

  const initiatePinAuthorization = async (overriddenPayments?: any[] | null) => {
    if (isGeneratingPin) return;
    if (cart.length === 0) return toast.error("El carrito está vacío");

    const currentBranchId = localStorage.getItem("currentBranchId");
    if (!currentBranchId) {
      return toast.error("Seleccione una sucursal primero");
    }

    const paymentsToEvaluate = overriddenPayments || addedPayments;
    const creditPayments = paymentsToEvaluate.filter((p: any) => p.method === 'CREDIT');
    const creditTotal = creditPayments.reduce((sum: number, p: any) => sum + p.amount, 0);

    if (creditTotal <= 0) {
      return toast.error("No hay ningún pago a crédito para autorizar");
    }

    setIsGeneratingPin(true);
    setShowPinAuthModal(true);
    setGeneratedPinCode(null);

    try {
      const saleData = {
        branchId: currentBranchId,
        promisedPaymentDate: promisedPaymentDate ? promisedPaymentDate.toISOString() : null,
        items: cart.map(item => {
          let itemTotal = item.product.price * item.quantity;
          let discountAmt = 0;
          let discountPct = 0;
          if (item.discount) {
            if (item.discount.type === 'pct') {
              discountPct = item.discount.value;
              discountAmt = itemTotal * (discountPct / 100);
            } else {
              discountAmt = item.discount.value;
            }
            itemTotal = Math.max(0, itemTotal - discountAmt);
          }
          return {
            variantId: (item as any).waitlistId ? null : item.product.variantId,
            waitlistId: (item as any).waitlistId || null,
            quantity: item.quantity,
            price: item.product.price,
            subtotal: itemTotal,
            discountAmt: discountAmt,
            discountPct: discountPct
          };
        }),
        discountAmt: globalDiscountAmt,
        discountPct: globalDiscount?.type === 'pct' ? globalDiscount.value : 0,
        payments: useWalletBalance && walletDeduction > 0
          ? [...paymentsToEvaluate, { method: "WALLET", amount: walletDeduction, amountLocal: 0, exchangeRate: 1 }]
          : paymentsToEvaluate,
        clientId: selectedClientId === "consumidor-final" ? null : selectedClientId,
        saveChangeToWallet: saveChangeToWallet ? changeDue : 0,
        ...(changeCurrency && { changeCurrency }),
      };

      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/sales/pending-credit`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${token}`
        },
        body: JSON.stringify({
          clientId: selectedClientId,
          amount: creditTotal,
          cartData: saleData
        })
      });

      if (res.ok) {
        const data = await res.json();
        setGeneratedPinCode(data.pinCode);
        setIsPollingPin(true);
      } else {
        const err = await res.json();
        toast.error(err.message || "Error al iniciar autorización");
        setShowPinAuthModal(false);
      }
    } catch (err) {
      toast.error("Error de conexión al iniciar autorización");
      setShowPinAuthModal(false);
    } finally {
      setIsGeneratingPin(false);
    }
  };

  // PIN polling logic
  useEffect(() => {
    if (!isPollingPin || !generatedPinCode) return;

    let active = true;
    const interval = setInterval(async () => {
      try {
        const token = localStorage.getItem("token");
        const res = await fetch(`${API}/sales/pending-credit/status/${generatedPinCode}`, {
          headers: { Authorization: `Bearer ${token}` }
        });
        if (res.ok && active) {
          const data = await res.json();
          if (data.status === 'APPROVED') {
            setIsPollingPin(false);
            setShowPinAuthModal(false);
            setGeneratedPinCode(null);
            clearInterval(interval);
            toast.success("Venta autorizada por el cliente con éxito");
            finishSale(buildReceipt(data.saleId || generatedPinCode || `PIN-${Date.now()}`, addedPayments));

            // Clean up cart and finalize POS side
            setCart([]);
            setAddedPayments([]); setChangeCurrency(null);
            setSaveChangeToWallet(false);
            setUseWalletBalance(false);
            setSelectedClientId("consumidor-final");
            setIsPaymentModalOpen(false);

            // Reload clients to update debt visually
            const clientsRes = await fetch(`${API}/clients`, { headers: { Authorization: `Bearer ${token}` } });
            if (clientsRes.ok) {
              const clientsData = await clientsRes.json();
              setClients(clientsData);
              await db.clients.clear();
              await db.clients.bulkAdd(clientsData.map((c: any) => ({ ...c, _id: c.id })));
            }

          } else if (data.status === 'REJECTED') {
            setIsPollingPin(false);
            setShowPinAuthModal(false);
            setGeneratedPinCode(null);
            clearInterval(interval);
            toast.error("La compra fue rechazada por el cliente.");
          }
        }
      } catch (err) {
        console.error("Error polling PIN status:", err);
      }
    }, 2000);

    return () => {
      active = false;
      clearInterval(interval);
    };
  }, [isPollingPin, generatedPinCode, printReceipt]);

  const invoiceDesign = useMemo(() => normalizeInvoiceDesign(settings?.invoiceDesign, settings ?? undefined), [settings]);
  const invoiceBusiness = useMemo(() => resolveInvoiceBusiness(settings, invoiceDesign, user?.companyName), [settings, invoiceDesign, user]);

  /** Snapshot of the sale for the ticket, taken before the cart is cleared. */
  const buildReceipt = (saleId: string, payments: any[], pending = false): ReceiptData => ({
    saleId,
    date: new Date(),
    businessName: settings?.businessName || user?.companyName || "SYNCRO POS",
    businessAddress: settings?.businessAddress || settings?.address || null,
    businessPhone: settings?.businessPhone || settings?.phone || null,
    businessRif: settings?.ruc || null,
    clientName: selectedClient?.name || "Consumidor final",
    clientDocument: selectedClient?.documentId || null,
    clientPhone: selectedClient?.phone || null,
    cashierName: user?.name || null,
    items: cart.map((item) => {
      const gross = item.product.price * item.quantity;
      const discount = !item.discount ? 0 : item.discount.type === "pct" ? gross * (item.discount.value / 100) : item.discount.value;
      return {
        name: item.product.name,
        code: item.product.barcode || item.product.sku || null,
        quantity: item.quantity,
        price: item.product.price,
        discount: roundCents(Math.min(gross, discount)),
        subtotal: Math.max(0, gross - discount),
      };
    }),
    subtotal: subtotal,
    discount: totalDiscountAmt,
    taxRate,
    tax: taxAmount,
    igtf: igtfAmount,
    total: finalTotalWithIgtf,
    exchangeRate: currentExchangeRate,
    payments: [
      ...payments.map((p: any) => ({ method: p.method, amount: p.amount, reference: p.reference, currency: p.currency ?? null, amountCurrency: p.amountCurrency ?? null })),
      ...(useWalletBalance && walletDeduction > 0 ? [{ method: "WALLET", amount: walletDeduction }] : []),
    ],
    change: saveChangeToWallet ? 0 : changeDue,
    ...(() => {
      // Same default as the server: the currency of the last cash payment
      const cur = (changeCurrency ?? ([...payments].reverse().find((p: any) => p.method === "CASH") as any)?.currency ?? "USD") as CashCurrency;
      return { changeCurrency: cur, changeAmount: cashChange(changeDue * cashRates[cur], cur) };
    })(),
    pending,
  });

  /** Closes every sale-related window so the next customer can be served right away. */
  const resetAfterSale = useCallback(() => {
    setReceipt(null);
    setIsSaleSuccessModalOpen(false);
    setIsPaymentModalOpen(false);
    setIsConfirmPaymentOpen(false);
    setShowPinAuthModal(false);
    setIsDiscountModalOpen(false);
    setIsNumpadOpen(false);
    setIsCalculatorOpen(false);
    setIsQuickClientOpen(false);
    setIsWeightModalOpen(false);
  }, []);

  /** After a sale: animated ticket if printing is on, otherwise the success message. */
  const finishSale = (snapshot: ReceiptData) => {
    setIsConfirmPaymentOpen(false);
    setIsPaymentModalOpen(false);
    if (printReceipt) setReceipt(snapshot);
    else setIsSaleSuccessModalOpen(true);
    // Only sales saved on the server have an id the WhatsApp record can point to
    const phone = snapshot.clientPhone?.trim();
    if (sendWhatsAppInvoice && phone && !snapshot.pending && UUID_RE.test(snapshot.saleId)) {
      deliverInvoiceWhatsApp(snapshot.saleId, phone, snapshot);
    }
  };

  /** Opens WhatsApp Web directly with the invoice text and PNG copied to clipboard. */
  const deliverInvoiceWhatsApp = async (saleId: string, phone: string, data: ReceiptData) => {
    const toastId = toast.loading(`Abriendo WhatsApp Web para ${data.clientName}…`);
    try {
      const result = await sendInvoiceWhatsApp(saleId, phone, data, invoiceDesign, invoiceBusiness);
      setSalesHistory((prev) => prev.map((s) => (s.id === saleId ? { ...s, ...result } : s)));
      const pasteShortcut = /Mac|iPhone|iPad/i.test(navigator.platform || navigator.userAgent) ? "Cmd+V" : "Ctrl+V";
      if (result.deliveryMode === "desktop-auto") {
        toast.success(`Factura cargada en WhatsApp para ${data.clientName}`, {
          id: toastId,
          description: "Foto pegada automáticamente en WhatsApp Web · pulsa Enter para enviarla.",
          duration: 7000,
        });
      } else if (result.deliveryMode === "desktop-paste" && result.needsAccessibility) {
        toast.warning(`Chat abierto con imagen en portapapeles (${pasteShortcut})`, {
          id: toastId,
          description: "Autoriza Accesibilidad una vez para que Syncro pegue la foto solo en WhatsApp Web.",
          action: {
            label: "Activar permiso",
            onClick: () => {
              void (window as any).electron?.requestAccessibility?.();
            },
          },
          duration: 12000,
        });
      } else if (result.clipboardCopied) {
        toast.success(`Chat abierto para ${data.clientName}`, {
          id: toastId,
          description: `Imagen copiada: pulsa ${pasteShortcut} en WhatsApp para adjuntar la foto y Enter.`,
          action: result.imageDataUrl
            ? {
                label: "Copiar imagen",
                onClick: async () => {
                  const ok = await copyImageDataUrlToBrowserClipboard(result.imageDataUrl!);
                  if (ok) toast.success(`Imagen copiada · pégala con ${pasteShortcut}`);
                },
              }
            : undefined,
          duration: 9000,
        });
      } else {
        toast.warning(`Chat abierto para ${data.clientName} (texto listo)`, {
          id: toastId,
          description: `El navegador bloqueó la copia automática de la imagen. Pulsa "Copiar imagen" y pégala con ${pasteShortcut}.`,
          action: result.imageDataUrl
            ? {
                label: "Copiar imagen",
                onClick: async () => {
                  const ok = await copyImageDataUrlToBrowserClipboard(result.imageDataUrl!);
                  if (ok) {
                    toast.success(`Imagen copiada · pégala con ${pasteShortcut} en WhatsApp`);
                  } else {
                    const a = document.createElement("a");
                    a.href = result.imageDataUrl!;
                    a.download = `comprobante-${saleId.slice(-6)}.png`;
                    a.click();
                    toast.info("Imagen descargada en tu equipo para adjuntarla");
                  }
                },
              }
            : undefined,
          duration: 12000,
        });
      }
    } catch (e) {
      setSalesHistory((prev) => prev.map((s) => (s.id === saleId ? { ...s, whatsappInvoiceStatus: "FAILED" } : s)));
      toast.error("No se pudo abrir WhatsApp", {
        id: toastId,
        description: (e as Error).message,
        action: { label: "Abrir WhatsApp", onClick: () => openInvoiceInWhatsApp(phone, data, invoiceDesign, invoiceBusiness) },
        duration: 10000,
      });
    }
  };

  /** From the history: rebuilds the invoice of a saved sale and sends it again. */
  const resendInvoiceWhatsApp = (sale: any) => {
    const phone = sale.client?.phone?.trim();
    if (!phone) return toast.error("Este cliente no tiene WhatsApp registrado");
    deliverInvoiceWhatsApp(sale.id, phone, saleToInvoiceData(sale, settings));
  };

  const processSale = async (overriddenPayments?: any[]) => {
    if (processing || isProcessingRef.current) return;
    if (cart.length === 0) return toast.error("El carrito está vacío");

    const paymentsToEvaluate = overriddenPayments || addedPayments;
    const totalPaidEval = paymentsToEvaluate.reduce((acc: number, p: any) => acc + p.amount, 0) + (useWalletBalance ? walletDeduction : 0);
    const remainingToPayEval = Math.max(0, finalTotalWithIgtf - totalPaidEval);

    if (remainingToPayEval > 0.01) return toast.error("Aún falta saldo por cubrir");

    isProcessingRef.current = true;
    setProcessing(true);

    try {
      const currentBranchId = localStorage.getItem("currentBranchId");
      if (!currentBranchId) {
        toast.error("Seleccione una sucursal primero");
        setProcessing(false);
        return;
      }

      const saleData = {
        branchId: currentBranchId,
        promisedPaymentDate: promisedPaymentDate ? promisedPaymentDate.toISOString() : null,
        items: cart.map(item => {
          let itemTotal = item.product.price * item.quantity;
          let discountAmt = 0;
          let discountPct = 0;
          if (item.discount) {
            if (item.discount.type === 'pct') {
              discountPct = item.discount.value;
              discountAmt = itemTotal * (discountPct / 100);
            } else {
              discountAmt = item.discount.value;
            }
            itemTotal = Math.max(0, itemTotal - discountAmt);
          }
          return {
            variantId: (item as any).waitlistId ? null : item.product.variantId,
            waitlistId: (item as any).waitlistId || null,
            quantity: item.quantity,
            price: item.product.price, // Ensure price is sent
            subtotal: itemTotal,
            discountAmt: discountAmt,
            discountPct: discountPct
          };
        }),
        discountAmt: globalDiscountAmt,
        discountPct: globalDiscount?.type === 'pct' ? globalDiscount.value : 0,
        payments: useWalletBalance && walletDeduction > 0
          ? [...paymentsToEvaluate, { method: "WALLET", amount: walletDeduction, amountLocal: 0, exchangeRate: 1 }]
          : paymentsToEvaluate,
        clientId: selectedClientId === "consumidor-final" ? null : selectedClientId,
        saveChangeToWallet: saveChangeToWallet ? changeDue : 0,
        ...(changeCurrency && { changeCurrency }),
      };

      // OFFLINE MODE: If offline, queue the sale + decrement local stock + record in local history
      if (!navigator.onLine) {
        const offlineId = `OFFLINE-${Date.now()}`;
        const soldSnapshot = [...cart];
        await db.pendingSales.add({
          data: saleData,
          status: "pending",
          createdAt: Date.now()
        });
        void refreshPendingCount();

        const stockChanges = soldSnapshot
          .filter((it) => Boolean(it.product.variantId))
          .map((it) => ({ variantId: it.product.variantId!, mode: "delta" as const, quantity: -it.quantity }));
        if (stockChanges.length > 0) {
          void applyLocalStockChanges(stockChanges);
          setProducts(prev => prev.map((p) => {
            let delta = 0;
            const nextVariants = (p.variants || []).map((v: any) => {
              const ch = stockChanges.filter((s) => s.variantId === v.id).reduce((acc, s) => acc + s.quantity, 0);
              if (!ch) return v;
              delta += ch;
              return { ...v, stock: Math.max(0, Number(v.stock || 0) + ch) };
            });
            if (!delta) return p;
            return { ...p, totalStock: Math.max(0, Number(p.totalStock || 0) + delta), variants: nextVariants };
          }));
        }

        const offlineSaleEntry = {
          id: offlineId,
          createdAt: new Date().toISOString(),
          client: selectedClient ? { name: selectedClient.name, documentId: selectedClient.documentId } : null,
          total: finalTotalWithIgtf,
          status: "PENDING_SYNC",
          payments: paymentsToEvaluate,
          items: soldSnapshot.map((it) => ({
            quantity: it.quantity,
            price: it.product.price,
            variant: { product: { name: it.product.name } },
          })),
        };
        setSalesHistory(prev => {
          const next = [offlineSaleEntry, ...prev];
          void saveLocalCache("pos-sales-history", next.slice(0, 80));
          return next;
        });

        playUiSound("slide-confirm");
        toast.success("Venta guardada localmente (pendiente de sincronizar)", {
          description: "La venta se subirá al sistema automáticamente cuando se recupere la conexión.",
          duration: 6000
        });

        finishSale(buildReceipt(offlineId, paymentsToEvaluate, true));
        setCart([]);
        setSelectedClientId("consumidor-final");
        setIsPaymentModalOpen(false);
        setProcessing(false);

        return;
      }

      // ONLINE MODE: Direct POST
      const res = await fetch(`${API}/sales`, {
        method: "POST", headers, body: JSON.stringify(saleData),
      });

      if (res.ok) {
        const createdSale = await res.json();
        playUiSound("slide-confirm");
        toast.success("Venta realizada con éxito");
        finishSale(buildReceipt(createdSale?.id || `VENTA-${Date.now()}`, paymentsToEvaluate));

        if (createdSale && createdSale.pwaCode) {
          setGeneratedPwaCode(createdSale.pwaCode);
          setPwaClientName(selectedClient ? selectedClient.name : "Cliente");
          setShowPwaCodeModal(true);
        }
        const soldCart = [...cart];
        const soldClientId = selectedClientId;
        const usedCreditOrWallet = Boolean(useWalletBalance || paymentsToEvaluate.some((p: any) => p.method === "CREDIT" || p.method === "WALLET"));

        setCart([]);
        setAddedPayments([]); setChangeCurrency(null);
        setSaveChangeToWallet(false);
        setUseWalletBalance(false);
        setSelectedClientId("consumidor-final");
        setPromisedPaymentDate(new Date());
        setIsPaymentModalOpen(false);

        // Update stock instantaneously in local React state + IndexedDB (zero network wait for slow connections)
        const soldQtyByVariant = new Map<string, number>();
        for (const item of soldCart) {
          if (item.product.variantId) {
            soldQtyByVariant.set(item.product.variantId, (soldQtyByVariant.get(item.product.variantId) || 0) + item.quantity);
          }
        }
        if (soldQtyByVariant.size > 0) {
          setProducts(prev => prev.map((p) => {
            let delta = 0;
            const nextVariants = (p.variants || []).map((v: any) => {
              const q = soldQtyByVariant.get(v.id);
              if (!q) return v;
              delta += q;
              return { ...v, stock: Math.max(0, Number(v.stock || 0) - q) };
            });
            if (!delta) return p;
            return { ...p, totalStock: Math.max(0, Number(p.totalStock || 0) - delta), variants: nextVariants };
          }));
        }

        // Only refresh remote shift totals / credit client when needed (throttle heavy full-catalog pulls)
        if (usedCreditOrWallet && soldClientId !== "consumidor-final") {
          void fetch(`${API}/clients/${soldClientId}`, { headers: { Authorization: `Bearer ${token}` } })
            .then((r) => (r.ok ? r.json() : null))
            .then((c) => {
              if (!c) return;
              setClients(prev => prev.map(cl => (cl.id === c.id ? { ...cl, ...c } : cl)));
              void db.clients.put({ ...c, _id: c.id }).catch(() => {});
            })
            .catch(() => {});
        }
        void checkShift();
      } else {
        const err = await res.json();
        toast.error(err.message || "Error al procesar la venta");
      }
    } catch (e) {
      // Catch network errors and queue locally
      console.error("Sale error, checking offline fallback", e);

      const currentBranchId = localStorage.getItem("currentBranchId");
      const saleData = {
        branchId: currentBranchId,
        items: cart.map(item => ({
          variantId: item.product.variantId || null,
          waitlistId: item.product.waitlistId || null,
          quantity: item.quantity
        })),
        payments: paymentsToEvaluate,
        clientId: selectedClientId === "consumidor-final" ? null : selectedClientId,
      };

      await db.pendingSales.add({
        data: saleData,
        status: "pending",
        createdAt: Date.now()
      });

      toast.warning("Error de red. Venta guardada localmente.", {
        description: "Se sincronizará al recuperar conexión."
      });
      finishSale(buildReceipt(`OFFLINE-${Date.now()}`, overriddenPayments || addedPayments, true));

      setCart([]);
      setSelectedClientId("consumidor-final");
      setIsPaymentModalOpen(false);
    } finally {
      isProcessingRef.current = false;
      setProcessing(false);
    }
  };

  const handleCreateClient = async () => {
    if (!newClientDocValid || !newClient.documentId.trim()) {
      return toast.error("Ingresa una cédula o RIF válido (ej. V-12345678)");
    }
    if (newClient.phone.trim() && !newClientPhoneValid) {
      return toast.error("Ingresa un número de WhatsApp válido");
    }

    const doc = newClient.documentId.trim();
    const clientName = newClient.name.trim() || "Cliente";
    const clientPhone = newClient.phone.trim() || null;
    const clientPayload = {
      name: clientName,
      documentId: doc,
      phone: clientPhone ?? "",
    };

    const createOffline = async () => {
      const tempId = `offline-client-${Date.now()}`;
      const localClient = {
        id: tempId,
        name: clientName,
        documentId: doc,
        phone: clientPhone,
        email: null,
        walletBalance: 0,
        creditLimit: 0,
        currentDebt: 0,
        hasAccount: false,
        isSuspended: false,
      };
      await db.clients.put(localClient);
      await enqueueOfflineAction("CREATE_CLIENT", clientPayload, tempId);
      void refreshPendingCount();
      setClients(prev => [...prev, localClient as any]);
      setSelectedClientId(tempId);
      setIsQuickClientOpen(false);
      setNewClient({ name: "", documentId: "", phone: "" });
      setNewClientDocValid(true);
      setNewClientPhoneValid(true);
      setClientDocSearch("");
      toast.success(`Cliente "${doc}" guardado offline`, {
        description: "Se sincronizará automáticamente al volver el internet.",
      });
    };

    setSavingClient(true);
    try {
      if (!navigator.onLine) {
        await createOffline();
        return;
      }
      const res = await fetch(`${API}/clients`, {
        method: "POST",
        headers,
        body: JSON.stringify(clientPayload),
      });
      if (res.ok) {
        const created = await res.json();
        toast.success(`Cliente registrado: ${created.name}${created.documentId ? ` (${created.documentId})` : ""}`);
        setClients(prev => [...prev, created]);
        void db.clients.put({ ...created, _id: created.id }).catch(() => {});
        setSelectedClientId(created.id || created._id);
        setIsQuickClientOpen(false);
        setNewClient({ name: "", documentId: "", phone: "" });
        setNewClientDocValid(true);
        setNewClientPhoneValid(true);
        setClientDocSearch("");
      } else {
        const err = await res.json();
        toast.error(err.message || "Error al registrar cliente");
      }
    } catch {
      await createOffline();
    } finally {
      setSavingClient(false);
    }
  };

  const submitClientDocSearch = async () => {
    const query = clientDocSearch.trim();
    if (!query || searchingClient) return;
    setSearchingClient(true);

    const searchLocal = () => {
      const cleanQ = query.toLowerCase().replace(/[^a-z0-9]/g, "");
      const localMatch = clients.find((c) => {
        const doc = (c.documentId || "").toLowerCase().replace(/[^a-z0-9]/g, "");
        return doc && (doc === cleanQ || doc.endsWith(cleanQ) || c.name.toLowerCase().includes(query.toLowerCase()));
      });
      if (localMatch) {
        setSelectedClientId(localMatch.id);
        toast.success(`Cliente encontrado: ${localMatch.name}`);
        setClientDocSearch("");
        return true;
      }
      toast.warning("Cliente no encontrado en memoria local. Confirma el registro rápido.");
      const mDoc = /^([VEJCGP])[-\s]?(\d{6,9})$/i.exec(query);
      const normalizedDoc = /^\d{6,9}$/.test(query)
        ? `V-${query}`
        : mDoc
          ? `${mDoc[1].toUpperCase()}-${mDoc[2]}`
          : query;
      setNewClient({ name: "", documentId: normalizedDoc, phone: "" });
      setNewClientDocValid(/^([VE]-\d{6,9}|[JCGP]-\d{8,9})$/i.test(normalizedDoc));
      setNewClientPhoneValid(true);
      setIsQuickClientOpen(true);
      return false;
    };

    if (!navigator.onLine) {
      searchLocal();
      setSearchingClient(false);
      return;
    }

    try {
      const res = await fetch(`${API}/clients/search?q=${encodeURIComponent(query)}`, { headers });
      const results = await res.json();
      if (results && results.length > 0) {
        const found = results[0];
        setSelectedClientId(found.id);
        // Ensure client is in local list
        setClients(prev => prev.find(c => c.id === found.id) ? prev : [...prev, found]);
        toast.success(`Cliente encontrado: ${found.name}`);
        setClientDocSearch("");
      } else {
        toast.warning("Cliente no encontrado. Puedes registrarlo solo con la cédula.");
        const mDoc = /^([VEJCGP])[-\s]?(\d{6,9})$/i.exec(query);
        const normalizedDoc = /^\d{6,9}$/.test(query)
          ? `V-${query}`
          : mDoc
            ? `${mDoc[1].toUpperCase()}-${mDoc[2]}`
            : query;
        setNewClient({ name: "", documentId: normalizedDoc, phone: "" });
        setNewClientDocValid(/^([VE]-\d{6,9}|[JCGP]-\d{8,9})$/i.test(normalizedDoc));
        setNewClientPhoneValid(true);
        setIsQuickClientOpen(true);
      }
    } catch {
      searchLocal();
    } finally {
      setSearchingClient(false);
    }
  };

  const handleClientDocSearch = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key !== "Enter") return;
    e.preventDefault();
    if (!clientDocSearch.trim()) {
      if (cart.length > 0 && !processing) {
        openPaymentModal("CASH");
      }
      return;
    }
    void submitClientDocSearch();
  };

  const clearSelectedClient = () => {
    setSelectedClientId("consumidor-final");
    setClientDocSearch("");
  };

  const openReturnModal = async (sale: any) => {
    const hasPrefill = Array.isArray(sale?.items) && sale.items.length > 0;
    setReturnReason("");
    if (hasPrefill) {
      const initialQtys: Record<string, number> = {};
      sale.items.forEach((item: any) => {
        if (item.variantId) initialQtys[item.variantId] = 0;
      });
      setSelectedSaleForReturn(sale);
      setReturnQuantities(initialQtys);
      setFetchingSaleDetails(false);
    } else {
      setSelectedSaleForReturn(null);
      setReturnQuantities({});
      setFetchingSaleDetails(true);
    }
    setIsReturnModalOpen(true);

    try {
      const res = await fetch(`${API}/sales/${sale.id}`, { headers });
      if (res.ok) {
        const fullSale = await res.json();
        setSelectedSaleForReturn(fullSale);

        // Initialize return quantities to 0
        const initialQtys: Record<string, number> = {};
        fullSale.items.forEach((item: any) => {
          if (item.variantId) initialQtys[item.variantId] = 0;
        });
        setReturnQuantities(initialQtys);
      } else if (!hasPrefill) {
        toast.error("Error al obtener detalles de la venta");
        setIsReturnModalOpen(false);
      }
    } catch (error) {
      console.error("Error fetching sale details:", error);
      if (!hasPrefill) {
        toast.error("Error de conexión");
        setIsReturnModalOpen(false);
      }
    } finally {
      setFetchingSaleDetails(false);
    }
  };

  const handleReturnSubmit = async () => {
    if (!selectedSaleForReturn) return;

    const itemsToReturn = Object.entries(returnQuantities)
      .filter(([_, qty]) => qty > 0)
      .map(([variantId, quantity]) => ({ variantId, quantity }));

    if (itemsToReturn.length === 0) {
      return toast.error("Debe seleccionar al menos un artículo para devolver");
    }

    const processReturnOffline = async () => {
      if (String(selectedSaleForReturn.id).startsWith("OFFLINE-")) {
        toast.info("Esta venta aún está pendiente de sincronizar; espera a que suba para devolverla.");
        return;
      }
      await enqueueOfflineAction("GENERIC_REQUEST", {
        path: `/sales/${selectedSaleForReturn.id}/return`,
        method: "POST",
        body: { items: itemsToReturn, reason: returnReason },
      });
      await applyLocalStockChanges(
        itemsToReturn.map((it) => ({ variantId: it.variantId, mode: "delta" as const, quantity: it.quantity })),
      );
      setProducts(prev => prev.map((p) => {
        let delta = 0;
        const nextVars = (p.variants || []).map((v: any) => {
          const ret = itemsToReturn.find((it) => it.variantId === v.id);
          if (!ret) return v;
          delta += ret.quantity;
          return { ...v, stock: Number(v.stock || 0) + ret.quantity };
        });
        return delta ? { ...p, totalStock: Number(p.totalStock || 0) + delta, variants: nextVars } : p;
      }));
      void refreshPendingCount();
      setIsReturnModalOpen(false);
      toast.success("Devolución guardada offline · stock reintegrado");
    };

    setProcessingReturn(true);
    try {
      if (!navigator.onLine) {
        await processReturnOffline();
        return;
      }
      const res = await fetch(`${API}/sales/${selectedSaleForReturn.id}/return`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          items: itemsToReturn,
          reason: returnReason
        })
      });

      if (res.ok) {
        toast.success("Devolución procesada correctamente");
        setIsReturnModalOpen(false);
        // Refresh history
        const hRes = await fetch(`${API}/sales`, { headers });
        const hData = await hRes.json();
        if (Array.isArray(hData)) {
          setSalesHistory(hData);
          void saveLocalCache("pos-sales-history", hData.slice(0, 80));
        }
      } else {
        const err = await res.json();
        toast.error(err.message || "Error al procesar la devolución");
      }
    } catch {
      await processReturnOffline();
    } finally {
      setProcessingReturn(false);
    }
  };

  const handleCancelSale = async () => {
    if (!saleToCancel || cancellingSale) return;
    const reason = cancelReason.trim() || "Anulada desde Historial POS";
    if (String(saleToCancel.id).startsWith("OFFLINE-")) {
      toast.info("Esta venta aún no se ha sincronizado; espera a que suba para anularla.");
      return;
    }

    const markCancelledOffline = async () => {
      await enqueueOfflineAction("GENERIC_REQUEST", {
        path: `/sales/${saleToCancel.id}/cancel`,
        method: "POST",
        body: { reason, ...(cancelPin.trim() ? { supervisorPin: cancelPin.trim() } : {}) },
      });
      const stockRestore = (saleToCancel.items || [])
        .filter((it: any) => Boolean(it.variantId))
        .map((it: any) => ({ variantId: it.variantId as string, mode: "delta" as const, quantity: Number(it.quantity || 0) }));
      if (stockRestore.length > 0) {
        await applyLocalStockChanges(stockRestore);
      }
      setSalesHistory((prev) => {
        const next = prev.map((s) => (s.id === saleToCancel.id ? { ...s, status: "CANCELLED" } : s));
        void saveLocalCache("pos-sales-history", next.slice(0, 80));
        return next;
      });
      void refreshPendingCount();
      setSaleToCancel(null);
      setCancelReason("");
      setCancelPin("");
      toast.success("Anulación guardada offline · se sincronizará al volver el internet");
    };

    setCancellingSale(true);
    try {
      if (!navigator.onLine) {
        await markCancelledOffline();
        return;
      }
      const res = await fetch(`${API}/sales/${saleToCancel.id}/cancel`, {
        method: "POST",
        headers,
        body: JSON.stringify({
          reason,
          ...(cancelPin.trim() ? { supervisorPin: cancelPin.trim() } : {}),
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast.error(data.message || "No se pudo anular la venta");
        return;
      }
      toast.success("Venta anulada: stock, tesorería y saldo revertidos");
      setSaleToCancel(null);
      setCancelReason("");
      setCancelPin("");
      setSalesHistory((prev) => {
        const next = prev.map((s) => (s.id === saleToCancel.id ? { ...s, status: "CANCELLED" } : s));
        void saveLocalCache("pos-sales-history", next.slice(0, 80));
        return next;
      });
      const pRes = await fetch(`${API}/products?branchId=${localStorage.getItem("currentBranchId") || ""}`, { headers });
      if (pRes.ok) {
        const pData = await pRes.json();
        if (Array.isArray(pData)) setProducts(pData);
      }
    } catch {
      await markCancelledOffline();
    } finally {
      setCancellingSale(false);
    }
  };

  const fetchWaitlist = async () => {
    const cached = await readLocalCache<ProductWaitlist[]>("pos-waitlist");
    if (Array.isArray(cached) && cached.length > 0) setWaitlist(cached);
    if (!navigator.onLine) {
      setLoadingWaitlist(false);
      return;
    }
    setLoadingWaitlist(true);
    try {
      const res = await fetch(`${API}/products/waitlist/all`, { headers });
      if (res.ok) {
        const data = await res.json();
        setWaitlist(data);
        void saveLocalCache("pos-waitlist", data);
      } else if (!cached) {
        toast.error("Error al obtener lista de espera");
      }
    } catch (error) {
      if (!cached) toast.error("Error de conexión");
    } finally {
      setLoadingWaitlist(false);
    }
  };

  const rejectWaitlistItem = async (item: ProductWaitlist, e: React.MouseEvent) => {
    e.stopPropagation();
    const removeOffline = async () => {
      if (!String(item.id).startsWith("offline-waitlist-")) {
        await enqueueOfflineAction("GENERIC_REQUEST", { path: `/products/waitlist/${item.id}`, method: "DELETE" });
        void refreshPendingCount();
      }
      setWaitlist(prev => {
        const next = prev.filter(w => w.id !== item.id);
        void saveLocalCache("pos-waitlist", next);
        return next;
      });
      toast.success(`"${item.name}" eliminado de lista de espera (offline)`);
    };

    if (!navigator.onLine || String(item.id).startsWith("offline-waitlist-")) {
      await removeOffline();
      return;
    }
    try {
      const res = await fetch(`${API}/products/waitlist/${item.id}`, {
        method: "DELETE",
        headers,
      });
      if (!res.ok) {
        const err = await res.json().catch(() => ({}));
        toast.error(err?.message || "No se pudo eliminar de la lista de espera");
        return;
      }
      setWaitlist(prev => {
        const next = prev.filter(w => w.id !== item.id);
        void saveLocalCache("pos-waitlist", next);
        return next;
      });
      toast.success(`"${item.name}" rechazado y eliminado`);
    } catch {
      await removeOffline();
    }
  };

  const addWaitlistItemToCart = (item: ProductWaitlist) => {
    setCart(prev => {
      const existing = prev.find(ci => ci.product.waitlistId === item.id);
      if (existing) {
        return prev.map(ci =>
          ci.product.waitlistId === item.id ? { ...ci, quantity: ci.quantity + 1 } : ci
        );
      }
      const uiProduct: CartProduct = {
        id: `waitlist-${item.id}`,
        waitlistId: item.id,
        name: item.name + " (En Espera)",
        price: item.price,
        stock: 999, // Infinite virtual stock
        barcode: item.barcode,
      };
      return [...prev, { product: uiProduct, quantity: 1 }];
    });
    toast.success(`${item.name} añadido al carrito`);
  };

  const parkTicket = () => {
    if (cart.length === 0) return toast.error("El carrito está vacío");
    const newTicket = {
      id: Math.random().toString(36).substr(2, 9).toUpperCase(),
      cart: [...cart],
      selectedClientId,
      clientDocSearch,
      parkedAt: new Date().toISOString(),
    };
    setParkedTickets(prev => [newTicket, ...prev]);
    setCart([]);
    setSelectedClientId("consumidor-final");
    setClientDocSearch("");
    toast.success("Ticket puesto en espera", {
      description: `ID: ${newTicket.id}`
    });
  };

  const resumeTicket = (ticket: any) => {
    if (cart.length > 0) {
      return toast.error("Vacíe o pause el ticket actual antes de recuperar uno en espera.");
    }
    setCart(ticket.cart);
    setSelectedClientId(ticket.selectedClientId);
    setClientDocSearch(ticket.clientDocSearch || "");
    setParkedTickets(prev => prev.filter(t => t.id !== ticket.id));
    setIsParkedModalOpen(false);
    toast.success("Ticket recuperado");
  };

  useEffect(() => {
    setProductLimit(POS_PRODUCT_PAGE_SIZE);
  }, [deferredSearchTerm, showOnlyInStock]);

  // Precomputed lowercase search index so filtering thousands of products stays instant on low-end CPUs
  const productSearchIndex = useMemo(() => {
    return products.map((p) => {
      const nameLower = (p.name || "").toLowerCase();
      const variantTokens: string[] = [];
      for (const v of p.variants ?? []) {
        if (v.sku) variantTokens.push(v.sku.toLowerCase());
        if (v.barcode) variantTokens.push(v.barcode.toLowerCase());
        if (Array.isArray(v.secondaryBarcodes)) {
          for (const sb of v.secondaryBarcodes) {
            if (sb) variantTokens.push(sb.toLowerCase());
          }
        }
      }
      return { product: p, nameLower, variantTokens };
    });
  }, [products]);

  const filteredProducts = useMemo(() => {
    const q = deferredSearchTerm.trim().toLowerCase();
    const numericBarcodeFallback = q.length >= 3 && /^\d+$/.test(q);
    const matches: Product[] = [];
    for (const entry of productSearchIndex) {
      if (showOnlyInStock && entry.product.totalStock <= 0) continue;
      if (!q) {
        matches.push(entry.product);
        continue;
      }
      if (entry.nameLower.includes(q) || entry.variantTokens.some((tok) => tok.includes(q))) {
        matches.push(entry.product);
        continue;
      }
      if (numericBarcodeFallback && entry.product.variants?.some((v) => variantMatchesQuery(v, q))) {
        matches.push(entry.product);
      }
    }
    return matches;
  }, [productSearchIndex, deferredSearchTerm, showOnlyInStock]);

  const visibleProducts = useMemo(
    () => filteredProducts.slice(0, productLimit),
    [filteredProducts, productLimit],
  );

  const visibleSalesHistory = useMemo(
    () => filteredSalesHistory.slice(0, historyLimit),
    [filteredSalesHistory, historyLimit],
  );

  const addToCartRef = useRef<(p: any) => void>(() => {});
  addToCartRef.current = (p: any) => addToCart(p);
  const handleSelectProductCard = useCallback((p: any) => {
    playUiSound("tap-soft");
    addToCartRef.current(p);
  }, []);
  const handleHoverProductCard = useCallback(() => {
    setGridIndex((prev) => (prev >= 0 ? -1 : prev));
  }, []);
  const handleContextEditProduct = useCallback((p: QuickEditProduct, x: number, y: number) => {
    playUiSound("tick");
    setQuickEditTarget({ product: p, anchor: { x, y } });
  }, []);
  const handleQuickEditSaved = useCallback((updated: QuickEditProduct) => {
    setProducts((prev) => prev.map((p) => (p.id === updated.id ? { ...p, ...updated } : p)));
    setCart((prev) =>
      prev.map((item) => {
        if (item.product.id !== updated.id) return item;
        const matchedVar =
          updated.variants?.find((v) => v.id === item.product.variantId) || updated.variants?.[0];
        if (!matchedVar) return item;
        const nextPrice = Number(matchedVar.price ?? item.product.price);
        return {
          ...item,
          product: {
            ...item.product,
            name: updated.name,
            price: nextPrice,
            sku: matchedVar.sku,
            barcode: matchedVar.barcode,
          },
          subtotal: roundCents(nextPrice * item.quantity),
        };
      }),
    );
  }, []);

  // Keyboard: arrows move through the product grid, Enter adds the selected one to the cart.
  // From the search box, arrow down enters the grid.
  const [gridIndex, setGridIndex] = useState(-1);
  const gridRef = useRef<HTMLDivElement>(null);
  const gridState = useRef({
    products: visibleProducts,
    index: gridIndex,
    add: (_p: any) => {},
    checkout: (() => false) as () => boolean,
  });
  gridState.current = {
    products: visibleProducts,
    index: gridIndex,
    add: (p: any) => addToCart(p),
    checkout: () => {
      if (cart.length > 0 && !processing && !isPaymentModalOpen && !isConfirmPaymentOpen && !scannerOpen && !isReceiveModalOpen) {
        openPaymentModal("CASH");
        return true;
      }
      return false;
    },
  };
  useEffect(() => { setGridIndex(-1); }, [searchTerm]);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey) return;
      if (document.querySelector('[role=dialog][data-state=open], [role=alertdialog][data-state=open], [role=menu][data-state=open], [data-quick-edit-open="true"]')) return;
      const { products: list, index, add, checkout } = gridState.current;
      const el = document.activeElement as HTMLElement | null;
      const inSearch = !!el?.matches('input[placeholder^="Buscar producto"]');
      if (el && !inSearch && el.matches("input, textarea, select, [contenteditable=true]")) return;
      if (e.key === "Enter" && !inSearch && index < 0) {
        if (el?.matches("button, a[href], [role=button]")) return;
        if (checkout()) e.preventDefault();
        return;
      }
      const grid = gridRef.current;
      if (!grid || !list.length) return;
      const cols = Math.max(1, getComputedStyle(grid).gridTemplateColumns.split(" ").filter(Boolean).length);
      const move = (to: number) => {
        e.preventDefault();
        const next = Math.max(0, Math.min(list.length - 1, to));
        setGridIndex(next);
        grid.children[next]?.scrollIntoView({ block: "nearest" });
      };
      if (inSearch) {
        if (e.key === "ArrowDown") { el!.blur(); move(index < 0 ? 0 : index); }
        return;
      }
      if (e.key === "ArrowRight") move(index + 1);
      else if (e.key === "ArrowLeft") move(index < 0 ? 0 : index - 1);
      else if (e.key === "ArrowDown") move(index < 0 ? 0 : index + cols);
      else if (e.key === "ArrowUp") {
        // From the first row, back to the search box
        if (index >= 0 && index < cols) { e.preventDefault(); setGridIndex(-1); document.querySelector<HTMLInputElement>('input[placeholder^="Buscar producto"]')?.focus(); }
        else move(index < 0 ? 0 : index - cols);
      } else if (e.key === "Enter" && index >= 0 && list[index]) { e.preventDefault(); add(list[index]); }
      else if (e.key === "Escape" && index >= 0) setGridIndex(-1);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  if (!mounted || initialLoading) {
    return (
      <div className="h-screen w-full flex flex-col bg-background">
        <header className="h-14 border-b px-6 flex items-center justify-between shrink-0">
          <Skeleton className="h-8 w-32" />
          <div className="flex gap-4">
            <Skeleton className="h-8 w-24" />
            <Skeleton className="h-8 w-24" />
          </div>
        </header>
        <div className="flex-1 flex flex-col lg:flex-row h-full">
          {/* Main Area Skeleton */}
          <div className="flex-1 flex flex-col h-full border-r">
            <div className="p-6 border-b flex gap-4">
              <Skeleton className="h-10 flex-1" />
              <Skeleton className="h-10 w-24" />
            </div>
            <div className="p-6 grid grid-cols-2 md:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {[...Array(10)].map((_, i) => (
                <div key={i} className="border rounded-lg p-3 space-y-3">
                  <Skeleton className="h-32 w-full rounded-md" />
                  <Skeleton className="h-4 w-3/4" />
                  <Skeleton className="h-4 w-1/2" />
                </div>
              ))}
            </div>
          </div>
          {/* Sidebar Skeleton */}
          <div className="w-[380px] p-6 space-y-6">
            <Skeleton className="h-10 w-full" />
            <div className="space-y-4">
              {[...Array(3)].map((_, i) => (
                <div key={i} className="flex gap-4">
                  <Skeleton className="h-12 w-12 rounded-md" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-full" />
                    <Skeleton className="h-4 w-1/2" />
                  </div>
                </div>
              ))}
            </div>
            <div className="pt-6 border-t space-y-4">
              <div className="flex justify-between">
                <Skeleton className="h-4 w-20" />
                <Skeleton className="h-8 w-32" />
              </div>
              <Skeleton className="h-12 w-full" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  // SCREEN: Opening Cash Register
  if (!activeShift) {
    return (
      <div className="h-screen w-full flex flex-col bg-[#E9E6E0]">
        {/* Header for opening screen */}
        <header className="min-h-14 h-auto bg-[#E9E6E0] border-b border-[#DAD5CC] px-3 sm:px-6 py-2 flex flex-wrap items-center justify-between gap-2 shrink-0">
          <div className="flex items-center min-w-0">
            {canAccessDashboard && (
              <Button data-kbd-ignore variant="ghost" size="icon" onClick={() => router.push("/dashboard")} className="h-8 w-8 mr-2 sm:mr-4 text-[#16140F] shrink-0">
                <IconArrowLeft className="size-4" />
              </Button>
            )}
            <h1 className="font-bold text-sm sm:text-lg tracking-tight text-[#16140F] whitespace-nowrap">Syncro CRM</h1>
          </div>
          
          <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-3 ml-auto">
            {/* FECHA VALOR STACKED */}
            <div className="hidden sm:flex flex-col items-end mr-1">
              <p className="text-[10px] text-[#6B665B] font-bold tracking-tight leading-none opacity-60">Fecha valor</p>
              <p className="text-[12px] font-bold text-[#16140F] leading-none mt-1 capitalize">
                {bcvDate && bcvDate !== "No disponible"
                  ? bcvDate
                  : format(new Date(), "EEEE, d MMMM yyyy", { locale: es })}
              </p>
            </div>

            {/* BASE CURRENCY DROPDOWN PILL: [ USD ⌄ ] */}
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="outline" className="h-8 sm:h-9 px-2 sm:px-3 gap-1 sm:gap-1.5 font-bold text-[11px] sm:text-xs bg-[#FAF7F2] border-[#DAD5CC] text-[#16140F] hover:bg-[#F5F1E8] rounded-lg transition-all shadow-xs">
                  {currency} <IconChevronDown size={14} className="text-[#6B665B]" />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-24 border-none shadow-2xl rounded-xl p-1 bg-white">
                {(["USD", "VES", "EUR"] as const).map((c) => (
                  <DropdownMenuItem 
                    key={c} 
                    onClick={() => setCurrency(c)}
                    className="text-[11px] font-bold py-2 rounded-lg cursor-pointer hover:bg-[#FAF7F2]"
                  >
                    {c}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuContent>
            </DropdownMenu>

            {/* REFRESH BCV BUTTON PILL: [ 🔄 BCV: 853.50 ] */}
            <Button 
              variant="outline" 
              disabled={syncingBcv}
              onClick={async () => {
                setSyncingBcv(true);
                try {
                  const token = localStorage.getItem("token");
                  const res = await fetch(`${API_URL}/settings/sync-bcv`, {
                    method: "POST",
                    headers: {
                      "Content-Type": "application/json",
                      ...(token ? { Authorization: `Bearer ${token}` } : {}),
                    },
                    body: JSON.stringify({ target: "pos" }),
                  });
                  await refreshRates();
                  if (res.ok) {
                    toast.success("Tasa BCV sincronizada correctamente");
                  } else {
                    toast.success("Tasa BCV actualizada");
                  }
                } catch {
                  await refreshRates();
                  toast.error("Error al sincronizar la tasa BCV");
                } finally {
                  setSyncingBcv(false);
                }
              }}
              className="h-8 sm:h-9 px-2 sm:px-3.5 gap-1.5 sm:gap-2 font-bold text-[11px] sm:text-xs bg-[#FAF7F2] border-[#DAD5CC] text-[#16140F] hover:bg-[#F5F1E8] rounded-lg transition-all shadow-xs disabled:opacity-50"
            >
              <IconRefresh size={14} className={cn("text-primary", syncingBcv && "animate-spin")} />
              <span>BCV: {(currency === 'EUR' ? bcvEurRate : currentExchangeRate)?.toFixed(2)}</span>
            </Button>

            <BranchSwitcher disabled={!!activeShift} />
          </div>
        </header>

        <div className="flex-1 flex items-center justify-center p-4">
          <div className="w-full max-w-md space-y-6 bg-[#FAF7F2] border border-[#E8E4DC] p-8 rounded-2xl shadow-xs">
            <div className="space-y-2 text-center">
              <div className="size-12 bg-primary/10 rounded-full flex items-center justify-center mx-auto mb-3">
                <IconCalculator className="size-6 text-primary" />
              </div>
              <h1 className="text-2xl font-bold tracking-tight leading-none text-[#16140F]">Terminal de venta</h1>
              <p className="text-sm text-[#6B665B] mt-1.5">
                Inicie su turno de trabajo estableciendo el fondo de caja inicial.
              </p>
            </div>

            <div className="space-y-5">
              <div className="flex items-center gap-3 p-3 border border-[#E5E1D9] rounded-xl bg-[#F7F5F0]">
                <IconUser className="size-5 text-[#6B665B]" />
                <div className="flex flex-col">
                  <span className="text-[10px] font-bold text-[#6B665B]">Cajero</span>
                  <span className="text-sm font-semibold leading-none text-[#16140F]">{user?.name || "Administrador"}</span>
                </div>
              </div>

              {/* Dynamic Currency Breakdown Section */}
              <div className="space-y-3">
                <div className="flex items-center justify-between">
                  <Label className="text-xs font-semibold text-[#16140F]">Efectivo inicial en caja</Label>
                </div>

                <div className="space-y-2.5">
                  {initialCashRows.map((row) => (
                    <div key={row.id} className="flex items-center gap-2">
                      {/* Unified Input + Currency Selector Box */}
                      <div className="relative flex-1 flex items-center border border-[#E5E1D9] rounded-xl bg-white overflow-hidden focus-within:ring-2 focus-within:ring-primary/30 shadow-xs">
                        <Input
                          type="number"
                          step="any"
                          min="0"
                          placeholder="0.00"
                          value={row.amount}
                          onChange={(e) => handleCashRowChange(row.id, "amount", e.target.value)}
                          className="h-10 text-sm font-semibold bg-transparent dark:bg-transparent focus-visible:bg-transparent border-none focus-visible:ring-0 pl-3 pr-2 shadow-none flex-1"
                        />
                        <div className="relative flex items-center h-10 border-l border-[#E5E1D9] bg-[#FAF7F2] hover:bg-[#F5F1E8] transition-colors group">
                          <select
                            value={row.currency}
                            onChange={(e) => handleCashRowChange(row.id, "currency", e.target.value as CashCurrency)}
                            className="h-full pl-3 pr-7 bg-transparent text-xs font-bold text-[#16140F] focus:outline-none cursor-pointer appearance-none z-10"
                            style={{ WebkitAppearance: 'none', MozAppearance: 'none' }}
                          >
                            {getAvailableCurrenciesForRow(row.id).map((c) => (
                              <option key={c.code} value={c.code} className="bg-white text-[#16140F] font-semibold py-1">
                                {c.label}
                              </option>
                            ))}
                          </select>
                          <IconChevronDown size={13} strokeWidth={2.5} className="absolute right-2.5 top-1/2 -translate-y-1/2 pointer-events-none text-[#6B665B] group-hover:text-[#16140F] transition-colors" />
                        </div>
                      </div>
                      {initialCashRows.length > 1 && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon"
                          onClick={() => handleRemoveCashRow(row.id)}
                          className="h-10 w-10 text-destructive hover:bg-destructive/10 rounded-xl shrink-0"
                          title="Eliminar esta moneda"
                        >
                          <IconTrash className="size-4" />
                        </Button>
                      )}
                    </div>
                  ))}
                </div>

                {initialCashRows.length < allCurrencies().length && (
                  <button
                    type="button"
                    onClick={handleAddCashRow}
                    className="text-xs font-semibold text-primary hover:underline flex items-center gap-1 mt-1 transition-all"
                  >
                    ＋ Agregar otra moneda
                  </button>
                )}
              </div>

              {/* Calculated Total Box */}
              <div className="p-3.5 border border-[#E5E1D9] rounded-xl bg-[#F7F5F0] flex items-center justify-between">
                <span className="text-xs font-bold text-[#6B665B]">Total monto inicial:</span>
                <div className="text-right space-y-0.5">
                  <span className="text-lg font-extrabold text-[#16140F] tabular-nums block">
                    $ {Number(openingBalance || 0).toLocaleString("en-US", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                  </span>
                  <div className="text-[11px] text-[#6B665B] font-medium flex items-center justify-end gap-1.5 flex-wrap">
                    {currentExchangeRate && currentExchangeRate > 0 && (
                      <span>~ Bs. {(Number(openingBalance || 0) * currentExchangeRate).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    )}
                    <span className="text-[#A8A299]">·</span>
                    <span>
                      ~ € {(
                        (Number(openingBalance || 0) * (currentExchangeRate || 1)) /
                        (bcvEurRate && bcvEurRate > 0 ? bcvEurRate : ((currentExchangeRate || 1) * 1.08))
                      ).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-3 pt-1">
                <Button
                  onClick={handleOpenShift}
                  className="w-full h-11 text-sm font-semibold rounded-xl bg-primary text-white hover:bg-primary/90 shadow-xs"
                >
                  Abrir caja registradora
                </Button>

                <div className="flex flex-col gap-1">
                  {canAccessDashboard ? (
                    <Button
                      data-kbd-ignore
                      variant="ghost"
                      size="sm"
                      className="w-full h-9 text-[#6B665B] hover:text-[#16140F] gap-2 rounded-xl"
                      onClick={() => router.push("/dashboard")}
                    >
                      <IconArrowLeft className="size-3.5" /> Regresar al dashboard
                    </Button>
                  ) : (
                    <Button
                      variant="ghost"
                      size="sm"
                      className="w-full h-9 text-destructive hover:bg-destructive/5 rounded-xl"
                      onClick={() => {
                        toast.info("Sesión cerrada");
                        // Keeps this computer's saved profiles and theme (only the account's data goes)
                        void signOutAndReload("/login");
                      }}
                    >
                      <IconLogout className="size-4 mr-2" /> Cerrar sesión
                    </Button>
                  )}
                </div>
              </div>
            </div>

            <div className="pt-4 border-t border-[#E5E1D9] text-center">
              <p className="text-[10px] font-medium text-[#6B665B] leading-none">
                Syncro CRM • {new Date().toLocaleDateString()}
              </p>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // MAIN POS INTERFACE
  return (
    <div data-pos-root="true" className="ui-glass-canvas flex flex-col h-screen print:bg-white p-0">

      {/* Animated ticket after the sale */}
      <ReceiptPrinter receipt={receipt} design={invoiceDesign} business={invoiceBusiness} onDone={resetAfterSale} />

      <header className="min-h-13 h-auto ui-glass-bar border-b px-2.5 sm:px-4 py-1.5 flex flex-wrap items-center justify-between gap-1.5 sticky top-0 z-10 shrink-0 print:hidden text-xs">
        <div className="flex items-center gap-2 sm:gap-3 min-w-0">
          {canAccessDashboard && (
            <Button data-kbd-ignore variant="ghost" size="icon" onClick={() => router.push("/dashboard")} className="h-8 w-8 rounded-lg hover:bg-muted shrink-0">
              <IconArrowLeft className="size-4 text-foreground" />
            </Button>
          )}
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="font-bold text-sm tracking-tight whitespace-nowrap text-foreground">
              Syncro<span className="hidden sm:inline"> CRM</span>
            </h1>
            <Badge variant={isOnline ? "success" : "destructive"} className="hidden sm:inline-flex">
              {isOnline ? 'Online' : 'Offline'}
            </Badge>
            {pendingCount > 0 && (
              <Badge
                variant="outline"
                onClick={() => isOnline && void syncPendingSales()}
                title={isOnline ? "Sincronizando cambios pendientes" : "Se sincronizará automáticamente al volver el internet"}
                className="hidden sm:inline-flex cursor-pointer text-xs py-0.5 px-2 font-semibold rounded-md bg-amber-500/10 text-amber-700 dark:text-amber-400 border-amber-500/30"
              >
                {pendingCount} pendiente{pendingCount === 1 ? "" : "s"}
              </Badge>
            )}
          </div>

          <Separator orientation="vertical" className="hidden sm:block h-5 mx-1" />

          {/* Cajero & Date Info moved to the left */}
          <div className="hidden md:flex items-center gap-3">
            <div className="flex flex-col justify-center">
              <span className="text-xs text-muted-foreground font-semibold leading-none">Cajero</span>
              <span className="text-xs font-bold text-foreground leading-none mt-0.5">{user?.name || "Administrador"}</span>
            </div>
            {(bcvDate && bcvDate !== "No disponible" ? bcvDate : settings?.bcvUpdateDate) && (
              <div className="flex flex-col justify-center border-l border-border/60 pl-3">
                <span className="text-xs text-muted-foreground font-semibold leading-none">Fecha</span>
                <span className="text-xs font-semibold text-muted-foreground leading-none mt-0.5">
                  {bcvDate && bcvDate !== "No disponible" ? bcvDate : settings.bcvUpdateDate}
                </span>
              </div>
            )}
          </div>
        </div>

        {/* Santa theme: baubles in the free space of the bar, away from products and ticket */}
        {santaTheme && <XmasGarland className="mx-4 hidden flex-1 self-stretch md:block" />}

        <div className="flex flex-wrap items-center justify-end gap-1.5 sm:gap-2 ml-auto">
          {/* Base Currency Select Dropdown */}
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <Button variant="outline" className="h-8 px-2 sm:px-2.5 gap-1 font-bold text-xs rounded-lg transition-all">
                {baseCurrency} <IconChevronDown size={13} strokeWidth={2.5} className="text-muted-foreground" />
              </Button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-24 p-1">
              {(["USD", "EUR"] as const).map((c) => (
                <DropdownMenuItem
                  key={c}
                  onClick={() => setBaseCurrency(c)}
                  className="text-xs font-bold py-1.5 rounded-lg cursor-pointer"
                >
                  {c}
                </DropdownMenuItem>
              ))}
            </DropdownMenuContent>
          </DropdownMenu>

          {/* BCV Sync Button */}
          <Button variant="outline" size="sm" className="h-8 border-[#DAD5CC] bg-[#FAF7F2] hover:bg-[#F5F1E8] text-[#16140F] gap-1 px-2 sm:px-2.5 rounded-lg font-bold text-[11px] sm:text-xs shadow-xs" onClick={handleSyncBcv} disabled={syncingBcv}>
            <IconRefresh size={13} className={cn("text-primary", syncingBcv && "animate-spin")} />
            <span>BCV: {currentExchangeRate.toFixed(2)}</span>
          </Button>

          <BranchSwitcher disabled={!!activeShift} />

          {/* Cash loans (module "loans"): hand the cash over with the client's PIN */}
          <LoanDisburseButton shiftOpen={!!activeShift} />

          {/* One "Turno" menu + POS-only theme selector for all users */}
          <PosAccountMenu
            showTheme
            shiftOpen={!!activeShift}
            onCloseShift={() => {
              checkShift();
              setIsClosingShift(true);
            }}
          />
        </div>
      </header>

      <div className="flex-1 flex flex-col lg:flex-row overflow-hidden gap-4 p-2 sm:p-4 pb-2 min-h-0">

        {/* MOBILE VIEW SWITCHER (<lg) */}
        <div className="flex lg:hidden items-center gap-1.5 p-1 bg-[#EAE5DC]/70 border border-[#DAD5CC] rounded-xl shrink-0">
          <button
            type="button"
            onClick={() => setMobilePosTab("catalog")}
            className={cn(
              "flex-1 h-9 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5",
              mobilePosTab === "catalog"
                ? "bg-[#FAF7F2] text-[#16140F] shadow-xs"
                : "text-[#6B665B]"
            )}
          >
            <IconBox size={15} /> Catálogo
          </button>
          <button
            type="button"
            onClick={() => setMobilePosTab("cart")}
            className={cn(
              "flex-1 h-9 rounded-lg text-xs font-bold transition-all flex items-center justify-center gap-1.5",
              mobilePosTab === "cart"
                ? "bg-[#FAF7F2] text-primary shadow-xs"
                : "text-[#6B665B]"
            )}
          >
            <IconShoppingCart size={15} /> Carrito ({cart.reduce((acc, item) => acc + item.quantity, 0)}) · ${updatedTotal.toFixed(2)}
          </button>
        </div>

        {/* SECCIÓN IZQUIERDA: CONTENIDO PRINCIPAL (PRODUCTOS O HISTORIAL) */}
        <div className={cn(
          "flex-1 min-h-0 flex-col gap-4 overflow-hidden",
          mobilePosTab === "catalog" ? "flex" : "hidden lg:flex"
        )}>

          {/* BARRA DE CONTROLES SUPERIOR */}
          <div className="flex items-center justify-between gap-2 shrink-0 flex-wrap 2xl:flex-nowrap">
            {/* Buscador (Solo en vista POS) */}
            <div className={cn(
              "flex items-center gap-1.5 bg-[#FAF7F2] border border-[#E8E4DC] rounded-xl px-2.5 h-11 flex-1 min-w-[220px] lg:min-w-[300px] 2xl:min-w-[220px] overflow-hidden shadow-xs transition-all focus-within:border-primary/50 focus-within:ring-2 focus-within:ring-primary/20",
              view === 'history' && "opacity-50 pointer-events-none grayscale"
            )}>
              <IconSearch className="text-[#6B665B] size-4 shrink-0" />
              <Input
                placeholder="Buscar producto o SKU..."
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                className="border-0 bg-transparent dark:bg-transparent focus-visible:bg-transparent shadow-none focus-visible:ring-0 h-full min-w-0 flex-1 p-0 text-sm font-semibold placeholder:text-[#9E988D] text-[#16140F]"
                disabled={view === 'history'}
              />
              {searchTerm && (
                <Button variant="ghost" size="icon" className="h-6 w-6 shrink-0 rounded-md hover:bg-[#E8E4DC]" onClick={() => setSearchTerm("")}>
                  <IconX size={14} className="text-[#6B665B]" />
                </Button>
              )}
              <div className="flex items-center gap-1.5 shrink-0 mr-0.5 ml-0.5">
                <Switch
                  id="stock-filter"
                  checked={showOnlyInStock}
                  onCheckedChange={setShowOnlyInStock}
                  className="scale-90 data-[state=checked]:bg-primary"
                />
                <Label htmlFor="stock-filter" className="text-xs font-bold text-[#6B665B] whitespace-nowrap cursor-pointer select-none">
                  Stock
                </Label>
              </div>
              <Separator orientation="vertical" className="h-5 mx-0.5 shrink-0 bg-[#DAD5CC]" />
              <Button
                variant="ghost"
                size="icon"
                className="h-7 w-7 shrink-0 rounded-lg text-primary hover:bg-primary/10 transition-colors"
                onClick={() => {
                  setNumpadInitialValue("");
                  setIsNumpadOpen(true);
                }}
                title="Teclado numérico"
              >
                <IconKeyboard size={17} />
              </Button>
              <Button
                variant="ghost"
                size="icon"
                className={cn("relative h-7 w-7 shrink-0 rounded-lg text-primary hover:bg-primary/10 transition-colors", scannerAlwaysOn && "bg-emerald-500/10 text-emerald-700 hover:bg-emerald-500/15")}
                onClick={() => setScannerOpen(true)}
                title={scannerAlwaysOn ? "Escáner siempre activo (abrir para usar la cámara)" : "Escanear producto"}
              >
                <IconScan size={17} />
                {scannerAlwaysOn && (
                  <span className="absolute -top-0.5 -right-0.5 size-2.5 rounded-full border-2 border-background bg-emerald-500" />
                )}
              </Button>
            </div>

            {/* Toggle Historial */}
            <Button
              variant={view === "history" ? "secondary" : "outline"}
              className="h-11 px-2.5 gap-1.5 rounded-xl border-[#DAD5CC] bg-[#FAF7F2] hover:bg-[#F5F1E8] text-[#16140F] shadow-xs shrink-0 font-bold text-xs"
              onClick={async () => {
                if (view === 'pos') {
                  setView('history');
                  const cached = await readLocalCache<any[]>("pos-sales-history");
                  if (Array.isArray(cached) && cached.length > 0) {
                    setSalesHistory(cached);
                    setHistoryLoading(false);
                  } else {
                    setHistoryLoading(true);
                  }
                  if (!navigator.onLine) {
                    setHistoryLoading(false);
                    return;
                  }
                  const controller = new AbortController();
                  const timer = window.setTimeout(() => controller.abort(), 6000);
                  try {
                    const res = await fetch(`${API}/sales`, {
                      headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
                      signal: controller.signal,
                    });
                    const data = await res.json();
                    if (Array.isArray(data)) {
                      setSalesHistory(data);
                      void saveLocalCache("pos-sales-history", data.slice(0, 80));
                    }
                  } catch (e) {
                    console.error("Error fetching sales history", e);
                  } finally {
                    window.clearTimeout(timer);
                    setHistoryLoading(false);
                  }
                } else {
                  setView('pos');
                }
              }}
            >
              <IconHistory size={17} className={view === "history" ? "text-primary" : "text-[#6B665B]"} />
              <span>Historial</span>
            </Button>

            <Button
              variant="outline"
              className="h-11 px-2.5 gap-1.5 rounded-xl border-blue-500/30 bg-blue-50/50 hover:bg-blue-100/50 text-blue-700 shadow-xs shrink-0 font-bold text-xs"
              onClick={() => setIsCalculatorOpen(true)}
            >
              <IconCalculator size={17} />
              <span className="hidden md:inline">Calculadora</span>
            </Button>

            <Button
              variant="outline"
              className="h-11 px-2.5 gap-1.5 rounded-xl border-amber-500/30 bg-amber-50/50 hover:bg-amber-100/50 text-amber-700 shadow-xs shrink-0 font-bold text-xs"
              onClick={() => {
                fetchWaitlist();
                setIsWaitlistOpen(true);
              }}
            >
              <IconAlertCircle size={17} />
              <span className="hidden md:inline">Lista de espera</span>
              {waitlist.length > 0 && (
                <Badge className="ml-0.5 px-1.5 h-4 min-w-4 bg-amber-500 text-[9px] text-white flex items-center justify-center font-bold rounded-full">{waitlist.length}</Badge>
              )}
            </Button>

            <Button
              variant="outline"
              className="h-11 px-2.5 gap-1.5 rounded-xl border-[#DAD5CC] bg-[#FAF7F2] hover:bg-[#F5F1E8] text-[#16140F] shadow-xs shrink-0 font-bold text-xs"
              onClick={() => setIsParkedModalOpen(true)}
            >
              <div className="size-5 rounded-full bg-primary/10 flex items-center justify-center text-primary transition-colors">
                <IconPlayerPause size={12} />
              </div>
              <span className="hidden md:inline">Tickets en pausa</span>
              {parkedTickets.length > 0 && (
                <span className="flex h-4.5 min-w-4.5 items-center justify-center rounded-full bg-primary px-1 text-[9px] font-bold text-primary-foreground">
                  {parkedTickets.length}
                </span>
              )}
            </Button>

            <Button
              variant="outline"
              className="h-11 px-2.5 gap-1.5 rounded-xl border-emerald-500/30 bg-emerald-50/50 hover:bg-emerald-100/50 text-emerald-700 shadow-xs shrink-0 font-bold text-xs"
              onClick={() => setIsReceiveModalOpen(true)}
              title="Ingresar mercancía, conteo físico de inventario o vincular códigos nuevos con pistola"
            >
              <IconPackageImport size={17} />
              <span className="hidden lg:inline">Mercancía · Conteo</span>
            </Button>
          </div>

          {view === "pos" ? (
            <div
              className="flex-1 overflow-y-auto px-1 pt-1 pb-2"
              onScroll={(e) => {
                if (productLimit >= filteredProducts.length) return;
                const el = e.currentTarget;
                if (el.scrollHeight - el.scrollTop - el.clientHeight < 280) {
                  setProductLimit((prev) => prev + POS_PRODUCT_PAGE_SIZE);
                }
              }}
            >
              {loading ? (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                  {[...Array(12)].map((_, i) => (
                    <div key={i} className="animate-pulse border rounded-md overflow-hidden bg-muted/20 aspect-[3/4]">
                      <div className="h-32 bg-muted/40" />
                      <div className="p-4 space-y-2">
                        <div className="h-4 bg-muted/40 w-3/4 rounded" />
                        <div className="h-4 bg-muted/40 w-1/4 rounded" />
                      </div>
                    </div>
                  ))}
                </div>
              ) : filteredProducts.length === 0 ? (
                <div className="h-full flex flex-col items-center justify-center text-muted-foreground opacity-50 pt-20">
                  <IconBox size={60} stroke={1} className="mb-4" />
                  <p className="text-xl font-black text-center">Sin resultados</p>
                </div>
              ) : (
                <>
                  <div ref={gridRef} data-kbd-grid-active={gridIndex >= 0 ? "true" : undefined} className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3 pb-4">
                    {visibleProducts.map((p, i) => (
                      <PosProductCard
                        key={p.id}
                        product={p}
                        isSelected={i === gridIndex}
                        isEditing={quickEditTarget?.product.id === p.id}
                        onSelect={handleSelectProductCard}
                        onHover={handleHoverProductCard}
                        onContextEdit={handleContextEditProduct}
                      />
                    ))}
                  </div>
                  {visibleProducts.length < filteredProducts.length && (
                    <div className="flex justify-center pb-8">
                      <Button
                        type="button"
                        variant="outline"
                        size="sm"
                        className="rounded-full text-xs font-semibold"
                        onClick={() => setProductLimit((prev) => prev + POS_PRODUCT_PAGE_SIZE)}
                      >
                        Mostrar más productos ({filteredProducts.length - visibleProducts.length} restantes)
                      </Button>
                    </div>
                  )}
                </>
              )}
            </div>
          ) : (
            <div className="flex-1 bg-background border rounded-lg overflow-hidden flex flex-col shadow-sm">
              <div className="p-4 border-b bg-muted/10 flex justify-between items-center">
                <div>
                  <h2 className="text-sm font-bold flex items-center gap-2">
                    <IconReceipt size={16} className="text-primary" /> Historial de ventas
                  </h2>
                  <p className="text-[10px] text-muted-foreground font-medium mt-0.5">Control de actividad de facturación</p>
                </div>
                <div className="flex items-center gap-4">
                  <div className="relative w-60">
                    <IconSearch className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground" size={13} />
                    <Input
                      placeholder="Buscar por cliente o cédula..."
                      className="pl-7 h-7 text-[11px] w-full bg-background/50 border-muted-foreground/25 focus-visible:ring-emerald-500/50"
                      value={historySearchTerm}
                      onChange={(e) => setHistorySearchTerm(e.target.value)}
                    />
                  </div>
                  <Button variant="outline" size="sm" className="h-8 text-[10px] font-bold gap-2" onClick={() => setView('pos')}>
                    Volver al POS
                  </Button>
                </div>
              </div>

              <div className="flex-1 overflow-auto bg-muted/5">
                {historyLoading ? (
                  <div className="p-6 space-y-4">
                    {[...Array(5)].map((_, i) => <Skeleton key={i} className="h-14 w-full rounded-md" />)}
                  </div>
                ) : filteredSalesHistory.length === 0 ? (
                  <div className="h-full flex flex-col items-center justify-center text-muted-foreground opacity-40 py-20">
                    <IconHistory size={48} stroke={1} className="mb-2" />
                    <p className="text-xs font-bold">Sin ventas registradas</p>
                  </div>
                ) : (
                  <div className="min-w-full inline-block align-middle">
                    <table className="w-full text-sm">
                      <thead className="bg-background sticky top-0 border-b z-10">
                        <tr>
                          <th className="p-4 text-left font-bold text-[10px] text-muted-foreground">ID venta</th>
                          <th className="p-4 text-left font-bold text-[10px] text-muted-foreground">Fecha / hora</th>
                          <th className="p-4 text-left font-bold text-[10px] text-muted-foreground">Cliente</th>
                          <th className="p-4 text-left font-bold text-[10px] text-muted-foreground">Cajero</th>
                          <th className="p-4 text-right font-bold text-[10px] text-muted-foreground">Artículos</th>
                          <th className="p-4 text-right font-bold text-[10px] text-muted-foreground">Total USD</th>
                          <th className="p-4 text-center font-bold text-[10px] text-muted-foreground">Estado</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y bg-background/50">
                        {visibleSalesHistory.map((sale) => (
                          <tr
                            key={sale.id}
                            className="hover:bg-muted/10 transition-colors group cursor-pointer"
                            onClick={() => {
                              setSelectedSale(formatSaleObject(sale));
                              setIsDetailModalOpen(true);
                            }}
                          >
                            <td className="p-4">
                              <code className="text-[10px] font-bold text-primary bg-primary/10 px-2 py-1 rounded">
                                #{sale.id.slice(-6)}
                              </code>
                            </td>
                            <td className="p-4">
                              <div className="flex flex-col">
                                <span className="font-bold text-[11px]">{new Date(sale.createdAt).toLocaleDateString()}</span>
                                <span className="text-[10px] text-muted-foreground font-medium">{new Date(sale.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                              </div>
                            </td>
                            <td className="p-4">
                              <div className="flex items-center gap-2">
                                <div className="size-7 rounded-full bg-muted flex items-center justify-center border">
                                  <IconUser size={12} className="text-muted-foreground opacity-70" />
                                </div>
                                <div className="flex flex-col">
                                  <span className="text-[11px] font-bold group-hover:text-primary transition-colors">{sale.client?.name || "Consumidor final"}</span>
                                  <span className="text-[9px] text-muted-foreground">{sale.client?.documentId || "No identificado"}</span>
                                </div>
                              </div>
                            </td>
                            <td className="p-4 text-xs font-semibold text-foreground/85">
                              {sale.user?.name || "Desconocido"}
                            </td>
                            <td className="p-4 text-right">
                              <div className="inline-flex flex-col items-end">
                                <span className="font-bold text-[10px] px-1.5 py-0.5 rounded-full bg-muted/50 border text-muted-foreground">
                                  {sale.items?.length || 0} items
                                </span>
                              </div>
                            </td>
                            <td className="p-4 text-right font-black text-xs tabular-nums text-foreground/90">
                              ${sale.total?.toFixed(2)}
                            </td>
                            <td className="p-4 text-center">
                              <div className="flex items-center justify-center gap-3">
                                {sale.status === "CANCELLED" ? (
                                  <Badge className="text-[9px] font-black px-1.5 h-6 bg-rose-500/10 text-rose-600 border-none shadow-none">Anulada</Badge>
                                ) : sale.status === "PENDING_SYNC" ? (
                                  <Badge className="text-[9px] font-black px-1.5 h-6 bg-amber-500/10 text-amber-600 border-none shadow-none">Pendiente</Badge>
                                ) : (
                                  <Badge className="text-[9px] font-black px-1.5 h-6 bg-emerald-500/10 text-emerald-600 border-none shadow-none">Completa</Badge>
                                )}
                                {sale.client?.phone && (
                                  <Button
                                    variant="ghost"
                                    size="icon"
                                    className={cn(
                                      "h-8 w-8 transition-colors",
                                      sale.whatsappInvoiceStatus === "SENT" ? "text-emerald-600 hover:bg-emerald-500/10" : sale.whatsappInvoiceStatus === "FAILED" ? "text-rose-500 hover:bg-rose-500/10" : "text-muted-foreground hover:bg-muted",
                                    )}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      resendInvoiceWhatsApp(sale);
                                    }}
                                    title={
                                      sale.whatsappInvoiceStatus === "SENT"
                                        ? `Factura enviada a ${sale.whatsappInvoiceTo || sale.client.phone}. Toca para reenviarla`
                                        : sale.whatsappInvoiceStatus === "FAILED"
                                          ? `No se pudo enviar${sale.whatsappInvoiceError ? `: ${sale.whatsappInvoiceError}` : ""}. Toca para reintentar`
                                          : "Enviar factura por WhatsApp"
                                    }
                                  >
                                    <IconBrandWhatsapp size={18} />
                                  </Button>
                                )}
                                {sale.status !== "CANCELLED" && (
                                  <>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-amber-500 hover:bg-amber-500/10 hover:text-amber-600 transition-colors"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        openReturnModal(sale);
                                      }}
                                      title="Procesar devolución parcial"
                                    >
                                      <IconArrowBackUp size={18} />
                                    </Button>
                                    <Button
                                      variant="ghost"
                                      size="icon"
                                      className="h-8 w-8 text-rose-500 hover:bg-rose-500/10 hover:text-rose-600 transition-colors"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        setSaleToCancel(sale);
                                        setCancelReason("");
                                        setCancelPin("");
                                      }}
                                      title="Anular venta completa"
                                    >
                                      <IconBan size={18} />
                                    </Button>
                                  </>
                                )}
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                    {visibleSalesHistory.length < filteredSalesHistory.length && (
                      <div className="flex justify-center py-4">
                        <Button
                          type="button"
                          variant="outline"
                          size="sm"
                          className="rounded-full text-xs font-semibold"
                          onClick={() => setHistoryLimit((prev) => prev + POS_HISTORY_PAGE_SIZE)}
                        >
                          Cargar más ventas ({filteredSalesHistory.length - visibleSalesHistory.length} restantes)
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </div>
            </div>
          )}
        </div>

        {/* SECCIÓN DERECHA: CARRITO Y PAGO */}
        <div className={cn(
          "w-full lg:w-[390px] xl:w-[410px] min-h-0 flex-1 lg:flex-none flex-col lg:h-full bg-[var(--glass-card)] border border-[var(--glass-border)] rounded-2xl overflow-hidden shadow-[var(--glass-shadow-card)] shrink-0",
          mobilePosTab === "cart" ? "flex" : "hidden lg:flex"
        )}>
          <div className="p-4 border-b border-border bg-card/60 shrink-0">
            <div className="flex justify-between items-start">
              <div>
                <h2 className="text-sm font-bold text-foreground flex items-center gap-2 tracking-[-0.01em]">
                  <IconShoppingCart className="text-primary size-4" /> Ticket actual
                </h2>
                <p className="text-xs text-muted-foreground mt-0.5 font-medium">
                  {cart.length} productos • {new Date().toLocaleDateString()}
                </p>
              </div>
              <div className="flex items-center gap-1.5">
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-blue-600 hover:bg-blue-500/10 rounded-lg transition-colors"
                  onClick={parkTicket}
                  title="Poner ticket en espera"
                >
                  <IconPlayerPause size={16} />
                </Button>
                <Button
                  variant="ghost"
                  size="icon"
                  className="h-8 w-8 text-destructive hover:bg-destructive/10 rounded-lg transition-colors"
                  onClick={() => setCart([])}
                  title="Vaciar carrito"
                >
                  <IconTrash size={16} />
                </Button>
              </div>
            </div>

            <Separator className="mt-3 mb-3 bg-border" />

            <div className="space-y-2">
              <div className="flex justify-between items-center px-0.5">
                <Label className="text-xs font-semibold text-muted-foreground">Identificación cliente</Label>
                <button className="text-primary text-xs font-semibold hover:underline" onClick={() => setIsQuickClientOpen(true)}>
                  + Nuevo
                </button>
              </div>
              <div className="relative flex items-center">
                <Input
                  placeholder="Buscar cédula / RIF..."
                  value={clientDocSearch}
                  onChange={e => setClientDocSearch(e.target.value)}
                  onKeyDown={handleClientDocSearch}
                  className="h-9 text-xs font-semibold pr-[72px] bg-card border-border rounded-xl focus:border-primary focus:ring-2 focus:ring-primary/20"
                  disabled={searchingClient}
                />
                <button
                  type="button"
                  onClick={() => void submitClientDocSearch()}
                  disabled={searchingClient || !clientDocSearch.trim()}
                  title="Buscar o añadir cliente (Enter)"
                  className="absolute right-1 top-1/2 -translate-y-1/2 inline-flex h-7 items-center justify-center gap-1 rounded-lg bg-primary px-2.5 text-xs font-semibold text-primary-foreground shadow-xs transition-all hover:bg-primary/90 active:scale-[0.97] disabled:pointer-events-none disabled:bg-muted disabled:text-muted-foreground"
                >
                  {searchingClient ? (
                    <IconRefresh size={12} className="animate-spin" />
                  ) : (
                    <span>Añadir</span>
                  )}
                </button>
              </div>
              <div className="flex h-9.5 w-full items-center gap-1.5 rounded-xl border border-border bg-card pl-3 pr-2 text-xs font-semibold text-foreground transition-colors hover:border-primary/40">
                <button
                  type="button"
                  onClick={() => setClientPickerOpen(true)}
                  className="flex h-full min-w-0 flex-1 items-center justify-between gap-2 text-left"
                >
                  <span className="flex min-w-0 items-center gap-2">
                    <IconUser size={14} className="shrink-0 text-muted-foreground" />
                    <span className="truncate">
                      {selectedClientId === "consumidor-final" ? "Consumidor final" : selectedClient?.name ?? "Cliente seleccionado"}
                    </span>
                    {selectedClientId !== "consumidor-final" && selectedClient?.documentId && (
                      <span className="shrink-0 font-mono text-[11px] font-normal text-muted-foreground">{selectedClient.documentId}</span>
                    )}
                  </span>
                  <span className="shrink-0 text-[11px] font-semibold text-primary">
                    {selectedClientId === "consumidor-final" ? "Buscar" : "Cambiar"}
                  </span>
                </button>
                {selectedClientId !== "consumidor-final" && (
                  <button
                    type="button"
                    onClick={clearSelectedClient}
                    title="Quitar cliente y volver a Consumidor final"
                    aria-label="Quitar cliente y volver a Consumidor final"
                    className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-lg text-muted-foreground transition-colors hover:bg-rose-500/10 hover:text-rose-600 active:scale-95"
                  >
                    <IconX size={13} />
                  </button>
                )}
              </div>
              <ClientPicker
                open={clientPickerOpen}
                onOpenChange={setClientPickerOpen}
                selectedClientId={selectedClientId}
                offlineClients={clients as DirectoryClient[]}
                onCreateNew={() => setIsQuickClientOpen(true)}
                onSelect={(client) => {
                  if (!client) return setSelectedClientId("consumidor-final");
                  // Keep it in the local list: wallet, debt and credit read from there
                  // Keep the freshest data (phone, cédula) from the directory over the local copy
                  setClients((prev) =>
                    prev.some((c) => (c.id || (c as any)._id) === client.id)
                      ? prev.map((c) => ((c.id || (c as any)._id) === client.id ? { ...c, ...(client as Client) } : c))
                      : [...prev, client as Client],
                  );
                  setSelectedClientId(client.id);
                }}
              />
              {clientMissingData && selectedClient && (
                <ClientDataPrompt client={selectedClient} knownClients={clients} onSaved={handleClientDataSaved} country={settings?.country || user?.country} className="mt-2" />
              )}
              {selectedClientId !== "consumidor-final" && (() => {
                const c = clients.find(cl => (cl.id || (cl as any)._id) === selectedClientId) as any;
                if (c) {
                  return (
                    <div className="space-y-2 mt-2">
                      {/* Wallet Balance */}
                      {(c.walletBalance || 0) > 0 && (
                        <div className="flex items-center justify-between px-3 py-2 rounded-md bg-emerald-500/10 border border-emerald-500/20">
                          <span className="text-[10px] font-bold text-emerald-600 flex items-center gap-1.5">
                            <IconWallet size={14} /> Saldo a favor
                          </span>
                          <span className="text-sm font-black text-emerald-600 tabular-nums">
                            ${(c.walletBalance || 0).toFixed(2)}
                          </span>
                        </div>
                      )}

                      {/* Current Debt & Abono */}
                      {(c.currentDebt || 0) > 0 && (() => {
                        const available = (c.creditLimit || 0) - (c.currentDebt || 0);
                        const isBlocked = c.hasAccount && (available <= 0.01);
                        return (
                          <div className={cn(
                            "flex flex-col gap-2 p-3 rounded-xl border",
                            isBlocked
                              ? "bg-rose-500/10 border-rose-500/20 text-rose-600 animate-in shake duration-300"
                              : "bg-amber-500/10 border-amber-500/20 text-amber-600"
                          )}>
                            <div className="flex items-center justify-between">
                              <span className={cn(
                                "text-[10px] font-bold flex items-center gap-1.5",
                                isBlocked ? "text-rose-600 animate-pulse" : "text-amber-600"
                              )}>
                                {isBlocked ? <IconAlertTriangle size={14} /> : <IconHistory size={14} />}
                                {isBlocked ? "Crédito bloqueado" : "Deuda activa"}
                              </span>
                              <span className={cn(
                                "text-sm font-black tabular-nums",
                                isBlocked ? "text-rose-600" : "text-amber-600"
                              )}>
                                ${(c.currentDebt || 0).toFixed(2)}
                              </span>
                            </div>
                            {isBlocked && (
                              <p className="text-[9px] text-muted-foreground font-semibold leading-normal text-left">
                                El cupo está agotado. Debe realizar un abono para volver a activar las compras a crédito.
                              </p>
                            )}
                            <Button
                              variant={isBlocked ? "default" : "outline"}
                              size="sm"
                              className={cn(
                                "w-full h-7 text-[10px] font-bold",
                                isBlocked
                                  ? "bg-rose-600 hover:bg-rose-500 text-white border-none"
                                  : "border-amber-500/30 text-amber-700 dark:text-amber-500 hover:bg-amber-500/20"
                              )}
                              onClick={() => {
                                setAbonoAmount(c.currentDebt.toString());
                                setIsPaymentModalAbonoOpen(true);
                              }}
                            >
                              Abonar a deuda
                            </Button>
                          </div>
                        );
                      })()}

                      {/* SyncroCredit Radial (shows if they have a registered account) */}
                      {c.hasAccount && (
                        <div className="animate-in fade-in duration-300">
                          <CreditRadial client={c} />
                        </div>
                      )}
                    </div>
                  );
                }
                return null;
              })()}
            </div>
          </div>

          <div className="flex-1 overflow-y-auto p-4 space-y-3">
            {cart.length === 0 ? (
              <div className="h-full flex flex-col items-center justify-center text-muted-foreground space-y-3 opacity-30 py-20">
                <IconShoppingCart size={48} />
                <p className="text-xs font-bold">Carrito vacío</p>
              </div>
            ) : (
              cart.map(item => (
                <div
                  key={item.product.variantId || item.product.id}
                  className="p-3.5 rounded-xl border border-border/80 bg-card flex flex-col gap-2.5 relative group hover:border-primary/50 transition-colors shadow-[var(--card-shadow)]"
                >
                  <div className="flex justify-between items-start gap-2">
                    <p className="font-semibold text-[13px] text-foreground leading-snug flex-1 group-hover:text-primary transition-colors">{item.product.name}</p>
                    <div className="flex flex-col items-end gap-0.5 shrink-0">
                      <div className="flex flex-col items-end tabular-nums">
                        {item.discount ? (
                          <>
                            <p className="font-semibold text-xs text-rose-500 line-through opacity-75">${(item.product.price * item.quantity).toFixed(2)}</p>
                            <p className="font-bold text-sm text-emerald-600 dark:text-emerald-400">
                              ${(Math.max(0, (item.product.price * item.quantity) - (item.discount.type === 'pct' ? (item.product.price * item.quantity) * (item.discount.value / 100) : item.discount.value))).toFixed(2)}
                            </p>
                          </>
                        ) : (
                          <p className="font-bold text-sm text-foreground">${(item.product.price * item.quantity).toFixed(2)}</p>
                        )}
                      </div>
                      <p className="text-[11px] font-mono text-muted-foreground leading-none font-medium">
                        {item.product.sku || 'S/SKU'}
                      </p>
                      {item.product.barcode && (
                        <p className="text-[11px] font-mono text-muted-foreground/80 flex items-center gap-1 leading-none">
                          <IconBarcode size={11} stroke={1.5} />
                          {item.product.barcode}
                        </p>
                      )}
                    </div>
                  </div>
                  <div className="flex items-center justify-between">
                    <div className="flex items-center border border-border rounded-lg h-8 bg-[var(--surface-inset)]">
                      <Button variant="ghost" size="icon" className="h-7 w-7 rounded-none border-r border-border hover:bg-muted" onClick={(e) => { e.stopPropagation(); updateQuantity(item.product.id, -1); }}>
                        <IconMinus size={12} />
                      </Button>
                      <span className="w-9 text-center text-xs font-bold text-foreground tabular-nums">{item.quantity}</span>
                      <Button variant="ghost" size="icon" className="h-7 w-7 rounded-none border-l border-border hover:bg-muted" onClick={(e) => { e.stopPropagation(); updateQuantity(item.product.id, 1); }}>
                        <IconPlus size={12} />
                      </Button>
                    </div>
                    <div className="flex gap-1 items-center">
                      <Button variant="ghost" size="icon" title="Editar cantidad / peso" className="h-7 w-7 rounded-lg text-blue-600 hover:text-blue-700 hover:bg-blue-500/10" onClick={(e) => {
                        e.stopPropagation();
                        setEditingCartItemId(item.product.id);
                        setEditingCartItemName(item.product.name);
                        setEditingCartItemPrice(item.product.price);
                        setWeightValue(String(item.quantity));
                        setWeightUnit('ud');
                        setIsWeightModalOpen(true);
                      }}>
                        <IconScale size={15} />
                      </Button>
                      <Button variant="ghost" size="icon" title="Aplicar descuento" className="h-7 w-7 rounded-lg text-emerald-600 hover:text-emerald-700 hover:bg-emerald-500/10" onClick={(e) => {
                        e.stopPropagation();
                        openPinVerification(() => {
                          setTargetDiscountId(item.product.id);
                          setDiscountType('pct');
                          setDiscountValueInput('');
                          setIsDiscountModalOpen(true);
                        });
                      }}>
                        <IconDiscount size={14} />
                      </Button>
                      <Button variant="ghost" size="icon" className="h-7 w-7 rounded-lg text-destructive hover:text-destructive hover:bg-destructive/10" onClick={(e) => { e.stopPropagation(); removeFromCart(item.product.id); }}>
                        <IconTrash size={14} />
                      </Button>
                    </div>
                  </div>
                  {item.discount && (
                    <div className="flex justify-start">
                      <Badge variant="outline" className="text-[9.5px] h-4.5 px-1.5 py-0 border-emerald-500/30 text-emerald-600 bg-emerald-500/10 flex items-center gap-1 cursor-pointer rounded-md font-bold" onClick={(e) => {
                        e.stopPropagation();
                        setCart(prev => prev.map(c => c.product.id === item.product.id ? { ...c, discount: undefined } : c));
                      }}>
                        <IconDiscount size={10} />
                        {item.discount.type === 'pct' ? `${item.discount.value}%` : `$${item.discount.value}`} off
                        <IconX size={10} className="ml-1" />
                      </Badge>
                    </div>
                  )}
                </div>
              ))
            )}
          </div>

          <div className="p-4 border-t border-border bg-card/70 shrink-0 space-y-3">
            <div className="space-y-1.5 px-1">
              <div className="flex justify-between text-xs font-semibold text-muted-foreground group relative cursor-pointer" onClick={() => {
                openPinVerification(() => {
                  setTargetDiscountId('GLOBAL');
                  setDiscountType('pct');
                  setDiscountValueInput('');
                  setIsDiscountModalOpen(true);
                });
              }}>
                <span className="flex items-center gap-1 border-b border-dashed border-muted-foreground/30 hover:border-emerald-600 hover:text-emerald-600 transition-colors">
                  <IconDiscount size={13} /> Descuento global
                </span>
                <span className={cn("tabular-nums font-bold", totalDiscountAmt > 0 ? "text-emerald-600" : "")}>
                  {totalDiscountAmt > 0 ? `-$${totalDiscountAmt.toFixed(2)}` : '$0.00'}
                </span>
              </div>
              <div className="flex justify-between text-xs font-semibold text-[#6B665B]">
                <span>Subtotal (neto)</span>
                <span className="tabular-nums font-bold text-[#16140F]">${subtotalAfterGlobalDiscount.toFixed(2)}</span>
              </div>
              <div className="flex justify-between text-xs font-semibold text-[#6B665B]">
                <span>IVA ({taxRate}%)</span>
                <span className="tabular-nums font-bold text-[#16140F]">${taxAmount.toFixed(2)}</span>
              </div>
            </div>
            <div className="flex justify-between items-center pt-2 border-t border-[#E8E4DC]">
              <div className="flex flex-col gap-0.5">
                <span className="text-xs font-bold text-[#16140F]">Total checkout</span>
                <span className="text-xs text-[#6B665B] font-bold tabular-nums">~ Bs {(updatedTotal * currentExchangeRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
              </div>
              <span className="text-2xl font-black tracking-tight text-[#16140F] tabular-nums">${updatedTotal.toFixed(2)}</span>
            </div>
            {/* A disabled button gets no hover, so the explanation hangs from a wrapper around it */}
            <Tooltip open={payBlockedReason ? undefined : false}>
              <TooltipTrigger asChild>
                <span className="block w-full" tabIndex={payBlockedReason ? 0 : -1}>
                  <Button
                    data-kbd-primary
                    size="lg"
                    className={cn("w-full h-12 font-bold text-sm bg-emerald-600 hover:bg-emerald-700 text-white shadow-md relative group overflow-hidden transition-all duration-200 rounded-xl", payBlockedReason && "pointer-events-none")}
                    onClick={() => openPaymentModal("CASH")}
                    disabled={cart.length === 0 || processing || clientMissingData}
                  >
                    <span className="relative flex items-center justify-center gap-2">
                      <IconCash className="size-5" />
                      Procesar pago
                    </span>
                  </Button>
                </span>
              </TooltipTrigger>
              <TooltipContent side="top" className="max-w-xs text-center">{payBlockedReason}</TooltipContent>
            </Tooltip>
          </div>
        </div>
      </div>

      <Dialog open={isPaymentModalOpen} onOpenChange={setIsPaymentModalOpen}>
        <DialogContent
          data-kbd="custom"
          onOpenAutoFocus={(e) => {
            e.preventDefault();
            paymentModalContentRef.current?.focus();
          }}
          onKeyDown={handlePaymentModalKeyDown}
          className="sm:max-w-5xl lg:max-w-6xl gap-0 p-0 max-h-[92dvh] overflow-y-auto md:overflow-hidden border shadow-2xl rounded-lg"
        >
          <div ref={paymentModalContentRef} tabIndex={-1} className="grid grid-cols-1 md:grid-cols-[290px_1fr] lg:grid-cols-[320px_1fr] md:h-full md:max-h-[90vh] outline-none">

            {/* LEFT COLUMN: ORDER SUMMARY */}
            <div className="min-w-0 bg-muted/20 border-b md:border-b-0 md:border-r flex flex-col md:overflow-hidden">
              <div className="p-4 border-b bg-background/50">
                <DialogTitle className="text-base font-semibold tracking-tight text-foreground flex items-center gap-2">
                  <IconList className="size-4 text-primary" /> Resumen de compra
                </DialogTitle>
                <p className="text-[11px] text-muted-foreground font-medium mt-0.5">{cart.length} productos en el carrito</p>
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {cart.map((item, idx) => (
                  <div key={idx} className="flex justify-between items-center gap-2 p-2.5 rounded-md bg-background border border-border/50 shadow-sm transition-all hover:border-primary/20">
                    <div className="min-w-0 flex-1 flex flex-col gap-0.5">
                      <span className="text-xs font-semibold text-foreground truncate">{item.product.name}</span>
                      <span className="text-[11px] text-muted-foreground font-medium">{item.quantity} x ${item.product.price.toFixed(2)}</span>
                    </div>
                    <div className="text-right flex flex-col shrink-0">
                      <span className="text-xs font-bold text-foreground tabular-nums">${(item.quantity * item.product.price).toFixed(2)}</span>
                      <span className="text-[10px] text-muted-foreground font-medium tabular-nums">Bs {((item.quantity * item.product.price) * currentExchangeRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}</span>
                    </div>
                  </div>
                ))}
              </div>

              <div className="p-4 bg-background border-t space-y-2">
                <div className="flex justify-between items-center text-muted-foreground">
                  <span className="text-xs font-medium">Subtotal</span>
                  <span className="text-sm font-semibold text-foreground/80 tabular-nums">${subtotal.toFixed(2)}</span>
                </div>
                {totalDiscountAmt > 0 && (
                  <div className="flex justify-between items-center text-emerald-600">
                    <span className="text-xs font-medium">Descuento</span>
                    <span className="text-sm font-semibold tabular-nums">-${totalDiscountAmt.toFixed(2)}</span>
                  </div>
                )}
                {taxAmount > 0 && (
                  <div className="flex justify-between items-center text-muted-foreground">
                    <span className="text-xs font-medium">IVA ({taxRate}%)</span>
                    <span className="text-sm font-semibold text-foreground/80 tabular-nums">${taxAmount.toFixed(2)}</span>
                  </div>
                )}
                {igtfAmount > 0 && (
                  <div className="flex justify-between items-center text-muted-foreground">
                    <span className="text-xs font-medium">IGTF ({igtfRateVal}%)</span>
                    <span className="text-sm font-semibold text-foreground/80 tabular-nums">${igtfAmount.toFixed(2)}</span>
                  </div>
                )}
                {walletDeduction > 0 && (
                  <div className="flex justify-between items-center text-primary">
                    <span className="text-xs font-medium">Saldo a favor aplicado</span>
                    <span className="text-sm font-semibold tabular-nums">-${walletDeduction.toFixed(2)}</span>
                  </div>
                )}
                {liveChangeDue > 0.001 ? (
                  <div className="p-4 rounded-xl bg-blue-500/8 border border-blue-500/25 flex flex-col items-center text-center space-y-2.5 mt-1">
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <span className="text-xs font-bold text-blue-600 dark:text-blue-400 tracking-tight">Cambio para el cliente</span>
                      <span className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                        · Total {formatSummaryCurrency(finalTotalWithIgtf, summaryPrimaryCur, false)}
                      </span>
                    </div>
                    <div className="no-type-scale text-[30px] font-black tracking-tight text-blue-600 dark:text-blue-400 tabular-nums leading-none">
                      {formatSummaryCurrency(liveChangeDue, summaryPrimaryCur, true)}
                    </div>
                    {summarySecondaryCurs.length > 0 && (
                      <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
                        {summarySecondaryCurs.map((c) => (
                          <span key={c} className="rounded-md bg-blue-500/12 px-2.5 py-1 text-xs font-bold text-blue-700 dark:text-blue-300 tabular-nums">
                            {formatSummaryCurrency(liveChangeDue, c, true)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : addedPayments.length > 0 && addedRemainingToPay <= 0.001 ? (
                  <div className="p-4 rounded-xl bg-primary/8 border border-primary/25 flex flex-col items-center text-center space-y-2.5 mt-1">
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <span className="text-xs font-bold text-primary tracking-tight">Monto total a pagar</span>
                      <span className="inline-flex items-center gap-1 text-[10px] font-bold text-primary bg-primary/15 px-2 py-0.5 rounded-full">
                        <IconCircleCheckFilled size={12} /> Pago completado
                      </span>
                    </div>
                    <div className="no-type-scale text-[30px] font-black tracking-tight text-primary tabular-nums leading-none">
                      {formatSummaryCurrency(finalTotalWithIgtf, summaryPrimaryCur, false)}
                    </div>
                    {summarySecondaryCurs.length > 0 && (
                      <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
                        {summarySecondaryCurs.map((c) => (
                          <span key={c} className="rounded-md bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary/85 tabular-nums">
                            {formatSummaryCurrency(finalTotalWithIgtf, c, false)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : tempCurrency || addedPayments.length > 0 || (isCustomTempAmount && draftUsdAmount > 0) ? (
                  <div className="p-4 rounded-xl bg-amber-500/8 border border-amber-500/25 flex flex-col items-center text-center space-y-2.5 mt-1">
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <span className="text-xs font-bold text-amber-600 dark:text-amber-400 tracking-tight">Pendiente por cobrar</span>
                      {livePendingUsd < finalTotalWithIgtf - 0.01 ? (
                        <span className="text-[10px] font-semibold text-muted-foreground tabular-nums">
                          · Total {formatSummaryCurrency(finalTotalWithIgtf, summaryPrimaryCur, false)}
                        </span>
                      ) : igtfAmount > 0 ? (
                        <span className="text-[10px] font-semibold text-amber-700 dark:text-amber-300 bg-amber-500/15 px-2 py-0.5 rounded-full">
                          + IGTF
                        </span>
                      ) : null}
                    </div>
                    <div className="no-type-scale text-[30px] font-black tracking-tight text-amber-500 tabular-nums leading-none">
                      {formatSummaryCurrency(livePendingUsd, summaryPrimaryCur, false)}
                    </div>
                    {summarySecondaryCurs.length > 0 && (
                      <div className="flex flex-wrap items-center justify-center gap-1.5 pt-0.5">
                        {summarySecondaryCurs.map((c) => (
                          <span key={c} className="rounded-md bg-amber-500/12 px-2.5 py-1 text-xs font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                            {formatSummaryCurrency(livePendingUsd, c, false)}
                          </span>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="p-4 rounded-xl bg-primary/5 border border-primary/20 flex flex-col items-center text-center space-y-2 mt-1">
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      <span className="text-xs font-bold text-primary/90 tracking-tight">Monto total a pagar</span>
                      {igtfAmount > 0 && (
                        <span className="text-[10px] font-semibold text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                          + IGTF
                        </span>
                      )}
                    </div>
                    <span className="no-type-scale text-[30px] font-black tracking-tight text-primary tabular-nums leading-none">
                      ${finalTotalWithIgtf.toFixed(2)}
                    </span>
                    <span className="rounded-md bg-primary/10 px-2.5 py-1 text-xs font-bold text-primary/85 tabular-nums">
                      Bs {(finalTotalWithIgtf * currentExchangeRate).toLocaleString('es-VE', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}
                    </span>
                  </div>
                )}
              </div>
            </div>

            {/* RIGHT COLUMN: PAYMENT PROCESSING */}
            <div className="min-w-0 flex flex-col md:overflow-hidden bg-background">
              <div className="p-4 sm:p-5 border-b flex flex-wrap justify-between items-center gap-2 min-h-[64px]">
                <div>
                  <DialogTitle className="text-base font-semibold tracking-tight text-foreground">Procesar pago</DialogTitle>
                  <p className="text-[11px] text-muted-foreground font-medium">Complete la información de pago</p>
                </div>
                <div className="flex items-center gap-2 px-3 py-1.5 mr-6 rounded-full bg-muted/40 border">
                  <IconUser size={14} className="text-muted-foreground" />
                  <span className="text-[11px] font-semibold truncate max-w-[150px]" title={selectedClient ? selectedClient.name : "Consumidor final"}>
                    {selectedClient ? selectedClient.name : "Consumidor final"}
                  </span>
                </div>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3.5">

                {/* Wallet Toggle */}
                {selectedClientId !== "consumidor-final" && availableWallet > 0 && (
                  <div className={cn(
                    "flex items-center justify-between p-4 rounded-lg border transition-all",
                    useWalletBalance ? "bg-emerald-500/5 border-emerald-500/30" : "bg-muted/30 border-transparent opacity-80"
                  )}>
                    <div className="flex items-center gap-3">
                      <div className={cn(
                        "p-2 rounded-md",
                        useWalletBalance ? "bg-emerald-500 text-white" : "bg-background text-muted-foreground"
                      )}>
                        <IconWallet size={18} stroke={2} />
                      </div>
                      <div className="flex flex-col">
                        <span className="text-[13px] font-semibold text-foreground">Saldo a favor</span>
                        <span className="text-[11px] text-muted-foreground font-medium">Disponible: ${availableWallet.toFixed(2)}</span>
                      </div>
                    </div>
                    <Switch checked={useWalletBalance} onCheckedChange={setUseWalletBalance} />
                  </div>
                )}

                <div className="space-y-3">
                  <div className="flex items-center justify-between border-b pb-1.5">
                    <h4 className="text-xs font-semibold text-muted-foreground tracking-tight">Métodos de pago y moneda</h4>
                    <span className="text-[11px] text-muted-foreground">
                      {!tempPaymentMethod ? "Elige cómo paga el cliente (o presiona 1–4)" : "Cambia el método o moneda al instante"}
                    </span>
                  </div>

                  {/* Payment Entry Form: Keep visible in place when single payment accepted; show split picker only for mixto */}
                  {((addedRemainingToPay > 0.001 && (addedPayments.length === 0 || showSplitPaymentForm)) || (addedPayments.length === 1 && !showSplitPaymentForm)) && (
                    <>
                      <div className="grid grid-cols-1 sm:grid-cols-12 gap-3.5 items-stretch sm:min-h-[460px] animate-in fade-in slide-in-from-top-2 duration-300">
                        {/* LEFT: Draggable vertical tall payment cards (reordering updates 1-4 hotkeys) */}
                        <DndContext
                          sensors={paymentCardSensors}
                          collisionDetection={closestCenter}
                          modifiers={[restrictToVerticalAxis]}
                          onDragEnd={handlePaymentMethodDragEnd}
                        >
                          <SortableContext items={paymentMethodOptions.map((o) => o.id)} strategy={verticalListSortingStrategy}>
                            <div className="sm:col-span-6 flex flex-col gap-2.5 h-full">
                              {paymentMethodOptions.map((opt) => {
                                const isSelected = tempPaymentMethod === opt.id;
                                const isDisabled = (!(addedPayments.length === 1 && addedRemainingToPay <= 0.001) && addedPayments.some((p) => p.method === opt.id)) || (opt.id === "CREDIT" && creditIsBlockedForClient);
                                return (
                                  <SortableCheckoutButton
                                    key={opt.id}
                                    id={opt.id}
                                    data-payment-method-btn
                                    disabled={isDisabled}
                                    onKeyDown={(e) => {
                                      if (e.key === "Enter" || e.key === " ") {
                                        e.preventDefault();
                                      }
                                    }}
                                    onClick={() => selectPaymentMethod(opt.id)}
                                    className={cn(
                                      "relative flex-1 flex items-center gap-3 rounded-xl px-3.5 py-4 min-h-[68px] text-left transition-colors",
                                      isSelected
                                        ? "border border-primary/75 bg-primary/[0.08] text-primary"
                                        : "border border-border/70 bg-card text-foreground hover:border-primary/40 hover:bg-muted/50",
                                      isDisabled && "opacity-40 pointer-events-none"
                                    )}
                                  >
                                    <IconGripVertical size={15} className="text-muted-foreground/40 shrink-0" />
                                    <span className={cn(
                                      "flex size-9 shrink-0 items-center justify-center rounded-xl",
                                      isSelected ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
                                    )}>
                                      {opt.icon}
                                    </span>
                                    <span className="min-w-0 flex-1 flex flex-col">
                                      <span className="no-type-scale truncate text-[14px] font-bold leading-tight">{opt.label}</span>
                                      <span className={cn(
                                        "truncate text-[11px] font-medium mt-0.5",
                                        isSelected ? "text-primary/80" : "text-muted-foreground"
                                      )}>
                                        {opt.hint}
                                      </span>
                                    </span>
                                    {opt.hotkey && (
                                      <kbd className={cn(
                                        "rounded-md px-2.5 py-1 text-[11px] font-mono font-bold leading-none shrink-0",
                                        isSelected ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
                                      )}>
                                        {opt.hotkey}
                                      </kbd>
                                    )}
                                  </SortableCheckoutButton>
                                );
                              })}
                            </div>
                          </SortableContext>
                        </DndContext>

                        {/* RIGHT: Enlarged Currency column + larger amount input */}
                        <div className="sm:col-span-6 rounded-xl border border-border/70 bg-muted/20 p-4 space-y-3.5 sm:min-h-[460px] flex flex-col">
                          {tempPaymentMethod === "CREDIT" ? (
                            <div className="flex-1 flex flex-col justify-between gap-3">
                              <div className="space-y-3">
                              <div className="flex items-center justify-between">
                                <span className="text-xs font-bold text-foreground">Venta a crédito / fiado</span>
                                <span className="text-xs font-bold text-primary tabular-nums">
                                  ${addedRemainingToPay > 0 ? addedRemainingToPay.toFixed(2) : Math.max(0, roundCents(updatedTotal - walletDeduction)).toFixed(2)}
                                </span>
                              </div>
                              {(selectedClientId === "consumidor-final" || !selectedClient?.hasAccount || creditType === "traditional") && (
                                <div className="space-y-2">
                                  <label className="text-[11px] font-bold text-muted-foreground">
                                    Fecha promesa de pago
                                  </label>
                                  <Popover>
                                    <PopoverTrigger asChild disabled={selectedClientId === "consumidor-final"}>
                                      <Button
                                        variant="outline"
                                        className={cn(
                                          "w-full h-10 justify-start text-left font-bold text-[13px] rounded-lg border-border/60 bg-card hover:border-primary/40 px-3",
                                          (!promisedPaymentDate || selectedClientId === "consumidor-final") && "text-muted-foreground"
                                        )}
                                      >
                                        <div className="size-7 rounded-md bg-primary/10 flex items-center justify-center mr-2.5 text-primary shrink-0">
                                          <IconCalendarTabler size={16} stroke={2.5} />
                                        </div>
                                        <span className="flex-1 whitespace-nowrap overflow-hidden">
                                          {selectedClientId === "consumidor-final"
                                            ? "Seleccione un cliente para fiar"
                                            : promisedPaymentDate ? format(promisedPaymentDate, "PPP", { locale: es }) : "Seleccionar fecha"}
                                        </span>
                                      </Button>
                                    </PopoverTrigger>
                                    <PopoverContent className="w-auto p-0 border-none shadow-2xl rounded-2xl overflow-hidden" align="end">
                                      <div className="bg-gradient-to-br from-card to-muted/50 p-1">
                                        <Calendar
                                          mode="single"
                                          selected={promisedPaymentDate}
                                          onSelect={setPromisedPaymentDate}
                                          initialFocus
                                          locale={es}
                                          className="rounded-xl border-none"
                                        />
                                      </div>
                                    </PopoverContent>
                                  </Popover>
                                  {selectedClientId !== "consumidor-final" ? (
                                    <p className="text-[10px] text-muted-foreground flex items-center gap-1">
                                      <IconAlertCircle size={11} /> El sistema notificará este día.
                                    </p>
                                  ) : (
                                    <p className="text-[10px] text-destructive font-bold flex items-center gap-1">
                                      <IconAlertCircle size={11} /> No se puede fiar al consumidor final.
                                    </p>
                                  )}
                                </div>
                              )}
                              {selectedClient && (selectedClient.currentDebt || 0) > 0 && (
                                <div className="p-3 bg-amber-500/10 border border-amber-500/20 rounded-lg flex items-center justify-between">
                                  <div className="flex items-center gap-2">
                                    <IconHistory className="text-amber-600 size-4" />
                                    <span className="text-[11px] font-semibold text-amber-700 dark:text-amber-500">Deuda abierta</span>
                                  </div>
                                  <span className="text-sm font-black text-amber-600 tabular-nums">${(selectedClient.currentDebt || 0).toFixed(2)}</span>
                                </div>
                              )}
                              </div>

                              {/* SyncroCredit activation positioned directly below promise date */}
                              {selectedClientId !== "consumidor-final" && !selectedClient?.hasAccount && (
                                <div className="flex flex-col gap-2.5 p-3.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20 transition-all duration-300">
                                  <div className="flex items-center justify-between">
                                    <span className="text-xs font-semibold text-emerald-700 dark:text-emerald-400">Acceso a SyncroCredit</span>
                                    <span className="text-[11px] bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 px-2 py-0.5 rounded-full font-bold">
                                      Límite inicial ${Number(settings?.syncroCreditInitialLimit ?? 30).toFixed(0)}
                                    </span>
                                  </div>
                                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                                    El límite sube solo cada vez que el cliente paga a tiempo, hasta ${Number(settings?.syncroCreditMaxLimit ?? 200).toFixed(0)}.
                                  </p>

                                  {showLimitOverride ? (
                                    <CreditLimitOverride
                                      needsPin={!isOwnerUser}
                                      busy={generatingPwaCode}
                                      submitLabel="Activar con este límite"
                                      onSubmit={(amount, pin) => activateSyncroCredit(amount, pin)}
                                      onCancel={() => setShowLimitOverride(false)}
                                    />
                                  ) : (
                                    <>
                                      <Button
                                        type="button"
                                        onClick={() => activateSyncroCredit()}
                                        disabled={generatingPwaCode}
                                        className="w-full bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white rounded-lg text-[11px] font-bold shadow-sm flex items-center justify-center gap-1.5 h-9 transition-colors"
                                      >
                                        {generatingPwaCode ? (
                                          <><IconRefresh className="animate-spin size-3" /> Activando...</>
                                        ) : (
                                          <><IconDevices size={14} /> Activar SyncroCredit</>
                                        )}
                                      </Button>
                                      <button type="button" onClick={() => setShowLimitOverride(true)} className="self-center text-[11px] font-semibold text-muted-foreground underline-offset-2 hover:text-foreground hover:underline">
                                        Asignar otro límite
                                      </button>
                                    </>
                                  )}

                                  <div className="pt-2 flex items-center justify-between border-t border-emerald-500/10">
                                    <span className="text-[10px] text-muted-foreground font-semibold">¿Ya se registró en el portal?</span>
                                    <Button
                                      type="button"
                                      variant="ghost"
                                      size="sm"
                                      onClick={async () => {
                                        setCheckingActivation(true);
                                        await refreshSelectedClient();
                                        setCheckingActivation(false);
                                        toast.success("Estado del cliente verificado");
                                      }}
                                      disabled={checkingActivation}
                                      className="h-7 px-2.5 rounded-lg text-[10px] font-bold text-emerald-700 hover:text-emerald-800 hover:bg-emerald-500/10 flex items-center gap-1.5 border border-dashed border-emerald-500/20"
                                    >
                                      {checkingActivation ? (
                                        <><IconRefresh className="animate-spin size-3" /> Verificando...</>
                                      ) : (
                                        <><IconRefresh size={12} /> Verificar estado</>
                                      )}
                                    </Button>
                                  </div>
                                </div>
                              )}
                            </div>
                          ) : (
                            <>
                              {/* Enlarged Currency Selector Cards listed in 1 vertical column matching Payment Methods */}
                              <div className="space-y-2 flex-1 flex flex-col">
                                <div className="flex items-center justify-between">
                                  <label className="text-xs font-bold text-muted-foreground">Moneda en que paga</label>
                                  <span className="text-[11px] font-medium text-muted-foreground">
                                    {!tempCurrency
                                      ? (tempPaymentMethod ? "Elige moneda (1–4)" : "Sin seleccionar")
                                      : tempCurrency === "VES" ? "En bolívares" : tempCurrency === "USD" ? "En dólares" : tempCurrency === "EUR" ? "En euros" : "En pesos"}
                                  </span>
                                </div>
                                <DndContext
                                  sensors={paymentCardSensors}
                                  collisionDetection={closestCenter}
                                  modifiers={[restrictToVerticalAxis]}
                                  onDragEnd={handlePaymentCurrencyDragEnd}
                                >
                                  <SortableContext items={orderedCurrencyList} strategy={verticalListSortingStrategy}>
                                    <div className="flex-1 flex flex-col gap-2.5">
                                      {orderedCurrencyList.map((cur, idx) => {
                                        const active = tempCurrency === cur;
                                        const symbol = cur === "USD" ? "$" : cur === "VES" ? "Bs" : cur === "EUR" ? "€" : "COP";
                                        const label = cur === "USD" ? "USD" : cur === "VES" ? "VES" : cur === "EUR" ? "EUR" : "COP";
                                        const subLabel = cur === "USD" ? "Dólares" : cur === "VES" ? "Bolívares" : cur === "EUR" ? "Euros" : "Pesos";
                                        return (
                                          <SortableCheckoutButton
                                            key={cur}
                                            id={cur}
                                            data-currency-btn
                                            onKeyDown={(e) => {
                                              if (e.key === "Enter" || e.key === " ") {
                                                e.preventDefault();
                                              }
                                            }}
                                            onClick={() => selectPaymentCurrency(cur)}
                                            className={cn(
                                              "relative flex-1 flex items-center gap-3 rounded-xl px-3.5 py-3.5 min-h-[72px] text-left transition-colors",
                                              active
                                                ? "border border-primary/75 bg-primary/[0.08] text-primary"
                                                : "border border-border/70 bg-card text-foreground hover:border-primary/40 hover:bg-muted/50",
                                              !tempPaymentMethod && "opacity-65"
                                            )}
                                          >
                                            <IconGripVertical size={15} className="text-muted-foreground/40 shrink-0" />
                                            <span className={cn(
                                              "flex size-10 shrink-0 items-center justify-center rounded-xl text-sm font-black",
                                              active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
                                            )}>
                                              {symbol}
                                            </span>
                                            <span className="min-w-0 flex-1 flex flex-col">
                                              <span className="no-type-scale truncate text-base font-extrabold leading-tight">{label}</span>
                                              <span className={cn(
                                                "truncate text-xs font-medium mt-0.5",
                                                active ? "text-primary/80" : "text-muted-foreground"
                                              )}>
                                                {subLabel}
                                              </span>
                                            </span>
                                            <kbd className={cn(
                                              "rounded-md px-2.5 py-1 text-xs font-mono font-bold leading-none shrink-0",
                                              active ? "bg-primary/15 text-primary" : "bg-muted text-muted-foreground"
                                            )}>
                                              {idx + 1}
                                            </kbd>
                                          </SortableCheckoutButton>
                                        );
                                      })}
                                    </div>
                                  </SortableContext>
                                </DndContext>
                              </div>

                              {/* Enlarged Amount Input with inline Aceptar */}
                              <div className="space-y-2 pt-1 shrink-0">
                                <div className="flex items-center justify-between">
                                  <label className="text-xs font-bold text-muted-foreground">Monto recibido</label>
                                  {isCustomTempAmount && tempCurrency ? (
                                    <button
                                      type="button"
                                      onClick={() => {
                                        setIsCustomTempAmount(false);
                                        setTempAmount(getRequiredAmountForSelection(tempPaymentMethod, tempCurrency));
                                      }}
                                      className="text-xs font-bold text-primary hover:underline"
                                    >
                                      Monto exacto
                                    </button>
                                  ) : tempCurrency && addedPayments.length === 0 ? (
                                    <span className="text-[10px] text-muted-foreground">
                                      Mixto: edita y <span className="font-semibold text-foreground">Enter</span>
                                    </span>
                                  ) : null}
                                </div>
                                <div className="relative">
                                  <span className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-base font-extrabold text-muted-foreground">
                                    {previewCurrency === "USD" ? "$" : previewCurrency === "VES" ? "Bs" : previewCurrency === "EUR" ? "€" : "COP"}
                                  </span>
                                  <Input
                                    ref={paymentAmountInputRef}
                                    type="number"
                                    readOnly={!tempPaymentMethod || !tempCurrency}
                                    className={cn(
                                      "h-16 pr-28 rounded-xl bg-card text-2xl font-extrabold border-border/80 tracking-tight tabular-nums shadow-none focus-visible:ring-0 focus-visible:border-primary",
                                      previewCurrency === "COP" ? "pl-14" : previewCurrency === "VES" ? "pl-11" : "pl-9",
                                      (!tempPaymentMethod || !tempCurrency) && "opacity-65 cursor-not-allowed"
                                    )}
                                    value={tempAmount}
                                    onClick={() => {
                                      if (!tempPaymentMethod) {
                                        toast.warning("Elige el método de pago");
                                      } else if (!tempCurrency) {
                                        toast.warning("Elige la moneda en que paga");
                                      }
                                    }}
                                    onChange={(e) => {
                                      if (!tempPaymentMethod) {
                                        toast.warning("Elige el método de pago");
                                        return;
                                      }
                                      if (!tempCurrency) {
                                        toast.warning("Elige la moneda en que paga");
                                        return;
                                      }
                                      if (addedPayments.length === 1 && addedRemainingToPay <= 0.001) {
                                        setAddedPayments([]);
                                        setShowSplitPaymentForm(false);
                                      }
                                      setIsCustomTempAmount(true);
                                      setTempAmount(e.target.value);
                                    }}
                                    placeholder="0.00"
                                    onFocus={(e) => {
                                      if (tempPaymentMethod && tempCurrency) {
                                        e.target.select();
                                      }
                                    }}
                                  />
                                  <button
                                    ref={addPaymentBtnRef}
                                    type="button"
                                    disabled={!tempPaymentMethod || !tempCurrency || !(Number(tempAmount) > 0)}
                                    title="Confirmar este monto como pago recibido (Enter)"
                                    onClick={acceptPayment}
                                    className={cn(
                                      "absolute right-2 top-1/2 -translate-y-1/2 inline-flex h-12 items-center justify-center gap-1.5 rounded-lg border px-4 text-sm font-bold transition-colors disabled:pointer-events-none disabled:border-transparent disabled:bg-muted disabled:text-muted-foreground",
                                      addedPayments.length === 1 && addedRemainingToPay <= 0.001
                                        ? "border-emerald-500/40 bg-emerald-500/15 text-emerald-600"
                                        : "border-primary/40 bg-primary/15 text-primary hover:bg-primary/25"
                                    )}
                                  >
                                    {addedPayments.length === 1 && addedRemainingToPay <= 0.001 ? (
                                      <><IconCheck size={16} /> Aceptado</>
                                    ) : "Aceptar"}
                                  </button>
                                </div>

                                {tempPaymentMethod === "WALLET" && selectedClientId !== "consumidor-final" && (
                                  <div className="flex items-center gap-1.5 px-1">
                                    <div className="size-1.5 rounded-full bg-primary" />
                                    <span className="text-[11px] font-bold text-primary">Saldo disponible: ${availableWallet.toFixed(2)}</span>
                                  </div>
                                )}

                                {tempPaymentMethod && !tempCurrency && liveChangeDue <= 0.001 && addedPayments.length === 0 ? (
                                  <div className="rounded-xl border border-dashed border-amber-500/40 bg-amber-500/5 px-3 py-2.5 text-center text-xs font-semibold text-amber-700 dark:text-amber-400">
                                    Ahora elige la moneda en que paga (clic o teclas 1–4)
                                  </div>
                                ) : addedPayments.length > 0 && addedRemainingToPay <= 0.001 ? (
                                  <div className="rounded-xl bg-primary/8 border border-primary/25 px-3.5 py-2.5 flex items-center justify-center gap-2.5">
                                    <div className="size-8 rounded-full bg-primary flex items-center justify-center text-primary-foreground shadow-sm shrink-0">
                                      <IconCircleCheckFilled size={18} />
                                    </div>
                                    <div className="text-left leading-tight">
                                      <span className="block text-xs font-bold text-primary">Pago completado</span>
                                      {draftUsdAmount > 0 && (
                                        <span className="block text-[11px] font-medium text-muted-foreground tabular-nums">
                                          {previewCurrency === "VES"
                                            ? `Equivale a $${draftUsdAmount.toFixed(2)} USD`
                                            : `Equivale a Bs ${(draftUsdAmount * currentExchangeRate).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                ) : tempCurrency && draftUsdAmount > 0 ? (
                                  <p className="text-xs font-semibold text-muted-foreground tabular-nums px-0.5">
                                    {previewCurrency === "VES"
                                      ? `Equivale a $${draftUsdAmount.toFixed(2)} USD`
                                      : `Equivale a Bs ${(draftUsdAmount * currentExchangeRate).toLocaleString("es-VE", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`}
                                  </p>
                                ) : null}
                              </div>
                            </>
                          )}
                        </div>
                      </div>

                      {tempPaymentMethod === "PAGO_MOVIL" && (
                        <div className="p-3 bg-blue-500/5 border border-blue-500/20 rounded-md flex items-center justify-between shadow-sm animate-in fade-in slide-in-from-top-2 duration-300">
                          <div className="flex items-center gap-2">
                            <IconDevices className="text-blue-500 size-5" />
                            <span className="text-[11px] font-bold text-blue-600 hidden sm:block">Datos pago móvil</span>
                          </div>
                          <div className="flex gap-4">
                            <div className="flex flex-col text-right">
                              <span className="text-[9px] font-bold text-muted-foreground">Banco</span>
                              <span className="text-xs font-semibold">{settings?.pagoMovilBank || "-"}</span>
                            </div>
                            <div className="flex flex-col text-right">
                              <span className="text-[9px] font-bold text-muted-foreground">Cédula/RIF</span>
                              <span className="text-xs font-semibold">{settings?.pagoMovilId || "-"}</span>
                            </div>
                            <div className="flex flex-col text-right">
                              <span className="text-[9px] font-bold text-muted-foreground">Teléfono</span>
                              <span className="text-xs font-semibold">{settings?.pagoMovilPhone || "-"}</span>
                            </div>
                          </div>
                        </div>
                      )}

                      {tempPaymentMethod === "BINANCE" && (
                        <div className="p-3 bg-yellow-500/5 border border-yellow-500/20 rounded-md flex items-center justify-between shadow-sm animate-in fade-in slide-in-from-top-2 duration-300">
                          <div className="flex items-center gap-2">
                            <IconHexagon className="text-yellow-600 size-5" />
                            <span className="text-[11px] font-bold text-yellow-600 hidden sm:block">Datos Binance pay</span>
                          </div>
                          <div className="flex gap-4">
                            <div className="flex flex-col text-right">
                              <span className="text-[9px] font-bold text-muted-foreground">Binance ID</span>
                              <span className="text-xs font-semibold">{settings?.binanceId || "-"}</span>
                            </div>
                            <div className="flex flex-col text-right">
                              <span className="text-[9px] font-bold text-muted-foreground">Correo</span>
                              <span className="text-xs font-semibold">{settings?.binanceEmail || "-"}</span>
                            </div>
                          </div>
                        </div>
                      )}

                      {tempPaymentMethod === "ZINLI" && (
                        <div className="p-3 bg-purple-500/5 border border-purple-500/20 rounded-md flex items-center justify-between shadow-sm animate-in fade-in slide-in-from-top-2 duration-300">
                          <div className="flex items-center gap-2">
                            <IconWorld className="text-purple-600 size-5" />
                            <span className="text-[11px] font-bold text-purple-600 hidden sm:block">Datos Zinli</span>
                          </div>
                          <div className="flex gap-4">
                            <div className="flex flex-col text-right">
                              <span className="text-[9px] font-bold text-muted-foreground">Correo Zinli</span>
                              <span className="text-xs font-semibold">{settings?.zinliEmail || "-"}</span>
                            </div>
                          </div>
                        </div>
                      )}

                      {tempPaymentMethod === "PAYPAL" && (
                        <div className="p-3 bg-blue-700/5 border border-blue-700/20 rounded-md flex items-center justify-between shadow-sm animate-in fade-in slide-in-from-top-2 duration-300">
                          <div className="flex items-center gap-2">
                            <IconBuilding className="text-blue-800 size-5" />
                            <span className="text-[11px] font-bold text-blue-800 hidden sm:block">Datos PayPal</span>
                          </div>
                          <div className="flex gap-4">
                            <div className="flex flex-col text-right">
                              <span className="text-[9px] font-bold text-muted-foreground">Correo PayPal</span>
                              <span className="text-xs font-semibold">{settings?.paypalEmail || "-"}</span>
                            </div>
                          </div>
                        </div>
                      )}
                    </>
                  )}

                  {/* List of Added Payments ("Pagos recibidos") - only shown for split/mixed payments so single payment keeps its exact layout */}
                  {(addedPayments.length > 1 || (addedPayments.length > 0 && addedRemainingToPay > 0.001)) && (
                    <div className="space-y-2.5 pt-1">
                      <div className="flex items-center justify-between px-0.5">
                        <span className="text-xs font-bold text-foreground flex items-center gap-1.5">
                          <IconCheck size={14} className="text-primary" />
                          {addedPayments.length > 1 ? "Pagos recibidos" : "Pago recibido"}
                        </span>
                        <span className="text-[11px] font-bold text-primary tabular-nums">
                          ${addedPaidOnly.toFixed(2)} USD{addedRemainingToPay > 0.001 ? ` · Falta $${addedRemainingToPay.toFixed(2)}` : ""}
                        </span>
                      </div>
                      {addedPayments.map((p, i) => {
                        const isCash = p.method === "CASH";
                        const isCredit = p.method === "CREDIT";
                        const hasRef = !isCash && !isCredit;

                        const methodNames: Record<string, string> = {
                          CASH: "Efectivo",
                          CARD: "Tarjeta (Punto)",
                          TRANSFER: "Transferencia",
                          PAGO_MOVIL: "Pago Móvil",
                          BINANCE: "Binance Pay",
                          ZINLI: "Zinli",
                          PAYPAL: "PayPal",
                          WALLET: "Monedero",
                          CREDIT: "Crédito / Fiado"
                        };

                        return (
                          <div key={i} className="flex items-center justify-between gap-3 p-3 rounded-xl border border-border/70 bg-muted/20">
                            <div className="flex items-center gap-2.5 min-w-0 flex-1">
                              <span className="inline-flex items-center gap-1.5 rounded-lg bg-primary/10 px-2.5 py-1.5 text-xs font-bold text-primary shrink-0">
                                <IconLock size={12} />
                                {methodNames[p.method] || p.method}
                              </span>
                              {hasRef && p.reference && (
                                <span className="text-xs text-muted-foreground truncate">Ref: {p.reference}</span>
                              )}
                              {isCredit && (
                                <span className="text-[11px] font-bold text-amber-600 bg-amber-500/10 px-2.5 py-1 rounded-full">
                                  Por cobrar en libreta
                                </span>
                              )}
                            </div>

                            <div className="flex items-center gap-2 shrink-0">
                              {!isCredit && (
                                <div className="text-right tabular-nums">
                                  {(p as any).currency && (p as any).currency !== "USD" ? (
                                    <div className="flex flex-col leading-tight">
                                      <span className="text-sm font-bold text-foreground">{formatMoney((p as any).amountCurrency ?? 0, (p as any).currency)}</span>
                                      <span className="text-[10px] font-medium text-muted-foreground">${p.amount.toFixed(2)} USD</span>
                                    </div>
                                  ) : (
                                    <span className="text-sm font-bold text-foreground">${p.amount.toFixed(2)} USD</span>
                                  )}
                                </div>
                              )}
                              <Button
                                variant="ghost"
                                size="icon"
                                className="h-9 w-9 rounded-lg text-muted-foreground hover:text-destructive hover:bg-destructive/10 transition-colors border border-dashed border-border/60 hover:border-destructive/30"
                                onClick={() => {
                                  const next = addedPayments.filter((_, idx) => idx !== i);
                                  setAddedPayments(next);
                                  setShowSplitPaymentForm(next.length > 0);
                                }}
                                title="Quitar este pago"
                              >
                                <IconTrash size={15} />
                              </Button>
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  )}

                  {/* Add Another Payment Method Button */}
                  {remainingToPay > 0.001 && addedPayments.length > 0 && !showSplitPaymentForm && (
                    <div className="animate-in fade-in zoom-in-95 duration-300">
                      <Button
                        type="button"
                        variant="outline"
                        className="w-full py-6 border-dashed border-primary/30 hover:border-primary text-primary hover:bg-primary/5 transition-all flex items-center justify-center gap-2 rounded-xl font-bold text-xs"
                        onClick={() => setShowSplitPaymentForm(true)}
                      >
                        <IconPlus size={16} />
                        Agregar otro método de pago
                      </Button>
                    </div>
                  )}

                  {/* Change destination: Cash currencies OR Abonar al monedero (para próxima compra) */}
                  {liveChangeDue > 0.001 && (
                    <div className="space-y-2 rounded-xl border p-3.5">
                      <div className="flex items-center justify-between gap-2">
                        <span className="text-xs font-semibold text-foreground/80">¿Cómo entregas o guardas el vuelto?</span>
                        {saveChangeToWallet && selectedClientId !== "consumidor-final" && (
                          <span className="text-[10px] font-bold text-primary bg-primary/10 px-2 py-0.5 rounded-full">
                            Abonado al monedero
                          </span>
                        )}
                      </div>
                      <div className="grid grid-cols-2 gap-2 sm:grid-cols-4">
                        {orderedCurrencyList.filter((c) => cashRates[c] > 0 && cashChange(liveChangeDue * cashRates[c], c) > 0).map((c) => {
                          const lastCash = [...effectivePaymentsForSummary].reverse().find((x: any) => x.method === "CASH") as any;
                          const selected = !saveChangeToWallet && (changeCurrency ?? lastCash?.currency ?? tempCurrency ?? "USD") === c;
                          return (
                            <button
                              key={c}
                              type="button"
                              onClick={() => {
                                setSaveChangeToWallet(false);
                                setChangeCurrency(c);
                              }}
                              className={cn(
                                "rounded-lg border px-3 py-2 text-left transition",
                                selected ? "border-blue-600 bg-blue-500/10" : "hover:bg-muted"
                              )}
                            >
                              <span className="block text-[11px] text-muted-foreground">{CURRENCY_META[c].label}</span>
                              <span className="block text-sm font-bold tabular-nums">{formatMoney(cashChange(liveChangeDue * cashRates[c], c), c)}</span>
                            </button>
                          );
                        })}
                        <button
                          type="button"
                          onClick={() => {
                            if (selectedClientId === "consumidor-final") {
                              toast.info("Selecciona o registra un cliente para abonarle el vuelto al monedero");
                              setClientPickerOpen(true);
                              return;
                            }
                            setSaveChangeToWallet((prev) => !prev);
                          }}
                          className={cn(
                            "rounded-lg border px-3 py-2 text-left transition",
                            saveChangeToWallet && selectedClientId !== "consumidor-final"
                              ? "border-primary bg-primary/10 text-primary"
                              : "hover:bg-muted"
                          )}
                        >
                          <span className="flex items-center justify-between gap-1 text-[11px] text-muted-foreground">
                            <span className="flex items-center gap-1 font-semibold text-foreground/80">
                              <IconWallet size={12} className="text-primary shrink-0" />
                              Monedero
                            </span>
                          </span>
                          <span className="block text-sm font-bold tabular-nums">
                            ${liveChangeDue.toFixed(2)} USD
                          </span>
                          <span className="block text-[10px] text-muted-foreground truncate">
                            {selectedClientId === "consumidor-final" ? "Elegir cliente" : "Para próxima compra"}
                          </span>
                        </button>
                      </div>
                      <span className="block text-[11px] text-muted-foreground">
                        {saveChangeToWallet && selectedClientId !== "consumidor-final"
                          ? `Se abonará $${liveChangeDue.toFixed(2)} USD al monedero de ${selectedClient?.name || "este cliente"} para su próxima compra.`
                          : "El vuelto sale de la gaveta: el cierre de caja lo descuenta en esa moneda."}
                      </span>
                    </div>
                  )}

                  {/* Compact Receipt & WhatsApp Switches (side-by-side when client has WhatsApp) */}
                  <div className={cn(
                    "grid gap-2.5",
                    selectedClientId !== "consumidor-final" && selectedClient?.phone?.trim() ? "grid-cols-1 sm:grid-cols-2" : "grid-cols-1"
                  )}>
                    <label htmlFor="print-receipt-switch" className="flex items-center justify-between gap-3 px-3.5 py-2.5 rounded-xl bg-muted/40 border transition-all duration-300 cursor-pointer">
                      <span className="text-sm font-bold text-foreground">Imprimir factura</span>
                      <Switch id="print-receipt-switch" checked={printReceipt} onCheckedChange={setPrintReceipt} />
                    </label>

                    {selectedClientId !== "consumidor-final" && selectedClient?.phone?.trim() && (
                      <label htmlFor="whatsapp-invoice-switch" className="flex items-center justify-between gap-2.5 px-3.5 py-2.5 rounded-xl bg-emerald-500/5 border border-emerald-500/20 cursor-pointer">
                        <span className="flex min-w-0 items-center gap-2">
                          <IconBrandWhatsapp size={19} className="shrink-0 text-emerald-600" />
                          <span className="min-w-0 leading-tight">
                            <span className="block text-sm font-bold text-foreground truncate">Enviar por WhatsApp</span>
                            <span className="block truncate text-[10px] text-muted-foreground">{formatWhatsAppNumber(selectedClient.phone)}</span>
                          </span>
                        </span>
                        <Switch id="whatsapp-invoice-switch" checked={sendWhatsAppInvoice} onCheckedChange={toggleSendWhatsAppInvoice} />
                      </label>
                    )}
                  </div>

                  {/* Fiado is always the shop's notebook now (Syncro Credit, the app, is for cash loans only) */}
                  {/* Informacion de Fiado Tradicional */}
                  {(tempPaymentMethod === 'CREDIT' || addedPayments.some((p: any) => p.method === 'CREDIT')) && selectedClientId !== "consumidor-final" && selectedClient?.hasAccount && creditType === 'traditional' && (
                    <div className="p-3 bg-amber-500/5 border border-amber-500/20 rounded-xl flex items-start gap-2.5 shadow-sm animate-in fade-in slide-in-from-top-1 duration-200">
                      <IconInfoCircle className="text-amber-600 shrink-0 size-4 mt-0.5" />
                      <div className="flex-1">
                        <p className="text-xs font-bold text-amber-700 dark:text-amber-500">Fiado directo a libreta</p>
                        <p className="text-[10px] text-muted-foreground font-semibold leading-normal mt-0.5">
                          Este crédito se registrará directamente en la cuenta local del cliente sin requerir código PIN ni cuotas fijas.
                        </p>
                      </div>
                    </div>
                  )}

                  {/* SyncroCredit status for registered clients */}
                  {(tempPaymentMethod === 'CREDIT' || addedPayments.some((p: any) => p.method === 'CREDIT')) && selectedClientId !== "consumidor-final" && selectedClient?.hasAccount && creditType === 'syncrocredit' && (
                    <div className="animate-in fade-in slide-in-from-top-2 duration-300 flex flex-col gap-3">
                      <CreditRadial client={selectedClient} />
                    </div>
                  )}

                  {/* Gestión de SyncroCredit (Reset Password, Pause/Reactivate, Delete) */}
                  {(tempPaymentMethod === 'CREDIT' || addedPayments.some((p: any) => p.method === 'CREDIT')) && selectedClientId !== "consumidor-final" && selectedClient?.hasAccount && creditType === 'syncrocredit' && (
                    <div className="p-4 rounded-xl border border-border bg-card shadow-sm space-y-3 animate-in fade-in duration-200">
                      <div className="flex items-center gap-2 text-foreground font-bold text-xs tracking-tight border-b pb-2">
                        <IconLock size={15} className="text-emerald-600" />
                        <span>Gestión de SyncroCredit</span>
                      </div>

                      {/* Límite de crédito: sube solo; cambiarlo a mano requiere PIN de supervisor */}
                      <div className="flex items-center justify-between p-2 rounded-lg bg-muted/50 border border-border/60">
                        <div className="flex flex-col">
                          <span className="text-[10px] font-bold text-muted-foreground leading-none">Límite de crédito</span>
                          <span className="text-xs font-black mt-1">${Number(selectedClient?.creditLimit || 0).toFixed(0)}</span>
                        </div>
                        {!showManageLimit && (
                          <Button type="button" variant="outline" size="sm" className="h-7 px-2 text-[10px] font-bold gap-1" onClick={() => setShowManageLimit(true)}>
                            <IconLock size={12} /> Cambiar
                          </Button>
                        )}
                      </div>
                      {showManageLimit && (
                        <CreditLimitOverride
                          needsPin={!isOwnerUser}
                          busy={updatingLimit}
                          submitLabel="Guardar límite"
                          onSubmit={async (amount, pin) => { await updateClientLimit(amount, pin); setShowManageLimit(false); }}
                          onCancel={() => setShowManageLimit(false)}
                        />
                      )}

                      <div className="grid grid-cols-1 gap-2">
                        {/* Cambiar Contraseña */}
                        <Button
                          type="button"
                          variant="outline"
                          disabled={generatingPwaCode || togglingSuspension || deletingAccount}
                          onClick={async () => {
                            setGeneratingPwaCode(true);
                            try {
                              const token = localStorage.getItem("token");
                              const res = await fetch(`${API}/clients/${selectedClientId}/activation-code`, {
                                method: "POST",
                                headers: {
                                  "Content-Type": "application/json",
                                  Authorization: `Bearer ${token}`
                                },
                                body: JSON.stringify({ purpose: "reset" })
                              });
                              if (res.ok) {
                                const data = await res.json();
                                setGeneratedPwaCode(data.activationCode || "");
                                setPwaCodeSentTo(data.sent ? data.sentTo : null);
                                setPwaCodeFallbackReason(data.sent ? null : data.reason || null);
                                setPwaClientName(selectedClient?.name || "Cliente");
                                setPwaClientDocument(selectedClient?.documentId || "");
                                setShowPwaCodeModal(true);
                                toast.success(data.sent ? "Código enviado al WhatsApp del cliente" : "Código temporal de restablecimiento generado");
                              } else {
                                const err = await res.json();
                                toast.error(err.message || "Error al generar código");
                              }
                            } catch (err) {
                              toast.error("Error de conexión");
                            } finally {
                              setGeneratingPwaCode(false);
                            }
                          }}
                          className="w-full text-[11px] font-bold h-9 flex items-center justify-center gap-1.5"
                        >
                          <IconLock size={13} /> Cambiar contraseña (OTP)
                        </Button>

                        <div className="grid grid-cols-2 gap-2">
                          {/* Pausar/Reactivar Cuenta */}
                          <Button
                            type="button"
                            variant="outline"
                            disabled={generatingPwaCode || togglingSuspension || deletingAccount}
                            onClick={async () => {
                              setTogglingSuspension(true);
                              try {
                                const token = localStorage.getItem("token");
                                const res = await fetch(`${API}/clients/${selectedClientId}/toggle-suspension`, {
                                  method: "PATCH",
                                  headers: {
                                    Authorization: `Bearer ${token}`
                                  }
                                });
                                if (res.ok) {
                                  const updatedClient = await res.json();

                                  // Update client in list and DB
                                  setClients(prev => prev.map(c => c.id === updatedClient.id ? { ...c, ...updatedClient } : c));

                                  toast.success(updatedClient.isSuspended ? "Cuenta pausada correctamente" : "Cuenta reactivada correctamente");
                                } else {
                                  toast.error("Error al cambiar estado de suspensión");
                                }
                              } catch (err) {
                                toast.error("Error de conexión");
                              } finally {
                                setTogglingSuspension(false);
                              }
                            }}
                            className={`w-full text-[11px] font-bold h-9 flex items-center justify-center gap-1.5 ${selectedClient?.isSuspended
                                ? "bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 border-emerald-500/20"
                                : "bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 border-rose-500/20"
                              }`}
                          >
                            {selectedClient?.isSuspended ? (
                              <><IconLock size={13} /> Reactivar cuenta</>
                            ) : (
                              <><IconLock size={13} /> Pausar cuenta</>
                            )}
                          </Button>

                          {/* Eliminar Cuenta */}
                          <Button
                            type="button"
                            variant="destructive"
                            disabled={generatingPwaCode || togglingSuspension || deletingAccount}
                            onClick={() => {
                              openPinVerification(async (pinUsed) => {
                                setDeletingAccount(true);
                                try {
                                  const token = localStorage.getItem("token");
                                  const res = await fetch(`${API}/clients/${selectedClientId}/delete-account`, {
                                    method: "POST",
                                    headers: {
                                      "Content-Type": "application/json",
                                      Authorization: `Bearer ${token}`
                                    },
                                    body: JSON.stringify({ securityPin: pinUsed })
                                  });
                                  if (res.ok) {
                                    toast.success("Cuenta de SyncroCredit eliminada exitosamente y deudas reseteadas");

                                    // Refresh clients list
                                    const clientsRes = await fetch(`${API}/clients`, { headers: { Authorization: `Bearer ${token}` } });
                                    if (clientsRes.ok) {
                                      const clientsData = await clientsRes.json();
                                      setClients(clientsData);
                                      await db.clients.clear();
                                      await db.clients.bulkAdd(clientsData.map((c: any) => ({ ...c, _id: c.id })));
                                    }
                                  } else {
                                    const err = await res.json();
                                    toast.error(err.message || "Error al eliminar cuenta");
                                  }
                                } catch (err) {
                                  toast.error("Error de conexión");
                                } finally {
                                  setDeletingAccount(false);
                                }
                              });
                            }}
                            className="w-full text-[11px] font-bold h-9 flex items-center justify-center gap-1.5"
                          >
                            <IconTrash size={13} /> Eliminar cuenta
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>

              <div className="p-5 bg-muted/20 border-t flex gap-3">
                <Button variant="outline" className="flex-1 h-12 rounded-md text-xs font-semibold" onClick={() => setIsPaymentModalOpen(false)}>Cancelar</Button>
                <Button
                  ref={finalizeSaleBtnRef}
                  className="flex-[2] h-12 rounded-md text-xs font-semibold shadow-sm"
                  disabled={
                    processing ||
                    (tempPaymentMethod === "CREDIT"
                      ? selectedClientId === "consumidor-final"
                      : addedPayments.length === 0 || addedRemainingToPay > 0.001)
                  }
                  onClick={() => {
                    if (tempPaymentMethod === 'CREDIT') {
                      if (selectedClientId === 'consumidor-final') {
                        toast.error("No se puede fiar al consumidor final.");
                        return;
                      }
                      const creditPay = [...addedPayments];
                      if (remainingToPay > 0.01) {
                        creditPay.push({
                          method: "CREDIT",
                          amount: remainingToPay,
                          amountLocal: remainingToPay * currentExchangeRate,
                          exchangeRate: currentExchangeRate,
                          reference: "",
                          promisedPaymentDate
                        });
                      }
                      processSale(creditPay);
                      return;
                    }

                    if (addedPayments.length === 0 || addedRemainingToPay > 0.001) {
                      toast.warning("Pulsa Aceptar (o Enter) para confirmar el monto recibido antes de finalizar.");
                      return;
                    }

                    // Finalize directly (all validations already confirmed explicitly by steps 1 -> 2 -> 3)
                    processSale(addedPayments);
                  }}
                >
                  {processing ? (
                    <span className="flex items-center gap-2">
                      <IconRefresh className="animate-spin size-4" /> Procesando...
                    </span>
                  ) : (tempPaymentMethod === 'CREDIT' && addedPayments.length === 0) ? ((selectedClient?.currentDebt || 0) > 0 ? "Agregar a libreta" : "Confirmar fiado") : "Finalizar venta"}
                </Button>
              </div>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* DIALOG: CONFIRMAR FINALIZAR VENTA */}
      <AlertDialog open={isConfirmPaymentOpen} onOpenChange={setIsConfirmPaymentOpen}>
        <AlertDialogContent
          className="max-w-md border-none shadow-2xl rounded-2xl p-0 overflow-hidden bg-card text-foreground"
          onKeyDown={(e) => {
            if (e.shiftKey || e.ctrlKey || e.metaKey || e.altKey) return;
            if (/^[1-9]$/.test(e.key) && paymentsToProcess?.length === 1) {
              const confirmOptions = paymentMethodOptions.filter((opt) => !(opt.id === "CREDIT" && (selectedClientId === "consumidor-final" || creditIsBlockedForClient)));
              const picked = confirmOptions.find((m) => m.hotkey === e.key);
              if (picked) {
                e.preventDefault();
                e.stopPropagation();
                switchConfirmPaymentMethod(picked.id);
              }
            }
          }}
        >
          <AlertDialogHeader className="p-6 pb-2 text-center flex flex-col items-center">
            <div className="size-12 rounded-full bg-amber-500/10 text-amber-500 flex items-center justify-center mb-3">
              <IconReceipt size={24} />
            </div>
            <AlertDialogTitle className="text-xl font-bold tracking-tight">¿Confirmar método de pago?</AlertDialogTitle>
          </AlertDialogHeader>

          <div className="px-6 py-4 space-y-4 text-center">
            {/* Huge Payment Method */}
            <div className="space-y-1.5">
              <div className={cn(
                "font-black text-primary tracking-tight break-words leading-none",
                (() => {
                  const name = paymentConfirmationSummary.split(" + ").map(p => p.split(" (")[0]).join(" + ");
                  if (name.length > 15) return "text-3xl";
                  if (name.length > 9) return "text-4xl";
                  return "text-6xl";
                })()
              )}>
                {paymentConfirmationSummary.split(" + ").map(p => p.split(" (")[0]).join(" + ")}
              </div>
              {paymentsToProcess && paymentsToProcess.length === 1 && paymentsToProcess[0].currency && (
                <div className="inline-flex items-center gap-1.5 rounded-full bg-primary/10 px-3 py-1 text-xs font-bold text-primary">
                  Moneda: {paymentsToProcess[0].currency === "VES" ? `Bs (${formatMoney(paymentsToProcess[0].amountCurrency ?? 0, "VES")})` : formatMoney(paymentsToProcess[0].amountCurrency ?? paymentsToProcess[0].amount, paymentsToProcess[0].currency)}
                </div>
              )}
            </div>

            {/* 1-click inline method correction when confirming a single payment */}
            {paymentsToProcess && paymentsToProcess.length === 1 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-muted-foreground">¿No era ese? Cámbialo aquí en 1 clic:</p>
                <div className="flex flex-wrap items-center justify-center gap-1.5">
                  {paymentMethodOptions
                    .filter((opt) => !(opt.id === "CREDIT" && (selectedClientId === "consumidor-final" || creditIsBlockedForClient)))
                    .map((opt) => {
                      const active = paymentsToProcess[0].method === opt.id;
                      return (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => switchConfirmPaymentMethod(opt.id)}
                          className={cn(
                            "inline-flex items-center gap-1 rounded-lg px-2.5 py-1.5 text-[11px] font-bold transition-colors",
                            active
                              ? "border border-primary/75 bg-primary/[0.08] text-primary"
                              : "border border-border bg-muted/40 text-foreground hover:bg-muted"
                          )}
                        >
                          {opt.hotkey && <span className="opacity-70 font-mono text-[10px]">{opt.hotkey}.</span>}
                          <span>{opt.label}</span>
                        </button>
                      );
                    })}
                </div>
              </div>
            )}

            {/* Total Amount in smaller font */}
            <div className="py-2.5 px-4 rounded-xl bg-muted/40 border border-border/40 flex justify-between items-center text-sm font-semibold text-muted-foreground">
              <span>Monto total:</span>
              <span className="text-lg font-black text-foreground font-mono">
                ${finalTotalWithIgtf.toFixed(2)} USD
              </span>
            </div>
          </div>

          <AlertDialogFooter className="p-6 pt-2 flex sm:flex-row flex-col gap-3">
            <AlertDialogCancel className="w-full sm:flex-1 rounded-xl h-12 font-bold text-sm border-border hover:bg-muted transition-colors mt-0">
              Revisar pago
            </AlertDialogCancel>
            <AlertDialogAction
              autoFocus
              disabled={processing}
              onClick={() => {
                setIsConfirmPaymentOpen(false);
                const hasCredit = paymentsToProcess?.some((p: any) => p.method === 'CREDIT');
                // fiado goes straight to the notebook: no authorization from the app anymore
                if (false && hasCredit && creditType === 'syncrocredit') {
                  initiatePinAuthorization(paymentsToProcess);
                } else {
                  if (paymentsToProcess) {
                    processSale(paymentsToProcess);
                  } else {
                    processSale();
                  }
                }
              }}
              className="w-full sm:flex-1 rounded-xl h-12 px-8 font-bold text-sm bg-primary hover:bg-primary/90 text-primary-foreground shadow-lg shadow-primary/15 border-none transition-colors"
            >
              Registrar venta
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* DIALOG: AUTORIZACIÓN SYNCOCREDIT POR PIN */}
      <Dialog open={showPinAuthModal} onOpenChange={(open) => {
        if (!open && generatedPinCode) {
          cancelPinAuthorization(generatedPinCode);
        }
      }}>
        <DialogContent className="sm:max-w-[420px] rounded-2xl border-none shadow-2xl p-6 bg-card text-foreground">
          <DialogHeader className="text-center flex flex-col items-center pb-2">
            <div className="size-14 rounded-full bg-blue-500/10 text-blue-500 flex items-center justify-center mb-3">
              <IconLock size={28} />
            </div>
            <DialogTitle className="text-xl font-bold tracking-tight">Autorización SyncroCredit requerida</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground mt-1 flex flex-col items-center gap-0.5">
              <span>El cliente <strong>{selectedClient?.name || "Cliente"}</strong> Debe autorizar el crédito.</span>
            </DialogDescription>
          </DialogHeader>

          <div className="py-6 space-y-6 text-center">
            {isGeneratingPin ? (
              <div className="flex flex-col items-center justify-center gap-3 py-6">
                <IconRefresh className="animate-spin text-blue-500 size-8" />
                <span className="text-xs font-bold text-muted-foreground">Generando PIN...</span>
              </div>
            ) : generatedPinCode ? (
              <div className="space-y-6">
                <div className="flex flex-col items-center justify-center gap-1.5">
                  <span className="text-[10px] font-bold text-muted-foreground">Dicta este PIN al cliente:</span>
                  <div className="text-5xl font-black text-blue-600 font-mono select-all select-none py-3 px-6 bg-blue-500/5 rounded-2xl border border-blue-500/10 shadow-inner">
                    {generatedPinCode}
                  </div>
                </div>

                <div className="flex flex-col items-center justify-center gap-2">
                  <div className="flex items-center gap-1.5 text-xs text-muted-foreground font-semibold">
                    <IconRefresh className="animate-spin text-blue-500 size-3.5" />
                    <span>Esperando confirmación en la app del cliente...</span>
                  </div>
                  <span className="text-[10px] text-muted-foreground/60">
                    Frecuencia elegida: cada {selectedFrequencyDays} días
                  </span>
                </div>
              </div>
            ) : (
              <div className="text-xs text-rose-500 font-bold py-6">
                Error al generar el PIN de autorización.
              </div>
            )}
          </div>

          <DialogFooter className="flex sm:flex-row flex-col gap-3">
            <Button
              type="button"
              variant="outline"
              onClick={() => {
                if (generatedPinCode) {
                  cancelPinAuthorization(generatedPinCode);
                } else {
                  setShowPinAuthModal(false);
                }
              }}
              className="w-full h-12 rounded-xl text-xs font-black"
            >
              Cancelar operación
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG: CÓDIGO DE ACTIVACIÓN SYNCOCREDIT GENERADO */}
      <Dialog open={showPwaCodeModal} onOpenChange={setShowPwaCodeModal}>
        <DialogContent className="sm:max-w-[420px] rounded-2xl border-none shadow-2xl p-6 bg-card text-foreground">
          <DialogHeader className="text-center flex flex-col items-center pb-2">
            <div className="size-14 rounded-full bg-emerald-500/10 text-emerald-500 flex items-center justify-center mb-3">
              <IconDevices size={28} />
            </div>
            <DialogTitle className="text-xl font-bold tracking-tight">{pwaCodeSentTo ? "Código enviado por WhatsApp" : "Acceso SyncroCredit generado"}</DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground mt-1 flex flex-col items-center gap-0.5">
              <span>Código de activación para <strong>{pwaClientName}</strong></span>
              {pwaClientDocument && (
                <span className="text-[11px] bg-emerald-500/10 border border-emerald-500/20 text-emerald-700 dark:text-emerald-400 px-2.5 py-0.5 rounded-full mt-1.5 font-bold font-mono">
                  Cédula/ID: {pwaClientDocument}
                </span>
              )}
            </DialogDescription>
          </DialogHeader>

          {pwaCodeSentTo ? (
            <div className="py-6 text-center space-y-3">
              <div className="mx-auto flex w-fit items-center gap-2 rounded-full bg-emerald-500/10 px-4 py-2 text-emerald-700 dark:text-emerald-400">
                <IconBrandWhatsapp size={18} />
                <span className="text-sm font-bold tabular-nums">{formatWhatsAppNumber(pwaCodeSentTo)}</span>
              </div>
              <p className="text-xs text-muted-foreground leading-relaxed px-2">
                El cliente recibió el código y el enlace para activar su cuenta. Por seguridad, el código no se muestra en la caja.
              </p>
            </div>
          ) : (
          <div className="py-6 space-y-6 text-center">
            {pwaCodeFallbackReason && (
              <p className="mx-auto w-fit rounded-lg bg-amber-500/10 px-3 py-1.5 text-[11px] font-semibold text-amber-700">
                {pwaCodeFallbackReason}. Entrégale este código solo al cliente.
              </p>
            )}
            {/* 6-digit OTP code display */}
            <div className="flex justify-center gap-2">
              {generatedPwaCode.split("").map((digit, idx) => (
                <div
                  key={idx}
                  className="size-12 rounded-xl border-2 border-emerald-500/30 bg-emerald-500/5 flex items-center justify-center text-2xl font-black text-emerald-600 dark:text-emerald-400 font-mono shadow-sm animate-in fade-in-50 slide-in-from-bottom-3 duration-350"
                  style={{ animationDelay: `${idx * 50}ms` }}
                >
                  {digit}
                </div>
              ))}
            </div>
          </div>
          )}

          <DialogFooter className="flex gap-2 sm:flex-row flex-col">
            {!pwaCodeSentTo && (
            <Button
              onClick={() => {
                navigator.clipboard.writeText(generatedPwaCode);
                toast.success("Código copiado al portapapeles");
              }}
              variant="outline"
              className="w-full sm:flex-1 rounded-xl h-11 font-bold text-xs flex items-center justify-center gap-2"
            >
              Copiar código
            </Button>
            )}
            <Button
              onClick={async () => {
                await refreshSelectedClient();
                setShowPwaCodeModal(false);
              }}
              className="w-full sm:flex-1 rounded-xl h-11 font-bold text-xs bg-emerald-600 hover:bg-emerald-500 text-white shadow-md transition-colors"
            >
              Listo
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      {/* DIALOG: VENTA PROCESADA EXITOSAMENTE */}
      <Dialog open={isSaleSuccessModalOpen} onOpenChange={(open) => { if (!open) resetAfterSale(); }}>
        <DialogContent className="sm:max-w-[400px] rounded-2xl border-none shadow-2xl p-6 bg-card text-foreground text-center flex flex-col items-center justify-center space-y-4">
          <div className="size-16 rounded-full bg-emerald-500/10 flex items-center justify-center text-emerald-500">
            <IconCheck size={36} stroke={3} />
          </div>
          <DialogHeader className="text-center flex flex-col items-center">
            <DialogTitle className="text-2xl font-black tracking-tight text-emerald-600 dark:text-emerald-500">
              ¡Venta procesada!
            </DialogTitle>
            <DialogDescription className="text-sm text-muted-foreground mt-2 font-medium">
              La transacción ha sido registrada y autorizada con éxito en el sistema. El carrito de compras ha sido limpiado para la siguiente venta.
            </DialogDescription>
          </DialogHeader>
          <Button
            className="w-full bg-emerald-600 hover:bg-emerald-500 text-white font-bold h-11 rounded-xl shadow-lg shadow-emerald-600/20 transition-all duration-300"
            onClick={resetAfterSale}
            autoFocus
          >
            Aceptar
          </Button>
        </DialogContent>
      </Dialog>

      {/* DIALOG: ABONAR A DEUDA */}
      <Dialog open={isPaymentModalAbonoOpen} onOpenChange={setIsPaymentModalAbonoOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-600">
              <IconHistory size={18} /> Abonar a deuda
            </DialogTitle>
            <DialogDescription>
              Registra un pago para reducir la deuda activa del cliente.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Monto a abonar (USD) <span className="text-destructive">*</span></Label>
              <Input
                type="number"
                placeholder="0.00"
                value={abonoAmount}
                onChange={(e) => setAbonoAmount(e.target.value)}
                className="font-mono text-lg"
              />
            </div>
            <div className="space-y-2">
              <Label>Método de pago</Label>
              <Select value={abonoPaymentMethod} onValueChange={setAbonoPaymentMethod}>
                <SelectTrigger>
                  <SelectValue placeholder="Seleccione método" />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="CASH">Efectivo</SelectItem>
                  <SelectItem value="CARD">Punto de venta</SelectItem>
                  <SelectItem value="PAGO_MOVIL">Pago móvil</SelectItem>
                  <SelectItem value="TRANSFER">Transferencia</SelectItem>
                  <SelectItem value="ZELLE">Zelle</SelectItem>
                  <SelectItem value="BINANCE">Binance</SelectItem>
                </SelectContent>
              </Select>
            </div>
            <div className="space-y-2">
              <Label>Referencia / notas</Label>
              <Input
                placeholder="Opcional"
                value={abonoNotes}
                onChange={(e) => setAbonoNotes(e.target.value)}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsPaymentModalAbonoOpen(false)} disabled={isSubmittingAbono}>Cancelar</Button>
            <Button onClick={handleRegisterAbono} disabled={isSubmittingAbono} className="bg-amber-600 hover:bg-amber-700 text-white">
              {isSubmittingAbono ? <IconRefresh className="animate-spin size-4 mr-2" /> : null}
              Registrar abono
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG: QUICK CLIENT REGISTRATION */}
      <Dialog
        open={isQuickClientOpen}
        onOpenChange={(open) => {
          setIsQuickClientOpen(open);
          if (!open) {
            setNewClient({ name: "", documentId: "", phone: "" });
            setNewClientDocValid(true);
            setNewClientPhoneValid(true);
          }
        }}
      >
        <DialogContent className="sm:max-w-[430px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <IconUserPlus size={18} className="text-primary" /> Nuevo cliente rápido
            </DialogTitle>
            <DialogDescription>
              Solo la cédula/RIF es obligatoria. Puedes presionar Enter para registrarlo al instante.
            </DialogDescription>
          </DialogHeader>
          <div
            className="space-y-4 py-2"
            onKeyDown={(e) => {
              if (e.key === "Enter") {
                e.preventDefault();
                e.stopPropagation();
                if (!savingClient) void handleCreateClient();
              }
            }}
          >
            <div className="space-y-2">
              <Label>Nombre completo <span className="text-xs font-normal text-muted-foreground">(opcional)</span></Label>
              <Input
                autoFocus
                placeholder="Juan Pérez (si lo dejas vacío se guarda rápido)"
                value={newClient.name}
                onChange={(e) => setNewClient({ ...newClient, name: e.target.value })}
              />
            </div>
            <div className="space-y-2">
              <Label>Cédula / RIF <span className="text-destructive">*</span></Label>
              <DocumentField
                value={newClient.documentId}
                onChange={(s) => {
                  setNewClient(prev => ({ ...prev, documentId: s.value }));
                  setNewClientDocValid(s.valid);
                }}
              />
            </div>
            <div className="space-y-2">
              <Label className="flex items-center gap-1.5">
                <IconBrandWhatsapp size={15} className="text-emerald-600" />
                WhatsApp <span className="font-normal text-muted-foreground">(opcional)</span>
              </Label>
              <PhoneField
                accountCountry={settings?.country}
                value={newClient.phone}
                onChange={(s) => {
                  setNewClient(prev => ({ ...prev, phone: s.value }));
                  setNewClientPhoneValid(s.valid);
                }}
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setIsQuickClientOpen(false)}>Cancelar</Button>
            <Button onClick={handleCreateClient} disabled={savingClient}>
              {savingClient ? "Guardando..." : "Registrar cliente"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG: CLOSE SHIFT (ARQUEO DE CAJA) */}
      <Dialog open={isClosingShift} onOpenChange={setIsClosingShift}>
        <DialogContent className="sm:max-w-4xl max-h-[92vh] overflow-y-auto">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-lg">
              <IconCalculator className="text-primary" size={20} /> Arqueo de caja detallado
            </DialogTitle>
            <DialogDescription>
              Ingrese los montos físicos para realizar el cierre de caja. El sistema calculará los sobrantes o faltantes.
            </DialogDescription>
          </DialogHeader>

          <div className="grid gap-6 py-4 md:grid-cols-2 md:items-start">

            {/* Cash in the drawer, per currency */}
            <div className="min-w-0 space-y-3">
              <div>
                <h4 className="text-sm font-semibold">Efectivo en la gaveta</h4>
                <p className="text-xs text-muted-foreground">Cuenta los billetes de cada moneda. Lo digital va aparte, a la derecha.</p>
              </div>
              {shiftCurrencies.map((c) => {
                const expected = Number(((activeShift as any)?.expectedCash || {})[c] ?? 0);
                const showExpected = !(isPosOnlyUser(user) && settings?.blindShiftClose !== false);
                const v = countedCash[c] ?? "";
                const bad = !(c === "USD" && countBills) && v.trim() !== "" && !/^\d+([.,]\d{1,2})?$/.test(v.trim());
                return (
                  <div key={c} className="rounded-xl border p-3 space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-sm font-semibold">{CURRENCY_META[c].label}</span>
                      {showExpected && <span className="text-xs text-muted-foreground">Esperado: <span className="font-semibold text-foreground tabular-nums">{formatMoney(expected, c)}</span></span>}
                    </div>
                    {c === "USD" && countBills ? (
                      <div className="grid grid-cols-3 gap-2">
                        {([1, 5, 10, 20, 50, 100] as const).map(bill => (
                          <div key={bill} className="space-y-1">
                            <Label className="text-[11px] text-muted-foreground">Billetes de ${bill}</Label>
                            <Input inputMode="numeric" className="h-8 tabular-nums" value={cashBreakdown[`b${bill}` as keyof typeof cashBreakdown] || ''} onChange={e => setCashBreakdown({ ...cashBreakdown, [`b${bill}`]: Number(e.target.value.replace(/\D/g, "").slice(0, 5)) || 0 })} placeholder="0" />
                          </div>
                        ))}
                        <p className="col-span-3 text-xs font-semibold tabular-nums">Contado: {formatMoney(billsUsd, "USD")}</p>
                      </div>
                    ) : (
                      <div className={cn("flex h-9 items-center overflow-hidden rounded-md border bg-background focus-within:border-ring", bad && "border-destructive")}>
                        <span className="pl-3 text-xs text-muted-foreground">Contado</span>
                        <input inputMode="decimal" value={v} onChange={(e) => setCountedCash((x) => ({ ...x, [c]: e.target.value.replace(/[^\d.,]/g, "").slice(0, 14) }))} placeholder="0" className="min-w-0 flex-1 bg-transparent px-2 text-right text-sm font-semibold tabular-nums outline-none" />
                        <span className="pr-3 text-xs text-muted-foreground">{CURRENCY_META[c].short}</span>
                      </div>
                    )}
                    {c === "USD" && (
                      <button type="button" onClick={() => setCountBills(!countBills)} className="text-[11px] font-semibold text-primary hover:underline">
                        {countBills ? "Escribir el total en vez de contar billetes" : "Contar por billetes"}
                      </button>
                    )}
                    {bad && <p className="text-[11px] text-destructive">Solo números, con hasta 2 decimales</p>}
                  </div>
                );
              })}
            </div>

            <div className="min-w-0 space-y-6">
            {/* Digital: not in the drawer */}
            <div className="space-y-3">
              <h4 className="text-sm font-semibold">Digital (no va en la gaveta)</h4>
              {!(isPosOnlyUser(user) && settings?.blindShiftClose !== false) && (
                <div className="grid grid-cols-2 gap-2 text-xs">
                  {([["CARD", "Punto de venta"], ["PAGO_MOVIL", "Pago móvil"], ["TRANSFER", "Transferencia"], ["BINANCE", "Binance"], ["ZINLI", "Zinli"], ["PAYPAL", "PayPal"]] as const).filter(([k]) => (activeShift?.expectedTotals?.[k] || 0) > 0).map(([k, label]) => {
                    const usd = activeShift?.expectedTotals?.[k] || 0;
                    return (
                      <div key={k} className="rounded-lg bg-muted/40 px-3 py-2">
                        <p className="text-muted-foreground">{label}</p>
                        <p className="font-semibold tabular-nums">{formatMoney(usd, "USD")} <span className="font-normal text-muted-foreground">· {formatMoney(usd * shiftRates.VES, "VES")}</span></p>
                      </div>
                    );
                  })}
                </div>
              )}
              <div className="grid grid-cols-1 gap-3">
                <div className="flex items-center gap-3">
                  <Label className="w-1/3 text-xs text-muted-foreground">Lote punto venta</Label>
                  <div className="relative flex-1">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground text-xs font-medium">Bs</span>
                    <Input inputMode="decimal" className="pl-8 h-9" value={posBatch} onChange={e => setPosBatch(e.target.value.replace(/[^\d.]/g, ""))} />
                  </div>
                </div>
                <div className="flex items-center gap-3">
                  <Label className="w-1/3 text-xs text-muted-foreground">Total pago móvil</Label>
                  <div className="relative flex-1">
                    <span className="absolute left-2.5 top-1/2 -translate-y-1/2 text-muted-foreground text-xs font-medium">Bs</span>
                    <Input inputMode="decimal" className="pl-8 h-9" value={pagoMovilBatch} onChange={e => setPagoMovilBatch(e.target.value.replace(/[^\d.]/g, ""))} />
                  </div>
                </div>
              </div>
            </div>

            {/* Cash taken from or put in the drawer with the income and expenses button */}
            {!!(activeShift as any)?.movements?.length && (
              <div className="space-y-2">
                <h4 className="text-sm font-semibold">Entradas y salidas de la gaveta</h4>
                {((activeShift as any).movements as any[]).map((m) => (
                  <div key={m.id} className="flex items-center justify-between gap-3 rounded-lg bg-muted/40 px-3 py-2 text-xs">
                    <span className="min-w-0 truncate">{m.type === "OUT" ? "Salida" : "Entrada"} · {categoryOf(m)}{m.description ? ` · ${m.description}` : ""}<span className="block text-muted-foreground">{m.userName ?? ""}</span></span>
                    <span className={cn("shrink-0 font-semibold tabular-nums", m.type === "OUT" ? "text-rose-600" : "text-emerald-700")}>{m.type === "OUT" ? "−" : "+"}{formatMoney(m.amountCurrency, m.currency)}</span>
                  </div>
                ))}
                <p className="text-[11px] text-muted-foreground">Ya están descontadas o sumadas en lo esperado de cada moneda.</p>
              </div>
            )}

            {/* Validation Panel */}
            <div className="p-4 rounded-xl bg-muted/50 border space-y-2">
              <div className="flex justify-between items-center">
                <span className="text-sm font-medium">Efectivo contado (en dólares):</span>
                <span className="text-base font-bold tabular-nums">{formatMoney(countedUsd, "USD")}</span>
              </div>
              <p className="text-[11px] text-muted-foreground">Cada moneda se cuadra por separado; el total en dólares es a la tasa de hoy.</p>
            </div>
            </div>

          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsClosingShift(false)}>Cancelar</Button>
            <Button onClick={handleCloseShift} disabled={isClosingShift && processing} className="bg-primary hover:bg-primary/90 text-primary-foreground">
              {processing ? "Procesando..." : "Confirmar arqueo y cerrar caja"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG: CLOSE SHIFT SUMMARY (ARQUEO DE CAJA RESULTADO) */}
      <Dialog open={isCloseSummaryOpen} onOpenChange={setIsCloseSummaryOpen}>
        <DialogContent className="sm:max-w-[420px] p-6 rounded-2xl border-border/80 shadow-xl bg-card">
          <DialogHeader className="space-y-1 text-center sm:text-left">
            <DialogTitle className="flex items-center justify-center sm:justify-start gap-2 text-lg font-bold text-foreground">
              {closeSummary?.isBlind ? (
                <>
                  <div className="p-1.5 rounded-lg bg-emerald-500/15 text-emerald-500">
                    <IconShieldCheck className="size-5" />
                  </div>
                  <span>Arqueo ciego registrado</span>
                </>
              ) : (
                <>
                  <div className="p-1.5 rounded-lg bg-primary/10 text-primary">
                    <IconCheck className="size-5" />
                  </div>
                  <span>Caja cerrada exitosamente</span>
                </>
              )}
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              {closeSummary?.isBlind
                ? "El turno de trabajo ha finalizado y los fondos han sido registrados de forma segura."
                : "Resumen de conciliación del turno actual y auditoría de diferencias."}
            </DialogDescription>
          </DialogHeader>

          {closeSummary?.isBlind ? (
            /* VISTA DE ARQUEO CIEGO PARA CAJEROS (Control Anti-Robo) */
            <div className="space-y-4 py-3">
              <div className="p-4 rounded-xl bg-muted/40 border border-border/80 space-y-3 shadow-2xs">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground font-medium">Efectivo total declarado:</span>
                  <span className="font-extrabold text-foreground text-base tabular-nums">
                    ${closeSummary?.reported?.toFixed(2)}
                  </span>
                </div>
                <div className="flex justify-between items-center text-xs text-muted-foreground">
                  <span>Modo de seguridad:</span>
                  <Badge variant="outline" className="text-[10px] text-emerald-600 dark:text-emerald-400 border-emerald-500/30 bg-emerald-500/5 font-semibold">
                    <IconShieldLock className="size-3 mr-1" /> Arqueo ciego activo
                  </Badge>
                </div>
              </div>

              <div className="p-3.5 rounded-xl bg-amber-500/5 border border-amber-500/20 text-amber-800 dark:text-amber-300 text-xs leading-relaxed">
                🛡️ <strong>Comprobante de entrega:</strong> Los fondos contados fueron transferidos al administrador para su verificación. Ya puedes retirar tu gaveta.
              </div>
            </div>
          ) : (
            /* VISTA DE AUDITORÍA COMPLETA PARA DUEÑO / ADMINISTRADOR */
            <div className="space-y-4 py-3">
              <div className="p-4 rounded-xl bg-muted/40 border border-border/80 space-y-3 shadow-2xs">
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground font-medium">Efectivo esperado (sistema):</span>
                  <span className="font-semibold text-foreground tabular-nums">${closeSummary?.expected?.toFixed(2)}</span>
                </div>
                <div className="flex justify-between items-center text-sm">
                  <span className="text-muted-foreground font-medium">Efectivo contado (declarado):</span>
                  <span className="font-bold text-foreground tabular-nums">${closeSummary?.reported?.toFixed(2)}</span>
                </div>

                {!!closeSummary?.rows?.length && (
                  <div className="space-y-1.5 rounded-lg bg-background/60 p-2.5">
                    {closeSummary.rows.map((r) => {
                      const diff = Math.round((r.counted - r.expected) * 100) / 100;
                      return (
                        <div key={r.currency} className="grid grid-cols-[1fr_auto] items-center gap-2 text-xs">
                          <span className="text-muted-foreground">{CURRENCY_META[r.currency].label}: esperado {formatMoney(r.expected, r.currency)} · contado {formatMoney(r.counted, r.currency)}</span>
                          <span className={cn("font-bold tabular-nums", diff < -0.004 ? "text-rose-500" : diff > 0.004 ? "text-emerald-600" : "text-foreground")}>{diff === 0 ? "Cuadra" : `${diff > 0 ? "+" : "−"}${formatMoney(Math.abs(diff), r.currency)}`}</span>
                        </div>
                      );
                    })}
                  </div>
                )}

                <Separator />

                <div className="flex justify-between items-center">
                  <span className="text-sm font-semibold">Diferencia de cuadre:</span>
                  <span className={`text-base font-extrabold tabular-nums ${(closeSummary?.difference || 0) < -0.01
                      ? 'text-rose-500'
                      : (closeSummary?.difference || 0) > 0.01
                        ? 'text-emerald-500'
                        : 'text-foreground'
                    }`}>
                    {((closeSummary?.difference || 0) < -0.01 ? '-$' : '$') + Math.abs(closeSummary?.difference || 0).toFixed(2)}
                    <span className="text-[10px] ml-1 block text-right font-bold">
                      {(closeSummary?.difference || 0) < -0.01
                        ? '(Faltante)'
                        : (closeSummary?.difference || 0) > 0.01
                          ? '(Sobrante)'
                          : '(Cuadrado perfecto)'}
                    </span>
                  </span>
                </div>
              </div>

              <p className="text-xs text-muted-foreground text-center">
                Auditoría registrada de forma inmutable en el historial de turnos.
              </p>
            </div>
          )}

          <DialogFooter className="mt-2">
            <Button
              onClick={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setIsCloseSummaryOpen(false);
                setActiveShift(null);
                setOpeningBalance("0");
                setInitialCashRows([{ id: "1", amount: "", currency: "USD" }]);
              }}
              className="w-full"
            >
              Entendido
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Income and expenses that aren't sales (left, so it never covers the cart) */}
      <FinanceWidget placement="left" />
      <SupportNotifier />
      <SupportChatWidget placement="left" defaultTop={34} />
      {/* Nubi: visible on tablet/desktop POS; hidden on phones so checkout footer stays clear */}
      <div className="hidden md:block">
        <MascotPet docked side="left" top={88} />
      </div>
      <RemoteAssistHost />

      {/* DIALOG: ESCÁNER Y CÁMARA MÓVIL POR QR */}
      <Dialog open={scannerOpen} onOpenChange={setScannerOpen}>
        <DialogContent className={cn("overflow-hidden rounded-3xl border border-[#D8D4CB] bg-[#E8E6E0] p-0 shadow-2xl transition-all duration-200 [&>button]:hidden", useCamera ? "sm:max-w-[420px]" : "sm:max-w-md")}>
          <div className="flex items-start justify-between px-6 pt-5">
            <DialogHeader className="space-y-0.5 text-left">
              <DialogTitle className="text-base font-bold text-[#16140F]">Escanear producto</DialogTitle>
              <DialogDescription className="text-xs text-[#6B665C]">
                {useCamera ? "Escanea el QR con tu teléfono para usarlo como pistola inalámbrica" : "Pasa el producto por el lector láser"}
              </DialogDescription>
            </DialogHeader>
            <Button variant="ghost" size="icon" className="-mr-2 size-8 rounded-full text-[#6B665C] hover:bg-black/5 hover:text-[#16140F]" onClick={() => setScannerOpen(false)} aria-label="Cerrar">
              <IconX size={16} />
            </Button>
          </div>

          {/* Always-on scanner */}
          <div className="px-6 pt-4">
            <label htmlFor="scanner-always-on" className={cn("flex cursor-pointer items-center justify-between gap-3 rounded-xl border p-3 transition-colors", scannerAlwaysOn ? "border-emerald-500/30 bg-emerald-500/5" : "border-[#D8D4CB] bg-[#F4F2EC]")}>
              <span className="min-w-0">
                <span className="flex items-center gap-1.5 text-sm font-semibold text-[#16140F]">
                  {scannerAlwaysOn && <span className="size-2 rounded-full bg-emerald-500" />}
                  Escáner siempre activo
                </span>
                <span className="block text-[11px] text-[#6B665C]">
                  Lee códigos en cualquier momento (pistola o teléfono vinculado), incluso al cerrar esta ventana.
                </span>
              </span>
              <Switch id="scanner-always-on" checked={scannerAlwaysOn} onCheckedChange={toggleScannerAlwaysOn} className="shrink-0 data-[state=checked]:bg-emerald-500" />
            </label>
          </div>

          {/* Mode switch */}
          <div className="px-6 pt-4">
            <div className="grid grid-cols-2 gap-1 rounded-xl border border-[#D8D4CB] bg-[#DEDBD3]/60 p-1">
              {([[false, "Lector láser", IconBarcode], [true, "Cámara", IconCamera]] as const).map(([camera, label, Icon]) => (
                <button
                  key={label}
                  type="button"
                  onClick={() => setUseCamera(camera)}
                  className={cn(
                    "flex h-9 items-center justify-center gap-2 rounded-lg text-xs font-semibold transition-all",
                    useCamera === camera ? "bg-[#F7F5F0] text-[#16140F] shadow-sm" : "text-[#6B665C] hover:text-[#16140F]",
                  )}
                >
                  <Icon size={15} className={useCamera === camera ? "text-primary/80" : ""} /> {label}
                </button>
              ))}
            </div>
          </div>

          <div className="relative w-full px-6 pb-6 pt-4">
            {!useCamera ? (
              <div>
                <input
                  ref={scannerInputRef}
                  autoFocus
                  className="opacity-0 absolute top-0 left-0 size-1 pointer-events-none"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const val = (e.target as HTMLInputElement).value;
                      if (val) processBarcode(val);
                      (e.target as HTMLInputElement).value = '';
                    }
                  }}
                  onBlur={() => {
                    if (scannerOpen && !useCamera) {
                      setTimeout(() => scannerInputRef.current?.focus(), 100);
                    }
                  }}
                />
                <div className="relative flex flex-col items-center justify-center gap-6 overflow-hidden rounded-2xl border border-[#D8D4CB] bg-[#F4F2EC] py-12">
                  {/* Subtle scan line */}
                  <div className="pointer-events-none absolute inset-x-10 h-px animate-scanline bg-primary/30 shadow-[0_0_10px_rgba(228,87,46,0.25)]" />
                  <div className="relative">
                    <span className="absolute inset-0 animate-ping rounded-2xl bg-primary/10" />
                    <div className="relative flex size-24 items-center justify-center rounded-2xl border border-[#E2DED5] bg-white text-[#3D3A33] shadow-sm">
                      <IconBarcode size={46} stroke={1.3} />
                    </div>
                  </div>
                  <div className="space-y-1.5 text-center">
                    <p className="text-lg font-semibold tracking-tight text-[#16140F]">Escáner listo</p>
                    <p className="flex items-center justify-center gap-1.5 text-xs text-[#6B665C]">
                      <span className="relative flex size-2">
                        <span className="absolute inline-flex size-full animate-ping rounded-full bg-primary/40" />
                        <span className="relative inline-flex size-2 rounded-full bg-primary/60" />
                      </span>
                      Esperando lector láser…
                    </p>
                  </div>
                </div>
              </div>
            ) : (
              <div className="flex flex-col items-center gap-3.5 rounded-2xl border border-[#D8D4CB] bg-[#F4F2EC] p-5 text-center">
                {mobileScannerLoading ? (
                  <div className="flex flex-col items-center justify-center gap-2.5 py-12">
                    <IconRefresh size={26} className="animate-spin text-primary" />
                    <p className="text-xs font-medium text-[#6B665C]">Generando código QR de tu cuenta…</p>
                  </div>
                ) : mobileScannerError ? (
                  <div className="flex flex-col items-center gap-3 py-8">
                    <p className="text-xs font-semibold text-destructive">{mobileScannerError}</p>
                    <Button type="button" size="sm" variant="outline" onClick={() => void ensureMobileScannerSession(true)}>
                      <IconRefresh size={14} className="mr-1.5" /> Reintentar
                    </Button>
                  </div>
                ) : mobileScannerSession ? (
                  <>
                    <div data-paper="" className="rounded-2xl border border-[#E2DED5] bg-white p-3.5 shadow-sm">
                      <QRCodeSVG
                        value={`${typeof window !== "undefined" ? window.location.origin : ""}/pos-scanner?t=${encodeURIComponent(mobileScannerSession.token)}`}
                        size={196}
                        level="M"
                        bgColor="#FFFFFF"
                        fgColor="#111827"
                      />
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-center gap-1.5">
                        <span className={cn("size-2 rounded-full", mobilePhoneConnected ? "bg-emerald-500 animate-pulse" : "bg-amber-500")} />
                        <span className={cn("text-xs font-bold", mobilePhoneConnected ? "text-emerald-600 dark:text-emerald-400" : "text-[#16140F]")}>
                          {mobilePhoneConnected ? "Teléfono conectado · listo para escanear" : "Apunta la cámara de tu teléfono al QR"}
                        </span>
                      </div>
                      <p className="text-[11px] text-[#6B665C]">
                        Cuenta: <span className="font-semibold text-[#16140F]">{mobileScannerSession.businessName}</span> · {mobileScannerSession.userName}
                      </p>
                      {lastRemoteScanCode && (
                        <p className="text-[11px] font-mono text-emerald-600 dark:text-emerald-400">
                          Último código leído: {lastRemoteScanCode}
                        </p>
                      )}
                    </div>

                    <div className="flex items-center justify-center gap-2 pt-0.5">
                      <Button
                        type="button"
                        size="sm"
                        variant="outline"
                        onClick={() => void ensureMobileScannerSession(true)}
                        className="h-8 rounded-lg text-xs font-semibold"
                      >
                        <IconRefresh size={13} className="mr-1.5" /> Generar otro QR
                      </Button>
                    </div>
                  </>
                ) : null}
              </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* DIALOG: a code nobody has → link it to an existing product (or create it) */}
      <LinkBarcodeDialog
        code={linkCode}
        products={products as any}
        prioritizeNoBarcode
        onClose={() => setLinkCode(null)}
        onNewProduct={(code) => {
          setLinkCode(null);
          setWaitlistData(prev => ({ ...prev, barcode: code }));
          setWaitlistOpen(true);
        }}
        onLinked={(productId, variantId, code) => {
          setLinkCode(null);
          const withCode = (p: Product): Product => p.id !== productId ? p : {
            ...p,
            variants: p.variants.map(v => {
              if (v.id !== variantId) return v;
              if (!v.barcode?.trim()) return { ...v, barcode: code };
              return { ...v, secondaryBarcodes: [...(v.secondaryBarcodes ?? []), code] };
            }),
          };
          setProducts(prev => prev.map(withCode));
          // The offline copy too, so the scanner knows it even without internet
          db.products.get(productId).then((p: any) => p && db.products.put({ ...p, ...withCode(p) })).catch(() => {});
          const product = products.find(p => p.id === productId);
          if (product) addToCart(withCode(product), undefined, variantId);
        }}
      />

      {/* DIALOG: DIRECT POS BARCODE RECEIVE MODAL */}
      <PosReceiveDialog
        open={isReceiveModalOpen}
        onOpenChange={setIsReceiveModalOpen}
        products={products as any}
        branchId={(typeof window !== "undefined" ? localStorage.getItem("currentBranchId") : "") || activeShift?.branchId || ""}
        onCompleted={async () => {
          await loadData();
          void refreshRates?.();
        }}
        onProductLinked={(productId, variantId, code) => {
          const withCode = (p: Product): Product => p.id !== productId ? p : {
            ...p,
            variants: p.variants.map(v => {
              if (v.id !== variantId) return v;
              if (!v.barcode?.trim()) return { ...v, barcode: code };
              return { ...v, secondaryBarcodes: [...(v.secondaryBarcodes ?? []), code] };
            }),
          };
          setProducts(prev => prev.map(withCode));
          db.products.get(productId).then((p: any) => p && db.products.put({ ...p, ...withCode(p) })).catch(() => {});
        }}
        onProductUnassigned={(productId, variantId, code) => {
          const withoutCode = (p: Product): Product => p.id !== productId ? p : {
            ...p,
            variants: p.variants.map(v => {
              if (v.id !== variantId) return v;
              const remSec = (v.secondaryBarcodes ?? []).filter(c => c !== code);
              const rmPrimary = v.barcode === code;
              return {
                ...v,
                barcode: rmPrimary ? (remSec[0] ?? "") : v.barcode,
                secondaryBarcodes: rmPrimary ? remSec.slice(1) : remSec,
              };
            }),
          };
          setProducts(prev => prev.map(withoutCode));
          db.products.get(productId).then((p: any) => p && db.products.put({ ...p, ...withoutCode(p) })).catch(() => {});
        }}
        onStockAdjusted={(productId, variantId, stock) => {
          const withStock = (p: Product): Product => p.id !== productId ? p : {
            ...p,
            variants: p.variants.map(v => v.id !== variantId ? v : { ...v, stock }),
          };
          setProducts(prev => prev.map(withStock));
        }}
        onClearedAll={() => {
          const cleared = (p: Product): Product => ({
            ...p,
            variants: p.variants.map(v => ({ ...v, barcode: "", secondaryBarcodes: [] })),
          });
          setProducts(prev => {
            const next = prev.map(cleared);
            void db.products.toArray().then((rows) => db.products.bulkPut(rows.map(cleared as any))).catch(() => {});
            return next;
          });
        }}
        onNewProductRequest={(code) => {
          setWaitlistData(prev => ({ ...prev, barcode: code }));
          setWaitlistOpen(true);
        }}
      />

      {/* DIALOG: PRODUCT WAITLIST (FOR NON-EXISTING PRODUCTS) */}
      <Dialog open={waitlistOpen} onOpenChange={setWaitlistOpen}>
        <DialogContent className="sm:max-w-[400px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-xl font-bold">
              <IconAlertCircle className="text-amber-500" /> Producto no registrado
            </DialogTitle>
            <DialogDescription className="text-xs">
              El código <strong>{waitlistData.barcode}</strong> No existe. Ingréselo en la lista de espera para poder facturarlo.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <div className="space-y-2">
              <Label>Nombre del producto <span className="text-destructive">*</span></Label>
              <Input
                placeholder="Ej. Refresco cola 2l"
                value={waitlistData.name}
                onChange={(e) => setWaitlistData({ ...waitlistData, name: e.target.value })}
              />
            </div>
            <div className="grid grid-cols-2 gap-4">
              <div className="space-y-2">
                <Label>Precio Sugerido ($) <span className="text-destructive">*</span></Label>
                <Input
                  type="number"
                  placeholder="0.00"
                  value={waitlistData.price}
                  onChange={(e) => setWaitlistData({ ...waitlistData, price: e.target.value })}
                />
              </div>
              <div className="space-y-2">
                <Label>Stock inicial</Label>
                <Input
                  type="number"
                  placeholder="1"
                  value={waitlistData.stock}
                  onChange={(e) => setWaitlistData({ ...waitlistData, stock: e.target.value })}
                />
              </div>
            </div>
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setWaitlistOpen(false)}>Cancelar</Button>
            <Button onClick={handleWaitlistSubmit} disabled={savingWaitlist} className="bg-amber-500 hover:bg-amber-600">
              {savingWaitlist ? "Guardando..." : "Agregar a espera y carrito"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG: CANCEL FULL SALE */}
      <Dialog open={!!saleToCancel} onOpenChange={(o) => !o && setSaleToCancel(null)}>
        <DialogContent className="sm:max-w-[440px]">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-full bg-rose-500/10 flex items-center justify-center text-rose-600">
                <IconBan size={22} />
              </div>
              <div className="text-left">
                <DialogTitle className="text-lg font-black tracking-tight">Anular venta completa</DialogTitle>
                <DialogDescription className="text-xs text-muted-foreground">
                  {saleToCancel ? `Ticket #${String(saleToCancel.id).slice(-6).toUpperCase()} · $${Number(saleToCancel.total || 0).toFixed(2)} USD` : ""}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>
          <div className="space-y-4 py-2">
            <p className="text-xs text-muted-foreground">
              Esta acción devolverá todo el stock al inventario, revertirá el dinero en Cajas/Bancos (y crédito del cliente si aplicaba) y dejará la venta marcada como anulada.
            </p>
            <div className="space-y-1.5">
              <Label className="text-xs font-semibold">Motivo de anulación</Label>
              <Input
                placeholder="Ej. Método de pago equivocado o ticket duplicado"
                value={cancelReason}
                onChange={(e) => setCancelReason(e.target.value)}
              />
            </div>
            {user && !["ownerpos", "owner", "admin", "superadmin"].includes(String(user.role || "").toLowerCase()) && (
              <div className="space-y-1.5">
                <Label className="text-xs font-semibold">PIN de supervisor</Label>
                <Input
                  type="password"
                  inputMode="numeric"
                  placeholder="PIN requerido para cajeros"
                  value={cancelPin}
                  onChange={(e) => setCancelPin(e.target.value)}
                />
              </div>
            )}
          </div>
          <DialogFooter className="gap-2">
            <Button variant="ghost" onClick={() => setSaleToCancel(null)} disabled={cancellingSale}>
              Volver
            </Button>
            <Button variant="destructive" onClick={handleCancelSale} disabled={cancellingSale}>
              {cancellingSale ? "Anulando..." : "Confirmar anulación"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG: SALE RETURN (DEVOLUCIONES) */}
      <Dialog open={isReturnModalOpen} onOpenChange={setIsReturnModalOpen}>
        <DialogContent className="sm:max-w-[550px] max-h-[90vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-full bg-amber-500/10 flex items-center justify-center text-amber-600">
                <IconArrowBackUp size={24} />
              </div>
              <div className="space-y-1 text-left">
                <DialogTitle className="text-lg font-black tracking-tight">Procesar devolución</DialogTitle>
                <DialogDescription className="text-[10px] font-bold text-muted-foreground">
                  {selectedSaleForReturn ? `Venta #${selectedSaleForReturn.id.slice(-8).toUpperCase()}` : "Cargando detalles..."}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {fetchingSaleDetails ? (
            <div className="flex-1 flex flex-col items-center justify-center py-12 gap-4">
              <IconRefresh size={40} className="animate-spin text-muted-foreground opacity-20" />
              <p className="text-xs font-bold text-muted-foreground animate-pulse">Obteniendo información...</p>
            </div>
          ) : selectedSaleForReturn && (
            <div className="flex-1 flex flex-col overflow-hidden py-4 gap-6">
              <div className="space-y-3">
                <div className="flex justify-between items-end px-1">
                  <Label className="text-[10px] font-black text-muted-foreground">Artículos de la venta</Label>
                  <span className="text-[9px] font-medium text-muted-foreground italic">Seleccione la cantidad a devolver</span>
                </div>

                <div className="border rounded-xl bg-muted/5 divide-y overflow-auto max-h-[300px]">
                  {selectedSaleForReturn.items.map((item: any) => {
                    if (!item.variantId) return null; // Skip waitlist items for now as they have no stock tracking

                    const returnedQty = selectedSaleForReturn.returns?.reduce((acc: number, r: any) => {
                      const returnItem = r.items.find((ri: any) => ri.variantId === item.variantId);
                      return acc + (returnItem?.quantity || 0);
                    }, 0) || 0;

                    const maxAvailable = item.quantity - returnedQty;
                    const currentReturnQty = returnQuantities[item.variantId] || 0;

                    if (maxAvailable <= 0) return null;

                    return (
                      <div key={item.id} className="p-4 flex items-center justify-between gap-4 group hover:bg-muted/10 transition-colors">
                        <div className="flex-1 min-w-0">
                          <p className="text-[11px] font-bold truncate leading-tight">{item.variant?.product?.name || item.description || "Producto"} {item.variant && item.variant?.name !== 'Principal' ? `(${item.variant?.name})` : ''}</p>
                          <div className="flex items-center gap-2 mt-1">
                            <span className="text-[9px] font-bold text-muted-foreground bg-muted px-1.5 py-0.5 rounded">Vendido: {item.quantity}</span>
                            {returnedQty > 0 && <span className="text-[9px] font-bold text-amber-600 bg-amber-500/10 px-1.5 py-0.5 rounded">Devuelto: {returnedQty}</span>}
                          </div>
                        </div>

                        <div className="flex items-center gap-3 shrink-0">
                          <div className="flex flex-col items-end gap-1">
                            <span className="text-[10px] font-bold tabular-nums">${item.price.toFixed(2)}</span>
                            <span className="text-[8px] text-muted-foreground font-medium tracking-tighter">Sub: ${(item.price * currentReturnQty).toFixed(2)}</span>
                          </div>
                          <div className="flex items-center border rounded-lg h-9 bg-background shadow-sm">
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 rounded-none border-r"
                              onClick={() => setReturnQuantities({ ...returnQuantities, [item.variantId]: Math.max(0, currentReturnQty - 1) })}
                            >
                              <IconMinus size={12} />
                            </Button>
                            <span className="w-10 text-center text-xs font-black tabular-nums">{currentReturnQty}</span>
                            <Button
                              variant="ghost"
                              size="icon"
                              className="h-8 w-8 rounded-none border-l"
                              onClick={() => setReturnQuantities({ ...returnQuantities, [item.variantId]: Math.min(maxAvailable, currentReturnQty + 1) })}
                            >
                              <IconPlus size={12} />
                            </Button>
                          </div>
                        </div>
                      </div>
                    );
                  })}
                  {selectedSaleForReturn.items.every((it: any) => {
                    const ret = selectedSaleForReturn.returns?.reduce((acc: number, r: any) => {
                      const ri = r.items.find((rii: any) => rii.variantId === it.variantId);
                      return acc + (ri?.quantity || 0);
                    }, 0) || 0;
                    return it.quantity - ret <= 0;
                  }) && (
                      <div className="p-8 text-center text-muted-foreground space-y-2">
                        <IconCircleCheckFilled size={32} className="mx-auto text-emerald-500 opacity-50" />
                        <p className="text-[10px] font-black">Todos los artículos han sido devueltos</p>
                      </div>
                    )}
                </div>
              </div>

              <div className="space-y-4">
                <div className="space-y-2">
                  <Label className="text-[10px] font-black text-muted-foreground">Motivo de la devolución</Label>
                  <Input
                    placeholder="Ej. Producto defectuoso, error en la compra..."
                    className="h-10 text-xs"
                    value={returnReason}
                    onChange={(e) => setReturnReason(e.target.value)}
                  />
                </div>

                <div className="p-4 rounded-2xl bg-amber-500/5 border border-amber-500/10 flex justify-between items-center">
                  <div className="flex flex-col gap-0.5">
                    <span className="text-[10px] font-black text-amber-600">Total a reembolsar</span>
                    <span className="text-[9px] text-muted-foreground font-medium italic">Incluye impuestos proporcionales</span>
                  </div>
                  <div className="text-right">
                    <span className="text-2xl font-black text-amber-600 tabular-nums">
                      ${(Object.entries(returnQuantities).reduce((acc, [vid, qty]) => {
                        const item = selectedSaleForReturn.items.find((it: any) => it.variantId === vid);
                        return acc + (item ? item.price * qty : 0);
                      }, 0) * (1 + taxRate / 100)).toFixed(2)}
                    </span>
                  </div>
                </div>
              </div>
            </div>
          )}

          <DialogFooter className="pt-2 border-t mt-auto">
            <Button variant="ghost" onClick={() => setIsReturnModalOpen(false)} className="font-bold text-[10px]">Cancelar</Button>
            <Button
              onClick={handleReturnSubmit}
              disabled={processingReturn || !selectedSaleForReturn || Object.values(returnQuantities).every(q => q === 0)}
              className="bg-amber-500 hover:bg-amber-600 h-11 font-black text-[10px] px-8"
            >
              {processingReturn ? "Procesando..." : "Confirmar devolución"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG: ORDER DETAILS & CLIENT HISTORY */}
      <Dialog open={isDetailModalOpen} onOpenChange={setIsDetailModalOpen}>
        <DialogContent className="rounded-2xl p-6 max-w-lg border bg-card text-foreground shadow-xl">
          <DialogHeader className="border-b border-border/70 pb-4">
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-xl bg-emerald-500/10 text-emerald-600 flex items-center justify-center border border-emerald-500/20">
                <IconReceipt size={20} />
              </div>
              <div>
                <DialogTitle className="text-base font-bold tracking-tight text-foreground">Detalle de la orden</DialogTitle>
                <DialogDescription className="text-muted-foreground text-[10px] font-mono mt-0.5">
                  ID: {selectedSale?.id}
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          {/* Client & Date Info */}
          <div className="grid grid-cols-2 gap-4 py-4 border-b border-border/70 text-xs">
            <div className="space-y-1">
              <span className="text-muted-foreground text-[10px] font-bold">Cliente</span>
              <div className="font-bold text-foreground">{selectedSale?.client || "Consumidor final"}</div>
              {selectedSale?.clientDocument && (
                <div className="text-muted-foreground font-mono text-[10px]">{selectedSale.clientDocument}</div>
              )}
              {selectedSale?.seller && (
                <div className="text-[10px] text-muted-foreground mt-2">
                  <span className="font-semibold text-muted-foreground text-[9px] block">Cajero / vendedor</span>
                  <span className="font-bold text-foreground">{selectedSale.seller}</span>
                </div>
              )}
            </div>
            <div className="space-y-1 text-right">
              <span className="text-muted-foreground text-[10px] font-bold">Fecha y hora</span>
              <div className="font-semibold text-foreground/90">
                {selectedSale && format(new Date(selectedSale.date), "dd 'de' MMMM 'de' yyyy, hh:mm a", { locale: es })}
              </div>
              <div className="text-muted-foreground text-[10px] font-bold">Sucursal: {selectedSale?.branch || "N/A"}</div>
            </div>
          </div>

          {/* Products List */}
          <div className="py-4 space-y-3">
            <span className="text-muted-foreground text-[10px] font-bold">Productos comprados</span>
            <div className="rounded-xl border border-border overflow-hidden max-h-48 overflow-y-auto bg-background/50">
              <table className="w-full text-left border-collapse">
                <thead className="bg-muted/50 border-b border-border">
                  <tr>
                    <th className="h-8 p-2 text-[9px] font-bold text-muted-foreground">Producto</th>
                    <th className="h-8 p-2 text-center text-[9px] font-bold text-muted-foreground w-[60px]">Cant.</th>
                    <th className="h-8 p-2 text-right text-[9px] font-bold text-muted-foreground w-[85px]">P. Unit</th>
                    <th className="h-8 p-2 text-right text-[9px] font-bold text-muted-foreground w-[90px]">Subtotal</th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border/60">
                  {!selectedSale?.items || selectedSale.items.length === 0 ? (
                    <tr>
                      <td colSpan={4} className="h-16 text-center text-xs text-muted-foreground italic p-2">
                        No hay productos registrados en esta venta
                      </td>
                    </tr>
                  ) : (
                    selectedSale.items.map((item: any, idx: number) => (
                      <tr key={idx} className="hover:bg-muted/30">
                        <td className="p-2 text-xs font-semibold text-foreground">
                          {item.name}
                          {item.variantName && (
                            <span className="block text-[9px] font-normal text-muted-foreground">
                              Variante: {item.variantName}
                            </span>
                          )}
                        </td>
                        <td className="p-2 text-center text-xs text-foreground/85 font-mono">
                          {item.quantity}
                        </td>
                        <td className="p-2 text-right text-xs text-foreground/85 font-mono">
                          {formatPrice(item.price)}
                        </td>
                        <td className="p-2 text-right text-xs font-bold text-foreground font-mono">
                          {formatPrice(item.subtotal)}
                        </td>
                      </tr>
                    ))
                  )}
                </tbody>
              </table>
            </div>
          </div>

          {/* Payment & Totals */}
          <div className="grid grid-cols-2 gap-4 pt-4 border-t border-border/70">
            <div className="space-y-2">
              <span className="text-muted-foreground text-[10px] font-bold block">Método de pago</span>
              <div className="space-y-1">
                {selectedSale?.payments && selectedSale.payments.length > 0 ? (
                  selectedSale.payments.map((p: any, idx: number) => (
                    <div key={idx} className="flex items-center justify-between text-xs p-2 rounded-lg bg-muted/40 border border-border/70">
                      <span className="text-muted-foreground font-medium">
                        {p.method === "CASH" ? "Efectivo" :
                          p.method === "CARD" ? "Tarjeta / punto" :
                            p.method === "TRANSFER" ? "Transferencia" :
                              p.method === "WALLET" ? "Billetera" :
                                p.method === "CREDIT" ? "Fiado" :
                                  p.method === "PAGO_MOVIL" ? "Pago móvil" :
                                    p.method === "BINANCE" ? "Binance" :
                                      p.method === "ZINLI" ? "Zinli" :
                                        p.method === "PAYPAL" ? "PayPal" : p.method}
                      </span>
                      <span className="font-bold text-foreground font-mono">{formatPrice(p.amount)}</span>
                    </div>
                  ))
                ) : (
                  <span className="text-xs text-muted-foreground italic">No especificado</span>
                )}
              </div>
            </div>

            <div className="space-y-1.5 text-right text-xs">
              <div className="flex justify-between text-muted-foreground">
                <span>Subtotal:</span>
                <span className="font-mono text-foreground/90">{formatPrice(selectedSale?.subtotal || 0)}</span>
              </div>
              <div className="flex justify-between text-muted-foreground">
                <span>IVA:</span>
                <span className="font-mono text-foreground/90">{formatPrice(selectedSale?.taxAmount || 0)}</span>
              </div>
              {selectedSale?.discountAmt > 0 && (
                <div className="flex justify-between text-rose-600">
                  <span>Descuento:</span>
                  <span className="font-mono">-{formatPrice(selectedSale.discountAmt)}</span>
                </div>
              )}
              <div className="flex justify-between border-t border-border/70 pt-2 text-sm font-black">
                <span className="text-foreground">TOTAL:</span>
                <span className="text-emerald-600 font-mono text-lg">{formatPrice(selectedSale?.total || 0)}</span>
              </div>
            </div>
          </div>

          {/* Other Purchases Section */}
          {selectedSale?.clientId && (
            <div className="py-4 border-t border-border/70 space-y-2.5">
              <span className="text-muted-foreground text-[10px] font-bold block">
                Historial de compras del cliente ({clientHistory.length})
              </span>
              {loadingHistory ? (
                <div className="text-[11px] text-muted-foreground animate-pulse">Cargando historial...</div>
              ) : clientHistory.length <= 1 ? (
                <div className="text-[11px] text-muted-foreground italic">No se registran otras compras para este cliente.</div>
              ) : (
                <div className="flex flex-col gap-2 max-h-44 overflow-y-auto pr-1">
                  {clientHistory.map((histSale) => {
                    const isCurrent = histSale.id === selectedSale.id;
                    const dateFormatted = format(new Date(histSale.date), "dd 'de' MMMM 'de' yyyy, hh:mm a", { locale: es });
                    return (
                      <button
                        key={histSale.id}
                        onClick={() => setSelectedSale(histSale)}
                        className={cn(
                          "w-full text-left px-3.5 py-2.5 rounded-xl border text-[11px] font-bold transition-all tracking-tight cursor-pointer flex items-center justify-between",
                          isCurrent
                            ? "bg-emerald-500/10 border-emerald-500/40 text-emerald-700"
                            : "bg-muted/30 border-border hover:border-foreground/30 text-muted-foreground hover:text-foreground"
                        )}
                      >
                        <span className="truncate font-semibold">{dateFormatted}</span>
                        <span className="font-black text-right min-w-[75px]">{formatPrice(histSale.total)}</span>
                      </button>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </DialogContent>
      </Dialog>

      {/* DIALOG: WAITLIST BROWSER */}
      <Dialog open={isWaitlistOpen} onOpenChange={setIsWaitlistOpen}>
        <DialogContent className="sm:max-w-[650px] max-h-[80vh] flex flex-col overflow-hidden">
          <DialogHeader>
            <div className="flex items-center gap-3">
              <div className="size-10 rounded-full bg-amber-500/10 flex items-center justify-center text-amber-600">
                <IconAlertCircle size={24} />
              </div>
              <div className="space-y-1 text-left">
                <DialogTitle className="text-lg font-black tracking-tight">Lista de espera</DialogTitle>
                <DialogDescription className="text-[10px] font-bold text-muted-foreground">
                  Productos escaneados no registrados en el sistema
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-auto py-4">
            {loadingWaitlist ? (
              <div className="flex flex-col items-center justify-center py-20 gap-4">
                <IconRefresh className="animate-spin text-muted-foreground opacity-20" size={40} />
                <p className="text-[10px] font-black text-muted-foreground">Cargando lista...</p>
              </div>
            ) : waitlist.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-20 gap-4 grayscale opacity-40">
                <IconBox size={60} strokeWidth={1} />
                <p className="text-xs font-bold">No hay productos en espera</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3">
                {waitlist.map((item) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between p-4 rounded-xl border bg-muted/5 hover:bg-muted/10 transition-all cursor-pointer active:scale-[0.98]"
                    onClick={() => {
                      addWaitlistItemToCart(item);
                      setIsWaitlistOpen(false);
                    }}
                  >
                    <div className="space-y-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <h4 className="text-sm font-black truncate">{item.name}</h4>
                        <Badge variant="outline" className="text-[9px] px-1.5 h-5 font-bold tracking-tighter bg-background">
                          {item.barcode}
                        </Badge>
                      </div>
                      <div className="flex items-center gap-3 text-[10px] text-muted-foreground font-medium tracking-tight">
                        <span className="flex items-center gap-1"><IconBuilding size={10} /> {item.branch?.name || "Todas"}</span>
                        <span>•</span>
                        <span>Stock sugerido: {item.stock}</span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 shrink-0">
                      <div className="text-right">
                        <p className="text-lg font-black tabular-nums text-foreground">${item.price.toFixed(2)}</p>
                        <p className="text-[8px] font-bold text-muted-foreground">Precio sugerido</p>
                      </div>
                      <Button
                        type="button"
                        variant="ghost"
                        size="sm"
                        onClick={(e) => void rejectWaitlistItem(item, e)}
                        title="Rechazar y eliminar de la lista de espera"
                        className="h-8 px-2 text-destructive hover:text-destructive hover:bg-destructive/10 text-xs font-semibold gap-1"
                      >
                        <IconTrash size={14} /> Rechazar
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <DialogFooter className="pt-2 border-t">
            <Button variant="ghost" onClick={() => setIsWaitlistOpen(false)} className="font-bold text-[10px]">Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* DIALOG: PARKED TICKETS (REDISEÑADO) */}
      <Dialog open={isParkedModalOpen} onOpenChange={setIsParkedModalOpen}>
        <DialogContent className="sm:max-w-[550px] max-h-[85vh] flex flex-col overflow-hidden border shadow-2xl p-0">
          <DialogHeader className="p-6 pb-4 border-b bg-muted/30">
            <div className="flex items-center gap-4">
              <div className="size-12 rounded-2xl bg-primary/10 border flex items-center justify-center text-primary">
                <IconPlayerPause size={24} />
              </div>
              <div className="space-y-1 text-left">
                <DialogTitle className="text-xl font-semibold">Ventas en suspenso</DialogTitle>
                <DialogDescription className="text-sm text-muted-foreground">
                  Gestión de carritos pausados para facturación posterior
                </DialogDescription>
              </div>
            </div>
          </DialogHeader>

          <div className="flex-1 overflow-auto p-6 bg-muted/10 font-sans">
            {parkedTickets.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-24 gap-4 opacity-40">
                <IconReceiptOff size={80} strokeWidth={1} />
                <p className="text-sm font-medium text-muted-foreground">No hay colas de espera</p>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-4">
                {parkedTickets.map((ticket) => (
                  <div key={ticket.id} className="group relative flex flex-col p-5 rounded-2xl border bg-background hover:border-primary/50 hover:shadow-md transition-all duration-300">
                    <div className="flex justify-between items-start mb-4">
                      <div>
                        <div className="flex items-center gap-2 mb-2">
                          <span className="text-xs font-semibold px-2 py-0.5 rounded-md bg-primary text-primary-foreground">#{ticket.id}</span>
                          <span className="text-xs text-muted-foreground font-medium">{new Date(ticket.parkedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}</span>
                        </div>
                        <h4 className="text-sm font-semibold">
                          {clients.find(c => (c.id || (c as any)._id) === ticket.selectedClientId)?.name || "Consumidor final"}
                        </h4>
                      </div>
                      <div className="text-right">
                        <p className="text-xl font-bold tabular-nums">
                          ${ticket.cart.reduce((acc: number, item: any) => acc + (item.product.price * item.quantity), 0).toFixed(2)}
                        </p>
                        <p className="text-xs font-medium text-muted-foreground">{ticket.cart.length} productos</p>
                      </div>
                    </div>

                    <div className="flex items-center gap-3 pt-4 border-t">
                      <Button
                        variant="default"
                        className="flex-1 h-10 font-medium text-sm"
                        onClick={() => resumeTicket(ticket)}
                      >
                        Recuperar venta
                      </Button>
                      <Button
                        variant="outline"
                        size="icon"
                        className="h-10 w-10 text-destructive hover:text-destructive hover:bg-destructive/10 transition-all border-destructive/20"
                        onClick={() => setParkedTickets(prev => prev.filter(t => t.id !== ticket.id))}
                      >
                        <IconTrash size={18} />
                      </Button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>

          <DialogFooter className="p-4 border-t bg-muted/30">
            <Button
              variant="ghost"
              onClick={() => setIsParkedModalOpen(false)}
              className="w-full font-medium text-sm"
            >
              Cerrar ventana
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* ─── PIN Authorization Modal ─── */}
      <Dialog open={isPinModalOpen} onOpenChange={(open) => {
        if (!open) { setIsPinModalOpen(false); setPinInput(''); setPinError(''); setPinCallback(null); }
      }}>
        <DialogContent className="max-w-[340px] w-[calc(100%-2rem)] p-0 overflow-hidden gap-0">
          <div className="px-6 pt-6 pb-5 border-b bg-muted/20" style={{ paddingRight: '3.5rem' }}>
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-amber-500/10 text-amber-500">
                <IconLock size={18} />
              </div>
              <div>
                <DialogTitle className="text-base font-semibold leading-snug">Verificación requerida</DialogTitle>
                <p className="text-xs text-muted-foreground">Ingrese el PIN del propietario para continuar.</p>
              </div>
            </div>
          </div>
          <div className="px-6 py-6 space-y-5">
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-muted-foreground">PIN de 4 dígitos</Label>
              <Input
                ref={pinInputRef}
                type="password"
                maxLength={4}
                inputMode="numeric"
                placeholder="••••"
                value={pinInput}
                onChange={e => { setPinInput(e.target.value.replace(/\D/g, '').slice(0, 4)); setPinError(''); }}
                className={cn("text-center font-mono text-2xl h-14", pinError ? "border-destructive" : "")}
                onKeyDown={e => { if (e.key === 'Enter') handlePinConfirm(); }}
              />
              {pinError && (
                <p className="text-[11px] text-destructive flex items-center gap-1">
                  <IconAlertCircle size={12} /> {pinError}
                </p>
              )}
            </div>
            <div className="grid grid-cols-3 gap-2">
              {[1, 2, 3, 4, 5, 6, 7, 8, 9, '', 0, '⌫'].map((k, i) => (
                <button
                  key={i}
                  type="button"
                  disabled={k === ''}
                  onClick={() => {
                    if (k === '⌫') { setPinInput(p => p.slice(0, -1)); setPinError(''); }
                    else if (k !== '') { const next = (pinInput + k).slice(0, 4); setPinInput(next); setPinError(''); }
                  }}
                  className={cn(
                    "h-12 rounded-xl font-bold text-lg transition-all",
                    k === '' ? "invisible" : "bg-muted/40 hover:bg-muted border border-border/40 active:scale-95",
                    k === '⌫' ? "text-muted-foreground text-base" : ""
                  )}
                >{k}</button>
              ))}
            </div>
            <Button
              className="w-full h-11 font-semibold"
              disabled={pinInput.length !== 4}
              onClick={handlePinConfirm}
            >
              Verificar PIN
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* ─── Discount Modal ─── */}
      <Dialog open={isDiscountModalOpen} onOpenChange={open => {
        setIsDiscountModalOpen(open);
        if (!open) { setDiscountValueInput(''); setTargetDiscountId(null); }
      }}>
        <DialogContent className="max-w-[340px] w-[calc(100%-2rem)] p-0 overflow-hidden gap-0">
          <div className="px-6 pt-6 pb-5 border-b bg-muted/20">
            <div className="flex items-center gap-3">
              <div className="p-2 rounded-lg bg-emerald-500/10 text-emerald-500">
                <IconDiscount size={18} />
              </div>
              <div>
                <DialogTitle className="text-base font-semibold leading-snug">Aplicar descuento</DialogTitle>
                <p className="text-xs text-muted-foreground">
                  {targetDiscountId === 'GLOBAL' ? 'A toda la compra' : 'Al producto seleccionado'}
                </p>
              </div>
            </div>
          </div>
          <div className="px-6 py-6 space-y-5">
            <div className="flex bg-muted p-1 rounded-xl">
              <button
                type="button"
                className={cn("flex-1 h-9 rounded-lg text-sm font-semibold transition-all", discountType === 'pct' ? "bg-background shadow-sm text-foreground" : "text-muted-foreground")}
                onClick={() => { setDiscountType('pct'); setDiscountValueInput(''); }}
              >
                Porcentaje (%)
              </button>
              <button
                type="button"
                className={cn("flex-1 h-9 rounded-lg text-sm font-semibold transition-all", discountType === 'amt' ? "bg-background shadow-sm text-foreground" : "text-muted-foreground")}
                onClick={() => { setDiscountType('amt'); setDiscountValueInput(''); }}
              >
                Monto Fijo ($)
              </button>
            </div>
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-muted-foreground">
                Valor del descuento
              </Label>
              <div className="relative">
                {discountType === 'amt' && (
                  <span className="absolute left-4 top-1/2 -translate-y-1/2 text-muted-foreground font-semibold">$</span>
                )}
                <Input
                  type="number"
                  inputMode="decimal"
                  placeholder="0"
                  value={discountValueInput}
                  onChange={e => setDiscountValueInput(e.target.value)}
                  className={cn("h-14 font-semibold text-lg", discountType === 'amt' ? "pl-8" : "pr-8")}
                  onKeyDown={e => { if (e.key === 'Enter') handleApplyDiscount(); }}
                />
                {discountType === 'pct' && (
                  <span className="absolute right-4 top-1/2 -translate-y-1/2 text-muted-foreground font-semibold">%</span>
                )}
              </div>
              <p className="text-[11px] text-muted-foreground">Deje en 0 para eliminar el descuento actual.</p>
            </div>
            <Button
              className="w-full h-11 font-semibold bg-emerald-500 hover:bg-emerald-600 text-white"
              onClick={handleApplyDiscount}
            >
              Aplicar descuento
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {/* Weight / Quantity Modal — Redesigned */}
      <Dialog open={isWeightModalOpen} onOpenChange={(open) => {
        setIsWeightModalOpen(open);
        if (!open) { setEditingCartItemId(null); setEditingCartItemName(''); setWeighableProduct(null); }
      }}>
        <DialogContent className="max-w-[420px] w-[calc(100%-2rem)] p-0 overflow-hidden gap-0">
          {/* Header */}
          <div className="px-6 pt-6 pb-5 border-b bg-muted/20" style={{ paddingRight: '3.5rem' }}>
            <div className="space-y-1.5">
              <DialogTitle className="text-base font-semibold leading-snug">
                {editingCartItemId ? 'Editar cantidad / peso' : 'Ingresar peso'}
              </DialogTitle>
              <div className="flex items-center gap-2 flex-wrap">
                <p className="text-sm text-muted-foreground font-medium truncate max-w-[220px]">
                  {editingCartItemId ? editingCartItemName : weighableProduct?.name}
                </p>
                <Badge variant="outline" className="shrink-0 text-[10px] font-bold border-primary/30 text-primary bg-primary/5 flex items-center gap-1">
                  {weightUnit === 'kg' ? <><IconScale size={11} /> Por peso</> : <><IconPackage size={11} /> Por unidad</>}
                </Badge>
              </div>
            </div>
          </div>

          {/* Body */}
          <div className="px-6 py-6 space-y-5">
            {/* Unit selector */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-muted-foreground">Tipo de medida</Label>
              <div className="grid grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setWeightUnit('ud')}
                  className={cn(
                    "flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all text-sm font-semibold gap-1.5",
                    weightUnit === 'ud'
                      ? "border-primary bg-primary/5 text-primary"
                      : "border-border bg-muted/10 text-muted-foreground hover:bg-muted/20"
                  )}
                >
                  <IconPackage size={22} stroke={1.5} />
                  <span>Unidades</span>
                  <span className="text-[10px] font-normal opacity-70">Piezas, bultos, etc.</span>
                </button>
                <button
                  type="button"
                  onClick={() => setWeightUnit('kg')}
                  className={cn(
                    "flex flex-col items-center justify-center p-4 rounded-xl border-2 transition-all text-sm font-semibold gap-1.5",
                    weightUnit === 'kg'
                      ? "border-primary bg-primary/5 text-primary"
                      : "border-border bg-muted/10 text-muted-foreground hover:bg-muted/20"
                  )}
                >
                  <IconScale size={22} stroke={1.5} />
                  <span>Kilogramos</span>
                  <span className="text-[10px] font-normal opacity-70">Fracciones decimales</span>
                </button>
              </div>
            </div>

            {/* Input */}
            <div className="space-y-2">
              <Label className="text-xs font-semibold text-muted-foreground">
                {weightUnit === 'kg' ? 'Peso (kg)' : 'Cantidad (unidades)'}
              </Label>
              <div className="relative">
                <Input
                  ref={weightInputRef}
                  type="number"
                  step={weightUnit === 'kg' ? '0.001' : '1'}
                  min={0}
                  value={weightValue}
                  onChange={(e) => setWeightValue(e.target.value)}
                  placeholder={weightUnit === 'kg' ? 'Ej: 1.250' : 'Ej: 5'}
                  className="h-14 text-2xl font-mono font-bold pr-14 text-right tabular-nums"
                  onKeyDown={(e) => { if (e.key === 'Enter') handleConfirmWeight(); }}
                />
                <span className="absolute right-4 top-1/2 -translate-y-1/2 text-sm font-bold text-muted-foreground">
                  {weightUnit === 'kg' ? 'Kg' : 'Ud'}
                </span>
              </div>
              {weightUnit === 'kg' && (
                <p className="text-[11px] text-muted-foreground flex items-start gap-1.5 leading-relaxed">
                  <span className="inline-block w-1.5 h-1.5 rounded-full bg-amber-400 mt-1 shrink-0"></span>
                  Ingrese el peso exacto mostrado en la balanza (Ej: 0.750 = 750 gramos)
                </p>
              )}
            </div>

            {/* Preview */}
            {weightValue && parseFloat(weightValue) > 0 && (
              <div className="rounded-xl bg-muted/30 border border-border/50 px-4 py-3 space-y-1">
                <p className="text-[10px] font-bold text-muted-foreground">Vista previa</p>
                <div className="flex justify-between items-center">
                  <span className="text-xs text-muted-foreground">
                    {parseFloat(weightValue || '0').toFixed(weightUnit === 'kg' ? 3 : 0)} {weightUnit === 'kg' ? 'Kg' : 'Ud'} × ${editingCartItemPrice > 0 ? editingCartItemPrice.toFixed(2) : (weighableProduct?.variants?.[0]?.price || 0).toFixed(2)}
                  </span>
                  <span className="text-base font-bold text-foreground tabular-nums">
                    ${((parseFloat(weightValue || '0')) * (editingCartItemPrice > 0 ? editingCartItemPrice : (weighableProduct?.variants?.[0]?.price || 0))).toFixed(2)}
                  </span>
                </div>
              </div>
            )}
          </div>

          {/* Footer */}
          <div className="px-6 pb-6">
            <Button
              onClick={handleConfirmWeight}
              className="w-full h-11 font-semibold text-sm"
            >
              Confirmar {weightUnit === 'kg' ? 'Peso' : 'Cantidad'}
            </Button>
          </div>
        </DialogContent>
      </Dialog>

      {isCalculatorOpen && !linkCode && !waitlistOpen && !isReceiveModalOpen && !scannerOpen && (
        <PosCalculator onClose={() => setIsCalculatorOpen(false)} />
      )}
      {isNumpadOpen && !linkCode && !waitlistOpen && !isReceiveModalOpen && !scannerOpen && (
        <PosNumpad
          initialValue={numpadInitialValue}
          onClose={() => {
            setIsNumpadOpen(false);
            setNumpadInitialValue("");
          }}
          onEnter={(val) => {
            setNumpadInitialValue("");
            handleNumpadEnter(val);
          }}
        />
      )}
      <PosProductQuickEdit
        product={quickEditTarget?.product ?? null}
        anchor={quickEditTarget?.anchor ?? null}
        exchangeRate={currentExchangeRate}
        onClose={() => setQuickEditTarget(null)}
        onSaved={handleQuickEditSaved}
      />
    </div>
  );
}
