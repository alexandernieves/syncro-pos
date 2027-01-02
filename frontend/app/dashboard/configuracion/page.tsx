"use client";
import { WhatsAppAlertsSettings, DEFAULT_WHATSAPP_ALERTS, readWhatsAppAlerts, type WhatsAppAlerts } from "@/components/whatsapp-alerts-settings";
import React, { useEffect, useState, useRef, useCallback } from "react";
import { API_URL } from "@/lib/constants"
import { clearAuthSession } from "@/lib/auth-helpers";
import { readLocalCache, saveLocalCache } from "@/lib/db";
import { MascotSettingsPanel } from "@/components/mascot/mascot-settings";
import { BiometricSettings } from "@/components/biometric-settings";
import { ThemeSettings } from "@/components/theme-settings";
import { AutoBagSettings, NO_AUTO_BAG, readAutoBag, type AutoBag } from "@/components/auto-bag-settings";
import { LateFeesSettings, DEFAULT_LATE_FEES, readLateFees, type LateFees } from "@/components/late-fees-settings";
import { useMyModules } from "@/lib/modules";
import { creditRates, type CreditRateMode } from "@/lib/credit-rate";

import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter } from "@/components/ui/dialog";
import { 
  AlertDialog, 
  AlertDialogAction, 
  AlertDialogCancel, 
  AlertDialogContent, 
  AlertDialogDescription, 
  AlertDialogFooter, 
  AlertDialogHeader, 
  AlertDialogTitle, 
  AlertDialogTrigger 
} from "@/components/ui/alert-dialog";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Skeleton } from "@/components/ui/skeleton";
import { Separator } from "@/components/ui/separator";
import { Badge } from "@/components/ui/badge";
import { Switch } from "@/components/ui/switch";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import {
  IconBuilding,
  IconMoodSmile,
  IconUsers,
  IconCash,
  IconShieldLock,
  IconPrinter,
  IconBell,
  IconPalette,
  IconDeviceFloppy,
  IconPlus,
  IconTrash,
  IconCheck,
  IconUser,
  IconMail,
  IconPhone,
  IconMapPin,
  IconWorld,
  IconReceipt,
  IconFileInvoice,
  IconCreditCard,
  IconDevices,
  IconHistory,
  IconFingerprint,
  IconLogout,
  IconPencil,
  IconStar,
  IconInnerShadowTop,
  IconBuildingStore,
  IconHexagon,
  IconChevronDown,
  IconAlertTriangle,
  IconLoader2,
  IconEye,
  IconEyeOff,
  IconBrandWhatsapp,
  IconLock,
  IconDownload,
  IconDotsVertical,
  IconCopy,
  IconAdjustmentsHorizontal,
  IconSparkles,
  IconShirt,
  IconLayoutGrid,
} from "@tabler/icons-react";
import { ALL_MODULES, PRESET_DEFINITIONS } from "@/components/module-customizer-dialog";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { InvoiceDesigner } from "@/components/invoice/invoice-designer";
import { StoreProfileEditor } from "@/components/syncro-shop/store-profile-editor";

const renderMarkdown = (content: string) => {
  if (!content) return null;

  const lines = content.split("\n");

  return lines.map((line, lineIdx) => {
    let currentLine = line.trim();

    // Check for Headings
    if (currentLine.startsWith("### ")) {
      const text = currentLine.substring(4);
      return <h4 key={lineIdx} className="text-sm font-bold mt-3 mb-1 text-foreground">{text}</h4>;
    }
    if (currentLine.startsWith("## ")) {
      const text = currentLine.substring(3);
      return <h3 key={lineIdx} className="text-base font-bold mt-4 mb-2 text-foreground border-b pb-1">{text}</h3>;
    }
    if (currentLine.startsWith("# ")) {
      const text = currentLine.substring(2);
      return <h2 key={lineIdx} className="text-lg font-extrabold mt-5 mb-3 text-primary border-b pb-1.5">{text}</h2>;
    }

    // Handle bullet points
    const isBullet = currentLine.startsWith("* ") || currentLine.startsWith("- ");
    if (isBullet) {
      currentLine = currentLine.substring(2);
    }

    // Regex to parse **bold** and *italic*
    const parts = [];
    let index = 0;
    
    const regex = /(\*\*|__)(.*?)\1|(\*|_)(.*?)\3/g;
    let match;
    
    while ((match = regex.exec(currentLine)) !== null) {
      const matchStart = match.index;
      
      if (matchStart > index) {
        parts.push(currentLine.substring(index, matchStart));
      }
      
      if (match[1]) {
        parts.push(<strong key={matchStart} className="font-extrabold text-foreground">{match[2]}</strong>);
      } else if (match[3]) {
        parts.push(<em key={matchStart} className="italic">{match[4]}</em>);
      }
      
      index = regex.lastIndex;
    }
    
    if (index < currentLine.length) {
      parts.push(currentLine.substring(index));
    }

    const contentNode = parts.length > 0 ? parts : currentLine;

    if (isBullet) {
      return (
        <li key={lineIdx} className="list-disc ml-5 my-1 leading-relaxed text-sm text-muted-foreground">
          {contentNode}
        </li>
      );
    }

    return (
      <p key={lineIdx} className="min-h-[1rem] leading-relaxed text-sm text-muted-foreground my-1.5">
        {contentNode}
      </p>
    );
  });
};

const ICONS_MAP: Record<string, React.ElementType> = {
  IconInnerShadowTop,
  IconBuildingStore,
  IconHexagon,
};

const SECTIONS = [
  { id: "syncroshop", label: "Tienda Syncro Shop", icon: IconBuildingStore },
  { id: "negocio", label: "Negocio", icon: IconBuilding },
  { id: "facturacion", label: "Facturación e IVA", icon: IconReceipt },
  { id: "factura", label: "Diseño de factura", icon: IconFileInvoice },
  { id: "pagos", label: "Métodos de pago", icon: IconCreditCard },
  { id: "fiado", label: "Fiado (crédito en tienda)", icon: IconReceipt },
  { id: "syncrocredit", label: "Syncro Credit (préstamos)", icon: IconDevices },
  { id: "pos", label: "Punto de venta", icon: IconCash },
  { id: "usuarios", label: "Usuarios y roles", icon: IconShieldLock },
  { id: "sucursales", label: "Sucursales", icon: IconMapPin },
  { id: "sesiones", label: "Sesión y seguridad", icon: IconFingerprint },
  { id: "temas", label: "Temas", icon: IconPalette },
  { id: "mascota", label: "Mascota", icon: IconMoodSmile },
  { id: "whatsapp", label: "WhatsApp bot", icon: IconBrandWhatsapp },
  { id: "ads_copilot", label: "Entrenamiento ads IA", icon: IconHexagon },
];

const VENEZUELA_STATES = [
  "Amazonas", "Anzoátegui", "Apure", "Aragua", "Barinas", "Bolívar", "Carabobo", "Cojedes", 
  "Delta Amacuro", "Distrito Capital", "Falcón", "Guárico", "Lara", "Mérida", "Miranda", 
  "Monagas", "Nueva Esparta", "Portuguesa", "Sucre", "Táchira", "Trujillo", "La Guaira", 
  "Yaracuy", "Zulia"
];

export default function ConfiguracionPage() {
  const [mounted, setMounted] = useState(false);
  const [activeSection, setActiveSection] = React.useState("syncroshop");
  const [loading, setLoading] = useState(true);
  const [businessType, setBusinessType] = useState("GENERAL");
  const [enabledModules, setEnabledModules] = useState<string[]>([]);
  const [savingModules, setSavingModules] = useState(false);

  // --- Syncro Shop Vendor States ---
  const [isSyncroVendor, setIsSyncroVendor] = useState(false);
  const [syncroVendorStoreName, setSyncroVendorStoreName] = useState("");
  const [syncroVendorCategory, setSyncroVendorCategory] = useState("Bodega");
  const [syncroVendorPhone, setSyncroVendorPhone] = useState("");
  const [syncroVendorBio, setSyncroVendorBio] = useState("");
  const [syncroAutoSync, setSyncroAutoSync] = useState(true);
  const [syncroShopSectionTitle, setSyncroShopSectionTitle] = useState("");
  const [syncroShopLocation, setSyncroShopLocation] = useState("");

  React.useEffect(() => {
    setMounted(true);
    try {
      const sec = new URLSearchParams(window.location.search).get("section");
      if (sec) setActiveSection(sec);
    } catch {
      /* ignore */
    }
  }, []);

  // --- State for each section ---
  const [negocio, setNegocio] = useState({
    businessName: "Syncro POS",
    businessIcon: "IconInnerShadowTop",
    ruc: "",
    address: "",
    phone: "",
    email: "",
    website: "",
    currency: "USD",
    country: "Venezuela",
  });

  const [pagoMovil, setPagoMovil] = useState({
    bank: "",
    id: "",
    phone: "",
    enabled: false
  });

  const [binance, setBinance] = useState({
    binanceId: "",
    email: "",
    enabled: false
  });

  const [zinli, setZinli] = useState({
    email: "",
    enabled: false
  });

  const [paypal, setPaypal] = useState({
    email: "",
    enabled: false
  });

  const [iva, setIva] = useState({ rate: "16", igtfRate: "3", enabled: true });
  const [receiptFooter, setReceiptFooter] = useState("Gracias por su compra. Vuelva pronto.");
  const [paymentMethods, setPaymentMethods] = useState([
    { id: 1, name: "Efectivo", enabled: true },
    { id: 2, name: "Tarjeta de Crédito", enabled: true },
    { id: 3, name: "Tarjeta de Débito", enabled: true },
    { id: 4, name: "Transferencia", enabled: true },
  ]);

  const [posConfig, setPosConfig] = useState({
    requireClient: false,
    printOnSale: true,
    lowStockAlert: "5",
    allowNegativeStock: false,
    blindShiftClose: true,
  });
  /** The customer's bag, added by itself to every ticket */
  const [autoBag, setAutoBag] = useState<AutoBag>(NO_AUTO_BAG);

  const [syncroCreditMaxInstallments, setSyncroCreditMaxInstallments] = useState(3);
  const [syncroCreditFrequencyDays, setSyncroCreditFrequencyDays] = useState(15);
  const [syncroCreditLimits, setSyncroCreditLimits] = useState({ initial: 30, max: 200, step: 10 });
  // Syncro Credit (PWA): presence in the clients' app and the business's own "Para ti" card
  const [syncroCreditVisible, setSyncroCreditVisible] = useState(true);
  const [scPromo, setScPromo] = useState({ title: "", text: "" });
  const [scRate, setScRate] = useState<CreditRateMode>("usd");
  const [scCustomRate, setScCustomRate] = useState("");
  // Charges for late installments (Atrasos y recargos)
  const [lateFees, setLateFees] = useState<LateFees>(DEFAULT_LATE_FEES);
  // Syncro Credit (PWA) is configured only by businesses with the "Préstamos" module
  const myModules = useMyModules();
  const hasLoans = !!myModules?.find((m) => m.code === "loans")?.usable;
  const hasGym = !!myModules?.find((m) => m.code === "gym")?.usable;
  // The business logo (shown to its clients in Syncro Credit)
  const [bizLogo, setBizLogo] = useState<string | null>(null);
  const [logoBusy, setLogoBusy] = useState(false);
  const uploadLogo = async (file: File) => {
    if (!file.type.startsWith("image/")) return toast.error("Elige una imagen");
    if (file.size > 5 * 1024 * 1024) return toast.error("La imagen debe pesar menos de 5 MB");
    setLogoBusy(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      fd.append("folder", "logos");
      const up = await fetch(`${API}/upload`, { method: "POST", body: fd, headers: { Authorization: `Bearer ${localStorage.getItem("token")}` } });
      const data = await up.json().catch(() => ({}));
      if (!up.ok || !data.url) throw new Error(data.message || "No se pudo subir la imagen");
      await saveLogo(data.url);
    } catch (e: any) {
      toast.error(e.message || "No se pudo subir la imagen");
    } finally {
      setLogoBusy(false);
    }
  };
  const saveLogo = async (url: string | null) => {
    const res = await fetch(`${API}/settings`, { method: "PUT", headers: { "Content-Type": "application/json", Authorization: `Bearer ${localStorage.getItem("token")}` }, body: JSON.stringify({ businessLogo: url }) });
    if (!res.ok) throw new Error("No se pudo guardar el logo");
    setBizLogo(url);
    try {
      if (url) localStorage.setItem("businessLogo", url);
      else localStorage.removeItem("businessLogo");
      window.dispatchEvent(new Event("settingsUpdated"));
    } catch {}
    toast.success(url ? "Logo actualizado" : "Logo quitado");
  };
  const [scRates, setScRates] = useState({ usd: 0, eur: 0, cop: 0, custom: 0 });

  const [dashboardConfig, setDashboardConfig] = useState({
    salesGoal: "10000",
    showSalesGoal: true,
    showNetMargin: true,
  });

  const [whatsappBotEnabled, setWhatsappBotEnabled] = useState(false);
  const [whatsappAuthorizedPhones, setWhatsappAuthorizedPhones] = useState<string[]>([]);
  const [whatsappAlerts, setWhatsappAlerts] = useState<WhatsAppAlerts>(DEFAULT_WHATSAPP_ALERTS);
  const [newPhoneInput, setNewPhoneInput] = useState("");

  // WhatsApp connection state
  const [waStatus, setWaStatus] = useState<'LOADING' | 'CONNECTED' | 'DISCONNECTED' | 'ERROR'>('LOADING');
  const [waQr, setWaQr] = useState<string | null>(null);
  const [waConnectedPhone, setWaConnectedPhone] = useState<string | null>(null);
  const [waQrLoading, setWaQrLoading] = useState(false);
  const waPollingRef = useRef<ReturnType<typeof setInterval> | null>(null);

  const [printConfig, setPrintConfig] = useState({
    defaultPrinter: "",
    paperWidth: "80",
    copiesPerSale: "1",
  });

  const [sucursales, setSucursales] = useState<any[]>([]);
  const [newBranch, setNewBranch] = useState({ name: "", location: "", phone: "", email: "", isMain: false, country: "Venezuela", state: "Distrito Capital" });
  const [editingBranch, setEditingBranch] = useState<any>(null);
  const [editDialogOpen, setEditDialogOpen] = useState(false);
  const [createBranchOpen, setCreateBranchOpen] = useState(false);
  const [mainBranchDialogOpen, setMainBranchDialogOpen] = useState(false);
  const [mainBranchCandidate, setMainBranchCandidate] = useState<any>(null);
  const [mainBranchPassword, setMainBranchPassword] = useState("");

  const [sessionInfo, setSessionInfo] = useState<any>(null);

  // States for Wipe Branch Feature
  const [wipeBranchId, setWipeBranchId] = useState("");
  const [wipeConfirmText, setWipeConfirmText] = useState("");
  const [wipePassword, setWipePassword] = useState("");
  const [isWipeAlertOpen, setIsWipeAlertOpen] = useState(false);
  const [isWipeAuthOpen, setIsWipeAuthOpen] = useState(false);
  const [isWiping, setIsWiping] = useState(false);
  const [branchToDelete, setBranchToDelete] = useState<any>(null);
  const [isDeleteAlertOpen, setIsDeleteAlertOpen] = useState(false);

  // PIN de autorización de descuentos
  const [discountPin, setDiscountPin] = useState("");
  const [discountPinConfirm, setDiscountPinConfirm] = useState("");
  // The PIN itself never comes from the server: only whether there is one
  const [hasDiscountPin, setHasDiscountPin] = useState(false);
  const [showPin, setShowPin] = useState(false);
  const [savingPin, setSavingPin] = useState(false);
  const [pinPermissions, setPinPermissions] = useState<any>({
    applyDiscount: true,
    deleteCartItem: false,
    cancelSale: false,
    processReturn: true,
    closeShift: false,
    inventoryAdjustments: true,
  });
  const [isPinPermissionsModalOpen, setIsPinPermissionsModalOpen] = useState(false);

  // --- Ads Copilot States ---
  const [adsDocs, setAdsDocs] = useState<any[]>([]);
  const [adsDocsLoading, setAdsDocsLoading] = useState(false);
  const [lessonTitle, setLessonTitle] = useState("");
  const [liveTranscription, setLiveTranscription] = useState("");
  const [recording, setRecording] = useState(false);
  const [adsTrainingMode, setAdsTrainingMode] = useState<"record" | "manual">("record");
  const [editingDoc, setEditingDoc] = useState<any>(null);
  const [viewingDoc, setViewingDoc] = useState<any>(null);
  const [viewDocDialogOpen, setViewDocDialogOpen] = useState(false);
  const [editDocDialogOpen, setEditDocDialogOpen] = useState(false);
  const [editDocTitle, setEditDocTitle] = useState("");
  const [editDocContent, setEditDocContent] = useState("");
  const mediaRecorderRef = useRef<any>(null);
  const streamRef = useRef<any>(null);
  const [capturedScreenshots, setCapturedScreenshots] = useState<{ts: number; data: string}[]>([]);
  const accumulatedBlobsRef = useRef<Blob[]>([]);
  const recordingStartTimeRef = useRef<number>(0);

  const [hasDraft, setHasDraft] = useState(false);
  const isInitialMount = useRef(true);
  const chunkTimeoutRef = useRef<any>(null);

  const [transcriptionStats, setTranscriptionStats] = useState({
    total: 0,
    success: 0,
    failed: 0,
    failedList: [] as number[],
  });

  // Comprobar si hay borrador al montar
  useEffect(() => {
    const draftTitle = localStorage.getItem("syncro_ads_draft_title") || "";
    const draftContent = localStorage.getItem("syncro_ads_draft_content") || "";
    if (draftTitle.trim() || draftContent.trim()) {
      setHasDraft(true);
    }
  }, []);

  // Guardar borrador en localStorage en tiempo real para evitar pérdida de datos
  useEffect(() => {
    if (isInitialMount.current) {
      isInitialMount.current = false;
      return;
    }
    if (lessonTitle.trim() || liveTranscription.trim()) {
      localStorage.setItem("syncro_ads_draft_title", lessonTitle);
      localStorage.setItem("syncro_ads_draft_content", liveTranscription);
    } else {
      localStorage.removeItem("syncro_ads_draft_title");
      localStorage.removeItem("syncro_ads_draft_content");
    }
  }, [lessonTitle, liveTranscription]);

  // Limpieza del estado de grabación al desmontar
  useEffect(() => {
    return () => {
      localStorage.removeItem("syncro_recording_active");
      if (chunkTimeoutRef.current) {
        clearTimeout(chunkTimeoutRef.current);
      }
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("syncro_session_activity"));
      }
    };
  }, []);

  const API = API_URL;

  const downloadAsTxt = (title: string, content: string) => {
    const element = document.createElement("a");
    const file = new Blob([content], { type: "text/plain;charset=utf-8" });
    element.href = URL.createObjectURL(file);
    const safeTitle = title
      .toLowerCase()
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .replace(/[^a-z0-9]/g, "-")
      .replace(/-+/g, "-")
      .replace(/^-|-$/g, "");
    element.download = `${safeTitle || "leccion"}.txt`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    toast.success(`Lección "${title}" descargada`);
  };

  const downloadAllAsTxt = () => {
    if (adsDocs.length === 0) return;
    let combinedContent = "";
    adsDocs.forEach((doc) => {
      combinedContent += `========================================\n`;
      combinedContent += `TÍTULO: ${doc.title}\n`;
      combinedContent += `FECHA: ${new Date(doc.createdAt).toLocaleDateString()}\n`;
      combinedContent += `CARACTERES: ${doc.content.length}\n`;
      combinedContent += `========================================\n\n`;
      combinedContent += `${doc.content}\n\n\n`;
    });
    const element = document.createElement("a");
    const file = new Blob([combinedContent], { type: "text/plain;charset=utf-8" });
    element.href = URL.createObjectURL(file);
    element.download = `respaldo-entrenamiento-ia-${new Date().toISOString().split("T")[0]}.txt`;
    document.body.appendChild(element);
    element.click();
    document.body.removeChild(element);
    toast.success("Respaldo completo de lecciones descargado");
  };

  const fetchAdsDocs = async () => {
    setAdsDocsLoading(true);
    try {
      const token = localStorage.getItem("token");
      const branchId = localStorage.getItem("currentBranchId") || "";
      const res = await fetch(`${API}/ai-agent/ads-copilot/documents${branchId ? `?branchId=${branchId}` : ""}`, {
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (res.ok) {
        const data = await res.json();
        setAdsDocs(data || []);
      }
    } catch (e) {
      console.error("Error fetching ads docs:", e);
    } finally {
      setAdsDocsLoading(false);
    }
  };

  const captureFrame = (stream: MediaStream): Promise<string | null> => {
    return new Promise((resolve) => {
      const videoTracks = stream.getVideoTracks();
      if (videoTracks.length === 0 || videoTracks[0].readyState === "ended") {
        resolve(null);
        return;
      }

      const video = document.createElement("video");
      video.srcObject = stream;
      video.muted = true;
      video.playsInline = true;

      video.onloadedmetadata = () => {
        video.play().then(() => {
          const canvas = document.createElement("canvas");
          canvas.width = video.videoWidth || 640;
          canvas.height = video.videoHeight || 360;
          
          const ctx = canvas.getContext("2d");
          if (ctx) {
            ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
            const dataUrl = canvas.toDataURL("image/jpeg", 0.6); // 60% quality jpeg
            resolve(dataUrl);
          } else {
            resolve(null);
          }
          video.pause();
          video.srcObject = null;
        }).catch(() => {
          resolve(null);
        });
      };
      video.onerror = () => {
        resolve(null);
      };
    });
  };

  const startRecording = async () => {
    if (!lessonTitle.trim()) {
      toast.error("Por favor ingresa un título para la lección");
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getDisplayMedia({
        video: true,
        audio: {
          echoCancellation: false,
          noiseSuppression: false,
          autoGainControl: false,
        }
      });

      const audioTracks = stream.getAudioTracks();
      if (audioTracks.length === 0) {
        stream.getTracks().forEach((t: any) => t.stop());
        toast.error("¡Error!: no seleccionaste la casilla 'compartir audio de la pestaña/sistema'. Vuelve a intentarlo.");
        return;
      }

      streamRef.current = stream;
      setRecording(true);
      setLiveTranscription("");
      setCapturedScreenshots([]);
      recordingStartTimeRef.current = Date.now();
      setTranscriptionStats({ total: 0, success: 0, failed: 0, failedList: [] });
      localStorage.setItem("syncro_recording_active", "true");
      if (typeof window !== "undefined") {
        window.dispatchEvent(new Event("syncro_session_activity"));
      }

      const audioStream = new MediaStream(audioTracks);
      // Keep the video tracks alive during recording for screen capture feed
      // stream.getVideoTracks().forEach((track: any) => track.stop());

      let chunkIndex = 1;

      const recordNextChunk = () => {
        if (!streamRef.current || streamRef.current.getAudioTracks()[0].readyState === "ended") {
          return;
        }

        const mediaRecorder = new MediaRecorder(audioStream, {
          mimeType: 'audio/webm;codecs=opus'
        });
        mediaRecorderRef.current = mediaRecorder;

        mediaRecorder.ondataavailable = async (event) => {
          if (event.data && event.data.size > 0) {
            const currentChunkIndex = chunkIndex++;
            // Calculate timestamp (in seconds) from start of recording
            const elapsedSeconds = Math.round((Date.now() - recordingStartTimeRef.current) / 1000);
            const chunkStartSeconds = Math.max(0, elapsedSeconds - 15);
            setTranscriptionStats(prev => ({ ...prev, total: prev.total + 1 }));

            if (streamRef.current) {
              captureFrame(streamRef.current).then((frameBase64) => {
                if (frameBase64) {
                  setCapturedScreenshots((prev) => [...prev, { ts: chunkStartSeconds, data: frameBase64 }]);
                }
              });
            }

            const reader = new FileReader();
            reader.onloadend = async () => {
              const base64data = reader.result as string;
              const tsLabel = `[${Math.floor(chunkStartSeconds / 60)}:${String(chunkStartSeconds % 60).padStart(2, '0')}]`;
              try {
                const token = localStorage.getItem("token");
                const res = await fetch(`${API}/ai-agent/ads-copilot/transcribe-chunk`, {
                  method: "POST",
                  headers: {
                    "Content-Type": "application/json",
                    "Authorization": `Bearer ${token}`
                  },
                  body: JSON.stringify({
                    audio: base64data,
                    format: "webm"
                  })
                });
                if (res.ok) {
                  const data = await res.json();
                  if (data.text && data.text.trim()) {
                    setLiveTranscription(prev => {
                      const current = prev.trim();
                      // Prepend timestamp label to each chunk for temporal alignment
                      const timestampedChunk = `${tsLabel} ${data.text.trim()}`;
                      return current ? `${current}\n${timestampedChunk}` : timestampedChunk;
                    });
                    setTranscriptionStats(prev => ({ ...prev, success: prev.success + 1 }));
                    toast.success(`Fragmento de video ${currentChunkIndex} procesado`);
                  } else {
                    const errMsg = data.error || "Formato de respuesta incorrecto";
                    console.error("Error transcribiendo fragmento:", errMsg);
                    setTranscriptionStats(prev => ({ 
                      ...prev, 
                      failed: prev.failed + 1,
                      failedList: [...prev.failedList, currentChunkIndex]
                    }));
                    toast.error(`Error en fragmento ${currentChunkIndex}: ${errMsg}`);
                  }
                } else {
                  setTranscriptionStats(prev => ({ 
                    ...prev, 
                    failed: prev.failed + 1,
                    failedList: [...prev.failedList, currentChunkIndex]
                  }));
                  toast.error(`Error del servidor al procesar fragmento ${currentChunkIndex}`);
                }
              } catch (e: any) {
                console.error("Error transcribiendo fragmento:", e);
                setTranscriptionStats(prev => ({ 
                  ...prev, 
                  failed: prev.failed + 1,
                  failedList: [...prev.failedList, currentChunkIndex]
                }));
                toast.error(`Error de red en fragmento ${currentChunkIndex}`);
              }
            };
            reader.readAsDataURL(event.data);
          }
        };

        mediaRecorder.start();

        // Record chunks of 15 seconds
        chunkTimeoutRef.current = setTimeout(() => {
          if (mediaRecorder.state !== "inactive") {
            mediaRecorder.stop();
          }
          recordNextChunk();
        }, 15000);
      };

      recordNextChunk();
      toast.success("Captura de audio iniciada. ¡Reproduce el video en la pestaña compartida!");

      audioTracks[0].onended = () => {
        stopRecording();
      };

    } catch (err: any) {
      console.error(err);
      toast.error("No se pudo iniciar la captura de pantalla: " + err.message);
    }
  };

  const stopRecording = () => {
    if (chunkTimeoutRef.current) {
      clearTimeout(chunkTimeoutRef.current);
      chunkTimeoutRef.current = null;
    }
    if (mediaRecorderRef.current && mediaRecorderRef.current.state !== "inactive") {
      mediaRecorderRef.current.stop();
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((track: any) => track.stop());
      streamRef.current = null;
    }
    setRecording(false);
    toast.info("Grabación de video detenida.");
    localStorage.removeItem("syncro_recording_active");
    if (typeof window !== "undefined") {
      window.dispatchEvent(new Event("syncro_session_activity"));
    }
  };

  const saveLesson = async () => {
    if (!lessonTitle.trim()) {
      toast.error("Por favor ingresa un título para la lección");
      return;
    }
    if (!liveTranscription.trim()) {
      toast.error("No hay texto transcrito para guardar");
      return;
    }

    const toastId = toast.loading("Analizando e interpretando la lección con inteligencia artificial...");

    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/ai-agent/ads-copilot/documents`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          title: lessonTitle.trim(),
          content: liveTranscription.trim(),
          sourceType: "VIDEO_TRANSCRIPT",
          branchId: localStorage.getItem("currentBranchId") || null,
          screenshots: capturedScreenshots.map(s => ({ ts: s.ts, data: s.data }))
        })
      });

      if (res.ok) {
        toast.success("Lección estructurada y guardada en el cerebro de la IA", { id: toastId });
        setLessonTitle("");
        setLiveTranscription("");
        setCapturedScreenshots([]);
        localStorage.removeItem("syncro_ads_draft_title");
        localStorage.removeItem("syncro_ads_draft_content");
        fetchAdsDocs();
      } else {
        toast.error("Error al guardar la lección", { id: toastId });
      }
    } catch (err) {
      toast.error("Error de conexión", { id: toastId });
    }
  };

  const deleteAdsDoc = async (id: string) => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/ai-agent/ads-copilot/documents?id=${id}`, {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (res.ok) {
        toast.success("Lección eliminada de la base de conocimientos");
        fetchAdsDocs();
      } else {
        toast.error("Error al eliminar la lección");
      }
    } catch (e) {
      toast.error("Error de conexión");
    }
  };

  const updateAdsDoc = async () => {
    if (!editingDoc) return;
    if (!editDocTitle.trim()) {
      toast.error("Por favor ingresa un título");
      return;
    }
    if (!editDocContent.trim()) {
      toast.error("Por favor ingresa el contenido");
      return;
    }

    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/ai-agent/ads-copilot/documents/${editingDoc.id}`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({
          title: editDocTitle.trim(),
          content: editDocContent.trim()
        })
      });

      if (res.ok) {
        toast.success("Lección modificada con éxito");
        setEditDocDialogOpen(false);
        setEditingDoc(null);
        fetchAdsDocs();
      } else {
        toast.error("Error al modificar la lección");
      }
    } catch (err) {
      toast.error("Error de conexión al servidor");
    }
  };

  const fetchBranches = async () => {
    try {
      const branchesRes = await fetch(`${API}/branches`, {
        headers: { "Authorization": `Bearer ${localStorage.getItem("token")}` }
      });
      if(branchesRes.ok) {
        const bData = await branchesRes.json();
        setSucursales(bData);
      }
    } catch (error) {
      console.error("Error fetching branches:", error);
    }
  };

  const [usuarios, setUsuarios] = useState<any[]>([]);
  const [createUserOpen, setCreateUserOpen] = useState(false);
  const [newUser, setNewUser] = useState({
    name: "", email: "", password: "", role: "Rol Personalizado", privileges: [] as string[], branchIds: [] as string[]
  });
  const [editUserOpen, setEditUserOpen] = useState(false);
  const [editUser, setEditUser] = useState({
    id: "", name: "", email: "", role: "Cajero", privileges: [] as string[], branchIds: [] as string[]
  });

  const AVAILABLE_PRIVILEGES = [
    { id: "dashboard", label: "Dashboard" },
    { id: "pos", label: "Punto de venta" },
    { id: "productos", label: "Gestión de productos" },
    { id: "inventario", label: "Inventario" },
    { id: "proveedores", label: "Proveedores" },
    { id: "reportes", label: "Reportes" },
    { id: "clientes", label: "Clientes" },
    { id: "contabilidad", label: "Contabilidad" },
    { id: "historial", label: "Historial" },
    { id: "configuracion", label: "Configuración" },
    ...(hasGym ? [{ id: "gimnasio", label: "Gimnasio" }] : []),
  ];

  const [userToDelete, setUserToDelete] = useState<any | null>(null);
  const [deletingUser, setDeletingUser] = useState(false);
  const [myUserId, setMyUserId] = useState<string | null>(null);
  useEffect(() => {
    try { setMyUserId(JSON.parse(localStorage.getItem("user") || sessionStorage.getItem("user") || "null")?.id ?? null); } catch { /* ignore */ }
  }, []);
  const fetchUsers = async () => {
    try {
      const usersRes = await fetch(`${API}/users`, {
        headers: { "Authorization": `Bearer ${localStorage.getItem("token")}` }
      });
      if(usersRes.ok) {
        const uData = await usersRes.json();
        setUsuarios(uData);
      }
    } catch (e) {
      console.error("Error fetching users:", e);
    }
  };

  // Fetch settings and session on mount
  React.useEffect(() => {
    const fetchData = async () => {
      // Fetch settings
      try {
        const settingsRes = await fetch(`${API}/settings`, {
          headers: { "Authorization": `Bearer ${localStorage.getItem("token")}` }
        });
        if (settingsRes.ok) {
          const data = await settingsRes.json();
          if (data) {
            setNegocio({
              businessName: data.businessName || "Syncro POS",
              businessIcon: data.businessIcon || "IconInnerShadowTop",
              ruc: data.ruc || "",
              address: data.address || "",
              phone: data.phone || "",
              email: data.email || "",
              website: data.website || "",
              currency: data.currency || "USD",
              country: data.country || "Venezuela",
            });
            setIva({ rate: String(data.taxRate ?? "16"), enabled: data.taxEnabled !== false, igtfRate: String(data.igtfRate ?? "3") });
            setReceiptFooter(data.receiptFooter || "Gracias por su compra. Vuelva pronto.");
            if (Array.isArray(data.paymentMethods) && data.paymentMethods.length > 0) {
              setPaymentMethods(data.paymentMethods.map((p: any, idx: number) => ({ id: idx + 1, ...p })));
            }
            setPosConfig({
              requireClient: data.requireClient || false,
              printOnSale: data.printOnSale !== false,
              lowStockAlert: String(data.lowStockAlert || "5"),
              allowNegativeStock: data.allowNegativeStock || false,
              blindShiftClose: data.blindShiftClose !== false,
            });
            setAutoBag(readAutoBag(data.autoBag));
            setPrintConfig({
              defaultPrinter: data.defaultPrinter || "",
              paperWidth: String(data.paperWidth || "80"),
              copiesPerSale: String(data.copiesPerSale || "1"),
            });
            setPagoMovil({
              bank: data.pagoMovilBank || "",
              id: data.pagoMovilId || "",
              phone: data.pagoMovilPhone || "",
              enabled: data.pagoMovilEnabled || false,
            });
            setBinance({
              binanceId: data.binanceId || "",
              email: data.binanceEmail || "",
              enabled: data.binanceEnabled || false,
            });
            setZinli({
              email: data.zinliEmail || "",
              enabled: data.zinliEnabled || false,
            });
            setPaypal({
              email: data.paypalEmail || "",
              enabled: data.paypalEnabled || false,
            });
            setHasDiscountPin(!!data.hasDiscountPin);
            if (data.pinPermissions) {
              setPinPermissions(typeof data.pinPermissions === 'string' ? JSON.parse(data.pinPermissions) : data.pinPermissions);
            }
            setSyncroCreditMaxInstallments(data.syncroCreditMaxInstallments ?? 3);
            setSyncroCreditFrequencyDays(data.syncroCreditFrequencyDays ?? 15);
            setSyncroCreditLimits({ initial: data.syncroCreditInitialLimit ?? 30, max: data.syncroCreditMaxLimit ?? 200, step: data.syncroCreditLimitStep ?? 10 });
            setSyncroCreditVisible(data.syncroCreditVisible ?? true);
            setScPromo({ title: data.syncroCreditPromoTitle || "", text: data.syncroCreditPromoText || "" });
            setScRate(["eur", "cop", "custom"].includes(data.syncroCreditRate) ? data.syncroCreditRate : "usd");
            setScCustomRate(data.syncroCreditRateCustom ? String(data.syncroCreditRateCustom) : "");
            setLateFees(readLateFees(data.syncroCreditLateFees));
            setBizLogo(data.businessLogo || null);
            setScRates(creditRates(data));
            setWhatsappBotEnabled(data.whatsappBotEnabled || false);
            setWhatsappAuthorizedPhones(data.whatsappAuthorizedPhones || []);
            setWhatsappAlerts(readWhatsAppAlerts(data.whatsappAlerts));
            setDashboardConfig({
              salesGoal: String(data.salesGoal || "10000"),
              showSalesGoal: data.showSalesGoal !== undefined ? data.showSalesGoal : true,
              showNetMargin: data.showNetMargin !== undefined ? data.showNetMargin : true,
            });
            if (data.isSyncroVendor !== undefined) {
              setIsSyncroVendor(Boolean(data.isSyncroVendor));
              localStorage.setItem("isSyncroVendor", String(data.isSyncroVendor));
            } else {
              const localV = localStorage.getItem("isSyncroVendor");
              setIsSyncroVendor(localV === "true");
            }
            if (data.syncroVendorStoreName) setSyncroVendorStoreName(data.syncroVendorStoreName);
            if (data.syncroVendorCategory) setSyncroVendorCategory(data.syncroVendorCategory);
            if (data.syncroVendorPhone) setSyncroVendorPhone(data.syncroVendorPhone);
            if (data.syncroVendorBio) setSyncroVendorBio(data.syncroVendorBio);
            if (data.syncroAutoSync !== undefined) setSyncroAutoSync(Boolean(data.syncroAutoSync));
            if (data.syncroShopSectionTitle) setSyncroShopSectionTitle(data.syncroShopSectionTitle);
            if (data.syncroShopLocation) setSyncroShopLocation(data.syncroShopLocation);

            setBusinessType(data.businessType || "GENERAL");
            if (Array.isArray(data.enabledModules) && data.enabledModules.length > 0) {
              setEnabledModules(data.enabledModules);
            } else {
              const p = PRESET_DEFINITIONS[data.businessType] || PRESET_DEFINITIONS.GENERAL;
              setEnabledModules(p.modules);
            }
          }
        }
      } catch (err) {
        console.error("Error fetching settings:", err);
      }

      // Fetch session info
      try {
        const sessionRes = await fetch(`${API}/auth/session`);
        if (sessionRes.ok) {
          const sData = await sessionRes.json();
          console.log("Session info received:", sData);
          setSessionInfo(sData);
        } else {
          console.warn("Session request failed with status:", sessionRes.status);
        }
        await fetchBranches();
        await fetchUsers();
      } catch (error) {
        console.error("Error fetching initial data:", error);
      } finally {
        setLoading(false);
      }
    };
    fetchData();
  }, []);

  const handleSaveSyncroShopSettings = async (vendorActive: boolean) => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/settings`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", Authorization: `Bearer ${token}` },
        body: JSON.stringify({ isSyncroVendor: vendorActive }),
      });
      if (!res.ok) throw new Error();
      localStorage.setItem("isSyncroVendor", String(vendorActive));
      window.dispatchEvent(new Event("settingsUpdated"));
      toast.success(vendorActive ? "Tu tienda en Syncro Shop está activa." : "Tu tienda en Syncro Shop quedó desactivada.");
    } catch (e) {
      setIsSyncroVendor(!vendorActive);
      toast.error("No se pudo cambiar el estado de tu tienda. Intenta de nuevo.");
    }
  };

  useEffect(() => {
    console.log("ConfiguracionPage Section:", activeSection);
    if (activeSection === "ads_copilot") {
      fetchAdsDocs();
    }
  }, [activeSection]);

  const fetchWaStatus = useCallback(async () => {
    try {
      const res = await fetch(`${API}/whatsapp/bot-status`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      });
      if (!res.ok) { setWaStatus('ERROR'); return; }
      const data = await res.json();
      if (data.connected) {
        setWaStatus('CONNECTED');
        setWaQr(null);
        const phoneMatch = data.state?.match(/(\d{7,15})/);
        if (phoneMatch) setWaConnectedPhone(phoneMatch[1]);
      } else {
        setWaStatus('DISCONNECTED');
      }
    } catch { setWaStatus('ERROR'); }
  }, []);

  const fetchWaQr = useCallback(async () => {
    setWaQrLoading(true);
    try {
      const res = await fetch(`${API}/whatsapp/bot-qr`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      });
      if (!res.ok) { setWaStatus('ERROR'); return; }
      const data = await res.json();
      if (data.status === 'CONNECTED') {
        setWaStatus('CONNECTED');
        setWaQr(null);
        if (waPollingRef.current) clearInterval(waPollingRef.current);
        waPollingRef.current = setInterval(fetchWaStatus, 5000);
      } else if (data.status === 'QR' && data.qr) {
        setWaStatus('DISCONNECTED');
        setWaQr(data.qr);
      } else {
        setWaStatus('ERROR');
      }
    } catch { setWaStatus('ERROR'); }
    finally { setWaQrLoading(false); }
  }, [fetchWaStatus]);

  const disconnectWa = useCallback(async () => {
    try {
      await fetch(`${API}/whatsapp/bot-logout`, {
        method: 'POST',
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      });
      setWaStatus('DISCONNECTED');
      setWaQr(null);
      setWaConnectedPhone(null);
      toast.success('WhatsApp desconectado');
      fetchWaQr();
    } catch { toast.error('Error al desconectar'); }
  }, [fetchWaQr]);

  // Poll for QR / status when WhatsApp section is active
  useEffect(() => {
    if (activeSection !== 'whatsapp') {
      if (waPollingRef.current) { clearInterval(waPollingRef.current); waPollingRef.current = null; }
      return;
    }
    fetchWaStatus().then((res: any) => {
      // if not connected, immediately fetch QR
      if (waStatus !== 'CONNECTED') fetchWaQr();
    });
    // Poll status every 4 seconds while section is open
    waPollingRef.current = setInterval(async () => {
      const statusRes = await fetch(`${API}/whatsapp/bot-status`, {
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
      }).then(r => r.json()).catch(() => ({ connected: false }));
      if (statusRes.connected) {
        setWaStatus('CONNECTED');
        setWaQr(null);
        if (waPollingRef.current) { clearInterval(waPollingRef.current); waPollingRef.current = null; }
      }
    }, 4000);
    return () => { if (waPollingRef.current) { clearInterval(waPollingRef.current); waPollingRef.current = null; } };
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeSection]);

  const handleSave = async (section: string) => {
    try {
      let payload: any = {};

      if (section === "WhatsApp") {
        payload = {
          whatsappBotEnabled,
          whatsappAuthorizedPhones,
          whatsappAlerts,
        };
      } else {
        // General settings payload (all non-WhatsApp fields)
        payload = {
          businessName: negocio.businessName,
          businessIcon: negocio.businessIcon,
          ruc: negocio.ruc,
          address: negocio.address,
          phone: negocio.phone,
          email: negocio.email,
          website: negocio.website,
          currency: negocio.currency,
          country: negocio.country,
          taxRate: Number(iva.rate),
          taxEnabled: iva.enabled,
          igtfRate: Number(iva.igtfRate),
          receiptFooter,
          paymentMethods: paymentMethods.map(({ name, enabled }) => ({ name, enabled })),
          requireClient: posConfig.requireClient,
          printOnSale: posConfig.printOnSale,
          lowStockAlert: Number(posConfig.lowStockAlert) || 5,
          allowNegativeStock: posConfig.allowNegativeStock,
          blindShiftClose: posConfig.blindShiftClose,
          autoBag: autoBag.variantId ? autoBag : NO_AUTO_BAG,
          pagoMovilBank: pagoMovil.bank,
          pagoMovilId: pagoMovil.id,
          pagoMovilPhone: pagoMovil.phone,
          pagoMovilEnabled: pagoMovil.enabled,
          binanceId: binance.binanceId,
          binanceEmail: binance.email,
          binanceEnabled: binance.enabled,
          zinliEmail: zinli.email,
          zinliEnabled: zinli.enabled,
          paypalEmail: paypal.email,
          paypalEnabled: paypal.enabled,
          pinPermissions: pinPermissions, 
          syncroCreditMaxInstallments: Number(syncroCreditMaxInstallments) || 3,
          syncroCreditFrequencyDays: Number(syncroCreditFrequencyDays) || 15,
          syncroCreditInitialLimit: Math.max(1, Number(syncroCreditLimits.initial) || 30),
          syncroCreditMaxLimit: Math.max(Number(syncroCreditLimits.initial) || 30, Number(syncroCreditLimits.max) || 200),
          syncroCreditLimitStep: Math.max(0, Number(syncroCreditLimits.step) || 0),
          syncroCreditVisible,
          syncroCreditRate: scRate === "custom" && !(Number(scCustomRate) > 1) ? "usd" : scRate,
          syncroCreditRateCustom: Number(scCustomRate) > 1 ? Number(scCustomRate) : null,
          ...(hasLoans ? { syncroCreditLateFees: lateFees } : {}),
          salesGoal: Number(dashboardConfig.salesGoal) || 10000,
          showSalesGoal: !!dashboardConfig.showSalesGoal,
          showNetMargin: !!dashboardConfig.showNetMargin,
        };
      }

      const res = await fetch(`${API}/settings`, {
        method: "PUT",
        headers: { 
          "Content-Type": "application/json",
          "Authorization": `Bearer ${localStorage.getItem("token")}`
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        try {
          const cached = await readLocalCache<Record<string, any>>("pos-settings");
          await saveLocalCache("pos-settings", { ...(cached || {}), ...payload });
        } catch {}
        toast.success("Configuración guardada correctamente");
        window.dispatchEvent(new Event("settingsUpdated"));
      } else {
        toast.error("Error al guardar la configuración");
      }
    } catch (err) {
      toast.error("Error de conexión al servidor");
    }
  };

  const togglePayment = (id: number) => {
    setPaymentMethods(prev => prev.map(p => p.id === id ? { ...p, enabled: !p.enabled } : p));
  };

  const handleApplyPreset = (key: string) => {
    setBusinessType(key);
    const preset = PRESET_DEFINITIONS[key];
    if (preset) {
      setEnabledModules(preset.modules);
      toast.info(`Preset "${preset.title}" seleccionado`, {
        description: "Haz clic en 'guardar cambios' para aplicar esta plantilla a tu sistema.",
      });
    }
  };

  const handleToggleModule = (moduleId: string) => {
    const mod = ALL_MODULES.find((m) => m.id === moduleId);
    if (mod?.isCore) {
      toast.warning("Este módulo es esencial para el funcionamiento básico del sistema");
      return;
    }
    setEnabledModules((prev) =>
      prev.includes(moduleId)
        ? prev.filter((id) => id !== moduleId)
        : [...prev, moduleId]
    );
  };

  const handleSaveModules = async (newType?: string, newModules?: string[]) => {
    try {
      setSavingModules(true);
      const typeToSave = newType || businessType;
      const modulesToSave = newModules || enabledModules;
      const res = await fetch(`${API}/settings`, {
        method: "PUT",
        headers: {
          "Content-Type": "application/json",
          Authorization: `Bearer ${localStorage.getItem("token")}`,
        },
        body: JSON.stringify({
          businessType: typeToSave,
          enabledModules: modulesToSave,
        }),
      });

      if (!res.ok) {
        throw new Error("Error al guardar la configuración de módulos");
      }

      localStorage.setItem("businessType", typeToSave);
      localStorage.setItem("enabledModules", JSON.stringify(modulesToSave));
      window.dispatchEvent(new Event("settingsUpdated"));

      toast.success("¡Espacio de trabajo actualizado!", {
        description: "Tu menú y herramientas ahora se adaptan a tu negocio.",
      });
    } catch (e: any) {
      toast.error(e.message || "Error al actualizar módulos");
    } finally {
      setSavingModules(false);
    }
  };

  if (!mounted) return null;

  if (loading) {
    return (
      <div className="flex flex-col gap-6 p-4 lg:p-6 w-full animate-pulse">
        <div className="space-y-2">
          <Skeleton className="h-8 w-64" />
          <Skeleton className="h-4 w-96" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-[240px_1fr] gap-8">
          <div className="space-y-2">
            {[...Array(8)].map((_, i) => (
              <Skeleton key={i} className="h-10 w-full rounded-lg" />
            ))}
          </div>
          <div className="space-y-6">
            <div className="border rounded-xl p-8 space-y-6">
              <Skeleton className="h-8 w-1/3" />
              <div className="grid grid-cols-2 gap-6">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
              <Skeleton className="h-32 w-full" />
              <Skeleton className="h-10 w-48" />
            </div>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col lg:flex-row min-h-full">
      {/* LEFT NAV */}
      <aside className="w-full lg:w-64 shrink-0 border-r bg-muted/20 p-4 flex flex-col gap-1">
        <p className="text-xs font-semibold text-muted-foreground mb-3 px-2">Secciones</p>
        {SECTIONS.filter((x) => x.id !== "syncrocredit" || hasLoans).map(({ id, label, icon: Icon }) => (
          <button
            key={id}
            onClick={() => setActiveSection(id)}
            className={[
              "flex items-center gap-3 px-3 py-2.5 rounded-lg text-sm font-medium transition-all text-left w-full",
              activeSection === id
                ? "bg-primary text-primary-foreground shadow-md scale-[1.02]"
                : "text-muted-foreground hover:bg-muted hover:text-foreground",
            ].join(" ")}
          >
            <Icon size={16} />
            {label}
          </button>
        ))}
      </aside>

      {/* MAIN CONTENT */}
      <main className="min-w-0 flex-1 p-6">

        {/* ─── TIENDA SYNCRO SHOP ─── */}
        {activeSection === "syncroshop" && (
          <div className="max-w-3xl flex flex-col gap-6">
            <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
              <div>
                <h2 className="text-xl font-bold flex items-center gap-2">
                  <IconBuildingStore className="w-6 h-6 text-primary" />
                  Configuración de tienda online (Syncro Shop)
                </h2>
                <p className="text-sm text-muted-foreground mt-0.5">
                  Activa tu tienda y configura cómo te ven y te compran en Syncro Shop. Los productos se publican desde productos → todos los productos.
                </p>
              </div>

            </div>

            {/* Tarjeta Principal: ¿Desea ser vendedor? */}
            <Card className={cn("border transition-all shadow-sm", isSyncroVendor ? "border-primary/50 bg-card" : "border-border bg-muted/20")}>
              <CardHeader className="pb-4">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-3">
                    <div className={cn("p-3 rounded-xl", isSyncroVendor ? "bg-primary text-primary-foreground" : "bg-muted text-muted-foreground")}>
                      <IconBuildingStore className="w-6 h-6" />
                    </div>
                    <div>
                      <CardTitle className="text-base font-semibold">¿Desea ser vendedor en Syncro Shop?</CardTitle>
                      <CardDescription className="text-xs mt-0.5">
                        Activa tu tienda online pública en <span className="font-semibold text-primary">https://shop.syncroagencia.com</span> y habilita el módulo en el menú lateral.
                      </CardDescription>
                    </div>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    <Switch
                      checked={isSyncroVendor}
                      onCheckedChange={(checked) => {
                        setIsSyncroVendor(checked);
                        handleSaveSyncroShopSettings(checked);
                      }}
                      aria-label="Activar tienda en Syncro Shop"
                    />
                  </div>
                </div>
              </CardHeader>
              
              <CardContent className="pt-0 pb-6">
                <div className="p-4 rounded-xl border border-dashed border-muted-foreground/30 bg-background/50 flex flex-col gap-2">
                  <p className="text-sm text-muted-foreground">
                    💡 <strong className="text-foreground font-semibold">¿Por qué activar Syncro Shop?</strong> Al convertirte en vendedor, tus productos e inventario estarán disponibles para miles de clientes en vivo. Además, desbloquearás la gestión de pedidos en línea directamente desde tu POS.
                  </p>
                </div>
              </CardContent>
            </Card>

            {isSyncroVendor && <StoreProfileEditor />}
          </div>
        )}

        {/* ─── NEGOCIO ─── */}
        {activeSection === "negocio" && (
          <div className="max-w-2xl flex flex-col gap-6">
            <div><h2 className="text-xl font-bold">Información del negocio</h2><p className="text-sm text-muted-foreground">Datos generales que aparecerán en tus comprobantes y reportes.</p></div>
            <Card>
              <CardContent className="p-6 grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="flex flex-col gap-1.5">
                  <Label>Isotipo del negocio</Label>
                  <DropdownMenu>
                    <DropdownMenuTrigger asChild>
                      <Button variant="outline" className="w-full justify-between font-normal">
                        <span className="flex items-center gap-2">
                          {React.createElement(ICONS_MAP[negocio.businessIcon] || IconInnerShadowTop, { className: "size-4 text-primary" })}
                          {negocio.businessIcon === 'IconInnerShadowTop' && 'Original'}
                          {negocio.businessIcon === 'IconBuildingStore' && 'Tienda'}
                          {negocio.businessIcon === 'IconHexagon' && 'Global'}
                        </span>
                        <IconChevronDown size={14} className="text-muted-foreground" />
                      </Button>
                    </DropdownMenuTrigger>
                    <DropdownMenuContent align="start" className="w-[--radix-dropdown-menu-trigger-width]">
                      {[
                        { id: 'IconInnerShadowTop', label: "Original" },
                        { id: 'IconBuildingStore', label: "Tienda" },
                        { id: 'IconHexagon', label: "Global" },
                      ].map((item) => {
                        const ItemIcon = (ICONS_MAP[item.id] || IconInnerShadowTop) as any;
                        return (
                          <DropdownMenuItem key={item.id} onClick={() => setNegocio({ ...negocio, businessIcon: item.id })} className="gap-2 cursor-pointer">
                            <div className="flex size-6 items-center justify-center rounded-sm border bg-background">
                              <ItemIcon className="size-4 shrink-0 text-primary" />
                            </div>
                            {item.label}
                            {negocio.businessIcon === item.id && <IconCheck className="ml-auto size-4" />}
                          </DropdownMenuItem>
                        );
                      })}
                    </DropdownMenuContent>
                  </DropdownMenu>
                </div>
                <div className="flex flex-col gap-1.5 sm:col-span-2">
                  <Label>Logo del negocio</Label>
                  <div className="flex items-center gap-4 rounded-xl border p-3">
                    <div className="grid size-16 shrink-0 place-items-center overflow-hidden rounded-2xl border bg-muted">
                      {/* eslint-disable-next-line @next/next/no-img-element */}
                      {bizLogo ? <img src={bizLogo} alt="Logo" className="size-full object-cover" /> : <IconBuilding className="size-7 text-muted-foreground" />}
                    </div>
                    <div className="min-w-0 flex-1">
                      <p className="text-sm font-medium">{bizLogo ? "Así lo ven tus clientes" : "Sin logo"}</p>
                      <p className="text-xs text-muted-foreground">Aparece junto a cada compra en Syncro Credit. Cuadrado, de al menos 256 × 256 px.</p>
                    </div>
                    <div className="flex shrink-0 gap-2">
                      <Button variant="outline" size="sm" disabled={logoBusy} asChild>
                        <label className="cursor-pointer">
                          {logoBusy ? "Subiendo…" : bizLogo ? "Cambiar" : "Subir logo"}
                          <input type="file" accept="image/*" className="hidden" onChange={(e) => { const file = e.target.files?.[0]; e.target.value = ""; if (file) uploadLogo(file); }} />
                        </label>
                      </Button>
                      {bizLogo && <Button variant="ghost" size="sm" className="text-destructive" disabled={logoBusy} onClick={() => saveLogo(null).catch((e) => toast.error(e.message))}>Quitar</Button>}
                    </div>
                  </div>
                </div>
                {[
                  { field: "businessName", label: "Nombre del negocio", icon: IconBuilding, placeholder: "Syncro POS" },
                  { field: "ruc", label: "RUC / NIT / RFC", icon: IconReceipt, placeholder: "00000000000" },
                  { field: "phone", label: "Teléfono", icon: IconPhone, placeholder: "+1 (555) 000-0000" },
                  { field: "email", label: "Correo electrónico", icon: IconMail, placeholder: "contacto@negocio.com" },
                  { field: "website", label: "Sitio web", icon: IconWorld, placeholder: "www.minegocio.com" },
                  { field: "currency", label: "Moneda", icon: IconCash, placeholder: "USD" },
                ].map(({ field, label, icon: Icon, placeholder }) => (
                  <div key={field} className="flex flex-col gap-1.5">
                    <Label>{label}</Label>
                    <div className="relative">
                      <Icon size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <Input
                        className="pl-9"
                        placeholder={placeholder}
                        value={(negocio as any)[field] || ""}
                        onChange={e => setNegocio(prev => ({ ...prev, [field]: e.target.value }))}
                      />
                    </div>
                  </div>
                ))}
                
                <div className="flex flex-col gap-1.5">
                  <Label>País</Label>
                  <Select value={negocio.country} onValueChange={v => setNegocio({...negocio, country: v})}>
                    <SelectTrigger className="w-full">
                      <div className="flex items-center gap-3">
                        <IconMapPin size={15} className="text-muted-foreground" />
                        <SelectValue />
                      </div>
                    </SelectTrigger>
                    <SelectContent>
                      {VENEZUELA_STATES && ["Venezuela"].map(c => <SelectItem key={c} value={c}>{c}</SelectItem>)}
                    </SelectContent>
                  </Select>
                </div>
                <div className="sm:col-span-2 flex flex-col gap-1.5">
                  <Label>Dirección</Label>
                  <div className="relative">
                    <IconMapPin size={15} className="absolute left-3 top-3 text-muted-foreground" />
                    <Input className="pl-9" placeholder="Calle, ciudad, país" value={negocio.address || ""} onChange={e => setNegocio(prev => ({ ...prev, address: e.target.value }))} />
                  </div>
                </div>
              </CardContent>
            </Card>
            <Button className="self-start gap-2" onClick={() => handleSave("Negocio")}><IconDeviceFloppy size={16}/>Guardar cambios</Button>
          </div>
        )}



        {/* ─── FACTURACION ─── */}
        {activeSection === "facturacion" && (
          <div className="max-w-2xl flex flex-col gap-6">
            <div><h2 className="text-xl font-bold">Facturación e IVA</h2><p className="text-sm text-muted-foreground">Configura los impuestos y el formato de tus comprobantes.</p></div>
            <Card>
              <CardContent className="p-6 flex flex-col gap-5">
                <div className="flex justify-between items-center">
                  <div><p className="font-medium">IVA / impuesto sobre ventas</p><p className="text-sm text-muted-foreground">Aplicado automáticamente a cada venta</p></div>
                  <Badge className={iva.enabled ? "bg-green-600 text-white" : "bg-muted text-muted-foreground"} onClick={() => setIva(p => ({ ...p, enabled: !p.enabled }))} style={{ cursor: "pointer" }}>
                    {iva.enabled ? "Activo" : "Desactivado"}
                  </Badge>
                </div>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
                  <div className="flex flex-col gap-1.5">
                    <Label>Porcentaje de IVA (%)</Label>
                    <p className="text-xs text-muted-foreground mb-1">Aplica al monto base de la venta (ej: 16). Ajustar a 0 si no aplica.</p>
                    <Input type="number" value={iva.rate} onChange={e => setIva(p => ({ ...p, rate: e.target.value }))} />
                  </div>
                  <div className="flex flex-col gap-1.5">
                    <Label>Porcentaje de IGTF (%)</Label>
                    <p className="text-xs text-muted-foreground mb-1">Aplica al pago en efectivo moneda extranjera. Ajustar a 0 si no aplica.</p>
                    <Input type="number" value={iva.igtfRate} onChange={e => setIva(p => ({ ...p, igtfRate: e.target.value }))} />
                  </div>
                </div>
                <Separator />
                <div className="flex items-center justify-between gap-3 rounded-lg border bg-muted/30 px-4 py-3">
                  <p className="text-sm text-muted-foreground">El logo, los datos y el mensaje del comprobante se editan en el diseño de factura.</p>
                  <Button variant="outline" size="sm" className="shrink-0 gap-1.5" onClick={() => setActiveSection("factura")}><IconFileInvoice size={15} />Abrir</Button>
                </div>
                <div className="flex flex-col gap-1.5">
                  <Label>Prefijo de número de venta</Label>
                  <Input placeholder="Vta-" defaultValue="VTA-" className="max-w-xs" />
                  <p className="text-xs text-muted-foreground">Ej: VTA-0001, VTA-0002...</p>
                </div>
              </CardContent>
            </Card>
            <Button className="self-start gap-2" onClick={() => handleSave("Facturación")}><IconDeviceFloppy size={16}/>Guardar</Button>
          </div>
        )}

        {/* ─── DISEÑO DE FACTURA ─── */}
        {activeSection === "factura" && <InvoiceDesigner />}

        {/* ─── PAGOS ─── */}
        {activeSection === "pagos" && (
          <div className="max-w-2xl flex flex-col gap-6">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-xl font-bold">Métodos de pago</h2>
                <p className="text-sm text-muted-foreground">Activa o desactiva los métodos disponibles en el punto de venta.</p>
              </div>
              <Button className="gap-2" onClick={() => handleSave("Pagos")}><IconDeviceFloppy size={16}/>Guardar pagos</Button>
            </div>
            <Card>
              <CardContent className="p-6 flex flex-col gap-1">
                {paymentMethods.map(p => (
                  <div key={p.id} className="flex justify-between items-center py-3 border-b last:border-0">
                    <div className="flex items-center gap-3">
                      <IconCreditCard size={18} className="text-muted-foreground" />
                      <span className="font-medium text-sm">{p.name}</span>
                    </div>
                    <button
                      type="button"
                      onClick={() => togglePayment(p.id)}
                      className={["flex items-center gap-1.5 px-3 py-1 rounded-full text-xs font-semibold transition-colors", p.enabled ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" : "bg-muted text-muted-foreground"].join(" ")}
                    >
                      {p.enabled && <IconCheck size={12}/>}
                      {p.enabled ? "Habilitado" : "Deshabilitado"}
                    </button>
                  </div>
                ))}
              </CardContent>
            </Card>

            <Card>
              <CardContent className="p-6 flex flex-col gap-6">
                <div className="flex justify-between items-center mb-2">
                  <div className="flex items-center gap-3">
                    <div className="size-10 rounded-xl bg-blue-600/10 flex items-center justify-center text-blue-600">
                      <IconDevices size={20} />
                    </div>
                    <div>
                      <p className="font-bold">Pago móvil</p>
                      <p className="text-xs text-muted-foreground">Datos que verá el cliente para transferir</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setPagoMovil(p => ({ ...p, enabled: !p.enabled }))}
                    className={cn("w-11 h-6 rounded-full transition-colors relative", pagoMovil.enabled ? "bg-primary" : "bg-muted")}
                  >
                    <div className={cn("absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all", pagoMovil.enabled ? "left-5" : "left-0.5")} />
                  </button>
                </div>

                <div className={cn("grid grid-cols-1 md:grid-cols-3 gap-4 transition-all duration-300", !pagoMovil.enabled && "opacity-40 pointer-events-none")}>
                  <div className="space-y-1.5">
                    <Label className="text-[10px] font-bold text-muted-foreground">Banco</Label>
                    <Input 
                      placeholder="Ej. Banesco" 
                      value={pagoMovil.bank} 
                      onChange={e => setPagoMovil({...pagoMovil, bank: e.target.value})} 
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[10px] font-bold text-muted-foreground">Cédula / RIF</Label>
                    <Input 
                      placeholder="V-12345678" 
                      value={pagoMovil.id} 
                      onChange={e => setPagoMovil({...pagoMovil, id: e.target.value})} 
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[10px] font-bold text-muted-foreground">Teléfono</Label>
                    <Input 
                      placeholder="0412 1234567" 
                      value={pagoMovil.phone} 
                      onChange={e => setPagoMovil({...pagoMovil, phone: e.target.value})} 
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* ─── BINANCE ─── */}
            <Card>
              <CardContent className="p-6 flex flex-col gap-6">
                <div className="flex justify-between items-center mb-2">
                  <div className="flex items-center gap-3">
                    <div className="size-10 rounded-xl bg-yellow-500/10 flex items-center justify-center text-yellow-600">
                      <IconHexagon size={20} />
                    </div>
                    <div>
                      <p className="font-bold">Binance pay</p>
                      <p className="text-xs text-muted-foreground">Recibe criptomonedas directamente</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setBinance(p => ({ ...p, enabled: !p.enabled }))}
                    className={cn("w-11 h-6 rounded-full transition-colors relative", binance.enabled ? "bg-yellow-500" : "bg-muted")}
                  >
                    <div className={cn("absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all", binance.enabled ? "left-5" : "left-0.5")} />
                  </button>
                </div>

                <div className={cn("grid grid-cols-1 md:grid-cols-2 gap-4 transition-all duration-300", !binance.enabled && "opacity-40 pointer-events-none")}>
                  <div className="space-y-1.5">
                    <Label className="text-[10px] font-bold text-muted-foreground">Binance ID</Label>
                    <Input 
                      placeholder="Ej. 123456789" 
                      value={binance.binanceId} 
                      onChange={e => setBinance({...binance, binanceId: e.target.value})} 
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[10px] font-bold text-muted-foreground">Correo de la cuenta</Label>
                    <Input 
                      placeholder="ali@binance.com" 
                      value={binance.email} 
                      onChange={e => setBinance({...binance, email: e.target.value})} 
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* ─── ZINLI ─── */}
            <Card>
              <CardContent className="p-6 flex flex-col gap-6">
                <div className="flex justify-between items-center mb-2">
                  <div className="flex items-center gap-3">
                    <div className="size-10 rounded-xl bg-purple-500/10 flex items-center justify-center text-purple-600">
                      <IconWorld size={20} />
                    </div>
                    <div>
                      <p className="font-bold">Zinli</p>
                      <p className="text-xs text-muted-foreground">Billetera digital panameña</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setZinli(p => ({ ...p, enabled: !p.enabled }))}
                    className={cn("w-11 h-6 rounded-full transition-colors relative", zinli.enabled ? "bg-purple-600" : "bg-muted")}
                  >
                    <div className={cn("absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all", zinli.enabled ? "left-5" : "left-0.5")} />
                  </button>
                </div>

                <div className={cn("grid grid-cols-1 gap-4 transition-all duration-300", !zinli.enabled && "opacity-40 pointer-events-none")}>
                  <div className="space-y-1.5">
                    <Label className="text-[10px] font-bold text-muted-foreground">Correo Zinli</Label>
                    <Input 
                      placeholder="tienda@zinli.com" 
                      value={zinli.email} 
                      onChange={e => setZinli({...zinli, email: e.target.value})} 
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            {/* ─── PAYPAL ─── */}
            <Card>
              <CardContent className="p-6 flex flex-col gap-6">
                <div className="flex justify-between items-center mb-2">
                  <div className="flex items-center gap-3">
                    <div className="size-10 rounded-xl bg-blue-700/10 flex items-center justify-center text-blue-800">
                      <IconBuilding size={20} />
                    </div>
                    <div>
                      <p className="font-bold">PayPal</p>
                      <p className="text-xs text-muted-foreground">Pagos internacionales</p>
                    </div>
                  </div>
                  <button
                    onClick={() => setPaypal(p => ({ ...p, enabled: !p.enabled }))}
                    className={cn("w-11 h-6 rounded-full transition-colors relative", paypal.enabled ? "bg-blue-800" : "bg-muted")}
                  >
                    <div className={cn("absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all", paypal.enabled ? "left-5" : "left-0.5")} />
                  </button>
                </div>

                <div className={cn("grid grid-cols-1 gap-4 transition-all duration-300", !paypal.enabled && "opacity-40 pointer-events-none")}>
                  <div className="space-y-1.5">
                    <Label className="text-[10px] font-bold text-muted-foreground">Correo PayPal</Label>
                    <Input 
                      placeholder="pagos@negocio.com" 
                      value={paypal.email} 
                      onChange={e => setPaypal({...paypal, email: e.target.value})} 
                    />
                  </div>
                </div>
              </CardContent>
            </Card>

            <Button className="self-start gap-2" onClick={() => handleSave("Pagos")}><IconDeviceFloppy size={16}/>Guardar configuración de pagos</Button>
          </div>
        )}

        {/* ─── SYNCRO CREDIT (PWA) ─── */}
        {/* Fiado (store credit, the shop's notebook) for every business; Syncro Credit (cash loans app) with the module */}
        {((activeSection === "syncrocredit" && hasLoans) || activeSection === "fiado") && (() => {
          const isFiado = activeSection === "fiado";
          const freqPresets = [
            { days: 7, label: "Semanal" },
            { days: 15, label: "Quincenal" },
            { days: 30, label: "Mensual" },
          ];
          const freq = Number(syncroCreditFrequencyDays) || 15;
          const maxInst = Math.max(1, Number(syncroCreditMaxInstallments) || 1);
          const exampleTotal = 30;
          const freqText = freq === 7 ? "semanales" : freq === 15 ? "quincenales" : freq === 30 ? "mensuales" : `cada ${freq} días`;
          const methods = [
            { on: pagoMovil.enabled, label: "Pago móvil", detail: pagoMovil.enabled ? [pagoMovil.bank, pagoMovil.id, pagoMovil.phone].filter(Boolean).join(" · ") || "Faltan los datos" : "Desactivado" },
            { on: binance.enabled, label: "Binance Pay", detail: binance.enabled ? binance.binanceId || binance.email || "Faltan los datos" : "Desactivado" },
            { on: zinli.enabled, label: "Zinli", detail: zinli.enabled ? zinli.email || "Faltan los datos" : "Desactivado" },
            { on: paypal.enabled, label: "PayPal", detail: paypal.enabled ? paypal.email || "Faltan los datos" : "Desactivado" },
          ];
          return (
            <div className="max-w-2xl flex flex-col gap-6">
              <div>
                <h2 className="text-xl font-bold">{isFiado ? "Fiado (crédito en tienda)" : "Syncro Credit (préstamos)"}</h2>
                <p className="text-sm text-muted-foreground">
                  {isFiado
                    ? "Lo que tus clientes se llevan y pagan después. Se lleva en Clientes → Créditos y se cobra en tu caja, como una libreta."
                    : "La app de préstamos en efectivo: tus anuncios, cómo te pagan las cuotas y los recargos por atraso."}
                </p>
              </div>

              {!isFiado && <>
              {/* Presence */}
              <Card>
                <CardContent className="p-6">
                  <div className="flex items-start justify-between gap-4">
                    <div>
                      <p className="font-semibold">Mostrar mis anuncios en Syncro Credit</p>
                      <p className="text-xs text-muted-foreground mt-1 max-w-md">
                        Tus ofertas de préstamo aparecen en la app. Si lo apagas dejan de verse, pero quien ya tiene un préstamo
                        contigo sigue viendo sus cuotas y pagándolas.
                      </p>
                    </div>
                    <Switch checked={syncroCreditVisible} onCheckedChange={setSyncroCreditVisible} aria-label="Mostrar mi negocio en Syncro Credit" />
                  </div>
                </CardContent>
              </Card>

              </>}

              {isFiado && <>
              {/* Installments */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base font-semibold">Cuotas</CardTitle>
                  <CardDescription>Cómo se reparte lo que el cliente se lleva fiado.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-5">
                  <div className="space-y-2">
                    <Label className="text-xs font-semibold">Cada cuánto paga el cliente</Label>
                    <div className="flex flex-wrap items-center gap-2">
                      {freqPresets.map((p) => (
                        <Button key={p.days} type="button" size="sm" variant={freq === p.days ? "default" : "outline"} onClick={() => setSyncroCreditFrequencyDays(p.days)}>
                          {p.label} <span className="ml-1 opacity-70">{p.days} d</span>
                        </Button>
                      ))}
                      <div className="flex items-center gap-2 pl-1">
                        <span className="text-xs text-muted-foreground">Otro:</span>
                        <Input type="number" min={1} max={90} value={syncroCreditFrequencyDays} onChange={(e) => setSyncroCreditFrequencyDays(Number(e.target.value))} className="w-20 text-center font-mono" />
                        <span className="text-xs text-muted-foreground">días</span>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs font-semibold">Máximo de cuotas por compra</Label>
                    <div className="flex flex-wrap gap-2">
                      {[1, 2, 3, 4, 6, 8, 12].map((n) => (
                        <Button key={n} type="button" size="sm" variant={maxInst === n ? "default" : "outline"} className="min-w-10" onClick={() => setSyncroCreditMaxInstallments(n)}>{n}</Button>
                      ))}
                      <Input type="number" min={1} max={24} value={syncroCreditMaxInstallments} onChange={(e) => setSyncroCreditMaxInstallments(Number(e.target.value))} className="w-20 text-center font-mono" />
                    </div>
                  </div>
                  <p className="rounded-lg bg-muted px-3 py-2.5 text-xs text-muted-foreground">
                    Ejemplo: una compra de <b className="text-foreground">${exampleTotal}</b> en {maxInst} cuota{maxInst > 1 ? "s" : ""} {maxInst > 1 ? freqText : ""} serían{" "}
                    <b className="text-foreground">${(exampleTotal / maxInst).toFixed(2)}</b>{maxInst > 1 ? ` cada ${freq} días` : ` en ${freq} días`}.
                  </p>
                </CardContent>
              </Card>

              {/* Limits */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base font-semibold">Límite de fiado</CardTitle>
                  <CardDescription>Cuánto le fías a un cliente nuevo y cómo crece si paga a tiempo.</CardDescription>
                </CardHeader>
                <CardContent className="divide-y divide-border/60">
                  {[
                    { k: "initial" as const, label: "Límite inicial ($)", desc: "Con cuánto fiado empieza un cliente nuevo" },
                    { k: "step" as const, label: "Aumento por pago a tiempo ($)", desc: "Cuánto sube el límite cada vez que salda una deuda a tiempo" },
                    { k: "max" as const, label: "Límite máximo ($)", desc: "Hasta dónde puede subir el límite automáticamente" },
                  ].map((r) => (
                    <div key={r.k} className="flex items-center justify-between gap-4 py-3">
                      <div><p className="text-sm font-medium">{r.label}</p><p className="text-xs text-muted-foreground">{r.desc}</p></div>
                      <Input type="number" min={0} value={syncroCreditLimits[r.k]} onChange={(e) => setSyncroCreditLimits((p) => ({ ...p, [r.k]: Number(e.target.value) }))} className="w-24 text-center font-mono font-bold" />
                    </div>
                  ))}
                  <p className="pt-3 text-xs text-muted-foreground">En la caja, la cajera solo puede fiar hasta el límite inicial. Para dar otro límite hace falta el PIN de supervisor.</p>
                </CardContent>
              </Card>

              </>}

              {!isFiado && <>
              {/* Late installments: grace, fees, late interest, the business's own charges, cap */}
              <LateFeesSettings value={lateFees} onChange={setLateFees} />

              {/* The rate the app uses to tell the client how much to transfer */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base font-semibold">Tasa para pagar</CardTitle>
                  <CardDescription>Con qué tasa la app le calcula al cliente cuánto transferir por su cuota.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="grid gap-2 sm:grid-cols-2 xl:grid-cols-4">
                    {([
                      { k: "usd", t: "Dólar BCV", d: "Bolívares a la tasa del dólar", v: scRates.usd ? `${scRates.usd.toFixed(2)} Bs = $1` : "Sin tasa" },
                      { k: "eur", t: "Euro BCV", d: "Bolívares a la tasa del euro", v: scRates.eur ? `${scRates.eur.toFixed(2)} Bs = €1` : "Sin tasa" },
                      { k: "cop", t: "Pesos (COP)", d: "Para comercios del Táchira", v: scRates.cop ? `${scRates.cop.toFixed(0)} COP = $1` : "Sin tasa" },
                      { k: "custom", t: "Personalizada", d: "Tu propia tasa en bolívares", v: Number(scCustomRate) > 1 ? `${Number(scCustomRate).toFixed(2)} Bs = $1` : "Escríbela abajo" },
                    ] as const).map((o) => (
                      <button key={o.k} type="button" onClick={() => setScRate(o.k)} className={cn("rounded-xl border-2 p-3 text-left transition", scRate === o.k ? "border-primary bg-primary/5" : "border-border hover:bg-muted/50")}>
                        <p className="text-sm font-semibold">{o.t}</p>
                        <p className="text-xs text-muted-foreground">{o.d}</p>
                        <p className="mt-1.5 text-xs font-semibold tabular-nums">{o.v}</p>
                      </button>
                    ))}
                  </div>
                  {scRate === "custom" && (
                    <div className="flex flex-wrap items-center justify-between gap-3 rounded-lg border p-3">
                      <div>
                        <p className="text-sm font-medium">Tu tasa</p>
                        <p className="text-xs text-muted-foreground">Bolívares por cada dólar. La app la usa para todos los pagos de cuotas y préstamos; cámbiala cuando quieras.</p>
                      </div>
                      <div className="flex items-center gap-1.5">
                        <Input type="number" min={1} step="any" inputMode="decimal" value={scCustomRate} onChange={(e) => setScCustomRate(e.target.value)} placeholder={scRates.usd ? scRates.usd.toFixed(2) : "0.00"} className="w-32 text-center font-mono font-bold" aria-label="Tasa personalizada en bolívares por dólar" />
                        <span className="text-sm text-muted-foreground">Bs = $1</span>
                      </div>
                    </div>
                  )}
                  {((scRate === "eur" && !scRates.eur) || (scRate === "cop" && !scRates.cop) || (scRate === "custom" && !(Number(scCustomRate) > 1))) && (
                    <p className="rounded-lg bg-primary/5 px-3 py-2 text-xs text-primary">
                      {scRate === "custom" ? "Escribe tu tasa: mientras no esté, la app usará la del dólar BCV." : "Esa tasa no está cargada todavía: mientras tanto la app usará la del dólar BCV. Actualízala con el botón de tasas del encabezado."}
                    </p>
                  )}
                </CardContent>
              </Card>

              {/* How they pay */}
              <Card>
                <CardHeader className="pb-2">
                  <CardTitle className="text-base font-semibold">Cómo te pagan desde la app</CardTitle>
                  <CardDescription>Son los datos de “Métodos de pago”: tus clientes ven exactamente estos al pagar una cuota.</CardDescription>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="divide-y rounded-lg border">
                    {methods.map((m) => (
                      <div key={m.label} className="flex items-center justify-between gap-3 px-3 py-2.5">
                        <div className="min-w-0">
                          <p className="text-sm font-medium">{m.label}</p>
                          <p className="truncate text-xs text-muted-foreground">{m.detail}</p>
                        </div>
                        <span className={cn("shrink-0 rounded-full px-2 py-0.5 text-[11px] font-semibold", m.on ? "bg-green-100 text-green-700 dark:bg-green-900/30 dark:text-green-400" : "bg-muted text-muted-foreground")}>{m.on ? "Visible" : "Oculto"}</span>
                      </div>
                    ))}
                  </div>
                  <Button type="button" variant="outline" size="sm" onClick={() => setActiveSection("pagos")}>Editar en Métodos de pago</Button>
                </CardContent>
              </Card>

              </>}

              <Button className="self-start gap-2" onClick={() => handleSave(isFiado ? "Fiado" : "Syncro Credit")}><IconDeviceFloppy size={16} />{isFiado ? "Guardar fiado" : "Guardar Syncro Credit"}</Button>
            </div>
          );
        })()}

        {/* ─── POS ─── */}
        {activeSection === "pos" && (
          <div className="max-w-2xl flex flex-col gap-6">
            <div><h2 className="text-xl font-bold">Punto de venta</h2><p className="text-sm text-muted-foreground">Ajusta el comportamiento del terminal de ventas.</p></div>
            <Card>
              <CardContent className="p-6 flex flex-col gap-1 divide-y">
                {[
                  { field: "requireClient", label: "Requerir cliente en cada venta", desc: "Obligatorio seleccionar un cliente antes de cobrar" },
                  { field: "printOnSale", label: "Imprimir comprobante automáticamente", desc: "Envía a impresión al completar la venta" },
                  { field: "allowNegativeStock", label: "Permitir venta con stock negativo", desc: "Vende aunque no quede inventario registrado" },
                  { field: "blindShiftClose", label: "🛡️ Arqueo ciego obligatorio para cajeros", desc: "Oculta el saldo esperado y las diferencias a los cajeros al cerrar caja para evitar manipulaciones. La auditoría solo la ve gerencia." },
                ].map(({ field, label, desc }) => (
                  <div key={field} className="flex justify-between items-center py-4">
                    <div><p className="font-medium text-sm">{label}</p><p className="text-xs text-muted-foreground">{desc}</p></div>
                    <button
                      onClick={() => setPosConfig(p => ({ ...p, [field]: !(p as any)[field] }))}
                      className={["w-11 h-6 rounded-full transition-colors relative", (posConfig as any)[field] ? "bg-primary" : "bg-muted"].join(" ")}
                    >
                      <div className={["absolute top-0.5 w-5 h-5 bg-white rounded-full shadow transition-all", (posConfig as any)[field] ? "left-5" : "left-0.5"].join(" ")} />
                    </button>
                  </div>
                ))}
                <AutoBagSettings value={autoBag} onChange={setAutoBag} />
                <div className="flex justify-between items-center py-4">
                  <div><p className="font-medium text-sm">Alerta de stock mínimo</p><p className="text-xs text-muted-foreground">Avisa cuando el stock baje de este número</p></div>
                  <Input type="number" value={posConfig.lowStockAlert} onChange={e => setPosConfig(p => ({ ...p, lowStockAlert: e.target.value }))} className="w-20 text-center" />
                </div>
                
                <Separator className="my-2" />
                
                <div>
                  <h3 className="text-sm font-bold text-primary mb-2">Configuración del dashboard</h3>
                </div>

                <div className="flex justify-between items-center py-4">
                  <div>
                    <p className="font-medium text-sm">Mostrar meta de ventas</p>
                    <p className="text-xs text-muted-foreground">Activa el módulo de seguimiento de metas en el inicio</p>
                  </div>
                  <Switch 
                    checked={dashboardConfig.showSalesGoal} 
                    onCheckedChange={(val) => setDashboardConfig(d => ({ ...d, showSalesGoal: val }))}
                  />
                </div>

                <div className="flex justify-between items-center py-4">
                  <div>
                    <p className="font-medium text-sm">Mostrar margen y ganancia real (neto)</p>
                    <p className="text-xs text-muted-foreground">Activa el módulo de cálculo de ganancias netas descontando mercancía y egresos</p>
                  </div>
                  <Switch 
                    checked={dashboardConfig.showNetMargin} 
                    onCheckedChange={(val) => setDashboardConfig(d => ({ ...d, showNetMargin: val }))}
                  />
                </div>

                <div className="flex justify-between items-center py-4">
                  <div>
                    <p className="font-medium text-sm">Meta de Ventas Mensual ($)</p>
                    <p className="text-xs text-muted-foreground">Monto objetivo para el indicador del dashboard</p>
                  </div>
                  <Input 
                    type="number" 
                    value={dashboardConfig.salesGoal} 
                    onChange={e => setDashboardConfig(d => ({ ...d, salesGoal: e.target.value }))} 
                    className="w-32 text-right font-mono" 
                    placeholder="10000"
                  />
                </div>
              </CardContent>
            </Card>

            <p className="text-xs text-muted-foreground">Las cuotas y el límite de lo que fías están en <button type="button" className="font-semibold text-primary underline-offset-2 hover:underline" onClick={() => setActiveSection("fiado")}>Fiado</button>.</p>

            <Button className="self-start gap-2" onClick={() => handleSave("Punto de Venta")}><IconDeviceFloppy size={16}/>Guardar</Button>
          </div>
        )}

        {/* ─── USUARIOS ─── */}
        {activeSection === "usuarios" && (
          <div className="max-w-2xl flex flex-col gap-6">
            <div className="flex justify-between items-start">
              <div><h2 className="text-xl font-bold">Usuarios y roles</h2><p className="text-sm text-muted-foreground">Gestiona quién tiene acceso al sistema.</p></div>
              <Button className="gap-2" onClick={() => {
                setNewUser({ name: "", email: "", password: "", role: "Cajero", privileges: ["pos"], branchIds: [] });
                setCreateUserOpen(true);
              }}><IconPlus size={16}/>Nuevo usuario</Button>
            </div>
            {usuarios.length === 0 ? (
              <div className="text-center py-6 text-muted-foreground text-sm">No hay usuarios o el servicio no está disponible</div>
            ) : usuarios.map(u => (
              <Card key={u.id}>
                <CardContent className="p-4 flex justify-between items-center">
                  <div className="flex items-center gap-3">
                    <div className="bg-primary/20 text-primary size-10 rounded-full flex items-center justify-center font-bold text-lg">{u.name?.charAt(0) || "U"}</div>
                    <div>
                      <p className="font-semibold text-sm">{u.name}</p>
                      <p className="text-xs text-muted-foreground">{u.email}</p>
                    </div>
                  </div>
                  <div className="flex items-center gap-2">
                    <Badge variant="outline">{u.role}</Badge>
                    <Button size="icon" variant="ghost" className="text-muted-foreground hover:text-primary" onClick={() => {
                      setEditUser({
                        id: u.id,
                        name: u.name || "",
                        email: u.email || "",
                        role: u.role || "",
                        privileges: u.permissions || [],
                        branchIds: u.branchIds || []
                      });
                      setEditUserOpen(true);
                    }}><IconPencil size={14}/></Button>
                    {u.role !== "ownerpos" && u.id !== myUserId && (
                      <Button size="icon" variant="ghost" className="text-destructive" aria-label={`Eliminar a ${u.name || u.email}`} onClick={() => setUserToDelete(u)}><IconTrash size={14}/></Button>
                    )}
                  </div>
                </CardContent>
              </Card>
            ))}

            <Dialog open={createUserOpen} onOpenChange={setCreateUserOpen}>
              <DialogContent className="sm:max-w-md md:max-w-2xl h-[90vh] md:h-auto overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Crear nuevo usuario</DialogTitle>
                  <DialogDescription>
                    Asigna un perfil y personaliza a qué áreas de la aplicación tendrá acceso mediante los switches.
                  </DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-4 py-2">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                    <div className="space-y-1.5">
                      <Label>Nombre completo</Label>
                      <Input placeholder="Ej. Carlos pérez" value={newUser.name} onChange={e => setNewUser({ ...newUser, name: e.target.value })} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Correo electrónico</Label>
                      <Input type="email" placeholder="carlos@mipos.com" value={newUser.email} onChange={e => setNewUser({ ...newUser, email: e.target.value })} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Contraseña</Label>
                      <Input type="password" placeholder="••••••••" value={newUser.password} onChange={e => setNewUser({ ...newUser, password: e.target.value })} />
                    </div>
                    <div className="space-y-1.5">
                      <Label>Nombre del rol personalizado</Label>
                      <Input placeholder="Ej. Gerente, vendedor..." value={newUser.role} onChange={e => setNewUser({ ...newUser, role: e.target.value })} />
                    </div>
                  </div>

                  <Separator className="my-2" />
                  
                  <div>
                    <Label className="text-base font-semibold">Permisos de acceso</Label>
                    <p className="text-xs text-muted-foreground mb-4">Activa los módulos que este usuario podrá visualizar y administrar.</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                      {AVAILABLE_PRIVILEGES.map(priv => (
                        <div key={priv.id} className="flex justify-between items-center py-2 border-b last:border-0 border-muted">
                          <span className="text-sm">{priv.label}</span>
                          <button
                            onClick={() => {
                              const has = newUser.privileges.includes(priv.id);
                              setNewUser({
                                ...newUser,
                                privileges: has ? newUser.privileges.filter(p => p !== priv.id) : [...newUser.privileges, priv.id],
                              });
                            }}
                            className={["w-10 h-5 rounded-full transition-colors relative shrink-0", newUser.privileges.includes(priv.id) ? "bg-primary" : "bg-muted"].join(" ")}
                          >
                            <div className={["absolute top-[2px] w-4 h-4 bg-white rounded-full shadow transition-all", newUser.privileges.includes(priv.id) ? "left-[22px]" : "left-[2px]"].join(" ")} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <Separator className="my-2" />
                  
                  <div>
                    <Label className="text-base font-semibold">Sucursales de acceso</Label>
                    <p className="text-xs text-muted-foreground mb-4">Selecciona las sucursales donde este usuario podrá operar.</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                      {sucursales.map(branch => (
                        <div key={branch.id} className="flex justify-between items-center py-2 border-b last:border-0 border-muted">
                          <span className="text-sm font-medium">{branch.name}</span>
                          <button
                            onClick={() => {
                              const has = newUser.branchIds.includes(branch.id);
                              setNewUser({
                                ...newUser,
                                branchIds: has ? newUser.branchIds.filter(id => id !== branch.id) : [...newUser.branchIds, branch.id],
                              });
                            }}
                            className={["w-10 h-5 rounded-full transition-colors relative shrink-0", newUser.branchIds.includes(branch.id) ? "bg-primary" : "bg-muted"].join(" ")}
                          >
                            <div className={["absolute top-[2px] w-4 h-4 bg-white rounded-full shadow transition-all", newUser.branchIds.includes(branch.id) ? "left-[22px]" : "left-[2px]"].join(" ")} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setCreateUserOpen(false)}>Cancelar</Button>
                  <Button onClick={async () => {
                    if(!newUser.name || !newUser.email || !newUser.password) {
                      toast.error("Rellena todos los campos"); return;
                    }
                    try {
                      const { privileges, branchIds, ...userDataToSend } = newUser;
                      const res = await fetch(`${API}/users`, {
                        method: "POST", 
                        headers: { 
                          "Content-Type": "application/json",
                          "Authorization": `Bearer ${localStorage.getItem("token")}`
                        },
                        body: JSON.stringify({ ...userDataToSend, country: "Venezuela", permissions: privileges, branchIds: branchIds })
                      });
                      if(res.ok) {
                        toast.success("Usuario creado con éxito");
                        setCreateUserOpen(false);
                        fetchUsers();
                      } else {
                        const errorData = await res.json();
                        toast.error(errorData.message || "Error al crear usuario");
                      }
                    } catch(e) {
                      toast.error("Error de conexión");
                    }
                  }}>Crear usuario</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            <Dialog open={editUserOpen} onOpenChange={setEditUserOpen}>
              <DialogContent className="sm:max-w-md md:max-w-2xl h-[90vh] md:h-auto overflow-y-auto">
                <DialogHeader>
                  <DialogTitle>Editar usuario</DialogTitle>
                  <DialogDescription>
                    Modifica el perfil del usuario o cambia sus permisos de acceso.
                  </DialogDescription>
                </DialogHeader>
                <div className="flex flex-col gap-4 py-2">
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                     <div className="space-y-1.5">
                       <Label>Nombre completo</Label>
                       <Input value={editUser.name} onChange={e => setEditUser({ ...editUser, name: e.target.value })} />
                     </div>
                     <div className="space-y-1.5">
                       <Label>Correo electrónico</Label>
                       <Input type="email" value={editUser.email} onChange={e => setEditUser({ ...editUser, email: e.target.value })} />
                     </div>
                     <div className="space-y-1.5 md:col-span-2">
                       <Label>Nombre del rol personalizado</Label>
                       <Input value={editUser.role} onChange={e => setEditUser({ ...editUser, role: e.target.value })} />
                     </div>
                  </div>

                  <Separator className="my-2" />
                  
                  <div>
                    <Label className="text-base font-semibold">Permisos de acceso</Label>
                    <p className="text-xs text-muted-foreground mb-4">Activa los módulos que este usuario podrá visualizar y administrar.</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                      {AVAILABLE_PRIVILEGES.map(priv => (
                        <div key={priv.id} className="flex justify-between items-center py-2 border-b last:border-0 border-muted">
                          <span className="text-sm">{priv.label}</span>
                          <button
                            onClick={() => {
                              const has = editUser.privileges.includes(priv.id);
                              setEditUser({
                                ...editUser,
                                privileges: has ? editUser.privileges.filter(p => p !== priv.id) : [...editUser.privileges, priv.id],
                              });
                            }}
                            className={["w-10 h-5 rounded-full transition-colors relative shrink-0", editUser.privileges.includes(priv.id) ? "bg-primary" : "bg-muted"].join(" ")}
                          >
                            <div className={["absolute top-[2px] w-4 h-4 bg-white rounded-full shadow transition-all", editUser.privileges.includes(priv.id) ? "left-[22px]" : "left-[2px]"].join(" ")} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>

                  <Separator className="my-2" />
                  
                  <div>
                    <Label className="text-base font-semibold">Sucursales de acceso</Label>
                    <p className="text-xs text-muted-foreground mb-4">Selecciona las sucursales donde este usuario podrá operar.</p>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-x-6 gap-y-3">
                      {sucursales.map(branch => (
                        <div key={branch.id} className="flex justify-between items-center py-2 border-b last:border-0 border-muted">
                          <span className="text-sm font-medium">{branch.name}</span>
                          <button
                            onClick={() => {
                              const has = editUser.branchIds.includes(branch.id);
                              setEditUser({
                                ...editUser,
                                branchIds: has ? editUser.branchIds.filter(id => id !== branch.id) : [...editUser.branchIds, branch.id],
                              });
                            }}
                            className={["w-10 h-5 rounded-full transition-colors relative shrink-0", editUser.branchIds.includes(branch.id) ? "bg-primary" : "bg-muted"].join(" ")}
                          >
                            <div className={["absolute top-[2px] w-4 h-4 bg-white rounded-full shadow transition-all", editUser.branchIds.includes(branch.id) ? "left-[22px]" : "left-[2px]"].join(" ")} />
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setEditUserOpen(false)}>Cancelar</Button>
                  <Button onClick={async () => {
                    if(!editUser.name || !editUser.email) {
                      toast.error("Rellena los campos obligatorios"); return;
                    }
                    try {
                      const { id, privileges, branchIds, ...updateData } = editUser;
                      const res = await fetch(`${API}/users/${id}`, {
                        method: "PATCH", 
                        headers: { 
                          "Content-Type": "application/json",
                          "Authorization": `Bearer ${localStorage.getItem("token")}`
                        },
                        body: JSON.stringify({ ...updateData, permissions: privileges, branchIds: branchIds })
                      });
                      if(res.ok) {
                        toast.success("Usuario actualizado con éxito");
                        setEditUserOpen(false);
                        fetchUsers();
                      } else {
                        const errorData = await res.json();
                        toast.error(errorData.message || "Error al actualizar usuario");
                      }
                    } catch(e) {
                      toast.error("Error de conexión");
                    }
                  }}>Guardar cambios</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

          </div>
        )}

        {/* ─── SESIONES ─── */}
        {activeSection === "sesiones" && (
          <div className="max-w-2xl flex flex-col gap-6">
            <div>
              <h2 className="text-xl font-bold">Sesión del ordenador</h2>
              <p className="text-sm text-muted-foreground">Información sobre tu conexión actual y seguridad de la cuenta.</p>
            </div>
            
            <Card className="border-primary/20 bg-primary/5">
              <CardHeader className="pb-3 border-b border-primary/10">
                <div className="flex items-center gap-3">
                  <div className="bg-primary/20 p-2 rounded-full text-primary">
                    <IconDevices size={20} />
                  </div>
                  <div>
                    <CardTitle className="text-sm">Sesión actual</CardTitle>
                    <CardDescription className="text-xs">Este es el dispositivo que estás usando ahora mismo.</CardDescription>
                  </div>
                  <Badge className="ml-auto bg-green-500/20 text-green-600 border-green-500/30">Activa</Badge>
                </div>
              </CardHeader>
              <CardContent className="p-6">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-6">
                  <div className="space-y-4">
                    <div className="flex items-center gap-3">
                      <IconWorld size={18} className="text-muted-foreground" />
                      <div className="space-y-0.5">
                        <p className="text-xs text-muted-foreground">Dirección IP</p>
                        <p className="text-sm font-medium">
                          {sessionInfo?.ip === "::1" || sessionInfo?.ip === "127.0.0.1" 
                            ? "Red local (localhost)" 
                            : (sessionInfo?.ip || "Detectando...")}
                        </p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <IconDevices size={18} className="text-muted-foreground" />
                      <div className="space-y-0.5">
                        <p className="text-xs text-muted-foreground">Plataforma</p>
                        <p className="text-sm font-medium capitalize">{sessionInfo?.platform || "Mac OS"}</p>
                      </div>
                    </div>
                  </div>
                  <div className="space-y-4">
                    <div className="flex items-center gap-3">
                      <IconHistory size={18} className="text-muted-foreground" />
                      <div className="space-y-0.5">
                        <p className="text-xs text-muted-foreground">Última actividad</p>
                        <p className="text-sm font-medium">{sessionInfo?.timestamp ? new Date(sessionInfo.timestamp).toLocaleString() : "Ahora"}</p>
                      </div>
                    </div>
                    <div className="flex items-center gap-3">
                      <IconFingerprint size={18} className="text-muted-foreground" />
                      <div className="space-y-0.5 text-xs truncate">
                        <p className="text-muted-foreground">Navegador</p>
                        <p className="text-sm font-medium truncate max-w-[200px]" title={sessionInfo?.userAgent}>
                          {sessionInfo?.userAgent?.split(') ')[1]?.split(' ')[0] || "Chrome"}
                        </p>
                      </div>
                    </div>
                  </div>
                </div>
              </CardContent>
            </Card>

            <BiometricSettings />

            <Card>
              <CardHeader>
                <CardTitle className="text-sm">Seguridad de la sesión</CardTitle>
                <CardDescription className="text-xs italic">
                  Tu sesión se cerrará automáticamente después de 15 minutos de inactividad para proteger tus datos.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-6 pt-0 flex flex-col gap-4">
                <div className="flex items-center justify-between p-3 rounded-lg border bg-muted/50">
                  <div className="flex items-center gap-3">
                    <IconShieldLock size={18} className="text-muted-foreground" />
                    <div>
                      <p className="text-sm font-medium">Estado de la cuenta</p>
                      <p className="text-xs text-muted-foreground">Tu cuenta está protegida con cifrado ssl.</p>
                    </div>
                  </div>
                  <Badge variant="outline" className="text-green-600 bg-green-50 border-green-200">Protegido</Badge>
                </div>
                
                <Button variant="outline" className="w-full justify-start gap-2 border-destructive/20 text-destructive hover:bg-destructive/10"
                  onClick={async () => {
                    await clearAuthSession();
                    window.location.href = "/";
                  }}
                >

                  <IconLogout size={16} />
                  Cerrar todas las sesiones
                </Button>
              </CardContent>
            </Card>

            {/* PIN de Autorización */}
            <Card className="border-amber-500/20">
              <CardHeader className="border-b border-amber-500/10 pb-4">
                <div className="flex items-center gap-3">
                  <div className="p-2 rounded-lg bg-amber-500/10 text-amber-500">
                    <IconLock size={18} />
                  </div>
                  <div>
                    <CardTitle className="text-sm">PIN de autorización</CardTitle>
                    <CardDescription className="text-xs">PIN de 4 dígitos para autorizar acciones sensibles en el POS (descuentos, etc.)</CardDescription>
                  </div>
                  {hasDiscountPin && <Badge className="ml-auto bg-emerald-500/10 text-emerald-600 border-emerald-500/20 border text-[10px]">Configurado</Badge>}
                </div>
              </CardHeader>
              <CardContent className="p-6 flex flex-col gap-4">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                  <div className="space-y-2">
                    <Label className="text-xs font-semibold text-muted-foreground">Nuevo PIN (4 dígitos)</Label>
                    <div className="relative">
                      <Input
                        type={showPin ? 'text' : 'password'}
                        maxLength={4}
                        placeholder="••••"
                        value={discountPin}
                        onChange={e => setDiscountPin(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        className="pr-10 text-center font-mono text-lg"
                      />
                      <button
                        type="button"
                        className="absolute right-3 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-foreground"
                        onClick={() => setShowPin(v => !v)}
                      >
                        {showPin ? <IconEyeOff size={16} /> : <IconEye size={16} />}
                      </button>
                    </div>
                  </div>
                  <div className="space-y-2">
                    <Label className="text-xs font-semibold text-muted-foreground">Confirmar PIN</Label>
                    <div className="relative">
                      <Input
                        type={showPin ? 'text' : 'password'}
                        maxLength={4}
                        placeholder="••••"
                        value={discountPinConfirm}
                        onChange={e => setDiscountPinConfirm(e.target.value.replace(/\D/g, '').slice(0, 4))}
                        className={cn(
                          "pr-10 text-center font-mono text-lg",
                          discountPinConfirm && discountPin !== discountPinConfirm ? "border-destructive" : ""
                        )}
                      />
                      {discountPinConfirm.length === 4 && discountPin === discountPinConfirm && (
                        <span className="absolute right-3 top-1/2 -translate-y-1/2 text-emerald-500">
                          <IconCheck size={16} />
                        </span>
                      )}
                    </div>
                    {discountPinConfirm && discountPin !== discountPinConfirm && (
                      <p className="text-[11px] text-destructive">Los pins no coinciden</p>
                    )}
                  </div>
                </div>
                <div className="flex flex-col sm:flex-row gap-3 mt-2">
                  <Button
                    className="flex-1 bg-amber-500 hover:bg-amber-600 text-white"
                    disabled={discountPin.length !== 4 || discountPin !== discountPinConfirm || savingPin}
                    onClick={async () => {
                      setSavingPin(true);
                      try {
                        const token = localStorage.getItem("token");
                        const res = await fetch(`${API}/settings`, {
                          method: "PUT",
                          headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
                          body: JSON.stringify({ discountPin, pinPermissions })
                        });
                        if (res.ok) {
                          toast.success("PIN de seguridad guardado");
                          setDiscountPin("");
                          setDiscountPinConfirm("");
                          setHasDiscountPin(true);
                        } else throw new Error((await res.json().catch(() => ({}))).message || "Error al guardar el PIN");
                      } catch (e) {
                        toast.error((e as Error).message || "Error al guardar el PIN");
                      } finally {
                        setSavingPin(false);
                      }
                    }}
                  >
                    {savingPin ? "Guardando..." : "Guardar PIN"}
                  </Button>
                  <Button variant="outline" className="flex-1 border-amber-500/20 text-amber-500 hover:bg-amber-500/10" onClick={() => setIsPinPermissionsModalOpen(true)}>
                    <IconLock size={16} className="mr-2" />
                    Configurar permisos
                  </Button>
                </div>
              </CardContent>
            </Card>

            {/* ZONA DE PELIGRO - WIPE BRANCH */}
            <Card className="border-destructive/30">
              <CardHeader>
                <CardTitle className="text-sm text-destructive flex items-center gap-2">
                  <IconAlertTriangle size={18} /> Zona de peligro
                </CardTitle>
                <CardDescription className="text-xs">
                  Acciones destructivas e irreversibles para la gestión de datos.
                </CardDescription>
              </CardHeader>
              <CardContent className="p-6 pt-0">
                <Button 
                  variant="outline" 
                  className="w-full justify-start gap-2 border-destructive/20 bg-destructive/10 text-destructive hover:bg-destructive hover:text-white transition-colors font-bold"
                  onClick={() => {
                    setWipeBranchId("");
                    setWipeConfirmText("");
                    setIsWipeAlertOpen(true);
                  }}
                >
                  <IconTrash size={16} />
                  Eliminar data de sucursal
                </Button>
              </CardContent>
            </Card>

            {/* MODAL 1: ADVERTENCIA Y SELECCION */}
            <Dialog open={isWipeAlertOpen} onOpenChange={setIsWipeAlertOpen}>
              <DialogContent className="sm:max-w-md border-destructive">
                <DialogHeader>
                  <DialogTitle className="text-destructive flex items-center gap-2">
                    <IconAlertTriangle size={20} /> ¡Advertencia de eliminación!
                  </DialogTitle>
                  <DialogDescription className="font-medium text-foreground">
                    Estás a punto de borrar todos los datos de una sucursal (ventas, gastos, turnos, inventario). Esta acción es <strong className="text-destructive">irreversible</strong>.
                  </DialogDescription>
                </DialogHeader>
                
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label className="font-bold">Selecciona la sucursal a limpiar</Label>
                    <Select value={wipeBranchId} onValueChange={setWipeBranchId}>
                      <SelectTrigger>
                        <SelectValue placeholder="Seleccionar sucursal..." />
                      </SelectTrigger>
                      <SelectContent>
                        {sucursales.map(b => (
                          <SelectItem key={b.id} value={b.id}>{b.name}</SelectItem>
                        ))}
                      </SelectContent>
                    </Select>
                  </div>

                  <div className="space-y-2">
                    <Label>Para confirmar, escribe la palabra <strong className="select-none">Eliminar</strong></Label>
                    <Input 
                      placeholder="Escribe eliminar..." 
                      value={wipeConfirmText} 
                      onChange={e => setWipeConfirmText(e.target.value)} 
                    />
                  </div>
                </div>

                <DialogFooter>
                  <Button variant="outline" onClick={() => setIsWipeAlertOpen(false)}>Cancelar</Button>
                  <Button 
                    variant="destructive" 
                    disabled={wipeConfirmText !== "Eliminar" || !wipeBranchId}
                    onClick={() => {
                      setIsWipeAlertOpen(false);
                      setWipePassword("");
                      setTimeout(() => setIsWipeAuthOpen(true), 150); // Small delay to avoid modal overlap issues
                    }}
                  >
                    Proceder a autenticación
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* MODAL 2: AUTENTICACION FINAL */}
            <Dialog open={isWipeAuthOpen} onOpenChange={setIsWipeAuthOpen}>
              <DialogContent className="sm:max-w-md border-destructive">
                <DialogHeader>
                  <DialogTitle className="text-destructive flex items-center gap-2">
                    <IconShieldLock size={20} /> Autenticación requerida
                  </DialogTitle>
                  <DialogDescription>
                    Por seguridad, ingresa tu contraseña para confirmar el borrado de la sucursal seleccionada.
                  </DialogDescription>
                </DialogHeader>

                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label>Contraseña</Label>
                    <Input 
                      type="password"
                      placeholder="••••••••" 
                      value={wipePassword} 
                      onChange={e => setWipePassword(e.target.value)} 
                    />
                  </div>
                </div>

                <DialogFooter>
                  <Button variant="outline" onClick={() => setIsWipeAuthOpen(false)} disabled={isWiping}>Cancelar</Button>
                  <Button 
                    variant="destructive" 
                    disabled={!wipePassword || isWiping}
                    onClick={async () => {
                      setIsWiping(true);
                      try {
                        const token = localStorage.getItem("token");
                        const res = await fetch(`${API}/branches/${wipeBranchId}/wipe`, {
                          method: "POST",
                          headers: { 
                            "Content-Type": "application/json",
                            "Authorization": `Bearer ${token}` 
                          },
                          body: JSON.stringify({ password: wipePassword })
                        });
                        
                        if (res.ok) {
                          toast.success("Sucursal limpiada exitosamente. Como desde cero.");
                          setIsWipeAuthOpen(false);
                          setWipeBranchId("");
                          setWipeConfirmText("");
                          setWipePassword("");
                          // Refresh data globally or reload to ensure clean state
                          setTimeout(() => window.location.reload(), 1500);
                        } else {
                          const errorData = await res.json();
                          toast.error(errorData.message || "Contraseña incorrecta o error de servidor");
                        }
                      } catch (e) {
                        toast.error("Error de red al intentar limpiar sucursal");
                      } finally {
                        setIsWiping(false);
                      }
                    }}
                  >
                    {isWiping ? "Borrando..." : "Confirmar eliminación"}
                  </Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

          </div>
        )}
        {/* ─── SUCURSALES ─── */}
        {activeSection === "sucursales" && (
          <div className="max-w-4xl flex flex-col gap-6">
            <div className="flex items-center justify-between">
              <div>
                <h2 className="text-xl font-bold">Sucursales y bodegas</h2>
                <p className="text-sm text-muted-foreground">Gestione las diferentes ubicaciones físicas de su inventario.</p>
              </div>
              <Button className="gap-2" onClick={() => setCreateBranchOpen(true)}>
                <IconPlus size={16} /> Nueva sucursal
              </Button>
            </div>

            <div className="space-y-4">
              <h3 className="text-sm font-bold text-muted-foreground px-1">Sedes activas</h3>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {sucursales.map(b => (
                  <Card key={b.id} className="group hover:border-primary/40 transition-colors bg-background/50">
                    <CardContent className="p-4 flex items-center justify-between">
                      <div className="flex items-center gap-4">
                        <div className="size-10 rounded-xl bg-primary/10 flex items-center justify-center text-primary group-hover:bg-primary group-hover:text-white transition-all">
                          <IconMapPin size={20} />
                        </div>
                        <div>
                          <p className="font-bold text-sm">
                            {b.name} 
                            {b.isMain && <Badge className="ml-2 bg-primary/10 text-primary border-primary/20">Principal</Badge>}
                          </p>
                          <p className="text-xs text-muted-foreground flex items-center gap-1">
                            <IconMapPin size={12} className="text-muted-foreground/60" /> 
                            <span className="font-medium">{b.state || "Distrito Capital"}</span>, {b.location}
                          </p>
                        </div>
                      </div>
                      <div className="flex items-center gap-2 px-4 opacity-0 group-hover:opacity-100 transition-opacity">
                        <Button variant="ghost" size="icon" className="size-8 text-primary" onClick={() => { 
                          setEditingBranch({
                            ...b,
                            phone: b.phone || "",
                            state: b.state || "Distrito Capital"
                          }); 
                          setEditDialogOpen(true); 
                        }}>
                          <IconPencil size={16} /> 
                        </Button>
                        {!b.isMain && (
                          <Button variant="ghost" size="icon" className="size-8 text-yellow-500 hover:text-yellow-600 hover:bg-yellow-500/10" onClick={() => {
                            setMainBranchCandidate(b);
                            setMainBranchPassword("");
                            setMainBranchDialogOpen(true);
                          }}>
                            <IconStar size={16} />
                          </Button>
                        )}
                        {!b.isMain && (
                          <Button variant="ghost" size="icon" className="size-8 text-destructive hover:text-destructive hover:bg-destructive/10"
                            onClick={() => {
                              setBranchToDelete(b);
                              setIsDeleteAlertOpen(true);
                            }}
                          >
                            <IconTrash size={16} />
                          </Button>
                        )}
                      </div>
                    </CardContent>
                  </Card>
                ))}
              </div>
            </div>

            {/* DIALOGO DE CREACION */}
            <Dialog open={createBranchOpen} onOpenChange={setCreateBranchOpen}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Nueva sucursal</DialogTitle>
                  <DialogDescription>Añade un nuevo punto de venta o almacén al sistema.</DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label htmlFor="branch-name">Nombre de sucursal</Label>
                    <Input id="branch-name" placeholder="Ej: sucursal norte" value={newBranch.name} onChange={e => setNewBranch({...newBranch, name: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label>Estado</Label>
                    <Select value={newBranch.state} onValueChange={v => setNewBranch({...newBranch, state: v})}>
                      <SelectTrigger>
                        <SelectValue placeholder="Seleccionar estado..." />
                      </SelectTrigger>
                      <SelectContent className="max-h-[200px] overflow-y-auto">
                        {VENEZUELA_STATES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                      </SelectContent>
                    </Select>
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="branch-loc">Ubicación / dirección exacta</Label>
                    <Input id="branch-loc" placeholder="Ej: calle 5 con av. Las delicias" value={newBranch.location} onChange={e => setNewBranch({...newBranch, location: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label htmlFor="branch-phone">Teléfono</Label>
                    <Input id="branch-phone" placeholder="+58..." value={newBranch.phone} onChange={e => setNewBranch({...newBranch, phone: e.target.value})} />
                  </div>
                  <div className="space-y-2">
                    <Label>País</Label>
                    <Select value="Venezuela" disabled>
                      <SelectTrigger className="bg-muted opacity-80">
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        <SelectItem value="Venezuela">Venezuela</SelectItem>
                      </SelectContent>
                    </Select>
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setCreateBranchOpen(false)}>Cancelar</Button>
                  <Button className="gap-2" onClick={async () => {
                    if(!newBranch.name || !newBranch.location) return toast.error("Nombre y ubicación son obligatorios");
                    try {
                      const res = await fetch(`${API}/branches`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${localStorage.getItem("token")}` },
                        body: JSON.stringify(newBranch)
                      });
                      if(res.ok) {
                        const b = await res.json();
                        setSucursales([...sucursales, b]);
                        setNewBranch({ name: "", location: "", phone: "", email: "", isMain: false, country: "Venezuela", state: "Distrito Capital" });
                        setCreateBranchOpen(false);
                        toast.success("Sucursal creada con éxito");
                        window.dispatchEvent(new Event("branchUpdated"));
                      } else {
                        const err = await res.json();
                        toast.error(err.message || "Error al crear sucursal");
                      }
                    } catch { toast.error("Error de conexión"); }
                  }}><IconPlus size={16} /> Crear sucursal</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* DIALOGO DE EDICION */}
            <Dialog open={editDialogOpen} onOpenChange={setEditDialogOpen}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Editar sucursal</DialogTitle>
                  <DialogDescription>Modifica los datos de esta sede o bodega.</DialogDescription>
                </DialogHeader>
                {editingBranch && (
                  <div className="space-y-4 py-4">
                    <div className="space-y-2">
                      <Label>Nombre de sucursal</Label>
                      <Input value={editingBranch.name || ""} onChange={e => setEditingBranch({...editingBranch, name: e.target.value})} />
                    </div>
                    <div className="space-y-2">
                       <Label>Estado</Label>
                       <Select value={editingBranch.state || "Distrito Capital"} onValueChange={v => setEditingBranch({...editingBranch, state: v})}>
                         <SelectTrigger>
                           <SelectValue />
                         </SelectTrigger>
                         <SelectContent className="max-h-[200px] overflow-y-auto">
                           {VENEZUELA_STATES.map(s => <SelectItem key={s} value={s}>{s}</SelectItem>)}
                         </SelectContent>
                       </Select>
                    </div>
                    <div className="space-y-2">
                      <Label>Ubicación / dirección exacta</Label>
                      <Input value={editingBranch.location || ""} onChange={e => setEditingBranch({...editingBranch, location: e.target.value})} />
                    </div>
                    <div className="space-y-2">
                      <Label>Teléfono</Label>
                      <Input value={editingBranch.phone || ""} onChange={e => setEditingBranch({...editingBranch, phone: e.target.value})} />
                    </div>
                  </div>
                )}
                <DialogFooter>
                  <Button variant="outline" onClick={() => setEditDialogOpen(false)}>Cancelar</Button>
                  <Button onClick={async () => {
                    try {
                      console.log("Branches: Invoking update for:", editingBranch.name);
                      const { id, _id, createdAt, updatedAt, businessId, ...updatePayload } = editingBranch;
                      const branchId = id || _id;
                      // Ensure everything is a string
                      updatePayload.state = String(updatePayload.state || "Distrito Capital");
                      
                      const res = await fetch(`${API}/branches/${branchId}`, {
                        method: "PUT",
                        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${localStorage.getItem("token")}` },
                        body: JSON.stringify(updatePayload)
                      });
                      if(res.ok) {
                        toast.success("Cambios guardados con éxito.");
                        setEditDialogOpen(false);
                        // Hard refresh branches to ensure UI is in sync
                        await fetchBranches();
                        window.dispatchEvent(new Event("branchUpdated"));
                      } else {

                        const err = await res.json();
                        toast.error(err.message || "Error al actualizar");
                      }
                    } catch (err) { 
                      console.error("Branches: Update error", err);
                      toast.error("Error de conexión"); 
                    }
                  }}>Guardar cambios</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>

            {/* DIALOGO DE DESIGNAR COMO PRINCIPAL */}
            <Dialog open={mainBranchDialogOpen} onOpenChange={setMainBranchDialogOpen}>
              <DialogContent className="sm:max-w-md">
                <DialogHeader>
                  <DialogTitle>Establecer como sucursal principal</DialogTitle>
                  <DialogDescription>
                    Esta acción cambiará la sucursal por defecto. Por seguridad, por favor confirma tu contraseña.
                  </DialogDescription>
                </DialogHeader>
                <div className="space-y-4 py-4">
                  <div className="space-y-2">
                    <Label>Contraseña de {sessionInfo?.email || "Administrador"}</Label>
                    <Input 
                      type="password" 
                      placeholder="••••••••" 
                      value={mainBranchPassword} 
                      onChange={e => setMainBranchPassword(e.target.value)} 
                    />
                  </div>
                </div>
                <DialogFooter>
                  <Button variant="outline" onClick={() => setMainBranchDialogOpen(false)}>Cancelar</Button>
                  <Button onClick={async () => {
                    try {
                      // Verify password first
                      const verifyRes = await fetch(`${API}/auth/verify-password`, {
                        method: "POST",
                        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${localStorage.getItem("token")}` },
                        body: JSON.stringify({ password: mainBranchPassword })
                      });
                      
                      if (!verifyRes.ok) {
                        toast.error("Contraseña incorrecta");
                        return;
                      }

                      // Proceed to set main
                      const setMainRes = await fetch(`${API}/branches/${mainBranchCandidate.id || mainBranchCandidate._id}/set-main`, {
                        method: "PUT",
                        headers: { "Authorization": `Bearer ${localStorage.getItem("token")}` }
                      });
                      
                      if(setMainRes.ok) {
                        toast.success("Sucursal principal actualizada");
                        setMainBranchDialogOpen(false);
                        await fetchBranches();
                        window.dispatchEvent(new Event("branchUpdated"));
                      } else {
                        toast.error("Error al actualizar la sucursal principal");
                      }
                    } catch (err) { 
                      console.error("Set main branch error:", err);
                      toast.error("Error de conexión"); 
                    }
                  }}>Confirmar y aplicar</Button>
                </DialogFooter>
              </DialogContent>
            </Dialog>
          </div>
        )}

        {/* ─── WHATSAPP BOT ─── */}
        {activeSection === "whatsapp" && (
          <div className="max-w-2xl flex flex-col gap-6">
            <div>
              <h2 className="text-xl font-bold">Asistente IA en WhatsApp</h2>
              <p className="text-sm text-muted-foreground">
                Conecta tu número de WhatsApp personal y activa a Syncro IA escribiendo <strong>syncroai</strong>. Escribe <strong>salir</strong> para volver a la conversación normal.
              </p>
            </div>

            {/* ── CONEXIÓN QR ────────────────────────── */}
            <Card className="overflow-hidden">
              <div className="px-6 pt-5 pb-3 border-b flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div className={`size-10 rounded-xl flex items-center justify-center ${
                    waStatus === 'CONNECTED' ? 'bg-green-500/10 text-green-600' : 'bg-muted text-muted-foreground'
                  }`}>
                    <IconBrandWhatsapp size={22} />
                  </div>
                  <div>
                    <p className="font-bold text-sm">Conexión de WhatsApp</p>
                    <p className="text-xs text-muted-foreground">
                      {waStatus === 'CONNECTED'
                        ? `Conectado${waConnectedPhone ? ` · +${waConnectedPhone}` : ''}`
                        : waStatus === 'LOADING'
                        ? '⏳ Verificando estado...'
                        : waStatus === 'ERROR'
                        ? '⚠️ No se pudo conectar con Evolution API'
                        : '🔴 No conectado — escanea el QR para vincular tu WhatsApp'}
                    </p>
                  </div>
                </div>
                {waStatus === 'CONNECTED' && (
                  <Button variant="outline" size="sm" className="text-destructive border-destructive/30 hover:bg-destructive/10" onClick={disconnectWa}>
                    Desconectar
                  </Button>
                )}
              </div>

              <CardContent className="p-6">
                {waStatus === 'CONNECTED' ? (
                  <div className="flex flex-col items-center gap-4 py-4">
                    <div className="size-20 rounded-full bg-green-500/10 flex items-center justify-center">
                      <IconBrandWhatsapp size={40} className="text-green-500" />
                    </div>
                    <div className="text-center">
                      <p className="font-semibold text-green-600">WhatsApp conectado correctamente</p>
                      {waConnectedPhone && <p className="text-sm text-muted-foreground mt-1">Número: +{waConnectedPhone}</p>}
                      <p className="text-xs text-muted-foreground mt-3 max-w-sm mx-auto">
                        Ahora puedes escribirte desde cualquier chat y escribir <strong>syncroai</strong> para activar la IA. Escribe <strong>salir</strong> para desactivarla.
                      </p>
                    </div>
                  </div>
                ) : waStatus === 'ERROR' ? (
                  <div className="flex flex-col items-center gap-3 py-6">
                    <p className="text-sm text-muted-foreground text-center">No se pudo conectar con Evolution API. Verifica que esté corriendo en <code className="bg-muted px-1 rounded text-xs">http://127.0.0.1:8080</code>.</p>
                    <Button variant="outline" size="sm" onClick={fetchWaQr} disabled={waQrLoading}>
                      Reintentar
                    </Button>
                  </div>
                ) : (
                  <div className="flex flex-col items-center gap-4">
                    <div className="relative">
                      {waQr ? (
                        <div className="p-3 bg-white rounded-2xl shadow-md border">
                          {/* eslint-disable-next-line @next/next/no-img-element */}
                          <img
                            src={waQr.startsWith('data:') ? waQr : `data:image/png;base64,${waQr}`}
                            alt="QR WhatsApp"
                            width={200}
                            height={200}
                            className="rounded-lg"
                          />
                        </div>
                      ) : (
                        <div className="size-[200px] bg-muted rounded-2xl flex items-center justify-center">
                          <div className="animate-spin rounded-full size-10 border-4 border-primary border-t-transparent" />
                        </div>
                      )}
                    </div>
                    <div className="text-center flex flex-col gap-1">
                      <p className="font-semibold text-sm">Escanea este código QR</p>
                      <p className="text-xs text-muted-foreground">Abre WhatsApp → ⋮ menú → dispositivos vinculados → vincular dispositivo</p>
                      <p className="text-xs text-muted-foreground">El QR expira en 60 segundos.</p>
                    </div>
                    <Button variant="outline" size="sm" onClick={fetchWaQr} disabled={waQrLoading}>
                      {waQrLoading ? 'Generando...' : '↺ Refrescar QR'}
                    </Button>
                  </div>
                )}
              </CardContent>
            </Card>



            {/* ── Configuración del Bot ────────────────── */}
            <Card>
              <CardContent className="p-6 flex flex-col gap-6">
                <div className="flex justify-between items-center">
                  <div className="flex items-center gap-3">
                    <div className="size-10 rounded-xl bg-green-500/10 flex items-center justify-center text-green-600">
                      <IconBrandWhatsapp size={24} />
                    </div>
                    <div>
                      <p className="font-bold">Activar bot de IA</p>
                      <p className="text-xs text-muted-foreground">La IA responderá de forma automática a los números autorizados</p>
                    </div>
                  </div>
                  <Switch 
                    checked={whatsappBotEnabled}
                    onCheckedChange={setWhatsappBotEnabled}
                  />
                </div>

                <Separator />

                <div className="flex flex-col gap-4">
                  <div>
                    <Label className="text-sm font-bold">Números de teléfono autorizados</Label>
                    <p className="text-xs text-muted-foreground mb-2">
                      Solo estos números pueden activar la IA escribiendo <strong>syncroai</strong>. Usa formato con código de área (ej: 584121234567).
                    </p>
                  </div>

                  <div className="flex gap-2">
                    <div className="relative flex-1">
                      <IconPhone size={15} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                      <Input 
                        className="pl-9"
                        placeholder="Ej. 584121234567"
                        value={newPhoneInput}
                        onChange={e => setNewPhoneInput(e.target.value.replace(/[^0-9+]/g, ""))}
                        onKeyDown={e => {
                          if (e.key === "Enter") {
                            e.preventDefault();
                            if (newPhoneInput.trim()) {
                              const cleaned = newPhoneInput.trim();
                              if (!whatsappAuthorizedPhones.includes(cleaned)) {
                                setWhatsappAuthorizedPhones([...whatsappAuthorizedPhones, cleaned]);
                              }
                              setNewPhoneInput("");
                            }
                          }
                        }}
                      />
                    </div>
                    <Button 
                      variant="outline" 
                      onClick={() => {
                        if (newPhoneInput.trim()) {
                          const cleaned = newPhoneInput.trim();
                          if (!whatsappAuthorizedPhones.includes(cleaned)) {
                            setWhatsappAuthorizedPhones([...whatsappAuthorizedPhones, cleaned]);
                          }
                          setNewPhoneInput("");
                        }
                      }}
                    >
                      <IconPlus size={16} className="mr-1" /> Añadir
                    </Button>
                  </div>

                  <div className="flex flex-col gap-2 mt-2">
                    {whatsappAuthorizedPhones.length === 0 ? (
                      <p className="text-xs text-muted-foreground italic p-3 border border-dashed rounded-lg text-center">
                        No hay números autorizados. Agrega el tuyo para poder activar la IA.
                      </p>
                    ) : (
                      <div className="border rounded-lg divide-y bg-background/50">
                        {whatsappAuthorizedPhones.map((phoneStr, idx) => (
                          <div key={idx} className="flex justify-between items-center p-3 hover:bg-muted/30 transition-colors">
                            <span className="font-medium text-sm flex items-center gap-2">
                              <span className="size-2 rounded-full bg-green-500 animate-pulse" />
                              {phoneStr}
                            </span>
                            <Button 
                              variant="ghost" 
                              size="icon" 
                              className="text-destructive hover:text-destructive hover:bg-destructive/10 h-8 w-8"
                              onClick={() => setWhatsappAuthorizedPhones(whatsappAuthorizedPhones.filter(p => p !== phoneStr))}
                            >
                              <IconTrash size={15} />
                            </Button>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>

            <WhatsAppAlertsSettings value={whatsappAlerts} onChange={setWhatsappAlerts} authorizedPhones={whatsappAuthorizedPhones} />

            <Button className="self-start gap-2" onClick={() => handleSave("WhatsApp")}>
              <IconDeviceFloppy size={16}/> Guardar configuración de WhatsApp
            </Button>
          </div>
        )}

        {/* ─── ADS COPILOT TRAINING ─── */}
        {activeSection === "temas" && <ThemeSettings />}
        {activeSection === "mascota" && <MascotSettingsPanel />}

        {activeSection === "ads_copilot" && (
          <div className="max-w-2xl flex flex-col gap-6">
            <div>
              <h2 className="text-xl font-bold">Biblioteca de entrenamiento de ads</h2>
              <p className="text-sm text-muted-foreground">
                Entrena a tu copiloto de IA compartiendo tus videos del curso. La IA escuchará el audio y guardará el conocimiento en su base de datos.
              </p>
            </div>

            {hasDraft && (
              <div className="p-4 border border-amber-500/30 bg-amber-500/10 rounded-xl flex flex-col gap-3">
                <div className="flex items-start gap-3">
                  <IconAlertTriangle className="text-amber-500 shrink-0 mt-0.5" size={20} />
                  <div className="flex-1">
                    <p className="text-sm font-semibold text-amber-500">Se detectó un borrador sin guardar</p>
                    <p className="text-xs text-muted-foreground mt-0.5">
                      Encontramos una transcripción o texto de lección que no se guardó (por ejemplo, si la sesión se cerró). ¿Deseas recuperarlo para no perder tu trabajo?
                    </p>
                  </div>
                </div>
                <div className="flex gap-2 justify-end">
                  <Button 
                    variant="ghost" 
                    size="sm" 
                    className="text-muted-foreground hover:bg-muted h-8"
                    onClick={() => {
                      localStorage.removeItem("syncro_ads_draft_title");
                      localStorage.removeItem("syncro_ads_draft_content");
                      setHasDraft(false);
                      toast.info("Borrador descartado");
                    }}
                  >
                    Descartar borrador
                  </Button>
                  <Button 
                    size="sm" 
                    className="bg-amber-500 hover:bg-amber-600 text-white h-8 gap-1.5"
                    onClick={() => {
                      const draftTitle = localStorage.getItem("syncro_ads_draft_title") || "";
                      const draftContent = localStorage.getItem("syncro_ads_draft_content") || "";
                      setLessonTitle(draftTitle);
                      setLiveTranscription(draftContent);
                      setAdsTrainingMode("manual");
                      setHasDraft(false);
                      toast.success("Borrador recuperado. Ahora puedes guardar tu lección.");
                    }}
                  >
                    Recuperar borrador
                  </Button>
                </div>
              </div>
            )}

            <Card className="border border-primary/20 bg-primary/5">
              <CardHeader>
                <CardTitle className="flex items-center gap-2">
                  <IconHexagon size={20} className="text-primary animate-pulse" />
                  {recording ? "Grabando y transcribiendo en vivo..." : "Agregar nueva lección o conocimiento"}
                </CardTitle>
                <CardDescription>
                  {adsTrainingMode === "record" 
                    ? "Coloca el título del video, inicia la compartición de pantalla con audio de la pestaña de Chrome y reproduce el video."
                    : "Coloca el título y copia o escribe el texto de tu lección para entrenar a la IA."
                  }
                </CardDescription>
              </CardHeader>
              <CardContent className="flex flex-col gap-4">
                {!recording && (
                  <div className="flex border-b border-border mb-2">
                    <button
                      type="button"
                      className={cn(
                        "px-4 py-2 text-sm font-medium border-b-2 transition-colors",
                        adsTrainingMode === "record"
                          ? "border-primary text-primary"
                          : "border-transparent text-muted-foreground hover:text-foreground"
                      )}
                      onClick={() => {
                        setAdsTrainingMode("record");
                        setLessonTitle("");
                        setLiveTranscription("");
                      }}
                    >
                      Grabar video / pestaña
                    </button>
                    <button
                      type="button"
                      className={cn(
                        "px-4 py-2 text-sm font-medium border-b-2 transition-colors",
                        adsTrainingMode === "manual"
                          ? "border-primary text-primary"
                          : "border-transparent text-muted-foreground hover:text-foreground"
                      )}
                      onClick={() => {
                        setAdsTrainingMode("manual");
                        setLessonTitle("");
                        setLiveTranscription("");
                      }}
                    >
                      Cargar texto manual
                    </button>
                  </div>
                )}

                {adsTrainingMode === "record" ? (
                  <>
                    {!recording && (
                      <div className="flex flex-col gap-1.5">
                        <Label>Título de la clase / video</Label>
                        <Input 
                          placeholder="Ej. Lección 1: cómo estructurar públicos similares" 
                          value={lessonTitle}
                          onChange={e => setLessonTitle(e.target.value)}
                        />
                      </div>
                    )}

                    {recording && (
                      <div className="flex flex-col items-center justify-center p-6 bg-background rounded-xl border border-dashed gap-4">
                        <div className="flex items-center gap-2">
                          <span className="size-3 rounded-full bg-red-500 animate-ping" />
                          <span className="text-sm font-semibold text-red-500">Escuchando audio del video...</span>
                        </div>
                        <div className="flex items-center justify-center gap-1 h-8">
                          <div className="w-1 bg-primary rounded-full animate-bounce h-6" style={{ animationDelay: "0.1s" }} />
                          <div className="w-1 bg-primary rounded-full animate-bounce h-8" style={{ animationDelay: "0.2s" }} />
                          <div className="w-1 bg-primary rounded-full animate-bounce h-4" style={{ animationDelay: "0.3s" }} />
                          <div className="w-1 bg-primary rounded-full animate-bounce h-7" style={{ animationDelay: "0.4s" }} />
                          <div className="w-1 bg-primary rounded-full animate-bounce h-5" style={{ animationDelay: "0.5s" }} />
                        </div>
                        <p className="text-xs text-muted-foreground text-center max-w-sm">
                          La transcripción se genera en fragmentos de 15 segundos. Puedes reproducir el video en otra pestaña tranquilamente.
                        </p>
                      </div>
                    )}

                    {(liveTranscription.trim() || recording) && (
                      <div className="flex flex-col gap-1.5 mt-2">
                        <div className="flex justify-between items-center">
                          <Label className="text-xs font-bold text-muted-foreground">Texto transcrito (vista previa)</Label>
                          {transcriptionStats.total > 0 && (
                            <div className="flex items-center gap-2 text-xs font-semibold">
                              <span>Procesados: {transcriptionStats.success}/{transcriptionStats.total}</span>
                              {transcriptionStats.failed > 0 ? (
                                <span className="text-destructive flex items-center gap-1">
                                  <IconAlertTriangle size={12} /> {transcriptionStats.failed} fallidos ({transcriptionStats.failedList.map(n => `#${n}`).join(", ")})
                                </span>
                              ) : (
                                <span className="text-green-500 flex items-center gap-1">
                                  <IconCheck size={12} /> 100% OK
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                        <div className="p-4 bg-background border rounded-lg max-h-[200px] overflow-y-auto whitespace-pre-line text-sm text-foreground/80 leading-relaxed font-mono">
                          {liveTranscription || <span className="italic text-muted-foreground">Esperando primer fragmento de audio...</span>}
                        </div>
                      </div>
                    )}

                    <div className="flex gap-3 justify-end mt-4">
                      {!recording ? (
                        <>
                          {liveTranscription.trim() && (
                            <Button variant="outline" className="text-destructive hover:bg-destructive/10" onClick={() => {
                              setLiveTranscription("");
                              setLessonTitle("");
                              accumulatedBlobsRef.current = [];
                            }}>
                              Descartar
                            </Button>
                          )}
                          <Button className="gap-2" onClick={startRecording}>
                            <IconHexagon size={16} /> Compartir pestaña y grabar
                          </Button>
                        </>
                      ) : (
                        <Button className="gap-2 bg-red-600 hover:bg-red-700 text-white" onClick={stopRecording}>
                          <IconTrash size={16} /> Detener grabación
                        </Button>
                      )}

                      {!recording && liveTranscription.trim() && (
                        <Button className="gap-2 bg-primary hover:bg-primary" onClick={saveLesson}>
                          <IconDeviceFloppy size={16} /> Guardar lección en la IA
                        </Button>
                      )}
                    </div>
                  </>
                ) : (
                  <>
                    <div className="flex flex-col gap-1.5">
                      <Label>Título de la clase / documento</Label>
                      <Input 
                        placeholder="Ej. Lección 1: cómo estructurar públicos similares" 
                        value={lessonTitle}
                        onChange={e => setLessonTitle(e.target.value)}
                      />
                    </div>

                    <div className="flex flex-col gap-1.5">
                      <Label>Contenido / transcripción escrita</Label>
                      <textarea
                        placeholder="Pega aquí el texto completo del video, curso o documento que quieres que la IA aprenda..."
                        value={liveTranscription}
                        onChange={e => setLiveTranscription(e.target.value)}
                        rows={8}
                        className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
                      />
                    </div>

                    <div className="flex gap-3 justify-end mt-4">
                      {liveTranscription.trim() && (
                        <Button variant="outline" className="text-destructive hover:bg-destructive/10" onClick={() => {
                          setLiveTranscription("");
                          setLessonTitle("");
                        }}>
                          Limpiar
                        </Button>
                      )}
                      <Button 
                        className="gap-2 bg-primary hover:bg-primary" 
                        onClick={saveLesson} 
                        disabled={!lessonTitle.trim() || !liveTranscription.trim()}
                      >
                        <IconDeviceFloppy size={16} /> Guardar lección en la IA
                      </Button>
                    </div>
                  </>
                )}
              </CardContent>
            </Card>

            <Card>
              <CardHeader className="flex flex-row items-center justify-between space-y-0 pb-2">
                <div className="space-y-1">
                  <CardTitle className="text-base font-bold">Lecciones registradas en el cerebro de la IA</CardTitle>
                  <CardDescription>Documentos de transcripción que la IA lee para guiarte en meta ads.</CardDescription>
                </div>
                {adsDocs.length > 0 && (
                  <Button
                    variant="outline"
                    size="sm"
                    className="gap-2 border-primary/30 hover:bg-primary/10 h-9"
                    onClick={downloadAllAsTxt}
                  >
                    <IconDownload size={15} />
                    Respaldar todo (txt)
                  </Button>
                )}
              </CardHeader>
              <CardContent className="p-0">
                {adsDocsLoading ? (
                  <div className="p-6 text-center text-sm text-muted-foreground animate-pulse">Cargando biblioteca...</div>
                ) : adsDocs.length === 0 ? (
                  <p className="p-8 text-center text-xs text-muted-foreground italic border-t">
                    No hay lecciones registradas. Graba un video o sube una transcripción para empezar.
                  </p>
                ) : (
                  <div className="border-t divide-y divide-border">
                    {adsDocs.map((doc) => (
                      <div key={doc.id} className="flex justify-between items-center p-4 hover:bg-muted/10 transition-colors">
                        <div className="flex flex-col gap-1 pr-6 flex-1">
                          <p className="font-semibold text-sm">{doc.title}</p>
                          <p className="text-[11px] text-muted-foreground max-w-md truncate">{doc.content}</p>
                          <p className="text-[10px] text-muted-foreground mt-1 flex gap-2">
                            <span>Fecha: {new Date(doc.createdAt).toLocaleDateString()}</span>
                            <span>·</span>
                            <span>{doc.content.length} caracteres</span>
                          </p>
                        </div>
                        <div className="flex gap-1">
                          <DropdownMenu>
                            <DropdownMenuTrigger asChild>
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                className="text-muted-foreground hover:text-foreground h-8 w-8 rounded-lg"
                              >
                                <IconDotsVertical size={16} />
                              </Button>
                            </DropdownMenuTrigger>
                            <DropdownMenuContent align="end" className="w-40">
                              <DropdownMenuItem 
                                onClick={() => {
                                  setViewingDoc(doc);
                                  setViewDocDialogOpen(true);
                                }}
                                className="gap-2 cursor-pointer"
                              >
                                <IconEye size={15} />
                                <span>Visualizar</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem 
                                onClick={() => downloadAsTxt(doc.title, doc.content)}
                                className="gap-2 cursor-pointer"
                              >
                                <IconDownload size={15} />
                                <span>Descargar txt</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem 
                                onClick={() => {
                                  setEditingDoc(doc);
                                  setEditDocTitle(doc.title);
                                  setEditDocContent(doc.content);
                                  setEditDocDialogOpen(true);
                                }}
                                className="gap-2 cursor-pointer"
                              >
                                <IconPencil size={15} />
                                <span>Editar lección</span>
                              </DropdownMenuItem>
                              <DropdownMenuItem 
                                onClick={() => deleteAdsDoc(doc.id)}
                                className="gap-2 cursor-pointer text-destructive focus:text-destructive focus:bg-destructive/10"
                              >
                                <IconTrash size={15} className="text-destructive" />
                                <span>Eliminar</span>
                              </DropdownMenuItem>
                            </DropdownMenuContent>
                          </DropdownMenu>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </CardContent>
            </Card>
          </div>
        )}

      </main>

      {/* Remove someone from the team */}
      <AlertDialog open={!!userToDelete} onOpenChange={(o) => { if (!o && !deletingUser) setUserToDelete(null); }}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <IconAlertTriangle size={20} /> ¿Eliminar a {userToDelete?.name || userToDelete?.email}?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Ya no podrá entrar a Syncro con <strong>{userToDelete?.email}</strong> y su sesión abierta se cerrará.
              Si hizo ventas o abrió turnos, ese historial se conserva con su nombre.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel disabled={deletingUser}>Cancelar</AlertDialogCancel>
            <AlertDialogAction
              data-kbd-primary
              className="bg-destructive hover:bg-destructive/90"
              disabled={deletingUser}
              onClick={async (e) => {
                e.preventDefault();
                if (!userToDelete) return;
                setDeletingUser(true);
                try {
                  const res = await fetch(`${API}/users/${userToDelete.id}`, {
                    method: "DELETE",
                    headers: { "Authorization": `Bearer ${localStorage.getItem("token")}` }
                  });
                  const body = await res.json().catch(() => ({}));
                  if (res.ok) {
                    toast.success(body.historyKept ? `${userToDelete.name || "Usuario"} eliminado. Su historial de ventas se conserva.` : `${userToDelete.name || "Usuario"} eliminado`);
                    setUserToDelete(null);
                    fetchUsers();
                  } else toast.error(body.message || "No se pudo eliminar el usuario");
                } catch { toast.error("Error de conexión"); }
                finally { setDeletingUser(false); }
              }}
            >
              {deletingUser ? <IconLoader2 size={16} className="animate-spin" /> : <IconTrash size={16} />} Sí, eliminar
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* ALERT DIALOG DE ELIMINACION DE SUCURSAL */}
      <AlertDialog open={isDeleteAlertOpen} onOpenChange={setIsDeleteAlertOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle className="flex items-center gap-2 text-destructive">
              <IconAlertTriangle size={20} /> ¿Estás completamente seguro?
            </AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción eliminará permanentemente la sucursal <strong>{branchToDelete?.name}</strong> De la base de datos.
              Esta acción no se puede deshacer y podría afectar los registros asociados.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setBranchToDelete(null)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction 
              className="bg-destructive hover:bg-destructive/90"
              onClick={async () => {
                if (!branchToDelete) return;
                try {
                  const res = await fetch(`${API}/branches/${branchToDelete.id || branchToDelete._id}`, {
                    method: "DELETE",
                    headers: { "Authorization": `Bearer ${localStorage.getItem("token")}` }
                  });
                  if(res.ok) {
                    setSucursales(sucursales.filter(s => (s.id || s._id) !== (branchToDelete.id || branchToDelete._id)));
                    toast.success("Sucursal eliminada definitivamente");
                    window.dispatchEvent(new Event("branchUpdated"));
                  } else {
                    const err = await res.json();
                    toast.error(err.message || "Error al eliminar la sucursal");
                  }
                } catch { toast.error("Error de conexión al servidor"); }
                finally { setBranchToDelete(null); }
              }}
            >
              Sí, eliminar sucursal
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
      {/* Modal Permisos de PIN */}
      <Dialog open={isPinPermissionsModalOpen} onOpenChange={setIsPinPermissionsModalOpen}>
        <DialogContent className="max-w-md">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-amber-500">
              <IconLock size={20} /> Permisos de autorización (PIN)
            </DialogTitle>
            <DialogDescription>
              Selecciona qué acciones dentro del sistema solicitarán el ingreso del PIN de autorización de 4 dígitos.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-4 max-h-[60vh] overflow-y-auto pr-2">
            {[
              { key: 'applyDiscount', label: 'Aplicar descuentos (porcentaje o monto)', desc: 'Solicitará el PIN antes de abrir el modal de descuentos en el punto de venta.' },
              { key: 'deleteCartItem', label: 'Eliminar producto del carrito', desc: 'Evita que los cajeros borren productos que ya habían sido marcados o registrados.' },
              { key: 'cancelSale', label: 'Cancelar venta (limpiar carrito)', desc: 'Evita la anulación completa de un carrito de compras que estaba en proceso.' },
              { key: 'processReturn', label: 'Procesar devoluciones de venta', desc: 'Evita que se realicen retornos de mercancía y entregas de dinero sin supervisión.' },
              { key: 'closeShift', label: 'Cerrar caja (turno)', desc: 'Protege el proceso de cuadre de caja al final del día.' },
              { key: 'inventoryAdjustments', label: 'Ajustes de inventario y conteo físico', desc: 'Aplica a finalizaciones de auditorías y ajustes manuales en el módulo de inventario.' }
            ].map(perm => (
              <div key={perm.key} className="flex items-center justify-between p-3 border rounded-lg hover:bg-muted/30 transition-colors">
                <div className="space-y-0.5 pr-4">
                  <Label className="text-sm font-bold leading-tight">{perm.label}</Label>
                  <p className="text-[11px] text-muted-foreground leading-snug">{perm.desc}</p>
                </div>
                <Switch 
                  checked={!!pinPermissions[perm.key]}
                  onCheckedChange={(val) => setPinPermissions({ ...pinPermissions, [perm.key]: val })}
                />
              </div>
            ))}
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setIsPinPermissionsModalOpen(false)}>Cancelar</Button>
            <Button 
              className="bg-amber-500 hover:bg-amber-600 text-white" 
              onClick={async () => {
                try {
                  const token = localStorage.getItem("token");
                  const res = await fetch(`${API}/settings`, {
                    method: "PUT",
                    headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
                    body: JSON.stringify({ pinPermissions })
                  });
                  if (res.ok) {
                    toast.success("Permisos de autorización guardados");
                    setIsPinPermissionsModalOpen(false);
                  } else throw new Error();
                } catch {
                  toast.error("Error al guardar los permisos");
                }
              }}
            >
              Guardar permisos
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog para Editar Documento de Entrenamiento */}
      <Dialog open={editDocDialogOpen} onOpenChange={setEditDocDialogOpen}>
        <DialogContent className="max-w-xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <IconHexagon size={20} className="text-primary" /> Editar lección / documento
            </DialogTitle>
            <DialogDescription>
              Modifica el título y contenido del conocimiento de tu IA. Los emojis serán limpiados automáticamente al guardar.
            </DialogDescription>
          </DialogHeader>
          <div className="flex flex-col gap-4 py-4">
            <div className="flex flex-col gap-1.5">
              <Label>Título de la clase / documento</Label>
              <Input 
                value={editDocTitle}
                onChange={e => setEditDocTitle(e.target.value)}
                placeholder="Título de la lección"
              />
            </div>
            <div className="flex flex-col gap-1.5">
              <Label>Contenido / transcripción</Label>
              <textarea
                value={editDocContent}
                onChange={e => setEditDocContent(e.target.value)}
                rows={12}
                placeholder="Contenido o transcripción del video..."
                className="flex w-full rounded-md border border-input bg-background px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-primary disabled:cursor-not-allowed disabled:opacity-50"
              />
            </div>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => {
              setEditDocDialogOpen(false);
              setEditingDoc(null);
            }}>
              Cancelar
            </Button>
            <Button onClick={updateAdsDoc}>
              Guardar cambios
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Dialog para Visualizar Documento de Entrenamiento */}
      <Dialog open={viewDocDialogOpen} onOpenChange={setViewDocDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[85vh] flex flex-col p-6 gap-4 overflow-hidden">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <IconEye size={20} className="text-primary" /> Visualizar lección
            </DialogTitle>
            <DialogDescription>
              Consulta el contenido estructurado de esta lección del cerebro de la IA.
            </DialogDescription>
          </DialogHeader>
          {viewingDoc && (
            <div className="flex-1 overflow-y-auto pr-1 border rounded-lg p-4 bg-muted/10">
              <h2 className="text-lg font-bold text-foreground mb-4">{viewingDoc.title}</h2>
              <div className="space-y-1.5 leading-relaxed">
                {renderMarkdown(viewingDoc.content)}
              </div>
            </div>
          )}
          <DialogFooter className="shrink-0 mt-2 flex items-center justify-between sm:justify-between w-full">
            {viewingDoc && (
              <Button 
                variant="outline" 
                className="gap-1.5 hover:bg-primary/10 hover:text-primary h-9"
                onClick={() => {
                  const fullText = `${viewingDoc.title}\n\n${viewingDoc.content}`;
                  navigator.clipboard.writeText(fullText);
                  toast.success("Lección copiada al portapapeles con éxito");
                }}
              >
                <IconCopy size={15} />
                <span>Copiar contenido</span>
              </Button>
            )}
            <Button variant="outline" className="h-9" onClick={() => {
              setViewDocDialogOpen(false);
              setViewingDoc(null);
            }}>
              Cerrar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
