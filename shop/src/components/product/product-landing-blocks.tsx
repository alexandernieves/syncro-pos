import { Banknote, Check, Clock, RotateCcw, ShieldCheck, Star, Truck } from "lucide-react";
import { videoEmbedUrl, type LandingBlock, type TrustIcon } from "@/lib/landing-blocks";

const TRUST_ICONS: Record<TrustIcon, typeof Truck> = { cash: Banknote, truck: Truck, shield: ShieldCheck, return: RotateCcw, star: Star, clock: Clock };

/** Marketing content the merchant builds per product, rendered as a landing page. */
export function ProductLandingBlocks({ blocks, buyHref }: { blocks: LandingBlock[]; buyHref: string }) {
  if (blocks.length === 0) return null;
  return (
    <div className="space-y-10 md:space-y-14">
      {blocks.map((block) => (
        <LandingBlockView key={block.id} block={block} buyHref={buyHref} />
      ))}
    </div>
  );
}

function SectionTitle({ children }: { children?: string }) {
  if (!children) return null;
  return <h2 className="mb-4 text-center text-2xl font-black leading-tight tracking-tight text-ink-900 sm:text-3xl md:text-4xl">{children}</h2>;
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

function LandingBlockView({ block, buyHref }: { block: LandingBlock; buyHref: string }) {
  switch (block.type) {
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
          <SectionTitle>{block.title}</SectionTitle>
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

    case "benefits":
      return (
        <section className="mx-auto max-w-5xl">
          <SectionTitle>{block.title}</SectionTitle>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
            {block.items.map((item, i) => (
              <div key={i} className="flex gap-3 rounded-2xl border border-ink-200 bg-surface p-5">
                <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-50 text-brand-600">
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
          <SectionTitle>{block.title || "Preguntas frecuentes"}</SectionTitle>
          <div className="divide-y divide-ink-200 rounded-2xl border border-ink-200 bg-surface">
            {block.items.map((item, i) => (
              <details key={i} className="group p-5">
                <summary className="flex cursor-pointer list-none items-center justify-between gap-4 font-semibold text-ink-900">
                  {item.question}
                  <span className="text-xl text-ink-400 transition-transform group-open:rotate-45">+</span>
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
          <SectionTitle>{block.title || "Lo que dicen nuestros clientes"}</SectionTitle>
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
            <a href={buyHref} className="inline-flex rounded-full bg-brand-500 px-7 py-3.5 font-semibold text-white shadow-lg hover:bg-brand-600">
              {block.buttonLabel || "Comprar ahora"}
            </a>
          </div>
        </section>
      );

    case "steps":
      return (
        <section className="mx-auto max-w-6xl">
          <SectionTitle>{block.title || "Así de fácil se usa"}</SectionTitle>
          <ol className="grid gap-6 md:grid-cols-3">
            {block.items.map((item, i) => (
              <li key={i} className="overflow-hidden rounded-3xl border border-ink-200 bg-surface">
                {item.url && <Media url={item.url} alt={item.title} />}
                <div className="flex gap-3 p-5">
                  <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-brand-500 text-sm font-bold text-white">{i + 1}</span>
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
                  <span className="flex h-11 w-11 items-center justify-center rounded-full bg-white text-brand-600 shadow-sm"><Icon className="h-5 w-5" /></span>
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
        <section className="mx-auto max-w-4xl rounded-3xl bg-gradient-to-br from-brand-500 to-brand-600 p-8 text-center text-white md:p-12 shadow-md">
          <h2 className="text-2xl font-black tracking-tight md:text-3xl">{block.title}</h2>
          {block.text && <p className="mx-auto mt-3 max-w-xl text-white/90">{block.text}</p>}
          <a href={buyHref} className="ss-anim-shine mt-6 inline-flex rounded-xl border-b-[4px] border-brand-200 bg-white px-8 py-3.5 text-sm font-extrabold uppercase tracking-wide text-brand-700 shadow-sm transition hover:bg-brand-50 active:translate-y-[2px]">
            {block.buttonLabel || "Pedir ahora"}
          </a>
        </section>
      );
  }
}
