"use client";

import { useEffect, useMemo, useRef, useState } from "react";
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
      + `.button, .btn, [class*="comparison"] th:nth-child(2), [class*="badge"] { background-color: ${accentColor} !important; border-color: ${accentColor} !important; }\n`;
  }
  if (!css) return html;
  return html.replace(
    /<style id="syncro-clone-theme"><\/style>/i,
    `<style id="syncro-clone-theme">${css}</style>`,
  );
}

/**
 * Renders a cloned Shopify product page's visual HTML+CSS+JS inside a sandboxed,
 * auto-resizing iframe with zero internal scrollbars. Any CTA click smoothly scrolls
 * the buyer to Syncro Shop's native COD checkout form (#comprar).
 */
export function ShopifyCloneFrame({
  html,
  buyHref,
  accentColor,
  fontStyle,
}: {
  html: string;
  buyHref: string;
  accentColor?: string;
  fontStyle?: LandingFontStyle;
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const [height, setHeight] = useState(720);

  const finalDoc = useMemo(
    () => injectThemeOverrides(html, accentColor, fontStyle),
    [html, accentColor, fontStyle],
  );

  useEffect(() => {
    const onMessage = (ev: MessageEvent) => {
      if (!iframeRef.current || ev.source !== iframeRef.current.contentWindow) return;
      if (ev.data?.type === "syncro-clone-height" && typeof ev.data.height === "number") {
        setHeight(Math.max(240, Math.min(18000, Math.ceil(ev.data.height) + 12)));
      } else if (ev.data?.type === "syncro-clone-buy") {
        const targetId = buyHref.replace(/^#/, "");
        const el = targetId ? document.getElementById(targetId) : null;
        if (el) el.scrollIntoView({ behavior: "smooth", block: "start" });
      }
    };
    window.addEventListener("message", onMessage);
    return () => window.removeEventListener("message", onMessage);
  }, [buyHref]);

  return (
    <div className="w-full overflow-hidden rounded-3xl bg-white">
      <iframe
        ref={iframeRef}
        title="Contenido visual del producto"
        srcDoc={finalDoc}
        sandbox="allow-scripts"
        scrolling="no"
        style={{ height: `${height}px` }}
        className="block w-full border-0 overflow-hidden transition-[height] duration-200"
      />
    </div>
  );
}
