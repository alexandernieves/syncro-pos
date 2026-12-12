"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API_URL } from "@/lib/constants";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Switch } from "@/components/ui/switch";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  IconAlignCenter,
  IconAlignLeft,
  IconAlignRight,
  IconArrowBackUp,
  IconArrowDown,
  IconArrowUp,
  IconBolt,
  IconBoxMargin,
  IconCopy,
  IconCursorText,
  IconEye,
  IconLayoutBottombar,
  IconLoader2,
  IconPalette,
  IconPencil,
  IconPhoto,
  IconPlus,
  IconReceipt,
  IconRefresh,
  IconSparkles,
  IconTrash,
  IconTypography,
  IconUpload,
  IconX,
} from "@tabler/icons-react";

type FontStyle = "modern" | "editorial" | "bold" | "minimal";

export type OrderModalConfig = {
  presentation: "modal" | "embedded";
  title: string;
  subtitle: string;
  badgeText: string;
  namePlaceholder: string;
  phonePlaceholder: string;
  addressPlaceholder: string;
  showEmail: boolean;
  showNotes: boolean;
  buttonLabel: string;
  buttonColor: string;
  subtext: string;
};

export type StickyBarConfig = {
  enabled: boolean;
  buttonLabel: string;
  buttonColor: string;
  animation: "none" | "shine" | "pulse" | "shake" | "bounce";
};

export type FunnelHeaderConfig = {
  announcementEnabled: boolean;
  announcementText: string;
  announcementBg: string;
  announcementTextColor: string;
  miniHeaderEnabled: boolean;
  brandTitle: string;
  badgeText: string;
  trustFooterEnabled: boolean;
};

export const DEFAULT_ORDER_MODAL: OrderModalConfig = {
  presentation: "modal",
  title: "Completa tu pedido",
  subtitle: "Pagas solo al recibir en tu puerta · Sin tarjeta",
  badgeText: "Sin tarjeta · Pagas solo al recibir",
  namePlaceholder: "Nombre y apellido *",
  phonePlaceholder: "412 123 4567",
  addressPlaceholder: "Dirección de entrega o referencia *",
  showEmail: false,
  showNotes: false,
  buttonLabel: "CONFIRMAR PEDIDO CONTRA ENTREGA",
  buttonColor: "#111827",
  subtext: "No pagas nada ahora · Te contactamos para confirmar tu entrega.",
};

const LIGHT_BUILDER_STYLE: React.CSSProperties = {
  colorScheme: "light",
  ["--background" as any]: "#ffffff",
  ["--foreground" as any]: "#0f172a",
  ["--card" as any]: "#ffffff",
  ["--card-foreground" as any]: "#0f172a",
  ["--popover" as any]: "#ffffff",
  ["--popover-foreground" as any]: "#0f172a",
  ["--secondary" as any]: "#f1f5f9",
  ["--secondary-foreground" as any]: "#0f172a",
  ["--muted" as any]: "#f1f5f9",
  ["--muted-foreground" as any]: "#475569",
  ["--accent" as any]: "#f1f5f9",
  ["--accent-foreground" as any]: "#0f172a",
  ["--border" as any]: "#e2e8f0",
  ["--input" as any]: "#cbd5e1",
  backgroundColor: "#ffffff",
  color: "#0f172a",
};

export const DEFAULT_STICKY_BAR: StickyBarConfig = {
  enabled: true,
  buttonLabel: "COMPRAR AHORA",
  buttonColor: "#111827",
  animation: "shine",
};

export const DEFAULT_FUNNEL_HEADER: FunnelHeaderConfig = {
  announcementEnabled: true,
  announcementText: "🚚 ENVÍO RÁPIDO · PAGA SOLO AL RECIBIR EN CASA",
  announcementBg: "#111827",
  announcementTextColor: "#FFFFFF",
  miniHeaderEnabled: false,
  brandTitle: "",
  badgeText: "Pago al recibir",
  trustFooterEnabled: true,
};

type SelectedElInfo = {
  tag: string;
  label: string;
  isImage: boolean;
  isText: boolean;
  text: string;
  src: string;
  color: string;
  bgColor: string;
  fontSize: number;
  textAlign: string;
  borderRadius: number;
  animation: string;
  hasParent: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
};

const ANIMATION_PRESETS: { id: string; label: string }[] = [
  { id: "none", label: "Sin efecto" },
  { id: "shine", label: "✨ Destello" },
  { id: "pulse", label: "💓 Pulso" },
  { id: "shake", label: "🔥 Sacudida" },
  { id: "bounce", label: "⬆️ Rebote" },
  { id: "float", label: "🌊 Flotante" },
];

const ACCENT_PRESETS: { label: string; hex: string }[] = [
  { label: "Syncro", hex: "#F05822" },
  { label: "Negro Lujo", hex: "#111827" },
  { label: "Rosa Baby", hex: "#EC4899" },
  { label: "Esmeralda", hex: "#059669" },
  { label: "Azul Pro", hex: "#2563EB" },
  { label: "Morado Viral", hex: "#7C3AED" },
  { label: "Rojo Oferta", hex: "#DC2626" },
];

const FONT_PRESETS: { id: FontStyle; label: string; family: string }[] = [
  { id: "modern", label: "Moderna", family: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif' },
  { id: "editorial", label: "Editorial", family: 'Georgia, "Times New Roman", Cambria, serif' },
  { id: "bold", label: "Bold", family: '"Trebuchet MS", "Arial Black", ui-sans-serif, system-ui, sans-serif' },
  { id: "minimal", label: "Minimal", family: '"Avenir Next", "Helvetica Neue", Helvetica, Arial, sans-serif' },
];

/**
 * Injects the interactive WYSIWYG Builder Engine script into a cloned Shopify HTML doc.
 * Only injected inside the POS preview — the published HTML strips all builder markup cleanly.
 */
function injectBuilderEngine(baseDoc: string): string {
  const builderAssets = `
<style id="syncro-builder-ui-css">
  body.sb-edit-mode [data-sb-hover="1"] {
    outline: 2px dashed #F05822 !important;
    outline-offset: 2px !important;
    cursor: pointer !important;
  }
  body.sb-edit-mode [data-sb-selected="1"] {
    outline: 2.5px solid #2563EB !important;
    outline-offset: 2px !important;
    box-shadow: 0 0 0 4px rgba(37, 99, 235, 0.14) !important;
  }
  body.sb-edit-mode [contenteditable="true"] {
    cursor: text !important;
    outline: 2.5px solid #059669 !important;
  }
  #sb-hover-tag {
    position: fixed;
    z-index: 2147483640;
    pointer-events: none;
    display: none;
    background: #F05822;
    color: #fff;
    font: 700 10px/1 ui-sans-serif, system-ui, sans-serif;
    padding: 3px 7px;
    border-radius: 6px;
    letter-spacing: 0.02em;
    box-shadow: 0 4px 12px rgba(0,0,0,0.18);
  }
  #sb-floating-bar {
    position: fixed;
    z-index: 2147483645;
    display: none;
    align-items: center;
    gap: 3px;
    background: #0f172a;
    color: #fff;
    padding: 4px 6px;
    border-radius: 10px;
    box-shadow: 0 10px 26px rgba(15,23,42,0.35);
    font: 700 11px/1 ui-sans-serif, system-ui, sans-serif;
  }
  #sb-floating-bar button {
    all: unset;
    cursor: pointer;
    padding: 4px 6px;
    border-radius: 6px;
    font-size: 11px;
    font-weight: 700;
    color: #f8fafc;
    display: inline-flex;
    align-items: center;
    justify-content: center;
  }
  #sb-floating-bar button:hover { background: rgba(255,255,255,0.15); }
  #sb-floating-bar button[data-act="delete"] { color: #fda4af; }
  #sb-floating-bar button[data-act="delete"]:hover { background: #e11d48; color: #fff; }
  #sb-floating-bar .sb-pill {
    padding: 3px 6px;
    margin-right: 3px;
    border-radius: 6px;
    background: #2563EB;
    color: #fff;
    font-size: 10px;
  }
</style>
<script id="syncro-builder-engine">
(function(){
  var editMode = true;
  var selectedEl = null;
  var hoveredEl = null;
  var main = document.getElementById('syncro-cloned-main');
  if (!main) return;

  var hoverTag = document.createElement('div');
  hoverTag.id = 'sb-hover-tag';
  document.body.appendChild(hoverTag);

  var floatBar = document.createElement('div');
  floatBar.id = 'sb-floating-bar';
  floatBar.innerHTML = '<span class="sb-pill" id="sb-pill-label">Bloque</span>'
    + '<button type="button" data-act="parent" title="Seleccionar contenedor padre">⬆ Padre</button>'
    + '<button type="button" data-act="up" title="Mover arriba">↑</button>'
    + '<button type="button" data-act="down" title="Mover abajo">↓</button>'
    + '<button type="button" data-act="duplicate" title="Duplicar">⧉</button>'
    + '<button type="button" data-act="delete" title="Eliminar">✕</button>';
  document.body.appendChild(floatBar);

  function setEditClass() {
    document.body.classList.toggle('sb-edit-mode', editMode);
    if (!editMode) {
      clearSelection();
      clearHover();
    }
  }
  setEditClass();

  function rgbToHex(rgb) {
    if (!rgb || rgb === 'transparent' || rgb === 'rgba(0, 0, 0, 0)') return '';
    var m = rgb.match(/rgba?\\((\\d+),\\s*(\\d+),\\s*(\\d+)/i);
    if (!m) return '';
    return '#' + [1,2,3].map(function(i){ return ('0' + parseInt(m[i],10).toString(16)).slice(-2); }).join('');
  }

  function labelFor(el) {
    if (!el) return 'Bloque';
    var t = el.tagName.toLowerCase();
    if (t === 'img') return 'Imagen';
    if (t === 'video' || t === 'iframe') return 'Video';
    if (t === 'button' || (t === 'a' && /button|btn/i.test(el.className || ''))) return 'Botón';
    if (t === 'a') return 'Enlace';
    if (/^h[1-6]$/.test(t)) return 'Título';
    if (t === 'p' || t === 'span' || t === 'li') return 'Texto';
    if (t === 'section' || /shopify-section/i.test(el.id || '')) return 'Sección';
    if (t === 'form') return 'Formulario';
    return 'Bloque';
  }

  function isIgnored(el) {
    if (!el || el === document.body || el === document.documentElement || el === main) return true;
    if (el.closest('#sb-floating-bar, #sb-hover-tag')) return true;
    if (!main.contains(el)) return true;
    return false;
  }

  function clearHover() {
    if (hoveredEl) {
      hoveredEl.removeAttribute('data-sb-hover');
      hoveredEl = null;
    }
    hoverTag.style.display = 'none';
  }

  function clearSelection() {
    if (selectedEl) {
      selectedEl.removeAttribute('data-sb-selected');
      selectedEl.removeAttribute('contenteditable');
      selectedEl = null;
    }
    floatBar.style.display = 'none';
    window.parent.postMessage({ type: 'sb-select', info: null }, '*');
  }

  function positionFloatBar() {
    if (!selectedEl || !editMode) { floatBar.style.display = 'none'; return; }
    var r = selectedEl.getBoundingClientRect();
    floatBar.style.display = 'inline-flex';
    var pill = document.getElementById('sb-pill-label');
    if (pill) pill.textContent = labelFor(selectedEl);
    var top = Math.max(6, r.top - 36);
    var left = Math.max(6, Math.min(window.innerWidth - 230, r.left));
    floatBar.style.top = top + 'px';
    floatBar.style.left = left + 'px';
  }

  function emitSelection() {
    if (!selectedEl) {
      window.parent.postMessage({ type: 'sb-select', info: null }, '*');
      return;
    }
    var cs = window.getComputedStyle(selectedEl);
    var tag = selectedEl.tagName.toLowerCase();
    var isImg = tag === 'img';
    var isText = !isImg && selectedEl.children.length <= 2 && (selectedEl.textContent || '').trim().length > 0;
    var parent = selectedEl.parentElement;
    window.parent.postMessage({
      type: 'sb-select',
      info: {
        tag: tag,
        label: labelFor(selectedEl),
        isImage: isImg,
        isText: isText,
        text: isImg ? '' : (selectedEl.innerText || selectedEl.textContent || '').trim(),
        src: isImg ? (selectedEl.getAttribute('src') || '') : '',
        color: rgbToHex(cs.color),
        bgColor: rgbToHex(cs.backgroundColor),
        fontSize: Math.round(parseFloat(cs.fontSize) || 16),
        textAlign: cs.textAlign || 'left',
        borderRadius: Math.round(parseFloat(cs.borderRadius) || 0),
        animation: (selectedEl.className || '').match(/syncro-anim-(shine|pulse|shake|bounce|float)/)?.[1] || 'none',
        hasParent: Boolean(parent && parent !== main && main.contains(parent)),
        canMoveUp: Boolean(selectedEl.previousElementSibling),
        canMoveDown: Boolean(selectedEl.nextElementSibling),
      }
    }, '*');
    positionFloatBar();
  }

  function emitSnapshot() {
    var clone = main.cloneNode(true);
    clone.querySelectorAll('[data-sb-hover]').forEach(function(n){ n.removeAttribute('data-sb-hover'); });
    clone.querySelectorAll('[data-sb-selected]').forEach(function(n){ n.removeAttribute('data-sb-selected'); });
    clone.querySelectorAll('[contenteditable]').forEach(function(n){ n.removeAttribute('contenteditable'); });
    window.parent.postMessage({ type: 'sb-html-change', mainHtml: clone.innerHTML }, '*');
    setTimeout(function(){
      var h = Math.max(Math.ceil(main.scrollHeight), Math.ceil(document.body.scrollHeight), 320);
      window.parent.postMessage({ type: 'syncro-clone-height', height: h }, '*');
      positionFloatBar();
    }, 60);
  }

  function selectElement(el) {
    if (isIgnored(el)) return;
    if (selectedEl && selectedEl !== el) {
      selectedEl.removeAttribute('data-sb-selected');
      selectedEl.removeAttribute('contenteditable');
    }
    selectedEl = el;
    selectedEl.setAttribute('data-sb-selected', '1');
    emitSelection();
  }

  // Hover highlight
  document.addEventListener('mouseover', function(e){
    if (!editMode) return;
    var el = e.target;
    if (isIgnored(el) || el === selectedEl) { clearHover(); return; }
    if (hoveredEl && hoveredEl !== el) hoveredEl.removeAttribute('data-sb-hover');
    hoveredEl = el;
    hoveredEl.setAttribute('data-sb-hover', '1');
    var r = el.getBoundingClientRect();
    hoverTag.textContent = labelFor(el);
    hoverTag.style.display = 'block';
    hoverTag.style.top = Math.max(4, r.top - 22) + 'px';
    hoverTag.style.left = Math.max(4, Math.min(window.innerWidth - 90, r.left)) + 'px';
  }, true);

  document.addEventListener('mouseout', function(e){
    if (!editMode) return;
    if (e.target === hoveredEl) clearHover();
  }, true);

  // Floating bar actions
  floatBar.addEventListener('click', function(e){
    var btn = e.target && e.target.closest ? e.target.closest('button[data-act]') : null;
    if (!btn || !selectedEl) return;
    e.preventDefault();
    e.stopPropagation();
    handleAction(btn.getAttribute('data-act'));
  }, true);

  function handleAction(act) {
    if (!selectedEl) return;
    if (act === 'parent') {
      var p = selectedEl.parentElement;
      if (p && p !== main && main.contains(p)) selectElement(p);
      return;
    }
    if (act === 'delete') {
      var toRemove = selectedEl;
      clearSelection();
      toRemove.remove();
      emitSnapshot();
      return;
    }
    if (act === 'duplicate') {
      var copy = selectedEl.cloneNode(true);
      copy.removeAttribute('data-sb-selected');
      copy.removeAttribute('data-sb-hover');
      copy.removeAttribute('contenteditable');
      selectedEl.insertAdjacentElement('afterend', copy);
      selectElement(copy);
      emitSnapshot();
      return;
    }
    if (act === 'up' && selectedEl.previousElementSibling) {
      selectedEl.parentNode.insertBefore(selectedEl, selectedEl.previousElementSibling);
      emitSelection();
      emitSnapshot();
      return;
    }
    if (act === 'down' && selectedEl.nextElementSibling) {
      selectedEl.parentNode.insertBefore(selectedEl.nextElementSibling, selectedEl);
      emitSelection();
      emitSnapshot();
      return;
    }
  }

  // Click to select (captures before Shopify clone buyer handlers when in editMode!)
  document.addEventListener('click', function(e){
    if (!editMode) return;
    if (e.target && e.target.closest && e.target.closest('#sb-floating-bar')) return;
    if (selectedEl && selectedEl.getAttribute('contenteditable') === 'true' && selectedEl.contains(e.target)) {
      return; // allow cursor placement while inline editing
    }
    e.preventDefault();
    e.stopPropagation();
    if (!isIgnored(e.target)) selectElement(e.target);
  }, true);

  // Double-click for inline text editing
  document.addEventListener('dblclick', function(e){
    if (!editMode || isIgnored(e.target)) return;
    var tag = e.target.tagName.toLowerCase();
    if (tag === 'img' || tag === 'video' || tag === 'svg') return;
    e.preventDefault();
    e.stopPropagation();
    selectElement(e.target);
    selectedEl.setAttribute('contenteditable', 'true');
    selectedEl.focus();
  }, true);

  document.addEventListener('input', function(e){
    if (!editMode || !selectedEl || selectedEl.getAttribute('contenteditable') !== 'true') return;
    emitSelection();
    emitSnapshot();
  }, true);

  document.addEventListener('keydown', function(e){
    if (!editMode || !selectedEl) return;
    if (e.key === 'Escape') {
      clearSelection();
      return;
    }
    if ((e.key === 'Delete' || e.key === 'Backspace') && selectedEl.getAttribute('contenteditable') !== 'true') {
      e.preventDefault();
      handleAction('delete');
    }
  }, true);

  window.addEventListener('scroll', positionFloatBar, true);
  window.addEventListener('resize', positionFloatBar);

  // Commands from parent inspector
  window.addEventListener('message', function(ev){
    var d = ev.data;
    if (!d || typeof d.type !== 'string') return;
    if (d.type === 'sb-set-mode') {
      editMode = Boolean(d.editMode);
      setEditClass();
      return;
    }
    if (d.type === 'sb-action') {
      handleAction(d.action);
      return;
    }
    if (d.type === 'sb-restore-html' && typeof d.mainHtml === 'string') {
      clearSelection();
      main.innerHTML = d.mainHtml;
      setTimeout(function(){
        var h = Math.max(Math.ceil(main.scrollHeight), Math.ceil(document.body.scrollHeight), 320);
        window.parent.postMessage({ type: 'syncro-clone-height', height: h }, '*');
      }, 80);
      return;
    }
    if (d.type === 'sb-insert-block' && typeof d.html === 'string') {
      var wrap = document.createElement('div');
      wrap.innerHTML = d.html.trim();
      var node = wrap.firstElementChild;
      if (node) {
        if (selectedEl && selectedEl.parentNode && main.contains(selectedEl)) {
          selectedEl.insertAdjacentElement('afterend', node);
        } else {
          main.appendChild(node);
        }
        selectElement(node);
        emitSnapshot();
      }
      return;
    }
    if (d.type === 'sb-update-el' && selectedEl) {
      if (typeof d.text === 'string' && selectedEl.tagName.toLowerCase() !== 'img') {
        selectedEl.innerText = d.text;
      }
      if (typeof d.src === 'string' && selectedEl.tagName.toLowerCase() === 'img') {
        selectedEl.setAttribute('src', d.src);
        selectedEl.removeAttribute('srcset');
      }
      if (typeof d.color === 'string') selectedEl.style.setProperty('color', d.color, 'important');
      if (typeof d.bgColor === 'string') selectedEl.style.setProperty('background-color', d.bgColor, 'important');
      if (typeof d.fontSize === 'number') selectedEl.style.setProperty('font-size', d.fontSize + 'px', 'important');
      if (typeof d.textAlign === 'string') selectedEl.style.setProperty('text-align', d.textAlign, 'important');
      if (typeof d.borderRadius === 'number') selectedEl.style.setProperty('border-radius', d.borderRadius + 'px', 'important');
      if (typeof d.animation === 'string') {
        selectedEl.classList.remove('syncro-anim-shine', 'syncro-anim-pulse', 'syncro-anim-shake', 'syncro-anim-bounce', 'syncro-anim-float');
        if (d.animation && d.animation !== 'none') selectedEl.classList.add('syncro-anim-' + d.animation);
      }
      emitSelection();
      emitSnapshot();
    }
  });
})();
</script>`;

  if (baseDoc.includes("</body>")) {
    return baseDoc.replace("</body>", `${builderAssets}\n</body>`);
  }
  return baseDoc + builderAssets;
}

/** Replaces the <main id="syncro-cloned-main">...</main> inside the clean Shopify doc with the edited HTML. */
export function replaceClonedMainHtml(originalDoc: string, editedMainHtml: string): string {
  return originalDoc.replace(
    /(<main\s+id=["']syncro-cloned-main["'][^>]*>)[\s\S]*?(<\/main>)/i,
    (_, open, close) => `${open}${editedMainHtml}${close}`,
  );
}

const INSERTABLE_BLOCKS: { id: string; label: string; html: string }[] = [
  {
    id: "headline",
    label: "Titular grande centrado + subtítulo",
    html: `<section style="padding:36px 20px;text-align:center;max-width:780px;margin:0 auto;">
      <h2 style="font-size:30px;font-weight:900;line-height:1.15;margin:0 0 10px;color:#111827;">Diseñado para enamorar desde el primer día</h2>
      <p style="font-size:15px;line-height:1.6;margin:0;color:#4b5563;">Calidad premium con envío rápido y pago al recibir en la puerta de tu casa.</p>
    </section>`,
  },
  {
    id: "image",
    label: "Imagen / GIF grande",
    html: `<div style="padding:12px 20px;max-width:780px;margin:0 auto;text-align:center;">
      <img src="https://placehold.co/900x600/f8fafc/334155?text=Haz+clic+para+cambiar+esta+imagen" alt="Producto" style="width:100%;border-radius:18px;display:block;margin:0 auto;" />
    </div>`,
  },
  {
    id: "cta",
    label: "Botón COMPRAR AHORA",
    html: `<div style="padding:16px 20px;text-align:center;max-width:520px;margin:0 auto;">
      <button type="button" class="button product-form__submit" style="width:100%;padding:16px 24px;border-radius:12px;border:none;background:#111827;color:#ffffff;font-size:15px;font-weight:800;letter-spacing:0.04em;cursor:pointer;text-transform:uppercase;">⚡ COMPRAR AHORA · PAGAS AL RECIBIR</button>
    </div>`,
  },
  {
    id: "bullet",
    label: "Beneficio con emoji",
    html: `<p style="padding:6px 20px;margin:0;font-size:15px;color:#111827;">✅ Envío rápido y pago contra entrega sin riesgos</p>`,
  },
  {
    id: "banner",
    label: "Banner de oferta / urgencia",
    html: `<div style="margin:16px auto;max-width:780px;padding:14px 20px;border-radius:14px;background:#fef3c7;border:1px solid #fcd34d;text-align:center;font-weight:800;font-size:14px;color:#92400e;">🔥 ¡ÚLTIMAS UNIDADES EN OFERTA POR TIEMPO LIMITADO!</div>`,
  },
];

type ShopifyVisualBuilderProps = {
  originalHtml: string;
  productName: string;
  productPrice: number;
  selectedImages: string[];
  allScrapedImages: string[];
  device: "mobile" | "desktop";
  accentColor: string;
  fontStyle: FontStyle;
  useOriginalShopifyStyle: boolean;
  orderModal: OrderModalConfig;
  stickyBar: StickyBarConfig;
  funnelHeader: FunnelHeaderConfig;
  onOrderModalChange: (next: OrderModalConfig) => void;
  onStickyBarChange: (next: StickyBarConfig) => void;
  onFunnelHeaderChange: (next: FunnelHeaderConfig) => void;
  onAccentChange: (hex: string) => void;
  onFontChange: (f: FontStyle) => void;
  onUseOriginalStyle: () => void;
  onHtmlChange: (cleanDocHtml: string) => void;
};

export function ShopifyVisualBuilder({
  originalHtml,
  productName,
  productPrice,
  selectedImages,
  allScrapedImages,
  device,
  accentColor,
  fontStyle,
  useOriginalShopifyStyle,
  orderModal,
  stickyBar,
  funnelHeader,
  onOrderModalChange,
  onStickyBarChange,
  onFunnelHeaderChange,
  onAccentChange,
  onFontChange,
  onUseOriginalStyle,
  onHtmlChange,
}: ShopifyVisualBuilderProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const canvasScrollRef = useRef<HTMLDivElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [height, setHeight] = useState(860);
  const [editMode, setEditMode] = useState(true);
  const [inspectorTab, setInspectorTab] = useState<"design" | "modal">("design");
  const [selected, setSelected] = useState<SelectedElInfo | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [uploadingImg, setUploadingImg] = useState(false);
  const [showStickyPreview, setShowStickyPreview] = useState(false);
  const [testModal, setTestModal] = useState<{ open: boolean; quantity: number; variant: string }>({
    open: false,
    quantity: 1,
    variant: "",
  });

  const initialMainHtml = useMemo(() => {
    const m = /<main\s+id=["']syncro-cloned-main["'][^>]*>([\s\S]*?)<\/main>/i.exec(originalHtml);
    return m ? m[1] : "";
  }, [originalHtml]);

  const builderDoc = useMemo(() => injectBuilderEngine(originalHtml), [originalHtml]);
  const activeFontFamily = FONT_PRESETS.find((f) => f.id === fontStyle)?.family || FONT_PRESETS[0].family;

  const post = useCallback((msg: Record<string, any>) => {
    iframeRef.current?.contentWindow?.postMessage(msg, "*");
  }, []);

  const syncIframeState = useCallback(() => {
    post({ type: "sb-set-mode", editMode });
    if (selectedImages.length > 0) {
      post({ type: "syncro-clone-images", images: selectedImages });
    }
    post({
      type: "syncro-clone-theme",
      accentColor: useOriginalShopifyStyle ? "" : accentColor,
      fontFamily: useOriginalShopifyStyle ? "" : activeFontFamily,
    });
  }, [post, editMode, selectedImages, useOriginalShopifyStyle, accentColor, activeFontFamily]);

  useEffect(() => {
    syncIframeState();
  }, [syncIframeState]);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (!iframeRef.current || ev.source !== iframeRef.current.contentWindow) return;
      const d = ev.data;
      if (!d) return;
      if (d.type === "syncro-clone-height" && typeof d.height === "number") {
        setHeight(Math.max(360, Math.min(24000, Math.ceil(d.height) + 16)));
      } else if (d.type === "syncro-clone-buy") {
        if (orderModal.presentation === "embedded") {
          const el = document.getElementById("sb-embedded-form-preview");
          if (el) {
            el.scrollIntoView({ behavior: "smooth", block: "center" });
            return;
          }
        }
        setTestModal({
          open: true,
          quantity: Math.max(1, Number(d.quantity ?? 1) || 1),
          variant: String(d.variant ?? ""),
        });
      } else if (d.type === "sb-select") {
        setSelected(d.info || null);
        if (d.info) setInspectorTab("design");
      } else if (d.type === "sb-html-change" && typeof d.mainHtml === "string") {
        setHistory((prev) => {
          const next = prev.length === 0 ? [initialMainHtml, d.mainHtml] : [...prev.slice(-24), d.mainHtml];
          return next;
        });
        onHtmlChange(replaceClonedMainHtml(originalHtml, d.mainHtml));
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [initialMainHtml, originalHtml, onHtmlChange, orderModal.presentation]);

  const handleUndo = () => {
    if (history.length < 2) return;
    const nextHistory = history.slice(0, -1);
    const prevHtml = nextHistory[nextHistory.length - 1];
    setHistory(nextHistory);
    post({ type: "sb-restore-html", mainHtml: prevHtml });
    onHtmlChange(replaceClonedMainHtml(originalHtml, prevHtml));
  };

  const handleReset = () => {
    setHistory([]);
    setSelected(null);
    post({ type: "sb-restore-html", mainHtml: initialMainHtml });
    onHtmlChange(originalHtml);
    toast.success("Página restaurada al clon original");
  };

  const handleUploadImage = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    setUploadingImg(true);
    try {
      const fd = new FormData();
      fd.append("file", file);
      const res = await fetch(`${API_URL}/uploads/local`, {
        method: "POST",
        headers: { Authorization: `Bearer ${localStorage.getItem("token")}` },
        body: fd,
      });
      if (!res.ok) throw new Error("No se pudo subir la imagen");
      const data = await res.json();
      if (data?.url) {
        post({ type: "sb-update-el", src: data.url });
        toast.success("Imagen reemplazada");
      }
    } catch {
      toast.error("Error al subir la imagen");
    } finally {
      setUploadingImg(false);
      if (fileInputRef.current) fileInputRef.current.value = "";
    }
  };

  const imageChoices = useMemo(
    () => Array.from(new Set([...selectedImages, ...allScrapedImages])).slice(0, 12),
    [selectedImages, allScrapedImages],
  );

  return (
    <div data-paper="1" style={LIGHT_BUILDER_STYLE} className="flex flex-1 min-h-0 flex-col bg-white text-slate-900">
      {/* Builder Sub-Toolbar */}
      <div className="flex flex-wrap items-center justify-between gap-2 border-b bg-background px-4 py-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {/* Edit vs Preview Mode */}
          <div className="flex items-center rounded-lg border bg-muted/40 p-0.5">
            <button
              type="button"
              onClick={() => setEditMode(true)}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition",
                editMode ? "bg-slate-900 text-white shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <IconPencil className="h-3.5 w-3.5" /> Constructor
            </button>
            <button
              type="button"
              onClick={() => setEditMode(false)}
              className={cn(
                "inline-flex items-center gap-1 rounded-md px-2.5 py-1 text-[11px] font-bold transition",
                !editMode ? "bg-slate-900 text-white shadow-xs" : "text-muted-foreground hover:text-foreground",
              )}
            >
              <IconEye className="h-3.5 w-3.5" /> Vista previa
            </button>
          </div>

          {editMode && (
            <>
              <DropdownMenu>
                <DropdownMenuTrigger asChild>
                  <Button type="button" variant="outline" size="sm" className="h-7 gap-1 text-[11px] font-bold">
                    <IconPlus className="h-3.5 w-3.5" /> Agregar bloque
                  </Button>
                </DropdownMenuTrigger>
                <DropdownMenuContent align="start" className="w-64">
                  {INSERTABLE_BLOCKS.map((blk) => (
                    <DropdownMenuItem
                      key={blk.id}
                      onClick={() => post({ type: "sb-insert-block", html: blk.html })}
                      className="text-xs font-medium"
                    >
                      <IconSparkles className="mr-2 h-3.5 w-3.5 text-primary" />
                      {blk.label}
                    </DropdownMenuItem>
                  ))}
                </DropdownMenuContent>
              </DropdownMenu>

              <Button
                type="button"
                variant="ghost"
                size="sm"
                className="h-7 gap-1 text-[11px]"
                disabled={history.length < 2}
                onClick={handleUndo}
              >
                <IconArrowBackUp className="h-3.5 w-3.5" /> Deshacer
              </Button>

              {history.length >= 2 && (
                <Button type="button" variant="ghost" size="sm" className="h-7 gap-1 text-[11px] text-muted-foreground" onClick={handleReset}>
                  <IconRefresh className="h-3.5 w-3.5" /> Restaurar
                </Button>
              )}
            </>
          )}
        </div>

        <span className="hidden text-[11px] text-muted-foreground lg:inline">
          {editMode
            ? "Clic en cualquier elemento para editarlo o eliminarlo · Doble clic en textos para escribir"
            : "Probando vista final tal como la verá tu cliente"}
        </span>
      </div>

      {/* Main Split: Canvas + Right Inspector */}
      <div className="relative flex flex-1 min-h-0 overflow-hidden">
        {/* Canvas */}
        <div
          ref={canvasScrollRef}
          onScroll={(e) => setShowStickyPreview(e.currentTarget.scrollTop > 340)}
          className="relative flex-1 overflow-y-auto bg-[#ece8e1] p-4 sm:p-5"
        >
          <div
            className={cn(
              "mx-auto bg-white transition-all duration-300",
              device === "mobile"
                ? "w-full max-w-[390px] overflow-hidden rounded-[38px] border-[10px] border-slate-900 shadow-2xl"
                : "w-full overflow-hidden rounded-2xl border shadow-sm",
            )}
          >
            {/* Live Preview of Dedicated Product Announcement Bar (zero Syncro Shop branding) */}
            {funnelHeader.announcementEnabled && (
              <div
                style={{
                  backgroundColor: funnelHeader.announcementBg || "#111827",
                  color: funnelHeader.announcementTextColor || "#FFFFFF",
                }}
                className="w-full px-3 py-1.5 text-center text-[10px] font-extrabold uppercase tracking-wider"
              >
                {funnelHeader.announcementText || "🚚 ENVÍO RÁPIDO · PAGA SOLO AL RECIBIR EN CASA"}
              </div>
            )}

            {/* Live Preview of Optional Product-Only Mini Header */}
            {funnelHeader.miniHeaderEnabled && (
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 bg-white px-3.5 py-2">
                <div className="flex min-w-0 items-center gap-2">
                  {selectedImages[0] && (
                    <img src={selectedImages[0]} alt="" className="h-7 w-7 shrink-0 rounded-md border object-cover" />
                  )}
                  <span className="truncate text-xs font-extrabold text-slate-900">
                    {funnelHeader.brandTitle || productName}
                  </span>
                  {funnelHeader.badgeText && (
                    <span className="hidden shrink-0 rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-bold text-emerald-700 sm:inline">
                      {funnelHeader.badgeText}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  onClick={() => setTestModal({ open: true, quantity: 1, variant: "" })}
                  style={{ backgroundColor: stickyBar.buttonColor }}
                  className="shrink-0 rounded-md px-2.5 py-1 text-[10px] font-extrabold uppercase text-white"
                >
                  {stickyBar.buttonLabel || "COMPRAR"}
                </button>
              </div>
            )}
            <iframe
              ref={iframeRef}
              title="Constructor visual Shopify"
              srcDoc={builderDoc}
              onLoad={syncIframeState}
              sandbox="allow-scripts"
              scrolling="no"
              style={{ height: `${height}px` }}
              className="block w-full border-0 overflow-hidden transition-[height] duration-150"
            />
            {orderModal.presentation === "embedded" && (
              <div
                id="sb-embedded-form-preview"
                className="border-t border-slate-200 bg-slate-50/70 px-4 py-6"
              >
                <div className="mx-auto max-w-md rounded-2xl border border-slate-200 bg-white p-4 shadow-md space-y-3.5 text-slate-900">
                  <div className="flex items-start justify-between gap-2">
                    <div>
                      {orderModal.badgeText && (
                        <span className="inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                          {orderModal.badgeText}
                        </span>
                      )}
                      <h3 className="mt-1.5 text-base font-black text-slate-900">{orderModal.title}</h3>
                      <p className="text-[11px] text-slate-500">{orderModal.subtitle}</p>
                    </div>
                    <button
                      type="button"
                      onClick={() => {
                        setEditMode(true);
                        setInspectorTab("modal");
                      }}
                      className="shrink-0 rounded-lg border border-slate-200 bg-slate-50 px-2 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                    >
                      Editar
                    </button>
                  </div>

                  <div className="flex items-center justify-between rounded-xl border border-slate-200 bg-slate-50 p-2.5">
                    <div className="flex items-center gap-2 min-w-0">
                      {selectedImages[0] && (
                        <img src={selectedImages[0]} alt="" className="h-9 w-9 rounded-lg border border-slate-200 bg-white object-cover" />
                      )}
                      <div className="min-w-0">
                        <p className="truncate text-xs font-bold text-slate-900">{productName}</p>
                        <p className="text-[10px] text-slate-500">1 und.</p>
                      </div>
                    </div>
                    <span className="text-xs font-black text-slate-900">${productPrice.toFixed(2)}</span>
                  </div>

                  <div className="space-y-2">
                    <input
                      readOnly
                      value=""
                      placeholder={orderModal.namePlaceholder || "Nombre y apellido *"}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400"
                    />
                    <div className="flex overflow-hidden rounded-lg border border-slate-300 bg-white">
                      <span className="flex items-center bg-slate-100 border-r border-slate-200 px-2.5 text-xs font-extrabold text-slate-800">🟢 +58</span>
                      <input
                        readOnly
                        value=""
                        placeholder={orderModal.phonePlaceholder || "412 123 4567"}
                        className="h-9 flex-1 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none"
                      />
                    </div>
                    {orderModal.showEmail && (
                      <input
                        readOnly
                        value=""
                        placeholder="Correo electrónico"
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400"
                      />
                    )}
                    <input
                      readOnly
                      value=""
                      placeholder={orderModal.addressPlaceholder || "Dirección de entrega o referencia *"}
                      className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400"
                    />
                    {orderModal.showNotes && (
                      <input
                        readOnly
                        value=""
                        placeholder="Nota o referencia adicional"
                        className="h-9 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400"
                      />
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => toast.success(`Formulario integrado listo: ${productName}`)}
                    style={{ backgroundColor: orderModal.buttonColor }}
                    className="w-full rounded-xl py-2.5 text-xs font-extrabold uppercase tracking-wide text-white shadow-md"
                  >
                    {orderModal.buttonLabel || "CONFIRMAR PEDIDO"}
                  </button>
                  {orderModal.subtext && (
                    <p className="text-center text-[10px] text-slate-500">{orderModal.subtext}</p>
                  )}
                </div>
              </div>
            )}
            {funnelHeader.trustFooterEnabled && (
              <div className="border-t border-slate-100 bg-slate-50/80 px-4 py-4 text-center">
                <div className="flex flex-wrap items-center justify-center gap-3 text-[10px] font-bold text-slate-700">
                  <span>💵 Pago contra entrega</span>
                  <span>·</span>
                  <span>🚚 Envío rápido</span>
                  <span>·</span>
                  <span>🛡️ Compra garantizada</span>
                </div>
                <p className="mt-1.5 text-[10px] text-slate-400">
                  © {new Date().getFullYear()} {funnelHeader.brandTitle || productName}
                </p>
              </div>
            )}
          </div>

          {/* Slim Sticky Bottom CTA Bar on Scroll (just like original Shopify stores!) */}
          {stickyBar.enabled && showStickyPreview && (
            <div
              className={cn(
                "sticky bottom-3 z-30 mx-auto mt-3 flex items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white/95 px-3.5 py-2.5 shadow-xl backdrop-blur-md transition-all",
                device === "mobile" ? "max-w-[366px]" : "max-w-2xl",
              )}
            >
              <div className="flex min-w-0 items-center gap-2.5">
                {selectedImages[0] && (
                  <img src={selectedImages[0]} alt="" className="h-9 w-9 shrink-0 rounded-lg border object-cover" />
                )}
                <div className="min-w-0">
                  <p className="truncate text-xs font-extrabold text-slate-900">{productName}</p>
                  <p className="text-[11px] font-bold text-emerald-700">${productPrice.toFixed(2)} · Pagas al recibir</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setTestModal({ open: true, quantity: 1, variant: "" })}
                style={{ backgroundColor: stickyBar.buttonColor }}
                className={cn(
                  "shrink-0 rounded-xl px-4 py-2 text-[11px] font-extrabold uppercase tracking-wide text-white shadow-sm",
                  stickyBar.animation === "pulse" && "animate-pulse",
                  stickyBar.animation === "bounce" && "animate-bounce",
                )}
              >
                {stickyBar.buttonLabel || "COMPRAR AHORA"}
              </button>
            </div>
          )}

          {/* LIVE TESTABLE COD ORDER MODAL PREVIEW (always isolated light mode) */}
          {testModal.open && (
            <div
              data-paper="1"
              style={LIGHT_BUILDER_STYLE}
              className="fixed inset-0 z-50 flex items-end justify-center bg-slate-950/60 backdrop-blur-xs sm:items-center sm:p-4"
              onClick={() => setTestModal((t) => ({ ...t, open: false }))}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                style={{ backgroundColor: "#ffffff", color: "#0f172a" }}
                className="relative w-full max-w-md rounded-t-3xl border border-slate-200 bg-white p-5 text-slate-900 shadow-2xl sm:rounded-3xl space-y-4"
              >
                <div className="flex items-center justify-between gap-2 pr-8">
                  <span className="inline-block rounded-full bg-emerald-50 px-2.5 py-0.5 text-[10px] font-bold text-emerald-700">
                    {orderModal.badgeText || "Vista previa interactiva del pedido"}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      setTestModal((t) => ({ ...t, open: false }));
                      setEditMode(true);
                      setInspectorTab("modal");
                    }}
                    className="rounded-lg border border-slate-200 bg-slate-50 px-2.5 py-1 text-[10px] font-bold text-slate-700 hover:bg-slate-100"
                  >
                    Editar modal →
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => setTestModal((t) => ({ ...t, open: false }))}
                  className="absolute right-4 top-4 flex h-8 w-8 items-center justify-center rounded-full bg-slate-100 text-slate-700 hover:bg-slate-200"
                >
                  <IconX className="h-4 w-4" />
                </button>
                <div>
                  <h3 className="text-lg font-black text-slate-900">{orderModal.title}</h3>
                  <p className="text-xs text-slate-500">{orderModal.subtitle}</p>
                </div>

                <div className="flex items-center justify-between rounded-2xl border border-slate-200 bg-slate-50 p-3">
                  <div className="flex items-center gap-2.5 min-w-0">
                    {selectedImages[0] && (
                      <img src={selectedImages[0]} alt="" className="h-11 w-11 rounded-xl border border-slate-200 bg-white object-cover" />
                    )}
                    <div className="min-w-0">
                      <p className="truncate text-xs font-bold text-slate-900">{productName}</p>
                      <p className="text-[11px] text-slate-500">
                        {testModal.quantity} und.{testModal.variant ? ` · ${testModal.variant}` : ""}
                      </p>
                    </div>
                  </div>
                  <span className="text-sm font-black text-slate-900">
                    ${(productPrice * testModal.quantity).toFixed(2)}
                  </span>
                </div>

                <div className="space-y-2.5">
                  <input
                    placeholder={orderModal.namePlaceholder || "Nombre y apellido *"}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none"
                  />
                  <div className="flex overflow-hidden rounded-lg border border-slate-300 bg-white">
                    <span className="flex items-center bg-slate-100 border-r border-slate-200 px-2.5 text-xs font-extrabold text-slate-800">🟢 +58</span>
                    <input
                      placeholder={orderModal.phonePlaceholder || "412 123 4567"}
                      className="h-10 flex-1 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none"
                    />
                  </div>
                  {orderModal.showEmail && (
                    <input
                      placeholder="Correo electrónico"
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none"
                    />
                  )}
                  <input
                    placeholder={orderModal.addressPlaceholder || "Dirección de entrega o referencia *"}
                    className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none"
                  />
                  {orderModal.showNotes && (
                    <input
                      placeholder="Nota o referencia adicional"
                      className="h-10 w-full rounded-lg border border-slate-300 bg-white px-3 text-xs text-slate-900 placeholder:text-slate-400 outline-none"
                    />
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    toast.success(`Simulación OK: ${testModal.quantity}x ${productName}`);
                    setTestModal((t) => ({ ...t, open: false }));
                  }}
                  style={{ backgroundColor: orderModal.buttonColor }}
                  className="w-full rounded-xl py-3 text-xs font-extrabold uppercase tracking-wide text-white shadow-md"
                >
                  {orderModal.buttonLabel || "CONFIRMAR PEDIDO"}
                </button>
                {orderModal.subtext && (
                  <p className="text-center text-[11px] text-slate-500">{orderModal.subtext}</p>
                )}
              </div>
            </div>
          )}
        </div>

        {/* Right-side Pro Inspector Panel */}
        {editMode && (
          <aside className="hidden md:flex w-[300px] shrink-0 flex-col border-l bg-background overflow-y-auto p-4 space-y-4">
            {/* Inspector Tabs: Diseño vs Modal y Barra */}
            <div className="grid grid-cols-2 gap-1 rounded-xl border bg-muted/40 p-1">
              <button
                type="button"
                onClick={() => setInspectorTab("design")}
                className={cn(
                  "inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-bold transition",
                  inspectorTab === "design" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <IconPalette className="h-3.5 w-3.5" /> Diseño
              </button>
              <button
                type="button"
                onClick={() => setInspectorTab("modal")}
                className={cn(
                  "inline-flex items-center justify-center gap-1 rounded-lg py-1.5 text-[11px] font-bold transition",
                  inspectorTab === "modal" ? "bg-background text-foreground shadow-xs" : "text-muted-foreground hover:text-foreground",
                )}
              >
                <IconReceipt className="h-3.5 w-3.5" /> Modal y Barra
              </button>
            </div>

            {inspectorTab === "modal" ? (
              /* EDITABLE FUNNEL HEADER + ORDER MODAL + SLIM STICKY FOOTER BAR CONFIG */
              <div className="space-y-4">
                {/* Dedicated Product Funnel Header & Footer */}
                <div className="space-y-3 rounded-xl border p-3">
                  <div className="flex items-center justify-between">
                    <Label className="inline-flex items-center gap-1 text-xs font-bold">
                      <IconSparkles className="h-3.5 w-3.5 text-primary" /> Encabezado del embudo
                    </Label>
                    <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[9px] font-extrabold text-emerald-700">
                      100% Producto
                    </span>
                  </div>

                  <div className="flex items-center justify-between">
                    <Label className="text-[11px] font-semibold">Barra de anuncio superior</Label>
                    <Switch
                      checked={funnelHeader.announcementEnabled}
                      onCheckedChange={(announcementEnabled) =>
                        onFunnelHeaderChange({ ...funnelHeader, announcementEnabled })
                      }
                    />
                  </div>

                  {funnelHeader.announcementEnabled && (
                    <>
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Texto de la oferta</Label>
                        <Input
                          value={funnelHeader.announcementText}
                          onChange={(e) =>
                            onFunnelHeaderChange({ ...funnelHeader, announcementText: e.target.value })
                          }
                          placeholder="🚚 ENVÍO RÁPIDO · PAGA AL RECIBIR"
                          className="h-8 text-xs font-bold"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-[10px] text-muted-foreground">Color de la barra</Label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ACCENT_PRESETS.map((c) => (
                            <button
                              key={c.hex}
                              type="button"
                              onClick={() =>
                                onFunnelHeaderChange({ ...funnelHeader, announcementBg: c.hex })
                              }
                              style={{ backgroundColor: c.hex }}
                              className={cn(
                                "h-5 w-5 rounded-full border",
                                funnelHeader.announcementBg.toLowerCase() === c.hex.toLowerCase() &&
                                  "ring-2 ring-offset-1 ring-slate-900",
                              )}
                            />
                          ))}
                          <input
                            type="color"
                            value={funnelHeader.announcementBg}
                            onChange={(e) =>
                              onFunnelHeaderChange({ ...funnelHeader, announcementBg: e.target.value })
                            }
                            className="h-5 w-5 cursor-pointer rounded-full border-0 p-0"
                          />
                        </div>
                      </div>
                    </>
                  )}

                  <div className="flex items-center justify-between border-t pt-2.5">
                    <Label className="text-[11px] font-semibold">Mini-header del producto</Label>
                    <Switch
                      checked={funnelHeader.miniHeaderEnabled}
                      onCheckedChange={(miniHeaderEnabled) =>
                        onFunnelHeaderChange({ ...funnelHeader, miniHeaderEnabled })
                      }
                    />
                  </div>

                  {funnelHeader.miniHeaderEnabled && (
                    <div className="space-y-2">
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Nombre o marca del producto</Label>
                        <Input
                          value={funnelHeader.brandTitle}
                          onChange={(e) =>
                            onFunnelHeaderChange({ ...funnelHeader, brandTitle: e.target.value })
                          }
                          placeholder={productName}
                          className="h-8 text-xs"
                        />
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Insignia de confianza</Label>
                        <Input
                          value={funnelHeader.badgeText}
                          onChange={(e) =>
                            onFunnelHeaderChange({ ...funnelHeader, badgeText: e.target.value })
                          }
                          placeholder="Pago al recibir"
                          className="h-8 text-xs"
                        />
                      </div>
                    </div>
                  )}

                  <div className="flex items-center justify-between border-t pt-2.5">
                    <Label className="text-[11px] font-semibold">Footer de garantías del producto</Label>
                    <Switch
                      checked={funnelHeader.trustFooterEnabled}
                      onCheckedChange={(trustFooterEnabled) =>
                        onFunnelHeaderChange({ ...funnelHeader, trustFooterEnabled })
                      }
                    />
                  </div>
                </div>

                <div className="space-y-3 rounded-xl border p-3">
                  <div className="flex items-center justify-between">
                    <Label className="inline-flex items-center gap-1 text-xs font-bold">
                      <IconReceipt className="h-3.5 w-3.5 text-primary" /> Formulario de pedido COD
                    </Label>
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[10px] font-bold"
                      onClick={() => {
                        if (orderModal.presentation === "embedded") {
                          document.getElementById("sb-embedded-form-preview")?.scrollIntoView({ behavior: "smooth", block: "center" });
                        } else {
                          setTestModal({ open: true, quantity: 2, variant: "" });
                        }
                      }}
                    >
                      {orderModal.presentation === "embedded" ? "Ir al formulario" : "Probar modal"}
                    </Button>
                  </div>

                  {/* Modal vs Embedded presentation toggle */}
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Formato del formulario</Label>
                    <div className="grid grid-cols-2 gap-1 rounded-lg border bg-slate-100 p-1">
                      <button
                        type="button"
                        onClick={() => onOrderModalChange({ ...orderModal, presentation: "modal" })}
                        className={cn(
                          "rounded-md py-1.5 text-[11px] font-bold transition",
                          orderModal.presentation !== "embedded"
                            ? "bg-white text-slate-900 shadow-xs"
                            : "text-slate-600 hover:text-slate-900",
                        )}
                      >
                        Ventana Modal
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          onOrderModalChange({ ...orderModal, presentation: "embedded" });
                          setTimeout(() => {
                            document.getElementById("sb-embedded-form-preview")?.scrollIntoView({ behavior: "smooth", block: "center" });
                          }, 80);
                        }}
                        className={cn(
                          "rounded-md py-1.5 text-[11px] font-bold transition",
                          orderModal.presentation === "embedded"
                            ? "bg-white text-slate-900 shadow-xs"
                            : "text-slate-600 hover:text-slate-900",
                        )}
                      >
                        Integrado (página)
                      </button>
                    </div>
                  </div>

                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Insignia superior</Label>
                    <Input
                      value={orderModal.badgeText}
                      onChange={(e) => onOrderModalChange({ ...orderModal, badgeText: e.target.value })}
                      placeholder="Sin tarjeta · Pagas solo al recibir"
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Título del formulario</Label>
                    <Input
                      value={orderModal.title}
                      onChange={(e) => onOrderModalChange({ ...orderModal, title: e.target.value })}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Subtítulo</Label>
                    <Input
                      value={orderModal.subtitle}
                      onChange={(e) => onOrderModalChange({ ...orderModal, subtitle: e.target.value })}
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5 border-t pt-2">
                    <Label className="text-[10px] font-bold text-slate-700">Campos del cliente</Label>
                    <Input
                      value={orderModal.namePlaceholder}
                      onChange={(e) => onOrderModalChange({ ...orderModal, namePlaceholder: e.target.value })}
                      placeholder="Nombre y apellido *"
                      className="h-7 text-[11px]"
                    />
                    <Input
                      value={orderModal.phonePlaceholder}
                      onChange={(e) => onOrderModalChange({ ...orderModal, phonePlaceholder: e.target.value })}
                      placeholder="412 123 4567"
                      className="h-7 text-[11px]"
                    />
                    <Input
                      value={orderModal.addressPlaceholder}
                      onChange={(e) => onOrderModalChange({ ...orderModal, addressPlaceholder: e.target.value })}
                      placeholder="Dirección de entrega o referencia *"
                      className="h-7 text-[11px]"
                    />
                    <div className="flex items-center justify-between pt-1">
                      <Label className="text-[11px] font-medium">Pedir correo electrónico</Label>
                      <Switch
                        checked={orderModal.showEmail}
                        onCheckedChange={(showEmail) => onOrderModalChange({ ...orderModal, showEmail })}
                      />
                    </div>
                    <div className="flex items-center justify-between">
                      <Label className="text-[11px] font-medium">Pedir nota o referencia extra</Label>
                      <Switch
                        checked={orderModal.showNotes}
                        onCheckedChange={(showNotes) => onOrderModalChange({ ...orderModal, showNotes })}
                      />
                    </div>
                  </div>
                  <div className="space-y-1 border-t pt-2">
                    <Label className="text-[10px] text-muted-foreground">Texto del botón confirmar</Label>
                    <Input
                      value={orderModal.buttonLabel}
                      onChange={(e) => onOrderModalChange({ ...orderModal, buttonLabel: e.target.value })}
                      className="h-8 text-xs font-bold"
                    />
                  </div>
                  <div className="space-y-1">
                    <Label className="text-[10px] text-muted-foreground">Nota debajo del botón</Label>
                    <Input
                      value={orderModal.subtext}
                      onChange={(e) => onOrderModalChange({ ...orderModal, subtext: e.target.value })}
                      placeholder="No pagas nada ahora..."
                      className="h-8 text-xs"
                    />
                  </div>
                  <div className="space-y-1.5">
                    <Label className="text-[10px] text-muted-foreground">Color del botón</Label>
                    <div className="flex flex-wrap items-center gap-1.5">
                      {ACCENT_PRESETS.map((c) => (
                        <button
                          key={c.hex}
                          type="button"
                          onClick={() => onOrderModalChange({ ...orderModal, buttonColor: c.hex })}
                          style={{ backgroundColor: c.hex }}
                          className={cn(
                            "h-5 w-5 rounded-full border",
                            orderModal.buttonColor.toLowerCase() === c.hex.toLowerCase() && "ring-2 ring-offset-1 ring-slate-900",
                          )}
                        />
                      ))}
                      <input
                        type="color"
                        value={orderModal.buttonColor}
                        onChange={(e) => onOrderModalChange({ ...orderModal, buttonColor: e.target.value })}
                        className="h-5 w-5 cursor-pointer rounded-full border-0 p-0"
                      />
                    </div>
                  </div>
                </div>

                {/* Slim Sticky Bottom Bar Config */}
                <div className="space-y-3 rounded-xl border p-3">
                  <div className="flex items-center justify-between">
                    <Label className="inline-flex items-center gap-1 text-xs font-bold">
                      <IconLayoutBottombar className="h-3.5 w-3.5 text-primary" /> Barra inferior al scroll
                    </Label>
                    <Switch
                      checked={stickyBar.enabled}
                      onCheckedChange={(enabled) => onStickyBarChange({ ...stickyBar, enabled })}
                    />
                  </div>
                  {stickyBar.enabled && (
                    <>
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Texto del botón CTA</Label>
                        <Input
                          value={stickyBar.buttonLabel}
                          onChange={(e) => onStickyBarChange({ ...stickyBar, buttonLabel: e.target.value })}
                          className="h-8 text-xs font-bold"
                        />
                      </div>
                      <div className="space-y-1.5">
                        <Label className="text-[10px] text-muted-foreground">Color del botón</Label>
                        <div className="flex flex-wrap items-center gap-1.5">
                          {ACCENT_PRESETS.map((c) => (
                            <button
                              key={c.hex}
                              type="button"
                              onClick={() => onStickyBarChange({ ...stickyBar, buttonColor: c.hex })}
                              style={{ backgroundColor: c.hex }}
                              className={cn(
                                "h-5 w-5 rounded-full border",
                                stickyBar.buttonColor.toLowerCase() === c.hex.toLowerCase() && "ring-2 ring-offset-1 ring-slate-900",
                              )}
                            />
                          ))}
                          <input
                            type="color"
                            value={stickyBar.buttonColor}
                            onChange={(e) => onStickyBarChange({ ...stickyBar, buttonColor: e.target.value })}
                            className="h-5 w-5 cursor-pointer rounded-full border-0 p-0"
                          />
                        </div>
                      </div>
                      <div className="space-y-1">
                        <Label className="text-[10px] text-muted-foreground">Efecto del botón</Label>
                        <div className="grid grid-cols-2 gap-1">
                          {(["none", "shine", "pulse", "shake", "bounce"] as const).map((anim) => (
                            <button
                              key={anim}
                              type="button"
                              onClick={() => onStickyBarChange({ ...stickyBar, animation: anim })}
                              className={cn(
                                "rounded-md border px-2 py-1 text-[10px] font-bold",
                                stickyBar.animation === anim ? "border-slate-900 bg-slate-900 text-white" : "text-muted-foreground",
                              )}
                            >
                              {ANIMATION_PRESETS.find((a) => a.id === anim)?.label}
                            </button>
                          ))}
                        </div>
                      </div>
                    </>
                  )}
                </div>
              </div>
            ) : !selected ? (
              <>
                <div className="space-y-1">
                  <p className="text-xs font-extrabold uppercase tracking-wider text-muted-foreground">
                    Estilos globales
                  </p>
                  <p className="text-[11px] leading-relaxed text-muted-foreground">
                    Haz clic en cualquier <b>botón, texto, imagen o sección</b> de la izquierda para editarlo, cambiarle la foto, duplicarlo o eliminarlo.
                  </p>
                </div>

                {/* Global Color */}
                <div className="space-y-2 rounded-xl border p-3">
                  <div className="flex items-center justify-between">
                    <Label className="inline-flex items-center gap-1 text-xs font-bold">
                      <IconPalette className="h-3.5 w-3.5" /> Color principal
                    </Label>
                    <button
                      type="button"
                      onClick={onUseOriginalStyle}
                      className={cn(
                        "rounded-full border px-2 py-0.5 text-[10px] font-bold",
                        useOriginalShopifyStyle
                          ? "border-emerald-600 bg-emerald-50 text-emerald-700"
                          : "border-border text-muted-foreground",
                      )}
                    >
                      Original
                    </button>
                  </div>
                  <div className="flex flex-wrap items-center gap-1.5">
                    {ACCENT_PRESETS.map((c) => (
                      <button
                        key={c.hex}
                        type="button"
                        title={c.label}
                        onClick={() => onAccentChange(c.hex)}
                        style={{ backgroundColor: c.hex }}
                        className={cn(
                          "h-6 w-6 rounded-full border transition-transform",
                          !useOriginalShopifyStyle && accentColor.toLowerCase() === c.hex.toLowerCase()
                            ? "scale-110 ring-2 ring-offset-2 ring-slate-900"
                            : "border-black/15 hover:scale-105",
                        )}
                      />
                    ))}
                    <label className="relative flex h-6 w-6 cursor-pointer items-center justify-center overflow-hidden rounded-full border border-dashed border-slate-400 text-xs font-bold">
                      +
                      <input
                        type="color"
                        value={accentColor}
                        onChange={(e) => onAccentChange(e.target.value)}
                        className="absolute inset-0 cursor-pointer opacity-0"
                      />
                    </label>
                  </div>
                </div>

                {/* Global Typography */}
                <div className="space-y-2 rounded-xl border p-3">
                  <Label className="inline-flex items-center gap-1 text-xs font-bold">
                    <IconTypography className="h-3.5 w-3.5" /> Tipografía
                  </Label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {FONT_PRESETS.map((f) => (
                      <button
                        key={f.id}
                        type="button"
                        onClick={() => onFontChange(f.id)}
                        style={{ fontFamily: f.family }}
                        className={cn(
                          "rounded-lg border px-2.5 py-1.5 text-xs font-bold transition",
                          !useOriginalShopifyStyle && fontStyle === f.id
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>
                </div>
              </>
            ) : (
              /* SELECTED ELEMENT INSPECTOR */
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 border-b pb-2.5">
                  <div>
                    <span className="inline-block rounded-md bg-blue-600 px-2 py-0.5 text-[10px] font-extrabold text-white">
                      {selected.label}
                    </span>
                    <span className="ml-1.5 text-[10px] font-mono text-muted-foreground">&lt;{selected.tag}&gt;</span>
                  </div>
                  {selected.hasParent && (
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="h-6 px-2 text-[10px] font-bold"
                      onClick={() => post({ type: "sb-action", action: "parent" })}
                    >
                      <IconBoxMargin className="mr-1 h-3 w-3" /> Contenedor
                    </Button>
                  )}
                </div>

                {/* Quick Structural Actions */}
                <div className="grid grid-cols-4 gap-1.5">
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-0"
                    disabled={!selected.canMoveUp}
                    onClick={() => post({ type: "sb-action", action: "up" })}
                    title="Subir"
                  >
                    <IconArrowUp className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-0"
                    disabled={!selected.canMoveDown}
                    onClick={() => post({ type: "sb-action", action: "down" })}
                    title="Bajar"
                  >
                    <IconArrowDown className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="outline"
                    size="sm"
                    className="h-8 px-0"
                    onClick={() => post({ type: "sb-action", action: "duplicate" })}
                    title="Duplicar"
                  >
                    <IconCopy className="h-3.5 w-3.5" />
                  </Button>
                  <Button
                    type="button"
                    variant="destructive"
                    size="sm"
                    className="h-8 px-0"
                    onClick={() => post({ type: "sb-action", action: "delete" })}
                    title="Eliminar"
                  >
                    <IconTrash className="h-3.5 w-3.5" />
                  </Button>
                </div>

                {/* IMAGE EDITOR */}
                {selected.isImage && (
                  <div className="space-y-3 rounded-xl border p-3">
                    <Label className="inline-flex items-center gap-1 text-xs font-bold">
                      <IconPhoto className="h-3.5 w-3.5" /> Cambiar imagen / GIF
                    </Label>
                    {selected.src && (
                      <div className="overflow-hidden rounded-lg border bg-muted/30">
                        <img src={selected.src} alt="" className="max-h-28 w-full object-contain" />
                      </div>
                    )}
                    <input
                      ref={fileInputRef}
                      type="file"
                      accept="image/*"
                      onChange={handleUploadImage}
                      className="hidden"
                    />
                    <Button
                      type="button"
                      variant="outline"
                      size="sm"
                      className="w-full gap-1.5 text-xs font-bold"
                      disabled={uploadingImg}
                      onClick={() => fileInputRef.current?.click()}
                    >
                      {uploadingImg ? <IconLoader2 className="h-3.5 w-3.5 animate-spin" /> : <IconUpload className="h-3.5 w-3.5" />}
                      Subir desde mi PC
                    </Button>
                    <Input
                      value={selected.src}
                      onChange={(e) => post({ type: "sb-update-el", src: e.target.value })}
                      placeholder="https://... (URL de imagen o GIF)"
                      className="h-8 text-[11px]"
                    />
                    {imageChoices.length > 0 && (
                      <div className="space-y-1.5">
                        <p className="text-[10px] font-bold text-muted-foreground">O elige de las importadas:</p>
                        <div className="grid grid-cols-4 gap-1.5">
                          {imageChoices.map((u) => (
                            <button
                              key={u}
                              type="button"
                              onClick={() => post({ type: "sb-update-el", src: u })}
                              className="aspect-square overflow-hidden rounded-md border bg-white hover:ring-2 hover:ring-primary"
                            >
                              <img src={u} alt="" className="h-full w-full object-cover" />
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}

                {/* TEXT EDITOR */}
                {selected.isText && (
                  <div className="space-y-2 rounded-xl border p-3">
                    <Label className="inline-flex items-center gap-1 text-xs font-bold">
                      <IconCursorText className="h-3.5 w-3.5" /> Texto
                    </Label>
                    <textarea
                      value={selected.text}
                      onChange={(e) => post({ type: "sb-update-el", text: e.target.value })}
                      rows={3}
                      className="w-full rounded-lg border bg-background p-2 text-xs outline-none focus:border-primary"
                    />
                  </div>
                )}

                {/* VISUAL STYLE CONTROLS */}
                <div className="space-y-3 rounded-xl border p-3">
                  <Label className="text-xs font-bold">Apariencia</Label>

                  <div className="grid grid-cols-2 gap-2">
                    <label className="space-y-1 text-[10px] font-semibold text-muted-foreground">
                      Color texto
                      <div className="flex items-center gap-1.5 rounded-lg border px-2 py-1">
                        <input
                          type="color"
                          value={selected.color || "#111827"}
                          onChange={(e) => post({ type: "sb-update-el", color: e.target.value })}
                          className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span className="font-mono text-[10px] text-foreground">{selected.color || "auto"}</span>
                      </div>
                    </label>
                    <label className="space-y-1 text-[10px] font-semibold text-muted-foreground">
                      Fondo
                      <div className="flex items-center gap-1.5 rounded-lg border px-2 py-1">
                        <input
                          type="color"
                          value={selected.bgColor || "#ffffff"}
                          onChange={(e) => post({ type: "sb-update-el", bgColor: e.target.value })}
                          className="h-5 w-5 cursor-pointer border-0 bg-transparent p-0"
                        />
                        <span className="font-mono text-[10px] text-foreground">{selected.bgColor || "transp"}</span>
                      </div>
                    </label>
                  </div>

                  {!selected.isImage && (
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-[10px] font-semibold text-muted-foreground">
                        <span>Tamaño de fuente</span>
                        <span>{selected.fontSize}px</span>
                      </div>
                      <input
                        type="range"
                        min={10}
                        max={56}
                        value={selected.fontSize}
                        onChange={(e) => post({ type: "sb-update-el", fontSize: Number(e.target.value) })}
                        className="w-full accent-primary"
                      />
                    </div>
                  )}

                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[10px] font-semibold text-muted-foreground">
                      <span>Redondeo de bordes</span>
                      <span>{selected.borderRadius}px</span>
                    </div>
                    <input
                      type="range"
                      min={0}
                      max={40}
                      value={selected.borderRadius}
                      onChange={(e) => post({ type: "sb-update-el", borderRadius: Number(e.target.value) })}
                      className="w-full accent-primary"
                    />
                  </div>

                  {!selected.isImage && (
                    <div className="grid grid-cols-3 gap-1">
                      {[
                        { v: "left", icon: IconAlignLeft },
                        { v: "center", icon: IconAlignCenter },
                        { v: "right", icon: IconAlignRight },
                      ].map(({ v, icon: AlignIcon }) => (
                        <button
                          key={v}
                          type="button"
                          onClick={() => post({ type: "sb-update-el", textAlign: v })}
                          className={cn(
                            "flex h-7 items-center justify-center rounded-md border",
                            selected.textAlign === v ? "border-slate-900 bg-slate-900 text-white" : "text-muted-foreground hover:text-foreground",
                          )}
                        >
                          <AlignIcon className="h-3.5 w-3.5" />
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* BUTTON / ELEMENT ANIMATIONS & EFFECTS */}
                <div className="space-y-2 rounded-xl border p-3">
                  <Label className="inline-flex items-center gap-1 text-xs font-bold">
                    <IconBolt className="h-3.5 w-3.5 text-amber-500" /> Efecto / Animación
                  </Label>
                  <div className="grid grid-cols-2 gap-1.5">
                    {ANIMATION_PRESETS.map((anim) => (
                      <button
                        key={anim.id}
                        type="button"
                        onClick={() => post({ type: "sb-update-el", animation: anim.id })}
                        className={cn(
                          "rounded-lg border px-2 py-1.5 text-[11px] font-bold transition",
                          selected.animation === anim.id
                            ? "border-slate-900 bg-slate-900 text-white"
                            : "border-border text-muted-foreground hover:text-foreground",
                        )}
                      >
                        {anim.label}
                      </button>
                    ))}
                  </div>
                </div>

                <Button
                  type="button"
                  variant="destructive"
                  size="sm"
                  className="w-full gap-1.5 text-xs font-bold"
                  onClick={() => post({ type: "sb-action", action: "delete" })}
                >
                  <IconTrash className="h-3.5 w-3.5" /> Eliminar este elemento
                </Button>
              </div>
            )}
          </aside>
        )}
      </div>
    </div>
  );
}

