import { Banknote, Check, Clock, RotateCcw, ShieldCheck, Star, Truck, X } from "lucide-react";
import { videoEmbedUrl, type LandingBlock, type LandingFontStyle, type TrustIcon } from "@/lib/landing-blocks";
import { ShopifyCloneFrame } from "./shopify-clone-frame";

const TRUST_ICONS: Record<TrustIcon, typeof Truck> = { cash: Banknote, truck: Truck, shield: ShieldCheck, return: RotateCcw, star: Star, clock: Clock };

const FONT_FAMILIES: Record<LandingFontStyle, string> = {
  modern: 'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, sans-serif',
  editorial: 'Georgia, "Times New Roman", Cambria, serif',
  bold: '"Trebuchet MS", "Arial Black", ui-sans-serif, system-ui, sans-serif',
  minimal: '"Avenir Next", "Helvetica Neue", Helvetica, Arial, sans-serif',
};

/** Marketing content the merchant builds per product, rendered as a landing page. */
export function ProductLandingBlocks({ blocks, buyHref }: { blocks: LandingBlock[]; buyHref: string }) {
  const themeBlock = blocks.find((b): b is Extract<LandingBlock, { type: "theme" }> => b.type === "theme");
  const visibleBlocks = blocks.filter((b) => b.type !== "theme");
  if (visibleBlocks.length === 0) return null;

  const accent = themeBlock?.accentColor || "#F05822";
  const fontStyle: LandingFontStyle = themeBlock?.fontStyle || "modern";
  const fontFamily = FONT_FAMILIES[fontStyle] || FONT_FAMILIES.modern;

  return (
    <div className="space-y-10 md:space-y-14" style={{ fontFamily }}>
      {visibleBlocks.map((block) => (
        <LandingBlockView key={block.id} block={block} buyHref={buyHref} accent={accent} fontStyle={fontStyle} />
      ))}
    </div>
  );
}

function SectionTitle({ children, fontStyle }: { children?: string; fontStyle: LandingFontStyle }) {
  if (!children) return null;
  const extra =
    fontStyle === "bold"
      ? "uppercase tracking-tight font-black"
      : fontStyle === "editorial"
        ? "font-bold tracking-normal"
        : fontStyle === "minimal"
          ? "font-semibold tracking-tight"
          : "font-black tracking-tight";
  return <h2 className={`mb-4 text-center text-2xl leading-tight text-ink-900 sm:text-3xl md:text-4xl ${extra}`}>{children}</h2>;
}

function Media({ url, alt }: { url: string; alt: string }) {
  const embed = videoEmbedUrl(url);
  if (embed) {
    return (
      <div className="aspect-video w-full overflow-hidden rounded-3xl bg-ink-900">
        <iframe src={embed} title={alt} allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen className="h-full w-full border-0" loading="lazy" />
      </div>
    );
  }
  if (/\.(mp4|webm|mov)(\?|$)/i.test(url)) {
    return <video src={url} autoPlay muted loop playsInline controls className="w-full rounded-3xl bg-ink-900" />;
  }
  // Images and GIFs
  return <img src={url} alt={alt} loading="lazy" className="w-full rounded-3xl object-contain" />;
}

function LandingBlockView({
  block,
  buyHref,
  accent,
  fontStyle,
}: {
  block: LandingBlock;
  buyHref: string;
  accent: string;
  fontStyle: LandingFontStyle;
}) {
  switch (block.type) {
    case "theme":
      return null;

    case "shopifyClone":
      return (
        <ShopifyCloneFrame
          html={block.html}
          buyHref={buyHref}
          accentColor={block.accentColor}
          fontStyle={block.fontStyle}
        />
      );

    case "image":
    case "video":
      return (
        <figure className="mx-auto max-w-4xl space-y-2">
          <Media url={block.url} alt={block.caption || "Contenido del producto"} />
          {block.caption && <figcaption className="text-center text-sm text-ink-500">{block.caption}</figcaption>}
        </figure>
      );

    case "text":
      return (
        <section className="mx-auto max-w-3xl">
          <SectionTitle fontStyle={fontStyle}>{block.title}</SectionTitle>
          <p className="whitespace-pre-line text-center text-base leading-relaxed text-ink-700 md:text-lg">{block.body}</p>
        </section>
      );

    case "imageText":
      return (
        <section className={`mx-auto grid max-w-5xl items-center gap-6 md:grid-cols-2 md:gap-10 ${block.imageSide === "right" ? "md:[&>*:first-child]:order-2" : ""}`}>
          <Media url={block.url} alt={block.title || "Imagen del producto"} />
          <div className="space-y-3">
            {block.title && <h2 className="text-2xl font-bold text-ink-900 md:text-3xl">{block.title}</h2>}
            <p className="whitespace-pre-line leading-relaxed text-ink-700">{block.body}</p>
          </div>
        </section>
      );

    case "slider":
      return (
        <section className="mx-auto max-w-5xl space-y-4">
          <div className="text-center">
            <SectionTitle fontStyle={fontStyle}>{block.title}</SectionTitle>
            {block.subtitle && <p className="mx-auto -mt-2 max-w-2xl text-sm text-ink-600 md:text-base">{block.subtitle}</p>}
          </div>
          <div className="flex snap-x snap-mandatory gap-4 overflow-x-auto pb-2 [scrollbar-width:none] [&::-webkit-scrollbar]:hidden">
            {block.items.map((item, i) => (
              <article
                key={i}
                className="w-[80%] shrink-0 snap-center overflow-hidden rounded-3xl border border-ink-200 bg-surface shadow-sm sm:w-[46%] md:w-[32%]"
              >
                {item.url && (
                  <div className="aspect-[4/3] w-full overflow-hidden bg-ink-50">
                    <img src={item.url} alt={item.title} loading="lazy" className="h-full w-full object-cover" />
                  </div>
                )}
                <div className="p-4 space-y-1.5">
                  <span className="inline-block h-1 w-8 rounded-full" style={{ backgroundColor: accent }} />
                  <h3 className="text-base font-bold text-ink-900">{item.title}</h3>
                  {item.text && <p className="text-sm leading-relaxed text-ink-600">{item.text}</p>}
                </div>
              </article>
            ))}
          </div>
        </section>
      );

    case "comparison":
      return (
        <section className="mx-auto max-w-3xl space-y-4">
          <SectionTitle fontStyle={fontStyle}>{block.title || "¿Por qué elegir el nuestro?"}</SectionTitle>
          <div className="overflow-hidden rounded-3xl border border-ink-200 bg-surface shadow-sm">
            <div className="grid grid-cols-[1fr_92px_92px] sm:grid-cols-[1fr_130px_130px] items-center border-b border-ink-200 text-xs font-bold sm:text-sm">
              <div className="px-4 py-3.5 text-ink-500">Característica</div>
              <div className="px-2 py-3.5 text-center text-white" style={{ backgroundColor: accent }}>
                {block.usLabel || "Nuestro"}
              </div>
              <div className="bg-ink-50 px-2 py-3.5 text-center text-ink-600">
                {block.othersLabel || "Otros"}
              </div>
            </div>
            <div className="divide-y divide-ink-100">
              {block.rows.map((row, i) => (
                <div key={i} className="grid grid-cols-[1fr_92px_92px] sm:grid-cols-[1fr_130px_130px] items-center">
                  <div className="px-4 py-3.5 text-xs font-medium text-ink-800 sm:text-sm">{row.feature}</div>
                  <div className="flex justify-center py-3.5" style={{ backgroundColor: `${accent}12` }}>
                    {row.us ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full text-white" style={{ backgroundColor: accent }}>
                        <Check className="h-3.5 w-3.5 stroke-[3]" />
                      </span>
                    ) : (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink-200 text-ink-500">
                        <X className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </div>
                  <div className="flex justify-center bg-ink-50/40 py-3.5">
                    {row.others ? (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-emerald-100 text-emerald-700">
                        <Check className="h-3.5 w-3.5" />
                      </span>
                    ) : (
                      <span className="flex h-6 w-6 items-center justify-center rounded-full bg-ink-200/80 text-ink-500">
                        <X className="h-3.5 w-3.5" />
                      </span>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </div>
        </section>
      );

    case "stats":
      return (
        <section className="mx-auto max-w-3xl space-y-5 rounded-3xl border border-ink-200 bg-surface p-6 sm:p-8 shadow-sm">
          <div className="text-center">
            <SectionTitle fontStyle={fontStyle}>{block.title || "Resultados comprobados"}</SectionTitle>
            {block.subtitle && <p className="-mt-2 text-sm text-ink-500">{block.subtitle}</p>}
          </div>
          <div className="space-y-4">
            {block.items.map((st, i) => (
              <div key={i} className="space-y-1.5">
                <div className="flex items-baseline justify-between gap-3">
                  <p className="text-sm font-medium text-ink-800">{st.label}</p>
                  <span className="text-xl font-black tabular-nums" style={{ color: accent }}>
                    {st.percent}%
                  </span>
                </div>
                <div className="h-2.5 w-full overflow-hidden rounded-full bg-ink-100">
                  <div
                    className="h-full rounded-full transition-all"
                    style={{ width: `${Math.min(100, Math.max(0, st.percent))}%`, backgroundColor: accent }}
                  />
                </div>
              </div>
            ))}
          </div>
        </section>
      );

    case "benefits":
      return (
        <section className="mx-auto max-w-5xl">
          <SectionTitle fontStyle={fontStyle}>{block.title}</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {block.items.map((item, i) => (
              <div key={i} className="flex gap-3 rounded-2xl border border-ink-200 bg-surface p-5">
                <span
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full"
                  style={{ backgroundColor: `${accent}1A`, color: accent }}
                >
                  <Check className="h-4 w-4" />
                </span>
                <div>
                  <p className="font-semibold text-ink-900">{item.title}</p>
                  {item.text && <p className="mt-1 text-sm text-ink-600">{item.text}</p>}
                </div>
              </div>
            ))}
          </div>
        </section>
      );

    case "beforeAfter":
      return (
        <section className="mx-auto max-w-4xl space-y-3">
          <div className="grid grid-cols-2 gap-3">
            {[["Antes", block.before], ["Después", block.after]].map(([label, url]) => (
              <figure key={label} className="relative overflow-hidden rounded-3xl border border-ink-200 bg-white">
                <img src={url} alt={label} loading="lazy" className="aspect-square w-full object-cover" />
                <figcaption className="absolute left-3 top-3 rounded-full bg-ink-900/75 px-3 py-1 text-xs font-semibold text-white">{label}</figcaption>
              </figure>
            ))}
          </div>
          {block.caption && <p className="text-center text-sm text-ink-500">{block.caption}</p>}
        </section>
      );

    case "faq":
      return (
        <section className="mx-auto max-w-3xl">
          <SectionTitle fontStyle={fontStyle}>{block.title || "Preguntas frecuentes"}</SectionTitle>
          <div className="divide-y divide-ink-200 rounded-2xl border border-ink-200 bg-surface">
            {block.items.map((item, i) => (
              <details key={i} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-ink-900">
                  {item.question}
                  <span className="text-xl transition-transform group-open:rotate-45" style={{ color: accent }}>+</span>
                </summary>
                <p className="mt-3 whitespace-pre-line text-sm leading-relaxed text-ink-600">{item.answer}</p>
              </details>
            ))}
          </div>
        </section>
      );

    case "testimonials":
      return (
        <section className="mx-auto max-w-5xl">
          <SectionTitle fontStyle={fontStyle}>{block.title || "Lo que dicen nuestros clientes"}</SectionTitle>
          <div className="grid gap-4 md:grid-cols-3">
            {block.items.map((item, i) => (
              <blockquote key={i} className="space-y-3 rounded-2xl border border-ink-200 bg-surface p-5">
                {item.rating ? (
                  <div className="flex">
                    {[1, 2, 3, 4, 5].map((n) => (
                      <Star key={n} className={`h-4 w-4 ${n <= item.rating! ? "fill-amber-400 text-amber-400" : "text-ink-300"}`} />
                    ))}
                  </div>
                ) : null}
                <p className="text-sm leading-relaxed text-ink-700">“{item.text}”</p>
                <footer className="text-sm font-semibold text-ink-900">{item.name}</footer>
              </blockquote>
            ))}
          </div>
        </section>
      );

    case "hero":
      return (
        <section className="relative mx-auto max-w-6xl overflow-hidden rounded-3xl bg-ink-900">
          <img src={block.url} alt="" loading="lazy" className="absolute inset-0 h-full w-full object-cover opacity-60" />
          <div className="absolute inset-0 bg-gradient-to-r from-ink-900/90 via-ink-900/50 to-transparent" />
          <div className="relative max-w-xl space-y-4 px-6 py-14 text-white md:px-12 md:py-24">
            <h2 className="text-3xl font-extrabold leading-tight md:text-5xl">{block.title}</h2>
            {block.text && <p className="text-base text-white/85 md:text-lg">{block.text}</p>}
            <a
              href={buyHref}
              className="inline-flex rounded-full px-7 py-3.5 font-semibold text-white shadow-lg transition hover:opacity-95"
              style={{ backgroundColor: accent }}
            >
              {block.buttonLabel || "Comprar ahora"}
            </a>
          </div>
        </section>
      );

    case "steps":
      return (
        <section className="mx-auto max-w-6xl">
          <SectionTitle fontStyle={fontStyle}>{block.title || "Así de fácil se usa"}</SectionTitle>
          <ol className="grid gap-6 md:grid-cols-3">
            {block.items.map((item, i) => (
              <li key={i} className="overflow-hidden rounded-3xl border border-ink-200 bg-surface">
                {item.url && <Media url={item.url} alt={item.title} />}
                <div className="flex gap-3 p-5">
                  <span
                    className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full text-sm font-bold text-white"
                    style={{ backgroundColor: accent }}
                  >
                    {i + 1}
                  </span>
                  <div>
                    <p className="font-semibold text-ink-900">{item.title}</p>
                    {item.text && <p className="mt-1 text-sm text-ink-600">{item.text}</p>}
                  </div>
                </div>
              </li>
            ))}
          </ol>
        </section>
      );

    case "trust":
      return (
        <section className="mx-auto max-w-5xl">
          <div className="grid grid-cols-2 gap-3 rounded-3xl border border-ink-200 bg-ink-50/60 p-4 md:grid-cols-4 md:p-6">
            {block.items.map((item, i) => {
              const Icon = TRUST_ICONS[item.icon] ?? ShieldCheck;
              return (
                <div key={i} className="flex flex-col items-center gap-2 p-2 text-center">
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white shadow-sm" style={{ color: accent }}>
                    <Icon className="h-5 w-5" />
                  </span>
                  <p className="text-sm font-semibold text-ink-900">{item.title}</p>
                  {item.text && <p className="text-xs text-ink-600">{item.text}</p>}
                </div>
              );
            })}
          </div>
        </section>
      );

    case "cta":
      return (
        <section
          className="mx-auto max-w-4xl rounded-3xl p-8 text-center text-white md:p-12 shadow-md"
          style={{ backgroundColor: accent }}
        >
          <h2 className="text-2xl font-black tracking-tight md:text-3xl">{block.title}</h2>
          {block.text && <p className="mx-auto mt-3 max-w-xl text-white/90">{block.text}</p>}
          <a
            href={buyHref}
            className="ss-anim-shine mt-6 inline-flex rounded-xl border-b-[4px] border-black/15 bg-white px-8 py-3.5 text-sm font-extrabold uppercase tracking-wide shadow-sm transition hover:bg-white/95 active:translate-y-[2px]"
            style={{ color: accent }}
          >
            {block.buttonLabel || "Pedir ahora"}
          </a>
        </section>
      );
  }
}
