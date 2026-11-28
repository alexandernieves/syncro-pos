"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { BadgeCheck, Loader2, Star } from "lucide-react";
import type { ProductReviewsData } from "@/lib/reviews";

type ProductReviewsProps = {
  productId: string;
  data: ProductReviewsData;
  isLoggedIn: boolean;
};

function Stars({ value, size = "h-4 w-4" }: { value: number; size?: string }) {
  return (
    <span className="flex" aria-label={`${value.toFixed(1)} de 5 estrellas`}>
      {[1, 2, 3, 4, 5].map((n) => (
        <Star key={n} className={`${size} ${n <= Math.round(value) ? "fill-amber-400 text-amber-400" : "text-ink-300"}`} />
      ))}
    </span>
  );
}

const RATING_LABELS = ["", "Malo", "Regular", "Bueno", "Muy bueno", "Excelente"];

export function ProductReviews({ productId, data, isLoggedIn }: ProductReviewsProps) {
  const router = useRouter();
  const own = data.ownReview;
  const [editing, setEditing] = useState(false);
  const [rating, setRating] = useState(own?.rating ?? 0);
  const [hover, setHover] = useState(0);
  const [comment, setComment] = useState(own?.comment ?? "");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const loginHref = `/login?callbackUrl=${encodeURIComponent(`/producto/${productId}#resenas`)}`;

  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!rating) return setMessage("Elige de 1 a 5 estrellas");
    setSaving(true);
    setMessage(null);
    try {
      const res = await fetch("/api/reviews", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ productId, rating, comment: comment.trim() || undefined }),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(result.message);
      setEditing(false);
      setMessage(result.isHidden ? "Guardamos tu reseña, pero la tienda la ocultó de la ficha." : "¡Gracias por tu reseña!");
      router.refresh();
    } catch (err) {
      setMessage(err instanceof Error && err.message ? err.message : "No se pudo guardar la reseña");
    } finally {
      setSaving(false);
    }
  };

  const showForm = isLoggedIn && (!own || editing);

  return (
    <section id="resenas" className="scroll-mt-28 rounded-3xl border border-ink-200 bg-surface p-5 shadow-sm md:p-7">
      <h2 className="mb-5 text-xl font-bold text-ink-900">Reseñas</h2>

      <div className="grid gap-8 md:grid-cols-[260px_minmax(0,1fr)]">
        <div className="space-y-4">
          {data.count > 0 ? (
            <>
              <div className="flex items-center gap-3">
                <span className="text-4xl font-bold text-ink-900">{data.average.toFixed(1)}</span>
                <div>
                  <Stars value={data.average} />
                  <p className="text-sm text-ink-500">{data.count} {data.count === 1 ? "reseña" : "reseñas"}</p>
                </div>
              </div>
              <div className="space-y-1.5">
                {[5, 4, 3, 2, 1].map((n) => {
                  const total = data.distribution[n - 1];
                  return (
                    <div key={n} className="flex items-center gap-2 text-xs text-ink-600">
                      <span className="w-3">{n}</span>
                      <Star className="h-3 w-3 fill-amber-400 text-amber-400" />
                      <div className="h-2 flex-1 overflow-hidden rounded-full bg-ink-100">
                        <div className="h-full rounded-full bg-amber-400" style={{ width: `${data.count ? (total / data.count) * 100 : 0}%` }} />
                      </div>
                      <span className="w-6 text-right">{total}</span>
                    </div>
                  );
                })}
              </div>
            </>
          ) : (
            <p className="text-sm text-ink-600">Este producto todavía no tiene reseñas.</p>
          )}

          {!isLoggedIn && (
            <div className="rounded-2xl bg-ink-50 p-4 text-sm text-ink-700">
              <p>¿Lo compraste? Cuéntale a otros qué te pareció.</p>
              <Link href={loginHref} className="mt-2 inline-block font-semibold text-brand-600 hover:text-brand-700">Inicia sesión para opinar</Link>
            </div>
          )}
          {isLoggedIn && own && !editing && (
            <div className="rounded-2xl bg-ink-50 p-4 text-sm">
              <p className="font-semibold text-ink-900">Tu reseña</p>
              <Stars value={own.rating} />
              <button type="button" onClick={() => setEditing(true)} className="mt-2 font-semibold text-brand-600 hover:text-brand-700">Editar mi reseña</button>
            </div>
          )}
        </div>

        <div className="space-y-6">
          {showForm && (
            <form onSubmit={submit} className="space-y-3 rounded-2xl border border-ink-200 p-4">
              <p className="text-sm font-semibold text-ink-900">{own ? "Editar tu reseña" : "Escribe una reseña"}</p>
              <div className="flex items-center gap-3">
                <div className="flex" onMouseLeave={() => setHover(0)} role="radiogroup" aria-label="Calificación">
                  {[1, 2, 3, 4, 5].map((n) => (
                    <button
                      key={n}
                      type="button"
                      role="radio"
                      aria-checked={rating === n}
                      aria-label={`${n} ${n === 1 ? "estrella" : "estrellas"}`}
                      onMouseEnter={() => setHover(n)}
                      onClick={() => setRating(n)}
                      className="p-0.5"
                    >
                      <Star className={`h-7 w-7 transition-colors ${n <= (hover || rating) ? "fill-amber-400 text-amber-400" : "text-ink-300"}`} />
                    </button>
                  ))}
                </div>
                <span className="text-sm text-ink-600">{RATING_LABELS[hover || rating]}</span>
              </div>
              <textarea
                value={comment}
                onChange={(e) => setComment(e.target.value)}
                maxLength={1000}
                rows={3}
                placeholder="¿Qué te gustó o qué mejorarías? (opcional)"
                className="w-full rounded-xl border border-ink-300 px-3.5 py-2.5 text-sm outline-none focus:border-brand-500 focus:ring-2 focus:ring-brand-500/20"
              />
              <div className="flex items-center gap-3">
                <button disabled={saving} className="inline-flex items-center gap-2 rounded-full bg-brand-500 px-5 py-2.5 text-sm font-semibold text-white hover:bg-brand-600 disabled:opacity-60">
                  {saving && <Loader2 className="h-4 w-4 animate-spin" />} Publicar reseña
                </button>
                {own && <button type="button" onClick={() => setEditing(false)} className="text-sm font-semibold text-ink-600">Cancelar</button>}
              </div>
            </form>
          )}
          {message && <p role="status" className="text-sm text-ink-700">{message}</p>}

          {data.reviews.length > 0 && (
            <ul className="divide-y divide-ink-100">
              {data.reviews.map((review) => (
                <li key={review.id} className="space-y-1.5 py-4 first:pt-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <Stars value={review.rating} size="h-3.5 w-3.5" />
                    <span className="text-sm font-semibold text-ink-900">{review.author}</span>
                    {review.isVerifiedPurchase && (
                      <span className="inline-flex items-center gap-1 rounded-full bg-emerald-50 px-2 py-0.5 text-[11px] font-semibold text-emerald-700">
                        <BadgeCheck className="h-3 w-3" /> Compra verificada
                      </span>
                    )}
                    {review.isOwn && <span className="text-[11px] font-semibold text-brand-600">Tu reseña</span>}
                    <span className="text-xs text-ink-400">{new Date(review.updatedAt).toLocaleDateString("es-VE", { day: "numeric", month: "short", year: "numeric" })}</span>
                  </div>
                  {review.comment && <p className="whitespace-pre-line text-sm leading-relaxed text-ink-700">{review.comment}</p>}
                </li>
              ))}
            </ul>
          )}
        </div>
      </div>
    </section>
  );
}
