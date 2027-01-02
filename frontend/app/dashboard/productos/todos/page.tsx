"use client";
import React, { useState, useEffect, useCallback } from "react";
import { API_URL } from "@/lib/constants"
import { findBarcodeOwner, sameBarcode, variantMatchesQuery } from "@/lib/barcodes"
import { useRouter } from "next/navigation";
import { ColumnDef } from "@tanstack/react-table";
import { Button } from "@/components/ui/button";
import { Badge } from "@/components/ui/badge";
import { Skeleton } from "@/components/ui/skeleton";
import {
  Sheet, SheetContent, SheetHeader, SheetTitle, SheetDescription,
} from "@/components/ui/sheet";
import {
  Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription, DialogFooter
} from "@/components/ui/dialog";
import {
  AlertDialog, AlertDialogAction, AlertDialogCancel, AlertDialogContent, AlertDialogDescription, AlertDialogFooter, AlertDialogHeader, AlertDialogTitle,
} from "@/components/ui/alert-dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  IconPlus, IconPencil, IconTrash,
  IconPackage, IconBarcode, IconTag,
  IconEye, IconBuilding, IconList,
  IconTrendingUp, IconAlertCircle, IconBolt, IconScan, IconCamera,
  IconArrowRight, IconX, IconLayoutGrid, IconLayoutList,
  IconDownload, IconUpload, IconFileText, IconDeviceFloppy, IconArrowLeft,
  IconSearch, IconAlertTriangle, IconBuildingStore
} from "@tabler/icons-react";
import { Html5Qrcode, Html5QrcodeSupportedFormats } from "html5-qrcode";
import * as XLSX from "xlsx";
import { toast } from "sonner";
import { PosTable } from "@/components/pos-table";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { SyncroShopBadges } from "@/components/syncro-shop/syncro-shop-badges";
import { SyncroShopPublishPanel } from "@/components/syncro-shop/syncro-shop-publish-panel";
import { ProductImportModal } from "@/components/syncro-shop/product-import-modal";
import { QuickBarcodeAssignDialog } from "@/components/products/quick-barcode-assign-dialog";
import { SpecificationsEditor, type Specification } from "@/components/syncro-shop/specifications-editor";
import { ProductGalleryEditor, MAX_PRODUCT_IMAGES } from "@/components/syncro-shop/product-gallery-editor";
import { LandingBlocksEditor, type LandingBlock } from "@/components/syncro-shop/landing-blocks-editor";
import { IconStar, IconStarFilled } from "@tabler/icons-react";
import { cn } from "@/lib/utils";
import { db, saveLocalCache, readLocalCache, enqueueOfflineAction } from "@/lib/db";
import { useSync } from "@/hooks/useSync";
import { Checkbox } from "@/components/ui/checkbox";
import { useCurrency } from "@/context/CurrencyContext";
import { Switch } from "@/components/ui/switch";
import {
  Select, SelectContent, SelectItem, SelectTrigger, SelectValue,
} from "@/components/ui/select";

const API = API_URL;

type Variant = {
  id: string;
  name: string;
  sku: string;
  barcode: string;
  secondaryBarcodes?: string[];
  price: number;
  cost?: number;
  promoPrice?: number;
  bulkPrice?: number;
  stock: number;
  minStock: number;
};

type Product = {
  id: string;
  name: string;
  description: string;
  totalStock: number;
  status: 'CRITICAL' | 'LOW' | 'NORMAL';
  image?: string;
  images?: Array<string | { url: string }>;
  isPublishedOnSyncroShop?: boolean;
  isFeaturedOnSyncroShop?: boolean;
  syncroShopBranchId?: string | null;
  syncroShopBranchName?: string | null;
  specifications?: Specification[];
  landingBlocks?: Record<string, any>[];
  category?: { id: string, name: string };
  supplier?: { id: string, name: string };
  variants: Variant[];
};

type WaitlistItem = {
  id: string;
  name: string;
  price: number;
  stock: number;
  barcode: string;
  createdAt: string;
};


export default function ProductosPage() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [manualBarcodeOpen, setManualBarcodeOpen] = useState(false);
  const [manualBarcodeValue, setManualBarcodeValue] = useState("");
  const [importOpen, setImportOpen] = useState(false);
  const [importBarcodeOnly, setImportBarcodeOnly] = useState(false);
  const [isImporting, setIsImporting] = useState(false);
  const [importProgress, setImportProgress] = useState(0);
  const [quickBarcodeOpen, setQuickBarcodeOpen] = useState(false);
  const scannerInputRef = React.useRef<HTMLInputElement>(null);
  const [scannerOpen, setScannerOpen] = useState(false);
  const [useCamera, setUseCamera] = useState(false);
  const [scannedBarcodes, setScannedBarcodes] = useState<string[]>([]);
  const [quickCreateOpen, setQuickCreateOpen] = useState(false);
  const [quickFormData, setQuickFormData] = useState({ name: "", price: "", stock: "" });
  const [isDetected, setIsDetected] = useState(false);
  const [productToDelete, setProductToDelete] = useState<Product | null>(null);
  const [isDeleting, setIsDeleting] = useState(false);
  const [viewMode, setViewMode] = useState<'table' | 'grid'>('table');
  const [gridSearch, setGridSearch] = useState('');
  const [gridPage, setGridPage] = useState(1);
  const [gridPageSize, setGridPageSize] = useState(10);
  const [rowSelection, setRowSelection] = useState<Record<string, boolean>>({});
  const [bulkDeleteConfirmOpen, setBulkDeleteConfirmOpen] = useState(false);
  const [waitlistOpen, setWaitlistOpen] = useState(false);
  const [waitlistItems, setWaitlistItems] = useState<WaitlistItem[]>([]);
  const [loadingWaitlist, setLoadingWaitlist] = useState(false);
  const [rejectingWaitlistId, setRejectingWaitlistId] = useState<string | null>(null);

  const { isOnline, pullRemoteData } = useSync();
  const { currency, exchangeRate, formatPrice } = useCurrency();

  const load = useCallback(async () => {
    setLoading(true);
    let hasLocal = false;

    // 1. Load from LOCAL DB first
    try {
      const localProducts = await db.products.toArray();
      if (localProducts.length > 0) {
        setProducts(localProducts as any);
        hasLocal = true;
      }
    } catch (e) {
      console.error("Local load error", e);
    } finally {
      if (hasLocal) setLoading(false);
    }

    // 2. If online, sync with remote
    if (navigator.onLine) {
      try {
        await pullRemoteData(null);
        const updatedProducts = await db.products.toArray();
        setProducts(updatedProducts as any);
      } catch (e) {
        if (!hasLocal) toast.error("Error al sincronizar productos");
      }
    }
    
    setLoading(false);
  }, [pullRemoteData]);

  useEffect(() => { load(); }, [load]);

  useEffect(() => {
    const onNubiChange = async () => {
      if (!navigator.onLine) return;
      try {
        await pullRemoteData(null);
        const updatedProducts = await db.products.toArray();
        setProducts(updatedProducts as any);
      } catch {
        /* ignore */
      }
    };
    window.addEventListener("nubi:data-changed", onNubiChange);
    return () => window.removeEventListener("nubi:data-changed", onNubiChange);
  }, [pullRemoteData]);

  // Auto-focus hidden input for laser scanner
  useEffect(() => {
    if (scannerOpen && !useCamera) {
      const timer = setTimeout(() => {
        scannerInputRef.current?.focus();
      }, 500);
      return () => clearTimeout(timer);
    }
  }, [scannerOpen, useCamera]);

  const [detailOpen, setDetailOpen] = useState(false);
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [stats, setStats] = useState<any>(null);

  // Editing states inside the Drawer
  const [isEditing, setIsEditing] = useState(false);
  const [editName, setEditName] = useState("");
  const [editDescription, setEditDescription] = useState("");
  const [editCategoryId, setEditCategoryId] = useState("");
  const [editSupplierId, setEditSupplierId] = useState("");
  const [editIsWeighable, setEditIsWeighable] = useState(false);
  const [isSyncroVendor, setIsSyncroVendor] = useState(false);
  const [importModalProduct, setImportModalProduct] = useState<Product | null>(null);
  const [editIsPublishedOnSyncroShop, setEditIsPublishedOnSyncroShop] = useState(false);
  const [editImages, setEditImages] = useState<string[]>([]);
  const editImage = editImages[0] || "";
  const [editIsFeatured, setEditIsFeatured] = useState(false);
  const [editSpecifications, setEditSpecifications] = useState<Specification[]>([]);
  const [editLandingBlocks, setEditLandingBlocks] = useState<LandingBlock[]>([]);
  const [featuredCount, setFeaturedCount] = useState(0);
  const [maxFeatured, setMaxFeatured] = useState(5);
  const [branchNames, setBranchNames] = useState<Record<string, string>>({});
  const [shopFilter, setShopFilter] = useState<'all' | 'published' | 'featured' | 'unpublished'>('all');
  const [editVariants, setEditVariants] = useState<any[]>([]);
  const [categories, setCategories] = useState<any[]>([]);
  const [suppliers, setSuppliers] = useState<any[]>([]);
  const [saving, setSaving] = useState(false);
  const [uploadingImage, setUploadingImage] = useState(false);
  const editFileInputRef = React.useRef<HTMLInputElement>(null);
  const editCameraInputRef = React.useRef<HTMLInputElement>(null);

  useEffect(() => {
    const storedVendor = localStorage.getItem("isSyncroVendor");
    if (storedVendor !== null) {
      setIsSyncroVendor(storedVendor === "true");
    }
    const handleUpdate = () => {
      const stored = localStorage.getItem("isSyncroVendor");
      if (stored !== null) setIsSyncroVendor(stored === "true");
    };
    window.addEventListener("settingsUpdated", handleUpdate);
    return () => window.removeEventListener("settingsUpdated", handleUpdate);
  }, []);

  // Image Search States
  const [isImageSearchOpen, setIsImageSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState("");
  const [searchResults, setSearchResults] = useState<any[]>([]);
  const [searchingImages, setSearchingImages] = useState(false);
  const [uploadingSearchImage, setUploadingSearchImage] = useState(false);
  const [selectedSearchImageUrl, setSelectedSearchImageUrl] = useState<string | null>(null);

  // Barcode Dialog State
  const [barcodePromptOpen, setBarcodePromptOpen] = useState(false);
  const [barcodePromptValue, setBarcodePromptValue] = useState("");
  const [activeVariantIndexForBarcode, setActiveVariantIndexForBarcode] = useState<number | null>(null);

  // Barcode Unregistered Options
  const [barcodeNoMatchOpen, setBarcodeNoMatchOpen] = useState(false);
  const [scannedUnregisteredBarcode, setScannedUnregisteredBarcode] = useState("");
  const [associateSearchTerm, setAssociateSearchTerm] = useState("");

  // Edit Drawer Barcode Scanning States
  const [activeVariantIndexForPrimaryBarcode, setActiveVariantIndexForPrimaryBarcode] = useState<number | null>(null);
  const [activeVariantIndexForSecondaryBarcode, setActiveVariantIndexForSecondaryBarcode] = useState<number | null>(null);

  const validateEditBarcodeUnused = (code: string, currentVariantIdx: number): boolean => {
    const n = editVariants;
    for (let i = 0; i < n.length; i++) {
      const v = n[i];
      if (i === currentVariantIdx) {
        if (sameBarcode(v.barcode, code) || v.secondaryBarcodes?.some((sb: string) => sameBarcode(sb, code))) {
          toast.error("Este código ya está asignado a esta variante");
          return false;
        }
      } else if (sameBarcode(v.barcode, code) || v.secondaryBarcodes?.some((sb: string) => sameBarcode(sb, code))) {
        toast.error(`El código "${code}" ya está usado en otra variante de este producto`);
        return false;
      }
    }
    const owner = findBarcodeOwner(products, code, { excludeProductId: selectedProduct?.id });
    if (owner) {
      toast.error(`El código "${code}" ya pertenece a "${owner.product.name}"`);
      return false;
    }
    return true;
  };

  const handleAddBarcodeConfirm = () => {
    if (activeVariantIndexForBarcode === null) return;
    const code = barcodePromptValue.trim();
    if (!code) {
      toast.error("El código de barras no puede estar vacío");
      return;
    }
    if (!validateEditBarcodeUnused(code, activeVariantIndexForBarcode)) return;
    const n = [...editVariants];
    if (!n[activeVariantIndexForBarcode].secondaryBarcodes) {
      n[activeVariantIndexForBarcode].secondaryBarcodes = [];
    }
    n[activeVariantIndexForBarcode].secondaryBarcodes.push(code);
    setEditVariants(n);
    setBarcodePromptOpen(false);
    setBarcodePromptValue("");
    toast.success("Código secundario agregado");
  };

  // Fetch categories and suppliers on mount for select dropdowns (with offline cache)
  useEffect(() => {
    const fetchSelects = async () => {
      try {
        const [cachedCats, cachedSups, cachedBranches] = await Promise.all([
          readLocalCache<any[]>("select-categories"),
          readLocalCache<any[]>("select-suppliers"),
          readLocalCache<Record<string, string>>("select-branches"),
        ]);
        if (cachedCats) setCategories(cachedCats);
        if (cachedSups) setSuppliers(cachedSups);
        if (cachedBranches) setBranchNames(cachedBranches);
      } catch {}

      if (!navigator.onLine) return;
      try {
        const token = localStorage.getItem("token");
        const headers = { Authorization: `Bearer ${token}` };
        const [cRes, sRes, bRes] = await Promise.all([
          fetch(`${API}/categories`, { headers }),
          fetch(`${API}/suppliers`, { headers }),
          fetch(`${API}/branches`, { headers }),
        ]);
        if (cRes.ok) {
          const cats = await cRes.json();
          setCategories(cats);
          void saveLocalCache("select-categories", cats);
        }
        if (sRes.ok) {
          const sups = await sRes.json();
          setSuppliers(sups);
          void saveLocalCache("select-suppliers", sups);
        }
        if (bRes.ok) {
          const branches = await bRes.json();
          const map = Object.fromEntries((Array.isArray(branches) ? branches : []).map((b: any) => [b.id, b.name]));
          setBranchNames(map);
          void saveLocalCache("select-branches", map);
        }
      } catch (e) {
        console.error("Error loading categories/suppliers", e);
      }
    };
    fetchSelects();
  }, []);

  const openDetail = async (p: Product, startInEditMode = false) => { 
    setSelectedProduct(p); 
    setIsEditing(startInEditMode);
    
    // Initialize editing state from selected product
    setEditName(p.name || "");
    setEditDescription(p.description || "");
    setEditCategoryId((p as any).categoryId || p.category?.id || "");
    setEditSupplierId((p as any).supplierId || p.supplier?.id || "");
    setEditIsWeighable((p as any).isWeighable || false);
    setEditIsPublishedOnSyncroShop(p.isPublishedOnSyncroShop || false);
    setEditIsFeatured(p.isFeaturedOnSyncroShop || false);
    setEditSpecifications(Array.isArray(p.specifications) ? p.specifications : []);
    setEditLandingBlocks([]);
    setEditImages(p.image ? [p.image] : []);
    setEditVariants(p.variants ? p.variants.map((v: any) => ({
      id: v.id,
      name: v.name,
      sku: v.sku,
      barcode: v.barcode || "",
      secondaryBarcodes: v.secondaryBarcodes || [],
      price: String(v.price),
      cost: String(v.cost || ""),
      stock: String(v.stock),
      minStock: String(v.minStock),
      promoPrice: String(v.promoPrice || ""),
      bulkPrice: String(v.bulkPrice || ""),
      showOnSyncroShop: v.showOnSyncroShop !== false,
    })) : []);

    setDetailOpen(true); 

    // Gallery and featured counter for the Syncro Shop section
    try {
      const token = localStorage.getItem("token");
      const headers = { "Authorization": `Bearer ${token}` };
      const [imgRes, featRes, fullRes] = await Promise.all([
        fetch(`${API}/products/${p.id}/images`, { headers }),
        fetch(`${API}/products/syncro-shop/featured-count`, { headers }),
        fetch(`${API}/products/${p.id}`, { headers }),
      ]);
      if (fullRes.ok) {
        const full = await fullRes.json();
        if (Array.isArray(full.landingBlocks)) setEditLandingBlocks(full.landingBlocks);
        if (Array.isArray(full.specifications)) setEditSpecifications(full.specifications);
      }
      if (imgRes.ok) {
        const imgs = await imgRes.json();
        if (Array.isArray(imgs) && imgs.length > 0) setEditImages(imgs.map((i: any) => i.url));
      }
      if (featRes.ok) {
        const { count, max } = await featRes.json();
        setFeaturedCount(Math.max(0, count - (p.isFeaturedOnSyncroShop ? 1 : 0)));
        setMaxFeatured(max);
      }
    } catch (e) {}

    
    // Fetch stats
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/products/${p.id}/stats`, {
        headers: {
          "Authorization": `Bearer ${token}`
        }
      });
      if (res.ok) setStats(await res.json());
    } catch (e) {}
  };

  const addEditImage = (url: string) => {
    setEditImages(prev => {
      if (prev.includes(url)) return prev;
      if (prev.length >= MAX_PRODUCT_IMAGES) {
        toast.error(`Máximo ${MAX_PRODUCT_IMAGES} imágenes por producto`);
        return prev;
      }
      return [...prev, url];
    });
  };

  /** Uploads a file for the landing page editor and returns its public URL. */
  const uploadFile = async (file: File) => {
    const formData = new FormData();
    formData.append("file", file);
    const res = await fetch(`${API}/uploads`, {
      method: "POST",
      headers: { "Authorization": `Bearer ${localStorage.getItem("token")}` },
      body: formData,
    });
    if (!res.ok) throw new Error("upload failed");
    return (await res.json()).url as string;
  };

  const handleEditImageUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    setUploadingImage(true);
    try {
      const token = localStorage.getItem("token");
      const formData = new FormData();
      formData.append("file", file);
      
      const res = await fetch(`${API}/uploads`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${token}`
        },
        body: formData,
      });

      if (res.ok) {
        const data = await res.json();
        addEditImage(data.url);
        toast.success("Imagen subida exitosamente");
      } else {
        toast.error("Error al subir la imagen");
      }
    } catch (e) {
      toast.error("Error de conexión al subir imagen");
    } finally {
      setUploadingImage(false);
      if (editFileInputRef.current) editFileInputRef.current.value = "";
      if (editCameraInputRef.current) editCameraInputRef.current.value = "";
    }
  };

  const handleSearchImages = async (query: string) => {
    if (!query.trim()) return;
    setSearchingImages(true);
    setSearchResults([]);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/products/search-images?q=${encodeURIComponent(query)}`, {
        headers: {
          "Authorization": `Bearer ${token}`
        }
      });
      if (res.ok) {
        const data = await res.json();
        setSearchResults(data);
      } else {
        toast.error("Error al buscar imágenes en internet");
      }
    } catch (e) {
      toast.error("Error de conexión al buscar imágenes");
    } finally {
      setSearchingImages(false);
    }
  };

  const handleSelectSearchImage = async (imageUrl: string) => {
    setUploadingSearchImage(true);
    setSelectedSearchImageUrl(imageUrl);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/products/upload-by-url`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify({ imageUrl })
      });

      if (res.ok) {
        const data = await res.json();
        addEditImage(data.url);
        toast.success("Imagen de internet vinculada con éxito");
        setIsImageSearchOpen(false);
      } else {
        toast.error("Error al descargar e importar la imagen");
      }
    } catch (e) {
      toast.error("Error de conexión al importar imagen");
    } finally {
      setUploadingSearchImage(false);
      setSelectedSearchImageUrl(null);
    }
  };

  const handleAddVariant = () => {
    const idx = editVariants.length;
    const newVar = {
      name: `Variante ${idx + 1}`,
      sku: `SKU-${Date.now()}-${idx}`,
      barcode: "",
      secondaryBarcodes: [],
      price: "",
      cost: "",
      promoPrice: "",
      bulkPrice: "",
      stock: "0",
      minStock: "5",
    };
    setEditVariants([...editVariants, newVar]);
  };

  const handleRemoveVariant = (idx: number) => {
    setEditVariants(editVariants.filter((_, i) => i !== idx));
  };

  const handleSaveChanges = async () => {
    if (!selectedProduct) return;
    if (!editName.trim()) return toast.error("El nombre es obligatorio");
    if (editVariants.length === 0) return toast.error("Debe tener al menos una variante");
    if (editVariants.some(v => !v.name.trim())) return toast.error("Todas las variantes deben tener un nombre");
    if (editVariants.some(v => !v.price || isNaN(Number(v.price)) || Number(v.price) < 0)) return toast.error("Todas las variantes deben tener un precio válido");
    
    setSaving(true);
    const branchId = localStorage.getItem("currentBranchId") || undefined;
    const payload = {
      name: editName,
      description: editDescription,
      categoryId: editCategoryId || null,
      supplierId: editSupplierId || null,
      isWeighable: editIsWeighable,
      isPublishedOnSyncroShop: isSyncroVendor ? editIsPublishedOnSyncroShop : false,
      isFeaturedOnSyncroShop: isSyncroVendor && editIsPublishedOnSyncroShop ? editIsFeatured : false,
      branchId,
      specifications: editSpecifications.filter(s => s.label.trim() && s.value.trim()),
      landingBlocks: editLandingBlocks,
      variants: editVariants.map(v => ({
        id: v.id,
        name: v.name,
        sku: v.sku,
        barcode: v.barcode || "",
        secondaryBarcodes: v.secondaryBarcodes || [],
        price: Number(v.price),
        cost: v.cost ? Number(v.cost) : null,
        stock: Number(v.stock),
        minStock: Number(v.minStock),
        promoPrice: v.promoPrice ? Number(v.promoPrice) : null,
        bulkPrice: v.bulkPrice ? Number(v.bulkPrice) : null,
        showOnSyncroShop: v.showOnSyncroShop !== false,
      }))
    };

    const saveEditOffline = async () => {
      if (!String(selectedProduct.id).startsWith("offline-prod-")) {
        await enqueueOfflineAction("GENERIC_REQUEST", {
          path: `/products/${selectedProduct.id}`,
          method: "PUT",
          body: payload,
        });
      }
      const totalStock = payload.variants.reduce((acc, v) => acc + Number(v.stock || 0), 0);
      await db.products.update(selectedProduct.id, {
        name: editName,
        description: editDescription,
        image: editImage,
        isWeighable: editIsWeighable,
        totalStock,
        variants: payload.variants as any,
        lastUpdated: Date.now(),
      });
      setProducts(prev => prev.map(p => p.id === selectedProduct.id ? {
        ...p,
        name: editName,
        description: editDescription,
        image: editImage,
        isWeighable: editIsWeighable,
        totalStock,
        variants: payload.variants as any,
      } : p));
      setDetailOpen(false);
      toast.success("Cambios guardados en modo offline · se sincronizarán al volver el internet");
    };

    try {
      const token = localStorage.getItem("token");
      const url = `${API}/products/${selectedProduct.id}`;

      if (!navigator.onLine || String(selectedProduct.id).startsWith("offline-prod-")) {
        await saveEditOffline();
        return;
      }

      const res = await fetch(url, {
        method: "PUT",
        headers: { 
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify(payload),
      });

      if (res.ok) {
        const saved = await res.json().catch(() => ({}));
        const imgRes = await fetch(`${API}/products/${selectedProduct.id}/images`, {
          method: "PUT",
          headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
          body: JSON.stringify({ urls: editImages }),
        });
        if (!imgRes.ok) toast.error("El producto se guardó, pero no se pudieron guardar las imágenes");
        toast.success("Producto actualizado correctamente");
        const shopFields = {
          isPublishedOnSyncroShop: Boolean(saved.isPublishedOnSyncroShop),
          isFeaturedOnSyncroShop: Boolean(saved.isFeaturedOnSyncroShop),
          syncroShopBranchId: saved.syncroShopBranchId ?? null,
          syncroShopBranchName: saved.syncroShopBranchId ? branchNames[saved.syncroShopBranchId] ?? null : null,
          specifications: editSpecifications,
        };
        try {
          await db.products.update(selectedProduct.id, { 
            ...shopFields,
            name: editName,
            description: editDescription,
            image: editImage,
          });
        } catch (dbErr) {}
        setProducts(prev => prev.map(p => p.id === selectedProduct.id ? { 
          ...p, 
          ...shopFields,
          name: editName,
          description: editDescription,
          image: editImage,
          isWeighable: editIsWeighable,
        } : p));
        setDetailOpen(false);
        load(); // Refresh products list
      } else {
        const errData = await res.json().catch(() => ({}));
        toast.error(errData.message || "Error al actualizar producto");
      }
    } catch (e) {
      if (!navigator.onLine || e instanceof TypeError) {
        try {
          await saveEditOffline();
          return;
        } catch {}
      }
      toast.error("Error al guardar cambios");
    } finally {
      setSaving(false);
    }
  };

  const loadWaitlist = async () => {
    setLoadingWaitlist(true);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/products/waitlist/all`, {
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (res.ok) setWaitlistItems(await res.json());
      setWaitlistOpen(true);
    } catch (e) {
      toast.error("Error al cargar lista de espera");
    } finally {
      setLoadingWaitlist(false);
    }
  };

  const handleApproveWaitlist = (item: WaitlistItem) => {
    setQuickFormData({
      name: item.name,
      price: item.price.toString(),
      stock: item.stock.toString()
    });
    setScannedBarcodes([item.barcode]);
    setWaitlistOpen(false);
    setQuickCreateOpen(true);
    
    // Suggest deleting from waitlist once approved
    // Actually, I'll delete it when handleQuickSave finishes.
    (window as any)._pendingWaitlistId = item.id;
  };

  const handleRejectWaitlist = async (item: WaitlistItem) => {
    if (rejectingWaitlistId) return;
    setRejectingWaitlistId(item.id);
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/products/waitlist/${item.id}`, {
        method: "DELETE",
        headers: { "Authorization": `Bearer ${token}` }
      });
      if (!res.ok) {
        const errData = await res.json().catch(() => ({}));
        throw new Error(errData?.message || "Error al rechazar producto");
      }
      setWaitlistItems(prev => prev.filter(w => w.id !== item.id));
      toast.success(`"${item.name}" rechazado y eliminado de la lista de espera`);
    } catch (e: any) {
      toast.error(e?.message || "Error al rechazar producto");
    } finally {
      setRejectingWaitlistId(null);
    }
  };

  const onScanComplete = async (barcode: string) => {
    try {
      setIsDetected(true);
      const audio = new Audio("/scanner.mp3");
      audio.play().catch(e => console.error("Error playing audio", e));

      // 1. Si estamos editando el código de barras PRINCIPAL de una variante en el Drawer
      if (activeVariantIndexForPrimaryBarcode !== null) {
        const owner = findBarcodeOwner(products, barcode, { excludeProductId: selectedProduct?.id });
        if (owner) {
          toast.error(`El código "${barcode}" ya pertenece a "${owner.product.name}"`);
          setIsDetected(false);
          return;
        }
        setEditVariants(prev => {
          const n = [...prev];
          if (n[activeVariantIndexForPrimaryBarcode]) {
            n[activeVariantIndexForPrimaryBarcode].barcode = barcode;
          }
          return n;
        });
        toast.success("Código de barras principal actualizado");
        setTimeout(() => {
          setScannerOpen(false);
          setUseCamera(false);
          setIsDetected(false);
          setActiveVariantIndexForPrimaryBarcode(null);
        }, 800);
        return;
      }

      // 2. Si estamos editando un código de barras SECUNDARIO de una variante en el Drawer
      if (activeVariantIndexForSecondaryBarcode !== null) {
        if (!validateEditBarcodeUnused(barcode, activeVariantIndexForSecondaryBarcode)) {
          setIsDetected(false);
          return;
        }
        setEditVariants(prev => {
          const n = [...prev];
          const variant = n[activeVariantIndexForSecondaryBarcode];
          if (variant) {
            if (!variant.secondaryBarcodes) variant.secondaryBarcodes = [];
            variant.secondaryBarcodes.push(barcode);
            toast.success("Código secundario agregado");
          }
          return n;
        });
        setTimeout(() => {
          setScannerOpen(false);
          setUseCamera(false);
          setIsDetected(false);
          setActiveVariantIndexForSecondaryBarcode(null);
        }, 800);
        return;
      }

      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/products/validate-barcode/${barcode}`, {
        headers: {
          "Authorization": `Bearer ${token}`
        }
      });
      const isAvailable = await res.json();
      
      if (!isAvailable) {
        toast.error(`El código ${barcode} ya existe en el sistema`);
        setIsDetected(false);
        return;
      }

      // Si estamos en medio de una creación rápida, añadimos a la lista existente
      if (quickCreateOpen) {
          setScannedBarcodes(prev => {
              if (prev.includes(barcode)) return prev;
              return [...prev, barcode];
          });
          toast.success("Código adicional capturado");
          setTimeout(() => {
              setScannerOpen(false);
              setUseCamera(false);
              setIsDetected(false);
          }, 800);
          return;
      }

      setScannedBarcodes([barcode]);
      
      // Abrir modal de opciones para código no registrado
      setTimeout(() => {
        setScannerOpen(false);
        setUseCamera(false);
        setIsDetected(false);
        setScannedUnregisteredBarcode(barcode);
        setBarcodeNoMatchOpen(true);
      }, 500);
    } catch (e) {
      toast.error("Error al validar el código");
      setIsDetected(false);
    }
  };

  const handleReScan = () => {
      // Validar inputs primero
      if (!quickFormData.name.trim()) return toast.warning("Ingrese el nombre del producto primero");
      if (!quickFormData.price || parseFloat(quickFormData.price) <= 0) return toast.warning("Ingrese un precio válido");
      if (quickFormData.stock === "") return toast.warning("Ingrese la existencia inicial");

      setScannerOpen(true);
  };

  const handleStartScanner = () => {
    setScannedBarcodes([]);
    setScannerOpen(true);
  };

  const finalizeScan = () => {
    if (scannedBarcodes.length === 0) {
      toast.error("No has escaneado ningún código");
      return;
    }
    setScannerOpen(false);
    setUseCamera(false);
    setQuickCreateOpen(true);
  };

  useEffect(() => {
    if (!scannerOpen) {
      setUseCamera(false);
    }
  }, [scannerOpen]);

  // Manejar entrada de teclado (pistola) globalmente cuando el modal está abierto
  useEffect(() => {
    if (!scannerOpen || useCamera) return;

    let buffer = "";
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Enter") {
        if (buffer.length > 3) {
          onScanComplete(buffer);
        }
        buffer = "";
      } else if (e.key.length === 1) {
        buffer += e.key;
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [scannerOpen, useCamera, scannedBarcodes]);

  useEffect(() => {
    let html5QrCode: any = null;

    const startScanner = async () => {
      try {
        // Retry mechanism
        let element = null;
        for (let i = 0; i < 10; i++) {
          element = document.getElementById("reader");
          if (element) break;
          await new Promise(r => setTimeout(r, 100));
        }

        if (!element) return;

        html5QrCode = new Html5Qrcode("reader");
        await html5QrCode.start(
          { facingMode: "environment" },
          {
            fps: 30, // 30 FPS permite mayor tiempo de exposición de luz por fotograma (vital para códigos pequeños y nítidos)
            aspectRatio: 1.0, // Maximiza el área del sensor
            disableFlip: true,
            rememberLastUsedCamera: true,
            experimentalFeatures: {
                useBarCodeDetectorIfSupported: true // Aprovecha la API nativa de Chrome si está disponible
            },
            videoConstraints: {
                facingMode: "environment",
                focusMode: "continuous",
                width: { ideal: 1280 }, // Resolución HD ideal para enfoque macro rápido y procesamiento liviano
                height: { ideal: 720 },
                advanced: [{ 
                    focusMode: "continuous"
                }] as any
            }
          },
          (decodedText: string) => {
            onScanComplete(decodedText);
          },
          () => {}
        );
      } catch (err) {
        console.error("Camera error", err);
      }
    };

    if (useCamera && scannerOpen) {
      startScanner();
    }

    return () => {
      if (html5QrCode) {
        const cleanup = async () => {
            if (html5QrCode.isScanning) {
                await html5QrCode.stop();
            }
        };
        cleanup().catch(e => {});
      }
    };
  }, [useCamera, scannerOpen]);

  const handleManualBarcodeSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (manualBarcodeValue && !scannedBarcodes.includes(manualBarcodeValue)) {
      setScannedBarcodes([...scannedBarcodes, manualBarcodeValue]);
      toast.success("Código agregado manualmente");
    }
    setManualBarcodeValue("");
    setManualBarcodeOpen(false);
  };

  const handleQuickSave = async (e: React.FormEvent) => {
    e.preventDefault();
    const payload = {
      name: quickFormData.name,
      price: Number(quickFormData.price),
      stock: Number(quickFormData.stock),
      barcodes: scannedBarcodes
    };

    const saveOfflineProduct = async () => {
      const ts = Date.now();
      const tempProdId = `offline-prod-${ts}`;
      const tempVarId = `offline-var-${ts}`;
      const localProd = {
        id: tempProdId,
        name: payload.name,
        totalStock: payload.stock || 0,
        isWeighable: false,
        variants: [{
          id: tempVarId,
          name: "Principal",
          price: payload.price,
          stock: payload.stock || 0,
          sku: `OFF-${String(ts).slice(-5)}`,
          barcode: scannedBarcodes[0] || "",
          secondaryBarcodes: scannedBarcodes.slice(1),
        }],
        lastUpdated: ts,
      };
      await db.products.put(localProd as any);
      await enqueueOfflineAction("CREATE_PRODUCT", { ...payload, tempVariantId: tempVarId }, tempProdId);
      setProducts(prev => [localProd as any, ...prev]);
      setQuickCreateOpen(false);
      setQuickFormData({ name: "", price: "", stock: "" });
      setScannedBarcodes([]);
      toast.success("Producto guardado offline", {
        description: "Se sincronizará automáticamente al volver el internet.",
      });
    };

    try {
      if (!navigator.onLine) {
        await saveOfflineProduct();
        return;
      }
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/products/quick-create`, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          "Authorization": `Bearer ${token}`
        },
        body: JSON.stringify(payload)
      });
      if (res.ok) {
        toast.success("Producto creado exitosamente");

        // Remove from waitlist if came from there
        const pendingId = (window as any)._pendingWaitlistId;
        if (pendingId) {
          const delRes = await fetch(`${API}/products/waitlist/${pendingId}`, {
            method: "DELETE",
            headers: { "Authorization": `Bearer ${token}` }
          });
          if (delRes.ok) {
            setWaitlistItems(prev => prev.filter(w => w.id !== pendingId));
          }
          (window as any)._pendingWaitlistId = null;
        }

        setQuickCreateOpen(false);
        setQuickFormData({ name: "", price: "", stock: "" });
        setScannedBarcodes([]);
        load();
      } else {
        const err = await res.json().catch(() => ({}));
        toast.error(err.message || "Error al guardar producto");
      }
    } catch {
      await saveOfflineProduct();
    }
  };

  const handleBulkDelete = () => {
    const selectedIds = Object.keys(rowSelection);
    if (selectedIds.length === 0) return;
    setBulkDeleteConfirmOpen(true);
  };

  const confirmBulkDelete = async () => {
    setBulkDeleteConfirmOpen(false);
    const selectedIds = Object.keys(rowSelection);
    if (selectedIds.length === 0) return;

    toast.promise(
      async () => {
        const token = localStorage.getItem("token");
        let successCount = 0;
        let failCount = 0;

        for (const id of selectedIds) {
          try {
            const res = await fetch(`${API}/products/${id}`, {
              method: "DELETE",
              headers: { "Authorization": `Bearer ${token}` }
            });
            if (res.ok) {
              await db.products.delete(id);
              successCount++;
            } else {
              failCount++;
            }
          } catch (e) {
            failCount++;
          }
        }

        setProducts(prev => prev.filter(p => !selectedIds.includes(p.id)));
        setRowSelection({});
        
        if (failCount > 0) {
          throw new Error(`Se eliminaron ${successCount} productos, pero ${failCount} fallaron (posiblemente por historial de ventas).`);
        }
        return true;
      },
      {
        loading: "Eliminando productos seleccionados...",
        success: "Productos eliminados correctamente",
        error: (err) => err.message,
      }
    );
  };

  const handleBulkExport = () => {
    const selectedIds = Object.keys(rowSelection);
    const dataToExport = products
      .filter(p => selectedIds.includes(p.id))
      .map(p => ({
        ID: p.id,
        Nombre: p.name,
        Descripcion: p.description,
        Categoria: p.category?.name || "",
        Stock_Total: p.totalStock,
        Estado: p.status,
        Precio_Venta: p.variants?.[0]?.price || 0,
        SKU: p.variants?.[0]?.sku || "",
        Codigo_Barras: p.variants?.[0]?.barcode || ""
      }));

    if (dataToExport.length === 0) return;

    const ws = XLSX.utils.json_to_sheet(dataToExport);
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Seleccion_Productos");
    XLSX.writeFile(wb, `Syncro_Seleccion_${new Date().toISOString().split('T')[0]}.xlsx`);
    toast.success("Exportación de selección completada");
  };

  const handleDelete = async () => {
    if (!productToDelete) return;
    const deletingId = productToDelete.id;
    console.log('[Frontend] Deleting Product:', { id: deletingId, name: productToDelete.name });
    
    toast.promise(
      async () => {
        const token = localStorage.getItem("token");
        const url = `${API}/products/${deletingId}`;
        console.log('[Frontend] DELETE Request to:', url);
        
        const res = await fetch(url, {
          method: "DELETE",
          headers: { "Authorization": `Bearer ${token}` }
        });

        const data = await res.json().catch(() => ({}));
        console.log('[Frontend] Server Response:', data);

        if (!res.ok) {
          console.error('[Frontend] Global Deletion Error Body:', data);
          throw new Error(data.message || "Error al eliminar en servidor");
        }

        // IMPORTANT: Also remove from LOCAL DB
        try {
          await db.products.delete(deletingId);
          console.log('[Frontend] Deleted from local DB');
        } catch (localErr) {
          console.error('[Frontend] Error deleting from local DB:', localErr);
        }

        // Update local state immediately
        setProducts(prev => prev.filter(p => p.id !== deletingId));
        setProductToDelete(null);
        return true;
      },
      {
        loading: "Eliminando producto...",
        success: "Producto eliminado correctamente",
        error: (err) => err.message,
      }
    );
  };

  const applyShopFields = async (id: string, saved: any) => {
    const fields = {
      isPublishedOnSyncroShop: Boolean(saved.isPublishedOnSyncroShop),
      isFeaturedOnSyncroShop: Boolean(saved.isFeaturedOnSyncroShop),
      syncroShopBranchId: saved.syncroShopBranchId ?? null,
      syncroShopBranchName: saved.syncroShopBranchId ? branchNames[saved.syncroShopBranchId] ?? null : null,
    };
    setProducts(prev => prev.map(p => p.id === id ? { ...p, ...fields } : p));
    try { await db.products.update(id, fields); } catch (e) {}
  };

  const toggleSyncroShop = async (p: Product, change: { published?: boolean; featured?: boolean }) => {
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/products/${p.id}/syncro-shop`, {
        method: "PUT",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
        body: JSON.stringify({ ...change, branchId: localStorage.getItem("currentBranchId") || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.message || "No se pudo actualizar Syncro Shop");
      await applyShopFields(p.id, data);
      if (change.published !== undefined) {
        toast.success(change.published ? `"${p.name}" publicado en Syncro Shop` : `"${p.name}" retirado de Syncro Shop`);
      } else {
        toast.success(change.featured ? `"${p.name}" ahora es destacado` : `"${p.name}" ya no es destacado`);
      }
    } catch (e) {
      toast.error("Error de conexión");
    }
  };

  const handleBulkSyncroShop = async (published: boolean) => {
    const productIds = Object.keys(rowSelection);
    if (productIds.length === 0) return;
    try {
      const token = localStorage.getItem("token");
      const res = await fetch(`${API}/products/syncro-shop/bulk`, {
        method: "POST",
        headers: { "Content-Type": "application/json", "Authorization": `Bearer ${token}` },
        body: JSON.stringify({ productIds, published, branchId: localStorage.getItem("currentBranchId") || undefined }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) return toast.error(data.message || "No se pudo actualizar Syncro Shop");
      toast.success(published
        ? `${data.updated} producto(s) publicados${data.branch ? ` desde ${data.branch.name}` : ""}`
        : `${data.updated} producto(s) retirados de Syncro Shop`);
      setRowSelection({});
      load();
    } catch (e) {
      toast.error("Error de conexión");
    }
  };

  const columns: ColumnDef<Product>[] = [
    {
      id: "select",
      header: ({ table }) => (
        <Checkbox
          checked={table.getIsAllPageRowsSelected()}
          onCheckedChange={(value) => table.toggleAllPageRowsSelected(!!value)}
          aria-label="Select all"
          className="translate-y-[2px]"
        />
      ),
      cell: ({ row }) => (
        <Checkbox
          checked={row.getIsSelected()}
          onCheckedChange={(value) => row.toggleSelected(!!value)}
          aria-label="Select row"
          className="translate-y-[2px]"
        />
      ),
      enableSorting: false,
      enableHiding: false,
    },
    {
      accessorKey: "name",
      header: "Producto",
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div
            className="flex items-center gap-3 cursor-pointer group/row"
            onClick={() => openDetail(p)}
          >
            <div className="bg-muted size-12 rounded-lg overflow-hidden flex items-center justify-center border shrink-0 group-hover/row:border-primary/50 transition-colors">
              {p.image ? (
                <img src={p.image} alt={p.name} loading="lazy" decoding="async" className="size-full object-cover" />
              ) : (
                <IconPackage size={24} className="text-muted-foreground" />
              )}
            </div>
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <p className="font-bold text-sm leading-tight text-foreground group-hover/row:text-primary transition-colors">{p.name}</p>
                <SyncroShopBadges
                  published={p.isPublishedOnSyncroShop}
                  featured={p.isFeaturedOnSyncroShop}
                  branchName={p.syncroShopBranchName}
                />
              </div>
              <p className="text-xs text-muted-foreground mt-1">
                {p.variants?.length || 0} variantes
              </p>
            </div>
          </div>
        );
      },
    },
    {
      accessorKey: "price",
      header: "Precio",
      cell: ({ row }) => {
        const p = row.original;
        const price = p.variants?.[0]?.price || 0;
        return (
          <div className="flex flex-col">
            <span className="font-bold text-sm text-foreground">{formatPrice(price)}</span>
            {currency !== "VES" && (
              <span className="text-[11px] text-muted-foreground font-medium tabular-nums">
                Bs {(price * exchangeRate).toLocaleString('es-VE', { minimumFractionDigits: 2 })}
              </span>
            )}
          </div>
        );
      },
    },
    {
      accessorKey: "category",
      header: "Categoría",
      cell: ({ row }) => (
        <Badge variant="outline" className="font-normal">
          {row.original.category?.name || "Sin categoría"}
        </Badge>
      ),
    },
    {
      accessorKey: "status",
      header: "Estado stock",
      cell: ({ row }) => {
        const { status, totalStock } = row.original;
        return (
          <Badge variant={status === 'CRITICAL' ? "destructive" : status === 'LOW' ? "warning" : "secondary"} className="font-bold">
            {totalStock} unid. {status && status !== 'NORMAL' && `(${status})`}
          </Badge>
        );
      },
    },
    {
      id: "actions",
      header: "",
      cell: ({ row }) => {
        const p = row.original;
        return (
          <div className="flex items-center justify-end gap-2">
            {isSyncroVendor && (
              <>
                <Button
                  variant="ghost" size="icon"
                  className={cn("size-8", p.isPublishedOnSyncroShop ? "text-primary bg-primary/10 hover:bg-primary/15" : "text-muted-foreground")}
                  title={p.isPublishedOnSyncroShop ? "Retirar de Syncro Shop" : "Publicar en Syncro Shop"}
                  onClick={() => {
                    if (p.isPublishedOnSyncroShop) {
                      toggleSyncroShop(p, { published: false });
                    } else {
                      setImportModalProduct(p);
                    }
                  }}
                >
                  <IconBuildingStore size={15} />
                </Button>
                <Button
                  variant="ghost" size="icon"
                  disabled={!p.isPublishedOnSyncroShop}
                  className={cn("size-8", p.isFeaturedOnSyncroShop ? "text-amber-500 bg-amber-500/10 hover:bg-amber-500/15" : "text-muted-foreground")}
                  title={p.isFeaturedOnSyncroShop ? "Quitar de destacados" : "Destacar en Syncro Shop"}
                  onClick={() => toggleSyncroShop(p, { featured: !p.isFeaturedOnSyncroShop })}
                >
                  {p.isFeaturedOnSyncroShop ? <IconStarFilled size={15} /> : <IconStar size={15} />}
                </Button>
              </>
            )}
            <Button variant="ghost" size="icon" className="size-8 text-primary" title="Ver ficha" onClick={() => openDetail(p)}>
              <IconEye size={16} />
            </Button>
            <Button variant="ghost" size="icon" className="size-8" title="Editar producto" onClick={() => openDetail(p, true)}>
              <IconPencil size={15} />
            </Button>
            <Button variant="ghost" size="icon" className="size-8 text-rose-500 hover:text-rose-600 hover:bg-rose-50" title="Eliminar producto" onClick={() => setProductToDelete(p)}>
              <IconTrash size={15} />
            </Button>
          </div>
        );
      },
    },
  ];

  const handleExport = () => {
    try {
      const selectedIds = Object.keys(rowSelection);
      const isSelected = selectedIds.length > 0;
      
      const productsToExport = isSelected 
        ? products.filter(p => selectedIds.includes(p.id)) 
        : products;

      if (productsToExport.length === 0) return toast.info("No hay productos para exportar");

      const dataToExport = productsToExport.map(p => ({
        ID: p.id,
        Nombre: p.name,
        Descripcion: p.description,
        Categoria: p.category?.name || "",
        Stock_Total: p.totalStock,
        Estado: p.status,
        Precio_Venta: p.variants?.[0]?.price || 0,
        SKU: p.variants?.[0]?.sku || "",
        Codigo_Barras: p.variants?.[0]?.barcode || ""
      }));

      const ws = XLSX.utils.json_to_sheet(dataToExport);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Productos");
      XLSX.writeFile(wb, `Syncro_Productos_${isSelected ? 'Seleccion_' : ''}${new Date().toISOString().split('T')[0]}.xlsx`);
      toast.success(isSelected ? "Selección exportada exitosamente" : "Catálogo completo exportado");
    } catch (e) {
      toast.error("Error al exportar datos");
    }
  };

  const handleImport = async (file: File) => {
    setIsImporting(true);
    setImportProgress(0);
    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const data = e.target?.result;
        const workbook = XLSX.read(data, { type: 'binary' });
        const sheetName = workbook.SheetNames[0];
        const rows = XLSX.utils.sheet_to_json(workbook.Sheets[sheetName]);
        const token = localStorage.getItem("token");

        const normalizeRows = rows.map((rawRow: any) => {
          const row: any = {};
          for (const key in rawRow) {
            const cleanKey = key.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/\s+/g, '_');
            row[cleanKey] = rawRow[key];
          }
          return row;
        });

        if (importBarcodeOnly) {
          const items = normalizeRows.map((row) => {
            const rawBarcodes = String(row.codigo_de_barras ?? row.codigo_barras ?? row.barcode ?? "").trim();
            const barcodes = rawBarcodes
              .split(/[;,]+/)
              .map((c) => c.trim())
              .filter(Boolean);
            return {
              productId: row.id ? String(row.id).trim() : undefined,
              sku: row.codigo || row.sku ? String(row.codigo || row.sku).trim() : undefined,
              name: row.nombre || row.producto || row.name ? String(row.nombre || row.producto || row.name).trim() : undefined,
              barcodes,
            };
          }).filter((it) => it.barcodes.length > 0 && (it.productId || it.sku || it.name));

          if (items.length === 0) {
            toast.info("No se encontraron códigos de barras válidos en el archivo (usa la columna Codigo_Barras).");
            return;
          }

          setImportProgress(40);

          if (!navigator.onLine) {
            const normText = (s?: string) => String(s || "").trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
            let queued = 0;
            for (const item of items) {
              const target = products.find((p) =>
                (item.productId && p.id === item.productId) ||
                (item.sku && p.variants?.some((v) => String(v.sku || "").trim().toLowerCase() === item.sku!.toLowerCase())) ||
                (item.name && normText(p.name) === normText(item.name)),
              );
              const v = target?.variants?.[0];
              if (!target || !v) continue;
              for (const code of item.barcodes) {
                await enqueueOfflineAction("LINK_BARCODE", { variantId: v.id, barcode: code });
                applyQuickBarcodeChange(target.id, v.id, code, "assign");
                queued++;
              }
            }
            setImportProgress(100);
            toast.success(`${queued} código(s) encolados offline para sincronizar al volver internet`);
            setImportOpen(false);
            return;
          }

          const res = await fetch(`${API}/products/barcodes/bulk`, {
            method: "POST",
            headers: {
              "Content-Type": "application/json",
              "Authorization": `Bearer ${token}`,
            },
            body: JSON.stringify({ items }),
          });
          const summary = await res.json().catch(() => null);
          if (!res.ok) throw new Error(summary?.message || "No se pudo actualizar los códigos");
          setImportProgress(100);
          toast.success(
            `Códigos actualizados: ${summary.updated} producto(s)` +
            (summary.notFound ? ` · ${summary.notFound} no encontrados` : "") +
            (summary.conflicts?.length ? ` · ${summary.conflicts.length} repetido(s)` : ""),
          );
          if (summary.conflicts?.length) {
            toast.warning(`Códigos repetidos omitidos: ${summary.conflicts.slice(0, 3).join(", ")}`);
          }
          setImportOpen(false);
          load();
          return;
        }

        let successCount = 0;
        const total = normalizeRows.length;

        const parseNumber = (val: any) => {
          if (typeof val === 'number') return val;
          if (typeof val === 'string') {
            const cleaned = val.replace(/[^\d,\.-]/g, '').replace(',', '.');
            const num = Number(cleaned);
            return isNaN(num) ? 0 : num;
          }
          return 0;
        };

        for (let i = 0; i < total; i++) {
          const row = normalizeRows[i];
          const rawPrice = row.precio_de_venta ?? row.precio_venta ?? row.precio_usd ?? row.precio ?? row.price;
          const rawCost = row.precio_de_costo ?? row.precio_costo ?? row.costo_usd ?? row.costo ?? row.cost;
          const rawStock = row.stock ?? row.stock_total ?? row.existencia ?? row.cantidad;
          const rawBarcode = row.codigo_de_barras ?? row.codigo_barras ?? row.barcode;

          const payload: any = {
            name: row.nombre || row.producto || row.name || "Sin nombre",
            price: rawPrice !== undefined && rawPrice !== "" ? parseNumber(rawPrice) : undefined,
            cost: rawCost !== undefined && rawCost !== "" ? parseNumber(rawCost) : undefined,
            stock: rawStock !== undefined && rawStock !== "" ? parseNumber(rawStock) : undefined,
            minStock: parseNumber(row.stock_minimo || row.min_stock || 1),
            sku: String(row.codigo || row.sku || ""),
            barcodes: rawBarcode ? [String(rawBarcode).trim()] : [],
            categoryName: row.categoria || row.category || "",
            supplierName: row.proveedor || row.supplier || "",
            isWeighable: !!(row.pesable || row.isweighable || false),
            description: row.descripcion || row.description || "",
            branchId: localStorage.getItem("currentBranchId") || ""
          };

          const res = await fetch(`${API}/products/quick-create`, {
            method: "POST",
            headers: { 
              "Content-Type": "application/json",
              "Authorization": `Bearer ${token}`
            },
            body: JSON.stringify(payload)
          });
          if (res.ok) successCount++;
          
          setImportProgress(Math.round(((i + 1) / total) * 100));
        }

        toast.success(`Importación finalizada: ${successCount} productos procesados (creados/actualizados)`);
        setImportOpen(false);
        load();
      } catch (err: any) {
        toast.error(err?.message || "Error al procesar el archivo");
      } finally {
        setIsImporting(false);
        setImportProgress(0);
      }
    };
    reader.readAsBinaryString(file);
  };

  const applyQuickBarcodeChange = useCallback(
    (productId: string, variantId: string, code: string, action: "assign" | "unassign") => {
      setProducts((prev) =>
        prev.map((p) => {
          if (p.id !== productId) return p;
          const nextVariants = (p.variants || []).map((v) => {
            if (v.id !== variantId) return v;
            if (action === "assign") {
              const hasPrimary = !!v.barcode?.trim();
              if (!hasPrimary) return { ...v, barcode: code };
              const nextSec = Array.isArray(v.secondaryBarcodes) ? [...v.secondaryBarcodes] : [];
              if (!nextSec.some((c) => sameBarcode(c, code))) nextSec.push(code);
              return { ...v, secondaryBarcodes: nextSec };
            }
            const remainingSec = (v.secondaryBarcodes || []).filter((c) => !sameBarcode(c, code));
            const removingPrimary = sameBarcode(v.barcode, code);
            return {
              ...v,
              barcode: removingPrimary ? (remainingSec[0] || "") : v.barcode,
              secondaryBarcodes: removingPrimary ? remainingSec.slice(1) : remainingSec,
            };
          });
          void db.products.update(productId, { variants: nextVariants } as any).catch(() => {});
          return { ...p, variants: nextVariants };
        }),
      );
    },
    [],
  );

  const missingBarcodeCount = React.useMemo(
    () =>
      products.filter(
        (p) =>
          p.variants?.length > 0 &&
          !p.variants[0].barcode?.trim() &&
          !(Array.isArray(p.variants[0].secondaryBarcodes) && p.variants[0].secondaryBarcodes.some((c) => c?.trim())),
      ).length,
    [products],
  );

  const downloadTemplate = () => {
    const template = [
      { Nombre: "Ejemplo Producto", Precio_Venta: 100.50, Stock: 50, Codigo_Barras: "123456789" }
    ];
    const ws = XLSX.utils.json_to_sheet(template);
    const csv = XLSX.utils.sheet_to_csv(ws);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const link = document.createElement("a");
    link.href = URL.createObjectURL(blob);
    link.setAttribute("download", "plantilla_importacion_syncro.csv");
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  const shopFilteredProducts = products.filter(p =>
    shopFilter === 'published' ? p.isPublishedOnSyncroShop
    : shopFilter === 'featured' ? p.isPublishedOnSyncroShop && p.isFeaturedOnSyncroShop
    : shopFilter === 'unpublished' ? !p.isPublishedOnSyncroShop
    : true
  );
  const shopCounts = {
    all: products.length,
    published: products.filter(p => p.isPublishedOnSyncroShop).length,
    featured: products.filter(p => p.isPublishedOnSyncroShop && p.isFeaturedOnSyncroShop).length,
    unpublished: products.filter(p => !p.isPublishedOnSyncroShop).length,
  };
  const filteredProducts = shopFilteredProducts.filter(p =>
    p.name.toLowerCase().includes(gridSearch.toLowerCase()) ||
    p.category?.name?.toLowerCase().includes(gridSearch.toLowerCase()) ||
    p.variants?.some((v: any) => variantMatchesQuery(v, gridSearch))
  );
  const totalGridPages = Math.max(1, Math.ceil(filteredProducts.length / gridPageSize));
  const paginatedGridProducts = filteredProducts.slice(
    (gridPage - 1) * gridPageSize,
    gridPage * gridPageSize
  );

  return (
    <div className="ui-page min-w-0">
      <div className="flex flex-col lg:flex-row lg:justify-between lg:items-end gap-4">
        <div>
          <div className="flex items-center gap-2">
            <h1 className="ui-page-title">Syncro retail hub</h1>
            <Badge variant={isOnline ? "success" : "destructive"} className="hidden sm:inline-flex">
              {isOnline ? 'Online' : 'Offline'}
            </Badge>
          </div>
          <p className="text-muted-foreground text-xs sm:text-sm mt-1">Gestión avanzada de productos y variantes</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {/* View toggle */}
          <div className="flex items-center border rounded-lg overflow-hidden bg-muted/40 p-0.5 gap-0.5">
            <button
              onClick={() => setViewMode('table')}
              className={cn(
                "p-1.5 rounded-md transition-all duration-200",
                viewMode === 'table'
                  ? "bg-background shadow-sm text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
              title="Vista tabla"
            >
              <IconLayoutList size={16} />
            </button>
            <button
              onClick={() => setViewMode('grid')}
              className={cn(
                "p-1.5 rounded-md transition-all duration-200",
                viewMode === 'grid'
                  ? "bg-background shadow-sm text-primary"
                  : "text-muted-foreground hover:text-foreground"
              )}
              title="Vista cuadrícula"
            >
              <IconLayoutGrid size={16} />
            </button>
          </div>
          <Button variant="outline" size="sm" className="h-9 gap-1.5 border-primary/20 text-muted-foreground text-xs sm:text-sm" onClick={handleExport}>
            <IconDownload size={15} /> Exportar
          </Button>
          <Button variant="outline" size="sm" className="h-9 gap-1.5 border-primary/20 text-muted-foreground text-xs sm:text-sm" onClick={() => setImportOpen(true)}>
            <IconUpload size={15} /> Importar
          </Button>
          <Button variant="outline" size="sm" className="h-9 gap-1.5 border-primary/20 text-primary text-xs sm:text-sm" onClick={handleStartScanner}>
            <IconScan size={15} /> Escaneo
          </Button>
          <Button variant="outline" size="sm" className="h-9 gap-1.5 border-primary/30 text-primary text-xs sm:text-sm" onClick={() => setQuickBarcodeOpen(true)}>
            <IconBarcode size={15} /> Pistolear códigos
            {missingBarcodeCount > 0 && (
              <Badge className="ml-0.5 h-4 px-1.5 text-[10px] bg-primary/15 text-primary border border-primary/25 tabular-nums">
                {missingBarcodeCount}
              </Badge>
            )}
          </Button>
          <Button variant="outline" size="sm" className="h-9 gap-1.5 border-primary/20 text-orange-500 hover:bg-orange-500/10 text-xs sm:text-sm" onClick={loadWaitlist}>
            <IconList size={15} /> Lista de espera 
            {waitlistItems.length > 0 && <Badge className="ml-1 px-1 h-4 bg-orange-500">{waitlistItems.length}</Badge>}
          </Button>
          <Button size="sm" className="h-9 gap-1.5 shadow-lg shadow-primary/20 text-xs sm:text-sm" onClick={() => router.push("/dashboard/productos/nuevo")}>
            <IconPlus size={15} /> Nuevo producto
          </Button>
        </div>
      </div>

      {isSyncroVendor && (
        <div className="flex items-center gap-2 flex-wrap -mt-2">
          <span className="text-xs font-semibold text-muted-foreground flex items-center gap-1.5 mr-1">
            <IconBuildingStore size={14} className="text-primary" /> Syncro Shop:
          </span>
          {([
            ['all', 'Todos'],
            ['published', 'Publicados'],
            ['featured', `Destacados (${shopCounts.featured}/${maxFeatured})`],
            ['unpublished', 'No publicados'],
          ] as const).map(([key, label]) => (
            <button
              key={key}
              onClick={() => { setShopFilter(key); setGridPage(1); }}
              className={cn(
                "h-7 px-3 rounded-full border text-xs font-semibold transition-colors",
                shopFilter === key ? "bg-primary text-primary-foreground border-primary" : "bg-background text-muted-foreground hover:text-foreground hover:border-primary/40"
              )}
            >
              {label}{key !== 'featured' && <span className="ml-1 opacity-70">{shopCounts[key]}</span>}
            </button>
          ))}
        </div>
      )}

      {/* TABLE VIEW */}
      {viewMode === 'table' && (
        <PosTable
          columns={columns}
          data={shopFilteredProducts}
          loading={loading}
          rowSelection={rowSelection}
          onRowSelectionChange={setRowSelection}
          getRowId={(row) => row.id}
          searchPlaceholder="Buscar por nombre, SKU o código de barras..."
          bulkActions={
            Object.keys(rowSelection).length > 0 && (
              <div className="flex items-center gap-2">
                {isSyncroVendor && (
                  <>
                    <Button variant="outline" size="sm" className="h-8 gap-2 font-bold text-xs text-primary border-primary/30" onClick={() => handleBulkSyncroShop(true)}>
                      <IconBuildingStore size={14} /> Publicar
                    </Button>
                    <Button variant="outline" size="sm" className="h-8 gap-2 font-bold text-xs" onClick={() => handleBulkSyncroShop(false)}>
                      Retirar de Syncro Shop
                    </Button>
                  </>
                )}
                <Button 
                  variant="destructive" 
                  size="sm" 
                  className="h-8 gap-2 font-bold text-xs"
                  onClick={handleBulkDelete}
                >
                  <IconTrash size={14} /> Eliminar ({Object.keys(rowSelection).length})
                </Button>
              </div>
            )
          }
        />
      )}

      {/* GRID VIEW */}
      {viewMode === 'grid' && (
        <div className="flex flex-col gap-4">
          {/* Search bar for grid */}
          <div className="flex items-center gap-4">
            <div className="relative flex-1">
              <svg className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" width="15" height="15" viewBox="0 0 15 15" fill="none" xmlns="http://www.w3.org/2000/svg"><path d="M10 6.5C10 8.433 8.433 10 6.5 10C4.567 10 3 8.433 3 6.5C3 4.567 4.567 3 6.5 3C8.433 3 10 4.567 10 6.5ZM9.30884 10.0159C8.53901 10.6318 7.56251 11 6.5 11C4.01472 11 2 8.98528 2 6.5C2 4.01472 4.01472 2 6.5 2C8.98528 2 11 4.01472 11 6.5C11 7.56251 10.6318 8.53901 10.0159 9.30884L12.8536 12.1464C13.0488 12.3417 13.0488 12.6583 12.8536 12.8536C12.6583 13.0488 12.3417 13.0488 12.1464 12.8536L9.30884 10.0159Z" fill="currentColor" fillRule="evenodd" clipRule="evenodd"></path></svg>
              <input
                type="text"
                placeholder="Buscar por nombre o categoría..."
                value={gridSearch}
                onChange={e => { setGridSearch(e.target.value); setGridPage(1); }}
                className="w-full h-9 pl-9 pr-4 rounded-lg border bg-background text-sm outline-none focus:ring-2 focus:ring-primary/30 transition-all"
              />
            </div>
            {Object.keys(rowSelection).length > 0 && isSyncroVendor && (
              <>
                <Button variant="outline" size="sm" className="h-9 gap-2 font-bold text-xs text-primary border-primary/30" onClick={() => handleBulkSyncroShop(true)}>
                  <IconBuildingStore size={14} /> Publicar ({Object.keys(rowSelection).length})
                </Button>
                <Button variant="outline" size="sm" className="h-9 gap-2 font-bold text-xs" onClick={() => handleBulkSyncroShop(false)}>
                  Retirar de Syncro Shop
                </Button>
              </>
            )}
            {Object.keys(rowSelection).length > 0 && (
              <Button 
                variant="destructive" 
                size="sm" 
                className="h-9 gap-2 font-bold text-xs px-4 shadow-lg shadow-rose-500/10"
                onClick={handleBulkDelete}
              >
                <IconTrash size={14} /> Eliminar seleccionados ({Object.keys(rowSelection).length})
              </Button>
            )}
          </div>

          {/* Skeleton grid */}
          {loading && (
            <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
              {Array.from({ length: 10 }).map((_, i) => (
                <div key={i} className="rounded-2xl border bg-card overflow-hidden animate-pulse">
                  <div className="aspect-square bg-muted" />
                  <div className="p-3 space-y-2">
                    <div className="h-3 bg-muted rounded w-3/4" />
                    <div className="h-2.5 bg-muted rounded w-1/2" />
                    <div className="h-3 bg-muted rounded w-1/3 mt-1" />
                  </div>
                </div>
              ))}
            </div>
          )}

          {/* Product cards */}
          {!loading && (
            <>
              {filteredProducts.length === 0 && (
                <div className="flex flex-col items-center justify-center py-20 text-muted-foreground gap-3">
                  <IconPackage size={48} stroke={1} />
                  <p className="text-sm">No se encontraron productos</p>
                </div>
              )}
              <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-4">
                {paginatedGridProducts.map(p => {
                  const statusColor =
                    p.status === 'CRITICAL'
                      ? 'bg-rose-500/10 text-rose-500 border-rose-500/20'
                      : p.status === 'LOW'
                      ? 'bg-amber-500/10 text-amber-600 border-amber-500/20'
                      : 'bg-emerald-500/10 text-emerald-600 border-emerald-500/20';
                  const price = p.variants?.[0]?.price ?? 0;
                  return (
                    <div
                      key={p.id}
                      className="group relative rounded-2xl border bg-card overflow-hidden hover:border-primary/40 hover:shadow-lg hover:shadow-primary/5 transition-all duration-300 cursor-pointer"
                      onClick={() => openDetail(p)}
                    >
                      {/* Product image */}
                      <div className="aspect-square bg-muted flex items-center justify-center overflow-hidden relative">
                        {p.image ? (
                          <img src={p.image} alt={p.name} loading="lazy" decoding="async" className="size-full object-cover group-hover:scale-105 transition-transform duration-500" />
                        ) : (
                          <IconPackage size={40} className="text-muted-foreground/30" stroke={1.2} />
                        )}
                        {/* Stock badge overlay */}
                        <div className={cn("absolute top-2 right-2 text-[9px] font-bold px-1.5 py-0.5 rounded-full border z-10", statusColor)}>
                          {p.totalStock} u.
                        </div>
                        {/* Syncro Shop badge overlay */}
                        <SyncroShopBadges
                          published={p.isPublishedOnSyncroShop}
                          featured={p.isFeaturedOnSyncroShop}
                          tone="solid"
                          className="absolute top-2 left-2 z-10 right-12 flex-col items-start"
                        />
                        {/* Hover actions overlay */}
                        <div className="absolute inset-0 bg-background/80 backdrop-blur-sm opacity-0 group-hover:opacity-100 transition-all duration-200 flex items-center justify-center gap-2">
                          <button
                            onClick={e => { e.stopPropagation(); openDetail(p); }}
                            className="size-8 rounded-full bg-background border shadow-sm flex items-center justify-center text-primary hover:bg-primary hover:text-primary-foreground transition-colors"
                            title="Ver ficha"
                          >
                            <IconEye size={14} />
                          </button>
                          {isSyncroVendor && (
                            <>
                              <button
                                onClick={e => {
                                  e.stopPropagation();
                                  if (p.isPublishedOnSyncroShop) {
                                    toggleSyncroShop(p, { published: false });
                                  } else {
                                    setImportModalProduct(p);
                                  }
                                }}
                                className={cn("size-8 rounded-full border shadow-sm flex items-center justify-center transition-colors", p.isPublishedOnSyncroShop ? "bg-primary text-primary-foreground" : "bg-background text-muted-foreground hover:text-primary")}
                                title={p.isPublishedOnSyncroShop ? "Retirar de Syncro Shop" : "Publicar en Syncro Shop"}
                              >
                                <IconBuildingStore size={14} />
                              </button>
                              {p.isPublishedOnSyncroShop && (
                                <button
                                  onClick={e => { e.stopPropagation(); toggleSyncroShop(p, { featured: !p.isFeaturedOnSyncroShop }); }}
                                  className={cn("size-8 rounded-full border shadow-sm flex items-center justify-center transition-colors", p.isFeaturedOnSyncroShop ? "bg-amber-500 text-white" : "bg-background text-muted-foreground hover:text-amber-500")}
                                  title={p.isFeaturedOnSyncroShop ? "Quitar de destacados" : "Destacar"}
                                >
                                  {p.isFeaturedOnSyncroShop ? <IconStarFilled size={14} /> : <IconStar size={14} />}
                                </button>
                              )}
                            </>
                          )}
                          <button
                            onClick={e => { e.stopPropagation(); openDetail(p, true); }}
                            className="size-8 rounded-full bg-background border shadow-sm flex items-center justify-center hover:bg-foreground hover:text-background transition-colors"
                            title="Editar"
                          >
                            <IconPencil size={14} />
                          </button>
                          <button
                            onClick={e => { e.stopPropagation(); setProductToDelete(p); }}
                            className="size-8 rounded-full bg-background border shadow-sm flex items-center justify-center text-rose-500 hover:bg-rose-500 hover:text-white transition-colors"
                            title="Eliminar"
                          >
                            <IconTrash size={14} />
                          </button>
                        </div>
                        
                        {/* Selector para modo Grid */}
                        <div 
                          className={cn(
                            "absolute top-2 left-2 z-20 transition-opacity duration-200",
                            Object.keys(rowSelection).length > 0 ? "opacity-100" : "opacity-0 group-hover:opacity-100"
                          )}
                          onClick={e => e.stopPropagation()}
                        >
                          <Checkbox
                            checked={!!rowSelection[p.id]}
                            onCheckedChange={(val) => {
                              setRowSelection(prev => {
                                const next = { ...prev };
                                if (val) next[p.id] = true;
                                else delete next[p.id];
                                return next;
                              });
                            }}
                            className="bg-background shadow-md border-primary/20 data-[state=checked]:bg-primary data-[state=checked]:text-primary-foreground"
                          />
                        </div>
                      </div>

                      {/* Card info */}
                      <div className="p-3 space-y-1.5">
                        <p className="font-semibold text-sm leading-tight line-clamp-2 group-hover:text-primary transition-colors">{p.name}</p>
                        <div className="flex items-center justify-between">
                          <span className="text-[10px] text-muted-foreground bg-muted px-1.5 py-0.5 rounded-md truncate max-w-[70%]">
                            {p.category?.name || 'Sin categoría'}
                          </span>
                          <span className="text-sm font-bold text-primary">${price}</span>
                        </div>
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Pagination footer — same style as the table */}
              {filteredProducts.length > 0 && (
                <div className="flex items-center justify-between border-t pt-3 text-xs text-muted-foreground">
                  <span>{filteredProducts.length} registro(s)</span>
                  <div className="flex items-center gap-4">
                    {/* Rows per page */}
                    <div className="flex items-center gap-2">
                      <span>Filas por página</span>
                      <select
                        value={gridPageSize}
                        onChange={e => { setGridPageSize(Number(e.target.value)); setGridPage(1); }}
                        className="h-7 rounded-md border bg-background px-2 text-xs cursor-pointer outline-none focus:ring-2 focus:ring-primary/30"
                      >
                        {[10, 20, 30, 50].map(s => (
                          <option key={s} value={s}>{s}</option>
                        ))}
                      </select>
                    </div>
                    {/* Page info */}
                    <span>Página {gridPage} de {totalGridPages}</span>
                    {/* Nav buttons */}
                    <div className="flex items-center gap-1">
                      <button
                        onClick={() => setGridPage(1)}
                        disabled={gridPage === 1}
                        className="size-7 flex items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        title="Primera página"
                      >
                        <svg width="12" height="12" viewBox="0 0 15 15" fill="none"><path d="M2 7.5L7.5 2M2 7.5L7.5 13M2 7.5H13M8.5 2L14 7.5M8.5 13L14 7.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                      </button>
                      <button
                        onClick={() => setGridPage(p => Math.max(1, p - 1))}
                        disabled={gridPage === 1}
                        className="size-7 flex items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        title="Anterior"
                      >
                        <svg width="12" height="12" viewBox="0 0 15 15" fill="none"><path d="M9 11L5 7.5L9 4" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                      </button>
                      <button
                        onClick={() => setGridPage(p => Math.min(totalGridPages, p + 1))}
                        disabled={gridPage === totalGridPages}
                        className="size-7 flex items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        title="Siguiente"
                      >
                        <svg width="12" height="12" viewBox="0 0 15 15" fill="none"><path d="M6 4L10 7.5L6 11" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                      </button>
                      <button
                        onClick={() => setGridPage(totalGridPages)}
                        disabled={gridPage === totalGridPages}
                        className="size-7 flex items-center justify-center rounded-md border bg-background hover:bg-muted disabled:opacity-40 disabled:cursor-not-allowed transition-colors"
                        title="Última página"
                      >
                        <svg width="12" height="12" viewBox="0 0 15 15" fill="none"><path d="M13 7.5L7.5 2M13 7.5L7.5 13M13 7.5H2M6.5 2L1 7.5M6.5 13L1 7.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round"/></svg>
                      </button>
                    </div>
                  </div>
                </div>
              )}
            </>
          )}
        </div>
      )}

      <style jsx global>{`
        * {
            font-family: ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif !important;
        }
        #reader {
          position: relative;
          background: #000;
          width: 100% !important;
          height: 100% !important;
        }
        #reader video, 
        #reader canvas,
        #reader div {
            width: 100% !important;
            height: 100% !important;
            object-fit: cover !important;
            object-position: center !important;
            margin: 0 !important;
            padding: 0 !important;
            border: none !important;
        }
        #reader__scan_region {
            background: transparent !important;
        }
        #reader__dashboard {
            display: none !important;
        }
        #reader__scan_region svg rect {
            display: none !important;
        }
        #qr-shaded-region {
            display: none !important;
        }
        @keyframes scanline {
            0% { top: 10%; opacity: 0; }
            50% { top: 90%; opacity: 1; }
            100% { top: 10%; opacity: 0; }
        }
        .animate-scanline {
            position: absolute;
            background: linear-gradient(to bottom, transparent, currentColor, transparent);
            box-shadow: 0 0 25px currentColor;
            height: 4px !important;
            filter: blur(1px);
            animation: scanline 2.5s ease-in-out infinite;
        }
        .hide-close-btn button[class*="absolute"] {
            display: none !important;
        }
      `}</style>

      <Sheet open={detailOpen} onOpenChange={setDetailOpen}>
        <SheetContent className="sm:max-w-2xl overflow-y-auto hide-close-btn">
          {selectedProduct && (
            <div className="space-y-6 py-4 px-4 md:px-6">
              {!isEditing ? (
                <>
                  {/* VIEW MODE LAYOUT */}
                  <SheetHeader className="relative">
                    <div className="absolute top-0 right-0">
                      <Button 
                        variant="outline" 
                        size="sm" 
                        className="gap-1.5 h-8 text-xs font-bold text-primary border-primary/20 hover:bg-primary/5 shadow-sm"
                        onClick={() => setIsEditing(true)}
                      >
                        <IconPencil size={14} /> Editar producto
                      </Button>
                    </div>
                    <div className="flex items-start gap-4 pr-20">
                      <div className="size-24 bg-muted rounded-2xl overflow-hidden border-2 border-primary/10 shrink-0">
                        {selectedProduct.image ? <img src={selectedProduct.image} className="size-full object-cover" /> : <div className="size-full flex items-center justify-center opacity-20"><IconPackage size={40}/></div>}
                      </div>
                      <div className="flex-1">
                         <div className="flex items-center gap-2 mb-2">
                            <Badge variant="outline">{selectedProduct.category?.name || "Retail"}</Badge>
                            {selectedProduct.supplier && (
                               <Badge className="bg-primary/10 text-primary border-primary/20">{selectedProduct.supplier.name}</Badge>
                            )}
                         </div>
                         <SheetTitle className="text-2xl sm:text-3xl font-bold tracking-[-0.02em] leading-tight mb-2">{selectedProduct.name}</SheetTitle>
                         <p className="text-muted-foreground text-sm line-clamp-2">{selectedProduct.description || "Sin descripción de producto disponible."}</p>
                      </div>
                    </div>
                    <div className="grid grid-cols-2 md:grid-cols-4 gap-3.5 mt-6">
                     <div className="bg-[var(--surface-elevated)] p-4 rounded-2xl border border-primary/20">
                       <p className="text-xs font-semibold text-primary mb-1">Stock total</p>
                       <p className="text-2xl font-bold tabular-nums">{selectedProduct.totalStock}</p>
                     </div>
                     <div className="bg-[var(--surface-inset)] p-4 rounded-2xl border border-border/70">
                       <p className="text-xs font-medium text-muted-foreground mb-1">Costo estim.</p>
                       <p className="text-2xl font-bold tabular-nums">${selectedProduct.variants?.[0]?.cost || 0}</p>
                     </div>
                     <div className="bg-[var(--surface-inset)] p-4 rounded-2xl border border-border/70">
                       <p className="text-xs font-medium text-muted-foreground mb-1">Ventas (7d)</p>
                       <p className="text-2xl font-bold tabular-nums">{stats?.totalSoldLast7Days || 0}</p>
                     </div>
                     <div className="bg-[var(--surface-inset)] p-4 rounded-2xl border border-border/70">
                       <p className="text-xs font-medium text-muted-foreground mb-1">Margen</p>
                       <p className="text-2xl font-bold tabular-nums">
                         {selectedProduct.variants?.[0]?.cost 
                            ? `${Math.round(((selectedProduct.variants[0].price - selectedProduct.variants[0].cost) / selectedProduct.variants[0].price) * 100)}%` 
                            : "0%"}
                       </p>
                     </div>
                   </div>
                  </SheetHeader>

                  <Tabs defaultValue="variantes">
                    <TabsList className="w-full">
                      <TabsTrigger value="variantes" className="flex-1">Variantes</TabsTrigger>
                      <TabsTrigger value="stats" className="flex-1">Inteligencia</TabsTrigger>
                    </TabsList>

                    <TabsContent value="variantes" className="mt-6 space-y-4">
                      {selectedProduct.variants?.map((v: any, idx) => (
                         <div key={v.id || v.sku || idx} className="p-5 rounded-2xl border border-border bg-card shadow-[var(--card-shadow)] hover:border-primary/40 transition-all flex flex-col gap-4 group">
                           <div className="flex items-center justify-between">
                              <div className="flex items-center gap-4">
                                <div className="size-12 bg-[var(--surface-inset)] rounded-xl flex items-center justify-center font-bold text-sm text-primary">
                                  {v.name.substring(0,2).toUpperCase()}
                                </div>
                                <div>
                                  <p className="font-bold text-sm tracking-tight">{v.name}</p>
                                  <p className="text-xs text-muted-foreground font-mono flex items-center gap-2 mt-0.5">
                                    <IconBarcode size={13}/> {v.sku} {v.barcode && `| ${v.barcode}`}
                                  </p>
                                </div>
                              </div>
                              <div className="text-right">
                                 <p className="text-xs font-medium text-muted-foreground">Precio unit.</p>
                                 <p className="font-bold text-xl text-primary tabular-nums leading-none mt-0.5">${v.price}</p>
                              </div>
                           </div>

                           <div className="grid grid-cols-3 gap-2 py-3 border-y border-dashed border-border">
                              <div>
                                <p className="text-xs font-medium text-muted-foreground">Costo</p>
                                <p className="font-semibold text-sm text-foreground tabular-nums">${v.cost || 0}</p>
                              </div>
                              <div>
                                <p className="text-xs font-medium text-muted-foreground">Utilidad</p>
                                <p className="font-semibold text-sm text-emerald-600 dark:text-emerald-400 tabular-nums">${(v.price - (v.cost || 0)).toFixed(2)}</p>
                              </div>
                              <div className="text-right">
                                <p className="text-xs font-medium text-muted-foreground">Existencia</p>
                                <p className={cn(
                                  "font-semibold text-sm tabular-nums",
                                  v.stock <= v.minStock ? "text-destructive" : "text-foreground"
                                )}>{v.stock} unid.</p>
                              </div>
                           </div>

                           {v.secondaryBarcodes && v.secondaryBarcodes.length > 0 && (
                              <div className="space-y-2">
                                 <p className="text-xs font-medium text-muted-foreground">Códigos adicionales</p>
                                 <div className="flex flex-wrap gap-1.5">
                                    {v.secondaryBarcodes.map((bc: string) => (
                                       <Badge key={bc} variant="secondary" className="text-[11px] font-mono py-0.5 px-2 rounded-md border-none">
                                          {bc}
                                       </Badge>
                                    ))}
                                 </div>
                              </div>
                           )}
                         </div>
                       ))}
                    </TabsContent>

                    <TabsContent value="stats" className="mt-6 space-y-6">
                      <div className="p-6 rounded-2xl border bg-gradient-to-br from-primary/5 to-transparent">
                        <h3 className="font-bold mb-4 flex items-center gap-2"><IconTrendingUp size={18} className="text-primary"/> Rendimiento de venta</h3>
                        <div className="space-y-4 text-sm">
                          <div className="flex justify-between py-2 border-b">
                            <span className="text-muted-foreground">Ventas totales (acumulado)</span>
                            <span className="font-bold">{stats?.totalQuantitySold || 0} unidades</span>
                          </div>
                          <div className="flex justify-between py-2 border-b">
                            <span className="text-muted-foreground">Última venta</span>
                            <span className="font-bold">{stats?.lastSale ? new Date(stats.lastSale).toLocaleDateString() : 'Sin ventas'}</span>
                          </div>
                          <div className="flex justify-between py-2 border-b">
                            <span className="text-muted-foreground">Precio promedio venta</span>
                            <span className="font-bold text-primary">${stats?.averagePrice || 0}</span>
                          </div>
                        </div>
                      </div>
                    </TabsContent>
                  </Tabs>
                </>
              ) : (
                <>
                  {/* EDIT MODE LAYOUT */}
                  <div className="space-y-6 animate-in fade-in duration-300">
                    <div className="flex items-center justify-between pb-4 border-b border-border/60">
                      <div>
                        <SheetTitle className="text-xl font-black">Editar producto</SheetTitle>
                        <SheetDescription className="text-xs text-muted-foreground mt-0.5">Modifica los detalles generales y variantes.</SheetDescription>
                      </div>
                      <div className="flex items-center gap-2">
                        <Button 
                          variant="ghost" 
                          size="sm" 
                          onClick={() => setIsEditing(false)} 
                          className="h-9 px-4 rounded-xl text-xs font-semibold text-muted-foreground hover:bg-muted"
                          disabled={saving}
                        >
                          Cancelar
                        </Button>
                        <Button 
                          onClick={handleSaveChanges} 
                          className="h-9 px-5 rounded-xl text-xs font-bold gap-1.5 bg-primary text-primary-foreground shadow-sm shadow-primary/20"
                          disabled={saving}
                        >
                          {saving ? (
                            <>
                              <div className="size-3.5 rounded-full border border-primary-foreground border-t-transparent animate-spin" />
                              <span>Guardando...</span>
                            </>
                          ) : (
                            <>
                              <IconDeviceFloppy size={14}/>
                              <span>Guardar</span>
                            </>
                          )}
                        </Button>
                      </div>
                    </div>

                    <div className="grid grid-cols-1 md:grid-cols-3 gap-6">
                      <div className="md:col-span-2 space-y-5">
                        {/* Información General */}
                        <div className="p-5 bg-card rounded-2xl border shadow-sm space-y-4">
                          <h3 className="text-xs font-bold text-primary">Información general</h3>
                          <div className="space-y-4">
                            <div className="space-y-1.5">
                              <Label className="text-xs">Nombre del producto</Label>
                              <Input 
                                value={editName} 
                                onChange={e => setEditName(e.target.value)} 
                                placeholder="Ej: zapatos deportivos xyz" 
                                className="h-10 text-sm font-bold bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all" 
                              />
                            </div>
                            <div className="space-y-1.5">
                              <Label className="text-xs">Descripción</Label>
                              <textarea 
                                value={editDescription} 
                                onChange={e => setEditDescription(e.target.value)} 
                                placeholder="Describe el producto: qué es, para qué sirve y qué lo hace especial. Se muestra completa en Syncro Shop."
                                rows={4}
                                className="w-full rounded-md px-3 py-2 text-sm bg-muted/20 border border-transparent focus:border-primary/20 focus:bg-background outline-none transition-all resize-y min-h-[96px]"
                              />
                              {isSyncroVendor && editIsPublishedOnSyncroShop && !editDescription.trim() && (
                                <p className="text-[10px] text-amber-600">Este producto está publicado sin descripción. Agrégala para que los clientes sepan qué compran.</p>
                              )}
                            </div>
                            <div className="grid grid-cols-2 gap-4">
                              <div className="space-y-1.5">
                                <Label className="text-xs">Categoría</Label>
                                <Select value={editCategoryId} onValueChange={setEditCategoryId}>
                                  <SelectTrigger className="h-10 bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all">
                                    <SelectValue placeholder="Seleccionar..." />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {categories.map((c, idx) => (
                                      <SelectItem key={c.id || c._id || idx} value={c.id || c._id}>
                                        {c.name}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-xs">Proveedor</Label>
                                <Select value={editSupplierId} onValueChange={setEditSupplierId}>
                                  <SelectTrigger className="h-10 bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all">
                                    <SelectValue placeholder="Seleccionar..." />
                                  </SelectTrigger>
                                  <SelectContent>
                                    {suppliers.map((s, idx) => (
                                      <SelectItem key={s.id || s._id || idx} value={s.id || s._id}>
                                        {s.name}
                                      </SelectItem>
                                    ))}
                                  </SelectContent>
                                </Select>
                              </div>
                            </div>

                            <div className="flex items-center justify-between p-3.5 border border-border/50 rounded-xl bg-muted/10">
                              <div className="space-y-0.5">
                                <Label htmlFor="edit-weighable-switch" className="font-bold text-xs cursor-pointer block">
                                  Producto pesable
                                </Label>
                                <p className="text-[10px] text-muted-foreground leading-relaxed">
                                  Activa si se vende por peso fraccionado (ej: kg).
                                </p>
                              </div>
                              <Switch 
                                id="edit-weighable-switch" 
                                checked={editIsWeighable} 
                                onCheckedChange={setEditIsWeighable} 
                                className="data-[state=checked]:bg-emerald-500 shrink-0"
                              />
                            </div>

                            {isSyncroVendor && (
                              <SyncroShopPublishPanel
                                published={editIsPublishedOnSyncroShop}
                                featured={editIsFeatured}
                                onPublishedChange={setEditIsPublishedOnSyncroShop}
                                onFeaturedChange={setEditIsFeatured}
                                originBranchName={selectedProduct?.isPublishedOnSyncroShop ? selectedProduct?.syncroShopBranchName : null}
                                currentBranchName={typeof window !== "undefined" ? branchNames[localStorage.getItem("currentBranchId") || ""] : null}
                                featuredCount={featuredCount}
                                maxFeatured={maxFeatured}
                              />
                            )}
                          </div>
                        </div>

                        {/* Especificaciones */}
                        <div className="p-5 bg-card rounded-2xl border shadow-sm space-y-4">
                          <h3 className="text-xs font-bold text-primary">Especificaciones</h3>
                          <SpecificationsEditor value={editSpecifications} onChange={setEditSpecifications} />
                        </div>

                        {/* Página de venta (landing) */}
                        {isSyncroVendor && editIsPublishedOnSyncroShop && (
                          <div className="p-5 bg-card rounded-2xl border shadow-sm space-y-4">
                            <div>
                              <h3 className="text-xs font-bold text-primary">Página de venta en Syncro Shop</h3>
                              <p className="text-[10px] text-muted-foreground mt-0.5">Contenido extra que convierte la ficha en una landing page.</p>
                            </div>
                            <LandingBlocksEditor
                              value={editLandingBlocks}
                              onChange={setEditLandingBlocks}
                              upload={uploadFile}
                              previewUrl={selectedProduct ? `https://syncro.shop/producto/${selectedProduct.id}` : undefined}
                            />
                          </div>
                        )}
                      </div>

                      {/* Imagen Lateral */}
                      <div className="space-y-5">
                        <div className="p-5 bg-card rounded-2xl border shadow-sm space-y-3">
                          <input 
                            type="file" 
                            ref={editFileInputRef} 
                            className="hidden" 
                            accept="image/*" 
                            onChange={handleEditImageUpload} 
                          />
                          <input 
                            type="file" 
                            ref={editCameraInputRef} 
                            className="hidden" 
                            accept="image/*" 
                            capture="environment"
                            onChange={handleEditImageUpload} 
                          />
                          <ProductGalleryEditor
                            images={editImages}
                            onChange={setEditImages}
                            uploading={uploadingImage || uploadingSearchImage}
                            onUploadClick={() => editFileInputRef.current?.click()}
                            onCameraClick={() => editCameraInputRef.current?.click()}
                            onSearchClick={() => {
                              setSearchQuery(editName);
                              setIsImageSearchOpen(true);
                              handleSearchImages(editName);
                            }}
                          />
                        </div>
                      </div>
                    </div>

                    {/* Variantes */}
                    <div className="space-y-4">
                      <div className="flex items-center justify-between">
                        <h3 className="text-sm font-bold text-primary">Variantes y precios</h3>
                        <Button 
                          variant="outline" 
                          size="sm" 
                          onClick={handleAddVariant} 
                          className="gap-1.5 h-8 text-xs font-semibold border-primary/20 hover:bg-primary/5"
                        >
                          <IconPlus size={14}/> Añadir variante
                        </Button>
                      </div>

                      <div className="space-y-4">
                        {editVariants.map((v, idx) => (
                          <div 
                            key={v.id || v.sku || idx} 
                            className="p-5 bg-card rounded-2xl border shadow-sm relative group animate-in fade-in slide-in-from-top-2"
                          >
                            {editVariants.length > 1 && (
                              <Button 
                                variant="ghost" 
                                size="icon" 
                                className="absolute top-2 right-2 size-8 text-rose-500 hover:text-rose-600 hover:bg-rose-50 opacity-0 group-hover:opacity-100 transition-opacity rounded-lg" 
                                onClick={() => handleRemoveVariant(idx)}
                              >
                                <IconTrash size={15}/>
                              </Button>
                            )}
                            {isSyncroVendor && editIsPublishedOnSyncroShop && (
                              <label className="flex items-center gap-2 mb-4 text-[11px] font-semibold text-muted-foreground cursor-pointer w-fit">
                                <Switch
                                  checked={v.showOnSyncroShop !== false}
                                  onCheckedChange={(checked) => {
                                    const n = [...editVariants];
                                    n[idx].showOnSyncroShop = checked;
                                    setEditVariants(n);
                                  }}
                                  className="data-[state=checked]:bg-primary scale-75 -ml-1"
                                />
                                <IconBuildingStore size={13} className={v.showOnSyncroShop !== false ? "text-primary" : ""} />
                                {v.showOnSyncroShop !== false ? "Visible en Syncro Shop" : "Oculta en Syncro Shop"}
                              </label>
                            )}
                            
                            <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                              <div className="sm:col-span-2 space-y-1.5">
                                <Label className="text-[11px] text-muted-foreground font-semibold">Nombre de variante</Label>
                                <Input 
                                  value={v.name} 
                                  onChange={e => {
                                    const n = [...editVariants]; 
                                    n[idx].name = e.target.value; 
                                    setEditVariants(n);
                                  }} 
                                  placeholder="Ej: rojo / 42" 
                                  className="h-9 text-xs bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-[11px] text-muted-foreground font-semibold">SKU</Label>
                                <Input 
                                  value={v.sku} 
                                  onChange={e => {
                                    const n = [...editVariants]; 
                                    n[idx].sku = e.target.value; 
                                    setEditVariants(n);
                                  }} 
                                  className="h-9 text-xs font-mono bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-[11px] text-muted-foreground font-semibold">Código de barras principal</Label>
                                <div className="relative">
                                  <IconBarcode size={13} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground" />
                                  <Input 
                                    value={v.barcode} 
                                    onChange={e => {
                                      const n = [...editVariants]; 
                                      n[idx].barcode = e.target.value; 
                                      setEditVariants(n);
                                    }} 
                                    className="h-9 text-xs pl-9 pr-8 bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all" 
                                    placeholder="EAN-13" 
                                  />
                                  <button
                                    type="button"
                                    onClick={() => {
                                      setActiveVariantIndexForPrimaryBarcode(idx);
                                      setScannerOpen(true);
                                    }}
                                    className="absolute right-2.5 top-1/2 -translate-y-1/2 text-muted-foreground hover:text-primary transition-colors"
                                    title="Escanear código de barras"
                                  >
                                    <IconScan size={14} />
                                  </button>
                                </div>
                              </div>

                              {/* Códigos Adicionales */}
                              <div className="sm:col-span-2 space-y-1.5">
                                <Label className="text-[10px] font-bold text-muted-foreground/60">Códigos de barras secundarios</Label>
                                <div className="flex flex-wrap gap-1.5 p-2 bg-muted/10 rounded-xl border border-dashed border-muted-foreground/10">
                                  {v.secondaryBarcodes?.map((bc: string, bIdx: number) => (
                                    <div key={`${bc}-${bIdx}`} className="bg-background border px-2 py-1 rounded-lg text-[9px] font-mono flex items-center gap-1.5">
                                      {bc}
                                      <button 
                                        type="button"
                                        className="text-destructive hover:scale-110 transition-transform"
                                        onClick={() => {
                                          const n = [...editVariants];
                                          n[idx].secondaryBarcodes = n[idx].secondaryBarcodes.filter((_: any, i: number) => i !== bIdx);
                                          setEditVariants(n);
                                        }}
                                      >
                                        <IconX size={10}/>
                                      </button>
                                    </div>
                                  ))}
                                  <button 
                                    type="button"
                                    className="text-[9px] font-bold text-primary px-2 py-1 hover:bg-primary/5 rounded-lg border border-dashed border-primary/20 transition-colors flex items-center gap-1"
                                    onClick={() => {
                                      setActiveVariantIndexForSecondaryBarcode(idx);
                                      setScannerOpen(true);
                                    }}
                                  >
                                    <IconScan size={10} />
                                    Escanear
                                  </button>
                                  <button 
                                    type="button"
                                    className="text-[9px] font-bold text-muted-foreground px-2 py-1 hover:bg-muted rounded-lg border border-dashed border-muted-foreground/20 transition-colors"
                                    onClick={() => {
                                      setActiveVariantIndexForBarcode(idx);
                                      setBarcodePromptValue("");
                                      setBarcodePromptOpen(true);
                                    }}
                                  >
                                    + Manual
                                  </button>
                                </div>
                              </div>

                              <div className="space-y-1.5">
                                <Label className="text-[11px] text-primary font-bold">Precio venta</Label>
                                <Input 
                                  type="number" 
                                  value={v.price} 
                                  onChange={e => {
                                    const n = [...editVariants]; 
                                    n[idx].price = e.target.value; 
                                    setEditVariants(n);
                                  }} 
                                  placeholder="0.00" 
                                  className="h-9 text-xs bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all font-bold text-primary"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-[11px] text-muted-foreground font-semibold">Costo</Label>
                                <Input 
                                  type="number" 
                                  value={v.cost} 
                                  onChange={e => {
                                    const n = [...editVariants]; 
                                    n[idx].cost = e.target.value; 
                                    setEditVariants(n);
                                  }} 
                                  placeholder="0.00" 
                                  className="h-9 text-xs bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-[11px] text-muted-foreground/60 font-semibold font-sans">Stock actual</Label>
                                <Input 
                                  type="number" 
                                  step="any"
                                  value={v.stock} 
                                  disabled
                                  className="h-9 text-xs bg-muted/50 border-transparent text-muted-foreground/80 cursor-not-allowed select-none opacity-80"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-[11px] text-muted-foreground font-semibold font-mono">Stock mínimo</Label>
                                <Input 
                                  type="number" 
                                  step="any"
                                  value={v.minStock} 
                                  onChange={e => {
                                    const n = [...editVariants]; 
                                    n[idx].minStock = e.target.value; 
                                    setEditVariants(n);
                                  }}
                                  className="h-9 text-xs bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-[11px] text-muted-foreground font-semibold">Precio promo</Label>
                                <Input 
                                  type="number" 
                                  value={v.promoPrice} 
                                  onChange={e => {
                                    const n = [...editVariants]; 
                                    n[idx].promoPrice = e.target.value; 
                                    setEditVariants(n);
                                  }} 
                                  className="h-9 text-xs bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all border-orange-200/50" 
                                  placeholder="0.00"
                                />
                              </div>
                              <div className="space-y-1.5">
                                <Label className="text-[11px] text-muted-foreground font-semibold">Precio mayor</Label>
                                <Input 
                                  type="number" 
                                  value={v.bulkPrice} 
                                  onChange={e => {
                                    const n = [...editVariants]; 
                                    n[idx].bulkPrice = e.target.value; 
                                    setEditVariants(n);
                                  }} 
                                  className="h-9 text-xs bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all border-blue-200/50" 
                                  placeholder="0.00"
                                />
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  </div>
                </>
              )}
            </div>
          )}
        </SheetContent>
      </Sheet>

      {/* 🟢 MODAL: ESCANEO MEJORADO */}
      <Dialog open={scannerOpen} onOpenChange={(open) => {
        setScannerOpen(open);
        if (!open) {
          setUseCamera(false);
          setIsDetected(false);
          setActiveVariantIndexForPrimaryBarcode(null);
          setActiveVariantIndexForSecondaryBarcode(null);
        }
      }}>
        <DialogContent className={cn("overflow-hidden bg-black/95 border-white/10 shadow-2xl p-0 transition-all duration-300", useCamera ? "sm:max-w-[320px]" : "sm:max-w-md")}>
          <DialogHeader className="sr-only">
             <DialogTitle>Captura de código de barras</DialogTitle>
          </DialogHeader>
          
          <Button variant="ghost" size="icon" className="absolute top-3 right-3 size-8 rounded-full bg-black/50 hover:bg-white/10 text-white z-50" onClick={() => setScannerOpen(false)}>
            <IconX size={16} />
          </Button>

          <div className={cn("relative w-full flex flex-col items-center justify-center transition-all duration-300", useCamera ? "h-[320px]" : "h-[360px] sm:h-[400px]")}>
            {!useCamera ? (
              <div className="flex flex-col items-center w-full max-w-[280px] text-center space-y-6 pt-4 animate-in zoom-in-95 duration-500">
                <input 
                  ref={scannerInputRef}
                  autoFocus
                  className="opacity-0 absolute top-0 left-0 size-1 pointer-events-none"
                  onKeyDown={(e) => {
                    if (e.key === 'Enter') {
                      const val = (e.target as HTMLInputElement).value;
                      if (val) onScanComplete(val);
                      (e.target as HTMLInputElement).value = '';
                    }
                  }}
                  onBlur={() => {
                    if (scannerOpen && !useCamera) {
                       setTimeout(() => scannerInputRef.current?.focus(), 100);
                    }
                  }}
                />
                <div className="w-full flex flex-col items-center justify-center py-12 gap-8 bg-muted/10 border border-muted/20 rounded-2xl relative overflow-hidden">
                   <div className="size-24 rounded-xl bg-background border border-muted/50 shadow-sm flex items-center justify-center text-muted-foreground relative z-10">
                     <IconBarcode size={48} stroke={1.2} />
                   </div>
                   <div className="text-center space-y-2 relative z-10">
                     <p className="font-semibold text-lg tracking-tight">
                        {quickCreateOpen ? `Escaneando para: ${quickFormData.name}` : "Escáner listo"}
                     </p>
                     <p className="text-[11px] text-muted-foreground/50 font-normal tracking-tight">Esperando lector láser...</p>
                   </div>
                </div>

                <Button 
                  variant="ghost" 
                  size="icon" 
                  className="mx-auto size-14 hover:bg-primary/5 transition-all group" 
                  onClick={() => setUseCamera(true)}
                  title="Usar cámara"
                >
                  <IconCamera size={32} className="text-muted-foreground group-hover:text-primary group-hover:scale-110 transition-all duration-500" />
                </Button>
              </div>
            ) : (
                <div className="w-full h-full relative flex flex-col items-center justify-center p-4">
                    <div className={cn(
                        "relative w-full h-full rounded-xl overflow-hidden border shadow-2xl bg-black flex items-center justify-center",
                        isDetected ? "border-green-500" : "border-white/10"
                    )}>
                        {/* the #reader container must be square-ish so the camera stretches nicely */}
                        <div id="reader" className="w-full h-full [&_video]:object-cover [&_video]:w-full [&_video]:h-full [&_video]:min-h-full [&_#qr-shaded-region]:hidden"></div>
                        
                        {/* 🟢 CUSTOM RECTANGULAR SCAN RETICLE */}
                        <div className="absolute inset-0 pointer-events-none flex items-center justify-center z-20">
                          {/* El recuadro es w-[85%] h-[110px] */}
                          <div className="relative w-[85%] h-[110px] rounded-2xl overflow-hidden flex items-center justify-center shadow-[0_0_0_9999px_rgba(0,0,0,0.55)] border border-white/10">
                            {/* Esquinas neon brillantes */}
                            <div className={cn("absolute top-0 left-0 w-4 h-4 border-t-2 border-l-2 rounded-tl-md transition-colors duration-300", isDetected ? "border-green-500" : "border-primary")}></div>
                            <div className={cn("absolute top-0 right-0 w-4 h-4 border-t-2 border-r-2 rounded-tr-md transition-colors duration-300", isDetected ? "border-green-500" : "border-primary")}></div>
                            <div className={cn("absolute bottom-0 left-0 w-4 h-4 border-b-2 border-l-2 rounded-bl-md transition-colors duration-300", isDetected ? "border-green-500" : "border-primary")}></div>
                            <div className={cn("absolute bottom-0 right-0 w-4 h-4 border-b-2 border-r-2 rounded-br-md transition-colors duration-300", isDetected ? "border-green-500" : "border-primary")}></div>
                            
                            {/* Línea láser oscilante dentro del rectángulo */}
                            <div className={cn(
                                "absolute w-[95%] h-0.5 shadow-[0_0_8px_currentColor] animate-scanline transition-all duration-300",
                                isDetected ? "text-green-500 bg-green-500" : "text-primary bg-primary"
                            )} />
                          </div>
                        </div>

                        {isDetected && (
                            <div className="absolute inset-0 bg-green-500/20 z-10 animate-in fade-in zoom-in duration-300" />
                        )}
                    </div>

                    {/* Contexto de Escaneo Iterativo */}
                    {quickCreateOpen && quickFormData.name && (
                        <div className="absolute bottom-4 left-0 right-0 text-center animate-in fade-in slide-in-from-top-1 duration-500 z-50 pointer-events-none">
                            <p className="text-[10px] font-semibold text-white/60 bg-black/50 backdrop-blur px-3 py-1.5 rounded-full inline-block">
                                Asignando a: <span className="text-white">{quickFormData.name}</span>
                            </p>
                        </div>
                    )}
                </div>
            )}
          </div>
        </DialogContent>
      </Dialog>

      {/* 🟣 MODAL: AGREGAR CÓDIGO SECUNDARIO */}
      <Dialog open={barcodePromptOpen} onOpenChange={setBarcodePromptOpen}>
        <DialogContent className="sm:max-w-md border-border/40 shadow-xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-black flex items-center gap-2 text-foreground">
              <IconBarcode className="text-primary size-5" />
              Nuevo código secundario
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Escanea o ingresa un código de barras adicional para asociar a esta variante.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-4 py-3">
            <div className="space-y-2">
              <Label htmlFor="secondary-barcode-input" className="text-xs font-bold text-muted-foreground">Código de barras</Label>
              <Input
                id="secondary-barcode-input"
                placeholder="Escribe o escanea el código..."
                value={barcodePromptValue}
                onChange={(e) => setBarcodePromptValue(e.target.value)}
                autoFocus
                onKeyDown={(e) => {
                  if (e.key === "Enter") {
                    e.preventDefault();
                    handleAddBarcodeConfirm();
                  }
                }}
                className="h-10 text-sm font-semibold bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all"
              />
            </div>
          </div>
          <DialogFooter className="gap-2 sm:gap-0">
            <Button
              type="button"
              variant="ghost"
              onClick={() => setBarcodePromptOpen(false)}
              className="h-9 text-xs font-semibold rounded-xl text-muted-foreground hover:bg-muted"
            >
              Cancelar
            </Button>
            <Button
              type="button"
              onClick={handleAddBarcodeConfirm}
              className="h-9 text-xs font-bold rounded-xl bg-primary text-primary-foreground shadow-sm shadow-primary/20 px-5"
            >
              Confirmar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 🟠 MODAL: CÓDIGO DE BARRAS NO REGISTRADO */}
      <Dialog open={barcodeNoMatchOpen} onOpenChange={setBarcodeNoMatchOpen}>
        <DialogContent className="sm:max-w-md border-border/40 shadow-xl rounded-2xl">
          <DialogHeader>
            <DialogTitle className="text-lg font-black flex items-center gap-2 text-foreground">
              <IconAlertTriangle className="text-amber-500 size-5" />
              Código no registrado
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              El código escaneado <span className="font-mono font-bold bg-muted px-1.5 py-0.5 rounded text-foreground">{scannedUnregisteredBarcode}</span> No coincide con ningún producto en el catálogo.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-4 py-3">
            {/* Opción 1: Crear Producto */}
            <div className="border border-muted/30 hover:border-primary/20 hover:bg-primary/5 transition-all p-3.5 rounded-xl cursor-pointer flex flex-col gap-1 group"
              onClick={() => {
                setScannedBarcodes([scannedUnregisteredBarcode]);
                setBarcodeNoMatchOpen(false);
                setQuickCreateOpen(true);
              }}
            >
              <div className="flex items-center justify-between">
                <span className="text-sm font-bold text-foreground group-hover:text-primary transition-colors flex items-center gap-1.5">
                  <IconPlus className="size-4" />
                  Crear como producto nuevo
                </span>
                <span className="text-[10px] text-muted-foreground font-semibold px-2 py-0.5 rounded-full bg-muted group-hover:bg-primary/10 group-hover:text-primary transition-colors">Recomendado</span>
              </div>
              <p className="text-[11px] text-muted-foreground leading-normal">
                Registra un nuevo producto desde cero en tu catálogo usando este código de barras.
              </p>
            </div>

            {/* Divisor */}
            <div className="relative my-2">
              <div className="absolute inset-0 flex items-center"><span className="w-full border-t border-dashed" /></div>
              <div className="relative flex justify-center text-[10px] font-bold"><span className="bg-background px-2 text-muted-foreground/60">O asócialo a tu importación</span></div>
            </div>

            {/* Opción 2: Asociar a Existente */}
            <div className="space-y-2.5">
              <Label className="text-xs font-bold text-muted-foreground">Buscar en tus {products.length} productos importados</Label>
              <div className="relative">
                <Input
                  placeholder="Buscar por nombre, categoría o SKU..."
                  value={associateSearchTerm}
                  onChange={(e) => setAssociateSearchTerm(e.target.value)}
                  className="h-9 text-xs bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all pl-8"
                />
                <IconSearch className="absolute left-2.5 top-2.5 size-4 text-muted-foreground/60" />
              </div>

              {associateSearchTerm.trim().length > 1 && (
                <div className="border rounded-xl max-h-[160px] overflow-y-auto divide-y bg-background/50 backdrop-blur shadow-inner">
                  {products
                    .filter(p => 
                      p.name.toLowerCase().includes(associateSearchTerm.toLowerCase()) ||
                      p.category?.name?.toLowerCase().includes(associateSearchTerm.toLowerCase()) ||
                      p.variants?.[0]?.sku?.toLowerCase().includes(associateSearchTerm.toLowerCase())
                    )
                    .slice(0, 10)
                    .map(p => (
                      <div 
                        key={p.id} 
                        className="p-2.5 hover:bg-muted/50 cursor-pointer flex items-center justify-between text-xs transition-colors"
                        onClick={() => {
                          // Prefill the barcode into first variant and open in edit mode!
                          openDetail(p, true);
                          setEditVariants(prev => {
                            const n = [...prev];
                            if (n[0]) {
                              n[0].barcode = scannedUnregisteredBarcode;
                            }
                            return n;
                          });
                          setBarcodeNoMatchOpen(false);
                          setAssociateSearchTerm("");
                          toast.info(`Asignando código a ${p.name}. ¡Haz clic en Guardar para finalizar!`);
                        }}
                      >
                        <div className="flex flex-col gap-0.5">
                          <span className="font-semibold text-foreground leading-normal">{p.name}</span>
                          <span className="text-[10px] text-muted-foreground leading-none">{p.category?.name || "Sin categoría"} • SKU: {p.variants?.[0]?.sku || "N/D"}</span>
                        </div>
                        <span className="text-[11px] font-bold text-primary font-mono">${p.variants?.[0]?.price || 0}</span>
                      </div>
                    ))}
                  {products.filter(p => p.name.toLowerCase().includes(associateSearchTerm.toLowerCase()) || p.category?.name?.toLowerCase().includes(associateSearchTerm.toLowerCase()) || p.variants?.[0]?.sku?.toLowerCase().includes(associateSearchTerm.toLowerCase())).length === 0 && (
                    <p className="text-[11px] text-muted-foreground text-center py-4">No se encontraron productos coincidentes.</p>
                  )}
                </div>
              )}
            </div>
          </div>
        </DialogContent>
      </Dialog>

      {/* 🔵 MODAL: CREACIÓN RÁPIDA (CON BARCODES) */}
      <Dialog open={quickCreateOpen} onOpenChange={setQuickCreateOpen}>
        <DialogContent className="sm:max-w-lg overflow-hidden border-none shadow-2xl">
          <div className="absolute top-0 right-0 p-6 pointer-events-none opacity-5">
             <IconPlus size={150} />
          </div>
          <DialogHeader>
            <DialogTitle className="text-2xl font-semibold tracking-normal">Nuevo registro</DialogTitle>
            <DialogDescription className="font-normal opacity-70">
                Complete los detalles finales para dar de alta el producto.
            </DialogDescription>
          </DialogHeader>

          <form onSubmit={handleQuickSave} className="space-y-6 pt-4">
            <div className="space-y-4">
              <div className="grid gap-2">
                <Label htmlFor="q-name" className="text-xs font-medium tracking-normal text-muted-foreground">Nombre del producto</Label>
                <Input 
                  id="q-name" 
                  placeholder="Ej. Bebida energética 500ml" 
                  className="h-12 text-lg font-medium bg-muted/50 border-transparent focus:border-primary/30 focus:bg-background transition-all"
                  required 
                  value={quickFormData.name}
                  onChange={(e) => setQuickFormData({...quickFormData, name: e.target.value})}
                  autoFocus
                />
              </div>

              <div className="space-y-2">
                <Label className="text-xs font-medium tracking-normal text-muted-foreground">Códigos de barras asignados</Label>
                <div className="flex flex-wrap gap-2 p-3 bg-muted/30 rounded-2xl border border-dashed border-muted-foreground/20">
                  {scannedBarcodes.map((code, idx) => (
                    <div key={`${code}-${idx}`} className="bg-background border px-3 py-1.5 rounded-xl shadow-sm flex items-center gap-2 group animate-in zoom-in-95 duration-200">
                      <IconBarcode size={14} className="text-primary/60" />
                      <span className="font-mono font-medium text-sm">{code}</span>
                      <button 
                        type="button"
                        onClick={() => setScannedBarcodes(scannedBarcodes.filter(c => c !== code))}
                        className="text-muted-foreground hover:text-destructive transition-colors"
                      >
                        <IconX size={14} />
                      </button>
                    </div>
                  ))}
                  <button 
                    type="button"
                    title="Escanear otro código"
                    className="size-9 rounded-xl border border-dashed border-primary/30 text-primary/60 hover:bg-primary/5 transition-all items-center justify-center flex"
                    onClick={handleReScan}
                  >
                    <IconScan size={18}/>
                  </button>
                  <button 
                    type="button"
                    title="Agregar código manualmente"
                    className="size-9 rounded-xl border border-transparent text-muted-foreground/30 hover:text-muted-foreground transition-all items-center justify-center flex"
                    onClick={() => {
                        setManualBarcodeValue("");
                        setManualBarcodeOpen(true);
                    }}
                  >
                    <IconPlus size={18}/>
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-2 gap-6">
                <div className="grid gap-2">
                  <Label htmlFor="q-price" className="text-xs font-medium tracking-normal text-muted-foreground">Precio de venta</Label>
                  <div className="relative">
                    <span className="absolute left-4 top-1/2 -translate-y-1/2 font-medium text-muted-foreground">$</span>
                    <Input 
                      id="q-price" 
                      type="number" 
                      step="0.01" 
                      className="h-12 pl-8 font-mono text-lg font-medium bg-muted/50 border-transparent transition-all"
                      placeholder="0.00" 
                      required 
                      value={quickFormData.price}
                      onChange={(e) => setQuickFormData({...quickFormData, price: e.target.value})}
                    />
                  </div>
                </div>
                <div className="grid gap-2">
                  <Label htmlFor="q-stock" className="text-xs font-medium tracking-normal text-muted-foreground">Existencia inicial</Label>
                  <Input 
                    id="q-stock" 
                    type="number" 
                    step="any"
                    className="h-12 font-mono text-lg font-medium bg-muted/50 border-transparent transition-all"
                    placeholder="0" 
                    required 
                    value={quickFormData.stock}
                    onChange={(e) => setQuickFormData({...quickFormData, stock: e.target.value})}
                  />
                </div>
              </div>
            </div>

            <div className="flex justify-end gap-3 pt-4">
              <Button type="button" variant="ghost" className="h-10 px-6 rounded-xl font-medium text-xs text-muted-foreground/60" onClick={() => setQuickCreateOpen(false)}>
                Descartar
              </Button>
              <Button type="submit" className="h-10 px-8 rounded-xl font-semibold text-xs tracking-tight bg-primary text-primary-foreground shadow-sm">
                Confirmar registro
              </Button>
            </div>
          </form>
        </DialogContent>
      </Dialog>
      {/* MODAL ELIMINACION */}
      <Dialog open={!!productToDelete} onOpenChange={() => setProductToDelete(null)}>
        <DialogContent className="max-w-[400px]">
          <DialogHeader>
            <DialogTitle>¿Eliminar producto?</DialogTitle>
            <DialogDescription>
              Esta acción eliminará <span className="font-semibold text-foreground">"{productToDelete?.name}"</span> Permanentemente del catálogo. No se puede deshacer.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter className="gap-2 sm:gap-0">
             <Button variant="ghost" onClick={() => setProductToDelete(null)}>Cancelar</Button>
             <Button 
                variant="destructive" 
                onClick={handleDelete}
             >
                Eliminar
             </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* 🟠 MODAL: ENTRADA MANUAL DE CÓDIGO */}
      <Dialog open={manualBarcodeOpen} onOpenChange={setManualBarcodeOpen}>
        <DialogContent className="sm:max-w-[400px] border-none shadow-2xl">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <IconBarcode className="text-primary" size={20}/>
              Código manual
            </DialogTitle>
            <DialogDescription>
              Ingrese el número del código de barras del producto.
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={handleManualBarcodeSubmit} className="space-y-6 py-4">
            <div className="space-y-2">
              <Label htmlFor="manual-code" className="text-[10px] font-bold text-muted-foreground">Número de código</Label>
              <Input
                id="manual-code"
                autoFocus
                placeholder="Ej. 750123456789"
                value={manualBarcodeValue}
                onChange={(e) => setManualBarcodeValue(e.target.value)}
                className="h-12 text-xl font-mono text-center bg-muted/50 border-transparent focus:border-primary/30"
              />
            </div>
            <DialogFooter>
              <Button type="submit" className="w-full h-11 rounded-xl font-bold tracking-tight">
                Agregar código
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* 🟢 MODAL: IMPORTAR PRODUCTOS */}
      <Dialog open={importOpen} onOpenChange={isImporting ? () => {} : setImportOpen}>
        <DialogContent className="sm:max-w-md border-none shadow-2xl">
          <DialogHeader>
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <IconUpload className="text-primary" /> Importar productos
            </DialogTitle>
            <DialogDescription>
              Carga tus productos masivamente desde un archivo Excel o CSV.
            </DialogDescription>
          </DialogHeader>

          <div className="space-y-5 py-3">
            {!isImporting && (
              <div className="grid grid-cols-2 gap-2 rounded-xl border bg-muted/30 p-1">
                <button
                  type="button"
                  onClick={() => setImportBarcodeOnly(false)}
                  className={cn(
                    "rounded-lg px-3 py-2 text-xs font-semibold transition-all text-center",
                    !importBarcodeOnly ? "bg-card text-foreground shadow-sm border border-border/60" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Catálogo completo
                </button>
                <button
                  type="button"
                  onClick={() => setImportBarcodeOnly(true)}
                  className={cn(
                    "rounded-lg px-3 py-2 text-xs font-semibold transition-all text-center",
                    importBarcodeOnly ? "bg-primary text-primary-foreground shadow-sm" : "text-muted-foreground hover:text-foreground",
                  )}
                >
                  Solo códigos de barras
                </button>
              </div>
            )}
            {importBarcodeOnly && !isImporting && (
              <p className="rounded-xl border border-primary/25 bg-primary/10 px-3 py-2 text-xs text-foreground">
                Modo seguro: asigna la columna <b>Codigo_Barras</b> buscando por <b>ID</b>, <b>SKU</b> o <b>Nombre</b> en un solo lote rápido, <b>sin tocar stock ni precios</b>.
              </p>
            )}
            {isImporting ? (
              <div className="flex flex-col items-center justify-center p-8 gap-5">
                <div className="relative size-24 flex items-center justify-center">
                  <div className="absolute inset-0 rounded-full border-4 border-primary/20 border-t-primary animate-spin" />
                  <span className="text-xl font-extrabold text-primary font-mono">{importProgress}%</span>
                </div>
                <div className="text-center space-y-2 w-full">
                  <p className="font-bold text-sm">Sincronizando catálogo...</p>
                  <p className="text-xs text-muted-foreground leading-normal">
                    Procesando e importando productos uno a uno para evitar duplicados.
                  </p>
                  <div className="w-full h-2.5 rounded-full bg-muted overflow-hidden mt-3">
                    <div 
                      className="h-full bg-primary transition-all duration-300 ease-out" 
                      style={{ width: `${importProgress}%` }}
                    />
                  </div>
                </div>
              </div>
            ) : (
              <div 
                className={cn(
                  "border-2 border-dashed rounded-2xl p-8 flex flex-col items-center justify-center gap-4 transition-all cursor-pointer group",
                  "hover:border-primary/50 hover:bg-primary/5"
                )}
                onClick={() => document.getElementById('file-input')?.click()}
                onDragOver={(e) => e.preventDefault()}
                onDrop={(e) => {
                  e.preventDefault();
                  const file = e.dataTransfer.files[0];
                  if (file) handleImport(file);
                }}
              >
                <input 
                  id="file-input" 
                  type="file" 
                  className="hidden" 
                  accept=".csv, .xlsx" 
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) handleImport(file);
                  }}
                />
                <div className="size-16 rounded-full bg-muted flex items-center justify-center group-hover:scale-110 transition-transform duration-300">
                  <IconFileText size={32} className="text-muted-foreground group-hover:text-primary" />
                </div>
                <div className="text-center">
                  <p className="font-bold text-sm">Haz clic o arrastra tu archivo aquí</p>
                  <p className="text-[10px] text-muted-foreground mt-1">Soporta .XLSX y .CSV</p>
                </div>
              </div>
            )}

            <div className="flex flex-col gap-2">
              <Button 
                variant="link" 
                className="text-[11px] h-auto p-0 text-muted-foreground hover:text-primary flex items-center gap-1.5"
                onClick={downloadTemplate}
                disabled={isImporting}
              >
                <IconDownload size={14} /> Descargar plantilla de ejemplo
              </Button>
              <p className="text-[9px] text-muted-foreground italic leading-relaxed">
                * El sistema es flexible: detectará automáticamente columnas como "nombre", "precio", "stock" / "stock_total" y "codigo_barras". Si activas "Solo códigos de barras", procesa +1,000 filas en un lote sin modificar stock ni precios.
              </p>
            </div>
          </div>
        </DialogContent>
      </Dialog>

      <QuickBarcodeAssignDialog
        open={quickBarcodeOpen}
        onOpenChange={setQuickBarcodeOpen}
        products={products}
        branchId={typeof window !== "undefined" ? localStorage.getItem("currentBranchId") || "" : ""}
        onAssigned={(productId, variantId, code) => applyQuickBarcodeChange(productId, variantId, code, "assign")}
        onUnassigned={(productId, variantId, code) => applyQuickBarcodeChange(productId, variantId, code, "unassign")}
        onStockAdjusted={(productId, variantId, stock) => {
          setProducts((prev) =>
            prev.map((p) => {
              if (p.id !== productId) return p;
              const nextVariants = (p.variants || []).map((v) => (v.id !== variantId ? v : { ...v, stock }));
              const nextTotal = nextVariants.reduce((sum, v) => sum + Number(v.stock || 0), 0);
              return { ...p, variants: nextVariants, totalStock: nextTotal };
            }),
          );
        }}
        onClearedAll={() => {
          const clearProd = (p: Product): Product => ({
            ...p,
            variants: (p.variants || []).map((v) => ({ ...v, barcode: "", secondaryBarcodes: [] })),
          });
          setProducts((prev) => prev.map(clearProd));
          void db.products.toArray().then((rows) => db.products.bulkPut(rows.map(clearProd as any))).catch(() => {});
        }}
      />

      {/* DIALOG: WAITLIST MANAGEMENT */}
      <Dialog open={waitlistOpen} onOpenChange={setWaitlistOpen}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2">
              <IconList className="text-orange-500" /> Productos en lista de espera
            </DialogTitle>
            <DialogDescription>
              Estos productos fueron vendidos en el POS pero aún no están registrados formalmente.
            </DialogDescription>
          </DialogHeader>
          <div className="py-4">
            {loadingWaitlist ? (
              <div className="space-y-2">
                <Skeleton className="h-12 w-full" />
                <Skeleton className="h-12 w-full" />
              </div>
            ) : waitlistItems.length === 0 ? (
              <p className="text-center text-muted-foreground py-8">No hay productos en espera</p>
            ) : (
              <div className="border rounded-md overflow-hidden">
                <table className="w-full text-sm">
                  <thead className="bg-muted">
                    <tr>
                      <th className="p-2 text-left">Producto</th>
                      <th className="p-2 text-left">Código</th>
                      <th className="p-2 text-right">Precio</th>
                      <th className="p-2 text-right">Acción</th>
                    </tr>
                  </thead>
                  <tbody>
                    {waitlistItems.map((item) => (
                      <tr key={item.id} className="border-t">
                        <td className="p-2">{item.name}</td>
                        <td className="p-2 font-mono text-[10px]">{item.barcode}</td>
                        <td className="p-2 text-right">${item.price.toFixed(2)}</td>
                        <td className="p-2 text-right">
                          <div className="inline-flex items-center justify-end gap-1">
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-primary h-7 px-2 font-semibold"
                              disabled={rejectingWaitlistId === item.id}
                              onClick={() => handleApproveWaitlist(item)}
                            >
                              Aprobar
                            </Button>
                            <Button
                              variant="ghost"
                              size="sm"
                              className="text-destructive hover:text-destructive hover:bg-destructive/10 h-7 px-2 font-semibold"
                              disabled={rejectingWaitlistId === item.id}
                              onClick={() => void handleRejectWaitlist(item)}
                            >
                              {rejectingWaitlistId === item.id ? "Eliminando..." : "Rechazar"}
                            </Button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setWaitlistOpen(false)}>Cerrar</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <AlertDialog open={bulkDeleteConfirmOpen} onOpenChange={setBulkDeleteConfirmOpen}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>¿Estás totalmente seguro?</AlertDialogTitle>
            <AlertDialogDescription>
              Esta acción eliminará de forma permanente {Object.keys(rowSelection).length} productos. Los datos de inventario relacionados se perderán y esta acción no se puede deshacer.
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel onClick={() => setBulkDeleteConfirmOpen(false)}>Cancelar</AlertDialogCancel>
            <AlertDialogAction onClick={confirmBulkDelete} className="bg-destructive text-destructive-foreground hover:bg-destructive/90">
              Eliminar {Object.keys(rowSelection).length} productos
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* 🔵 MODAL: BUSCAR IMAGEN EN INTERNET */}
      <Dialog open={isImageSearchOpen} onOpenChange={setIsImageSearchOpen}>
        <DialogContent className="sm:max-w-2xl border-none shadow-2xl rounded-2xl overflow-hidden bg-card text-foreground">
          <DialogHeader className="p-6 pb-2">
            <DialogTitle className="text-xl font-bold flex items-center gap-2">
              <IconSearch className="text-primary size-5" /> Buscar imagen en internet
            </DialogTitle>
            <DialogDescription className="text-xs text-muted-foreground">
              Busca una imagen libre de derechos para este producto e impórtala a tu catálogo en aws S3.
            </DialogDescription>
          </DialogHeader>

          <div className="px-6 py-4 space-y-5">
            {/* Search Input Bar */}
            <form 
              onSubmit={(e) => {
                e.preventDefault();
                handleSearchImages(searchQuery);
              }}
              className="flex gap-2"
            >
              <Input 
                value={searchQuery}
                onChange={(e) => setSearchQuery(e.target.value)}
                placeholder="Nombre del producto a buscar..."
                className="h-10 text-sm font-bold bg-muted/20 border-transparent focus:border-primary/20 focus:bg-background transition-all flex-1"
              />
              <Button 
                type="submit" 
                disabled={searchingImages}
                className="h-10 px-5 rounded-xl text-xs font-bold bg-primary text-primary-foreground shadow-sm shadow-primary/20 flex items-center gap-1.5"
              >
                {searchingImages ? (
                  <>
                    <div className="size-3.5 rounded-full border border-primary-foreground border-t-transparent animate-spin" />
                    <span>Buscando...</span>
                  </>
                ) : (
                  <>
                    <IconSearch size={14} />
                    <span>Buscar</span>
                  </>
                )}
              </Button>
            </form>

            {/* Results Grid */}
            <div className="min-h-[280px] max-h-[360px] overflow-y-auto pr-1">
              {searchingImages ? (
                // Skeletons
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {Array.from({ length: 8 }).map((_, idx) => (
                    <div key={idx} className="h-28 bg-muted/40 rounded-xl animate-pulse" />
                  ))}
                </div>
              ) : searchResults.length === 0 ? (
                <div className="flex flex-col items-center justify-center py-12 text-center space-y-2">
                  <div className="size-12 rounded-full bg-muted flex items-center justify-center text-muted-foreground opacity-60">
                    <IconPackage size={24} />
                  </div>
                  <p className="text-sm font-semibold text-muted-foreground">No se encontraron imágenes</p>
                  <p className="text-xs text-muted-foreground/50">Intenta cambiar los términos de búsqueda</p>
                </div>
              ) : (
                // Image Grid
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                  {searchResults.map((item, idx) => {
                    const isSelected = selectedSearchImageUrl === item.image;
                    return (
                      <div 
                        key={idx}
                        onClick={() => {
                          if (!uploadingSearchImage) {
                            handleSelectSearchImage(item.image);
                          }
                        }}
                        className={cn(
                          "relative h-28 rounded-xl border border-border/50 bg-muted/10 overflow-hidden cursor-pointer group hover:scale-[1.02] hover:border-primary/40 transition-all duration-300 shadow-sm",
                          uploadingSearchImage && !isSelected && "opacity-40 cursor-not-allowed"
                        )}
                        title={item.title}
                      >
                        <img 
                          src={item.thumbnail} 
                          alt={item.title} 
                          className="w-full h-full object-cover group-hover:scale-105 transition-transform duration-500"
                        />
                        {/* Overlay with info */}
                        <div className="absolute inset-0 bg-black/60 opacity-0 group-hover:opacity-100 transition-opacity flex flex-col justify-end p-2 text-left">
                          <p className="text-[8px] text-white/60 font-semibold truncate leading-none mb-1">{item.width}x{item.height}</p>
                          <p className="text-[9px] text-white font-bold truncate leading-none">{item.title}</p>
                        </div>
                        
                        {/* Loading state overlay */}
                        {uploadingSearchImage && isSelected && (
                          <div className="absolute inset-0 bg-black/75 flex flex-col items-center justify-center gap-1.5 z-10">
                            <div className="size-5 rounded-full border border-primary border-t-transparent animate-spin" />
                            <p className="text-[8px] font-bold text-primary">Importando...</p>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          </div>

          <DialogFooter className="p-6 pt-2 bg-muted/10 border-t flex gap-2">
            <Button 
              variant="ghost" 
              onClick={() => setIsImageSearchOpen(false)}
              className="w-full h-10 rounded-xl font-bold text-xs text-muted-foreground hover:bg-muted"
              disabled={uploadingSearchImage}
            >
              Cancelar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <ProductImportModal
        product={importModalProduct ? {
          id: importModalProduct.id,
          name: importModalProduct.name,
          price: importModalProduct.variants?.[0]?.price,
          promoPrice: importModalProduct.variants?.[0]?.promoPrice ?? null,
          description: importModalProduct.description,
          image: importModalProduct.image,
          images: Array.isArray(importModalProduct.images)
            ? importModalProduct.images.map((im) => (typeof im === "string" ? im : im?.url)).filter(Boolean)
            : undefined,
          landingBlocks: importModalProduct.landingBlocks,
          specifications: importModalProduct.specifications,
        } : null}
        onClose={() => setImportModalProduct(null)}
        onPublishNormal={async () => {
          if (importModalProduct) {
            await toggleSyncroShop(importModalProduct, { published: true });
          }
        }}
        onPublishedWithImport={async (saved) => {
          const targetId = saved?.id || importModalProduct?.id;
          if (!targetId) return;
          const updatedFields = {
            isPublishedOnSyncroShop: true,
            isFeaturedOnSyncroShop: Boolean(saved?.isFeaturedOnSyncroShop),
            syncroShopBranchId: saved?.syncroShopBranchId ?? null,
            syncroShopBranchName: saved?.syncroShopBranchId ? branchNames[saved.syncroShopBranchId] ?? null : null,
            ...(saved?.name ? { name: saved.name } : {}),
            ...(saved?.image ? { image: saved.image } : {}),
            ...(saved?.description !== undefined ? { description: saved.description } : {}),
            ...(saved?.landingBlocks ? { landingBlocks: saved.landingBlocks } : {}),
          };
          setProducts(prev => prev.map(item => item.id === targetId ? { ...item, ...updatedFields } : item));
          try {
            await db.products.update(targetId, updatedFields);
          } catch (e) {}
        }}
      />
    </div>
  );
}
