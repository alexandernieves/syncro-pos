"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { LandingFontStyle } from "@/lib/landing-blocks";

const FONT_FAMILIES: Record<LandingFontStyle, string> = {
  modern: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  editorial: 'Georgia, "Times New Roman", Cambria, serif',
  bold: '"Trebuchet MS", "Arial Black", ui-sans-serif, system-ui, sans-serif',
  minimal: '"Avenir Next", "Helvetica Neue", Helvetica, Arial, sans-serif',
};

function injectThemeOverrides(html: string, accentColor?: string, fontStyle?: LandingFontStyle): string {
  if (!accentColor && !fontStyle) return html;
  let css = "";
  if (fontStyle && FONT_FAMILIES[fontStyle]) {
    css += `body, h1, h2, h3, h4, h5, p, span, div, a, button { font-family: ${FONT_FAMILIES[fontStyle]} !important; }\n`;
  }
  if (accentColor && /^#[0-9a-f]{6}$/i.test(accentColor)) {
    css += `:root { --color-button: ${accentColor}; --color-link: ${accentColor}; }\n`
      + `.button, .btn, .product-form__submit, [class*="comparison"] th:nth-child(2), [class*="badge"] { background-color: ${accentColor} !important; border-color: ${accentColor} !important; }\n`;
  }
  if (!css) return html;
  return html.replace(
    /<style id="syncro-clone-theme"><\/style>/i,
    `<style id="syncro-clone-theme">${css}</style>`,
  );
}

/**
 * Renders a pixel-faithful cloned Shopify <main> inside a sandboxed, auto-resizing
 * iframe with zero internal scrollbars. Clicking ADD TO CART / COMPRAR AHORA triggers
 * onBuyClick (opening Syncro Shop's COD checkout modal) or scrolls to buyHref.
 */
export function ShopifyCloneFrame({
  html,
  buyHref,
  images,
  accentColor,
  fontStyle,
  fullWidth,
  onBuyClick,
}: {
  html: string;
  buyHref?: string;
  images?: string[];
  accentColor?: string;
  fontStyle?: LandingFontStyle;
  fullWidth?: boolean;
  onBuyClick?: (payload: { quantity: number; variant: string }) => void;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(900);

  const finalDoc = useMemo(
    () => injectThemeOverrides(html, accentColor, fontStyle),
    [html, accentColor, fontStyle],
  );

  const syncImages = useCallback(() => {
    const win = iframeRef.current?.contentWindow;
    if (!win || !images || images.length === 0) return;
    win.postMessage({ type: "syncro-clone-images", images }, "*");
  }, [images]);

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (!iframeRef.current || ev.source !== iframeRef.current.contentWindow) return;
      if (ev.data?.type === "syncro-clone-height" && typeof ev.data.height === "number") {
        setHeight(Math.max(320, Math.min(24000, Math.ceil(ev.data.height) + 12)));
      } else if (ev.data?.type === "syncro-clone-buy") {
        const qty = Math.max(1, Math.min(20, Number(ev.data?.quantity ?? 1) || 1));
        const variant = String(ev.data?.variant ?? "").trim();
        if (onBuyClick) {
          onBuyClick({ quantity: qty, variant });
        } else if (buyHref) {
          const targetId = buyHref.replace(/^#/, "");
          const el = targetId ? document.getElementById(targetId) : null;
          if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
        }
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [buyHref, onBuyClick]);

  return (
    <div className={fullWidth ? "w-full bg-white" : "w-full overflow-hidden rounded-3xl bg-white"}>
      <iframe
        ref={iframeRef}
        title="Contenido visual del producto"
        srcDoc={finalDoc}
        onLoad={syncImages}
        sandbox="allow-scripts"
        scrolling="no"
        style={{ height: `${height}px` }}
        className="block w-full border-0 overflow-hidden transition-[height] duration-200"
      />
    </div>
  );
}
