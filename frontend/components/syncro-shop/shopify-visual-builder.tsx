"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { API_URL } from "@/lib/constants";
import { toast } from "sonner";
import { cn } from "@/lib/utils";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import {
  IconAlignCenter,
  IconAlignLeft,
  IconAlignRight,
  IconArrowBackUp,
  IconArrowDown,
  IconArrowUp,
  IconBoxMargin,
  IconCopy,
  IconCursorText,
  IconEye,
  IconLoader2,
  IconPalette,
  IconPencil,
  IconPhoto,
  IconPlus,
  IconRefresh,
  IconSparkles,
  IconTrash,
  IconTypography,
  IconUpload,
} from "@tabler/icons-react";

type FontStyle = "modern" | "editorial" | "bold" | "minimal";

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
  hasParent: boolean;
  canMoveUp: boolean;
  canMoveDown: boolean;
};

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
  selectedImages: string[];
  allScrapedImages: string[];
  device: "mobile" | "desktop";
  accentColor: string;
  fontStyle: FontStyle;
  useOriginalShopifyStyle: boolean;
  onAccentChange: (hex: string) => void;
  onFontChange: (f: FontStyle) => void;
  onUseOriginalStyle: () => void;
  onHtmlChange: (cleanDocHtml: string) => void;
};

export function ShopifyVisualBuilder({
  originalHtml,
  selectedImages,
  allScrapedImages,
  device,
  accentColor,
  fontStyle,
  useOriginalShopifyStyle,
  onAccentChange,
  onFontChange,
  onUseOriginalStyle,
  onHtmlChange,
}: ShopifyVisualBuilderProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const [height, setHeight] = useState(860);
  const [editMode, setEditMode] = useState(true);
  const [selected, setSelected] = useState<SelectedElInfo | null>(null);
  const [history, setHistory] = useState<string[]>([]);
  const [uploadingImg, setUploadingImg] = useState(false);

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
      } else if (d.type === "sb-select") {
        setSelected(d.info || null);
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
  }, [initialMainHtml, originalHtml, onHtmlChange]);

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
      const res = await fetch(`${API_URL}/uploads`, {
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
    <div className="flex flex-1 min-h-0 flex-col">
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
      <div className="flex flex-1 min-h-0 overflow-hidden">
        {/* Canvas */}
        <div className="flex-1 overflow-y-auto bg-[#ece8e1] p-4 sm:p-5">
          <div
            className={cn(
              "mx-auto bg-white transition-all duration-300",
              device === "mobile"
                ? "w-full max-w-[390px] overflow-hidden rounded-[38px] border-[10px] border-slate-900 shadow-2xl"
                : "w-full overflow-hidden rounded-2xl border shadow-sm",
            )}
          >
            {device === "mobile" && (
              <div className="flex items-center justify-between bg-white px-5 pt-2.5 pb-1.5 text-[11px] font-bold text-slate-800 border-b border-slate-100">
                <span>← Syncro Shop</span>
                <span className="rounded-full bg-emerald-50 px-2 py-0.5 text-[10px] font-extrabold text-emerald-700">
                  Pagas al recibir
                </span>
                <span>🛒</span>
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
          </div>
        </div>

        {/* Right-side Pro Inspector Panel */}
        {editMode && (
          <aside className="hidden md:flex w-[290px] shrink-0 flex-col border-l bg-background overflow-y-auto p-4 space-y-4">
            {!selected ? (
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
