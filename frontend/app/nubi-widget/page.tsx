"use client";

import { useEffect, useRef, useState } from "react";
import { SyncroAvatar, type AvatarEmotion } from "@/components/syncro-avatar";
import type { MascotOutfit } from "@/components/mascot/syncro-mascot-3d";
import type { OrbState } from "@/components/ui/thinking-orb";
import { isChristmasSeason, pickOutfit } from "@/lib/mascot";
import { currentAccountId } from "@/lib/auth-helpers";

type NubiHostBridge = {
  setInteractive?: (on: boolean) => void;
  grabStart?: () => void;
  grabEnd?: (opts: { tapped: boolean }) => void;
  tapped?: () => void;
  onState?: (cb: (payload: NubiWidgetState) => void) => () => void;
};

type NubiWidgetState = {
  emotion?: AvatarEmotion;
  outfit?: MascotOutfit;
  orbState?: OrbState | null;
  bubble?: string;
  cursor?: { x: number; y: number; moved?: boolean };
  bounce?: { axis: "x" | "y"; speed: number };
  asleep?: boolean;
  wake?: boolean;
  onRight?: boolean;
};

const SIZE = 96;
const SLEEP_AFTER_MS = 30_000;

/** A glossy, rounded "Z" like a blue candy: exact 1-to-1 copy of MascotPet's SleepZ. */
function SleepZ({ size, delay, toLeft }: { size: number; delay: number; toLeft: boolean }) {
  const Z = "M6 6.5 H19.5 L6.5 19.5 H20";
  return (
    <svg
      viewBox="0 0 26 26"
      width={size}
      height={size}
      aria-hidden
      className="absolute bottom-0 left-0"
      style={{ animation: `${toLeft ? "syncro-z-left" : "syncro-z-right"} 2.7s ease-out ${delay}s infinite both` }}
    >
      <defs>
        <linearGradient id="syncro-z-body" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#7aa2ff" />
          <stop offset="0.55" stopColor="#3f6df0" />
          <stop offset="1" stopColor="#2f55d4" />
        </linearGradient>
      </defs>
      {/* Body */}
      <path d={Z} fill="none" stroke="url(#syncro-z-body)" strokeWidth="5.6" strokeLinecap="round" strokeLinejoin="round" />
      {/* Lighter, jelly-like core */}
      <path d={Z} fill="none" stroke="#9db9ff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" opacity=".55" transform="translate(0 -0.6)" />
      {/* Shine */}
      <path d="M7.4 5.6 H17" stroke="#ffffff" strokeWidth="1.5" strokeLinecap="round" opacity=".95" />
      <path d="M16.6 9.2 L10.6 15.2" stroke="#ffffff" strokeWidth="1.1" strokeLinecap="round" opacity=".7" />
      <path d="M8 18.7 H12" stroke="#ffffff" strokeWidth="1.1" strokeLinecap="round" opacity=".7" />
      <circle cx="19.2" cy="6.3" r="0.9" fill="#ffffff" />
    </svg>
  );
}

export default function NubiDesktopWidgetPage() {
  const [emotion, setEmotion] = useState<AvatarEmotion | undefined>(undefined);
  const [outfit, setOutfit] = useState<MascotOutfit>(() =>
    isChristmasSeason() ? pickOutfit(new Date(), currentAccountId() ?? "") : "none",
  );
  const [orbState, setOrbState] = useState<OrbState | null>("idle");
  const [bubble, setBubble] = useState<string>("");
  const [localAsleep, setLocalAsleep] = useState(false);
  const [onRight, setOnRight] = useState(true);

  const dragStart = useRef<{ x: number; y: number; moved: boolean } | null>(null);
  const bodyRef = useRef<HTMLSpanElement>(null);
  const squash = useRef({ x: 1, y: 1, vx: 0, vy: 0 });
  const lastActivityRef = useRef<number>(typeof performance !== "undefined" ? performance.now() : 0);
  const lastCursorRef = useRef<{ x: number; y: number } | null>(null);

  const kickSpringRef = useRef<() => void>(() => {});

  // Event-driven jelly squash-and-stretch spring loop (0% CPU when resting) + 1Hz sleep timer
  useEffect(() => {
    let raf = 0;
    let last = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - last) / 1000));
      last = now;

      const sq = squash.current;
      sq.vx += ((1 - sq.x) * 260 - sq.vx * 11) * dt;
      sq.vy += ((1 - sq.y) * 260 - sq.vy * 11) * dt;
      sq.x += sq.vx * dt;
      sq.y += sq.vy * dt;

      const settled =
        Math.abs(1 - sq.x) < 0.001 &&
        Math.abs(1 - sq.y) < 0.001 &&
        Math.abs(sq.vx) < 0.002 &&
        Math.abs(sq.vy) < 0.002;

      if (settled) {
        sq.x = 1;
        sq.y = 1;
        sq.vx = 0;
        sq.vy = 0;
        if (bodyRef.current) bodyRef.current.style.transform = "scale(1, 1)";
        raf = 0;
        return;
      }

      if (bodyRef.current) {
        bodyRef.current.style.transform = `scale(${sq.x.toFixed(4)}, ${sq.y.toFixed(4)})`;
      }
      raf = requestAnimationFrame(tick);
    };

    kickSpringRef.current = () => {
      if (raf) return;
      last = performance.now();
      raf = requestAnimationFrame(tick);
    };

    const sleepTimer = window.setInterval(() => {
      const idle = performance.now() - lastActivityRef.current > SLEEP_AFTER_MS;
      setLocalAsleep((prev) => (prev === idle ? prev : idle));
    }, 1000);

    return () => {
      if (raf) cancelAnimationFrame(raf);
      window.clearInterval(sleepTimer);
    };
  }, []);

  useEffect(() => {
    const html = document.documentElement;
    const body = document.body;
    const prevHtmlBg = html.style.background;
    const prevBodyBg = body.style.background;
    html.style.background = "transparent";
    html.style.backgroundColor = "transparent";
    body.style.background = "transparent";
    body.style.backgroundColor = "transparent";
    body.style.overflow = "hidden";

    const host = (window as unknown as { nubiHost?: NubiHostBridge }).nubiHost;
    const unsub = host?.onState?.((next) => {
      if (!next || typeof next !== "object") return;
      if ("emotion" in next) {
        setEmotion(next.emotion === "sleepy" ? undefined : next.emotion);
      }
      if (next.outfit !== undefined) setOutfit(next.outfit);
      if ("orbState" in next) setOrbState(next.orbState ?? null);
      if (typeof next.bubble === "string") setBubble(next.bubble);
      if (typeof next.onRight === "boolean") setOnRight(next.onRight);

      if (next.wake) {
        lastActivityRef.current = performance.now();
        setLocalAsleep(false);
        setEmotion((prev) => (prev === "sleepy" ? undefined : prev));
      }

      if (typeof next.asleep === "boolean") {
        setLocalAsleep(next.asleep);
      }

      if (next.cursor && typeof next.cursor.x === "number" && typeof next.cursor.y === "number") {
        lastCursorRef.current = { x: next.cursor.x, y: next.cursor.y };
        if (next.cursor.moved) {
          lastActivityRef.current = performance.now();
          setLocalAsleep(false);
          setEmotion((prev) => (prev === "sleepy" ? undefined : prev));
          window.dispatchEvent(
            new PointerEvent("pointermove", {
              clientX: next.cursor.x,
              clientY: next.cursor.y,
              bubbles: true,
            }),
          );
        }
      }

      if (next.bounce) {
        lastActivityRef.current = performance.now();
        setLocalAsleep(false);
        const k = Math.min(0.42, Math.abs(next.bounce.speed) / 4200);
        const sq = squash.current;
        if (next.bounce.axis === "x") {
          sq.x = 1 - k;
          sq.y = 1 + k * 0.7;
        } else {
          sq.y = 1 - k;
          sq.x = 1 + k * 0.7;
        }
        sq.vx = 0;
        sq.vy = 0;
        kickSpringRef.current();
      }
    });

    const onMove = (e: PointerEvent) => {
      if (!e.isTrusted) return;
      lastActivityRef.current = performance.now();
      setLocalAsleep(false);
      const s = dragStart.current;
      if (!s) return;
      if (!s.moved && Math.hypot(e.screenX - s.x, e.screenY - s.y) > 6) {
        s.moved = true;
      }
    };

    const finishDrag = () => {
      const s = dragStart.current;
      if (!s) return;
      dragStart.current = null;
      host?.setInteractive?.(false);
      host?.grabEnd?.({ tapped: !s.moved });
    };

    const replayTimer = window.setTimeout(() => {
      const c = lastCursorRef.current;
      if (c) {
        window.dispatchEvent(new PointerEvent("pointermove", { clientX: c.x, clientY: c.y, bubbles: true }));
      }
    }, 650);

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", finishDrag);
    window.addEventListener("pointercancel", finishDrag);
    window.addEventListener("blur", finishDrag);
    return () => {
      window.clearTimeout(replayTimer);
      html.style.background = prevHtmlBg;
      body.style.background = prevBodyBg;
      unsub?.();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", finishDrag);
      window.removeEventListener("pointercancel", finishDrag);
      window.removeEventListener("blur", finishDrag);
    };
  }, []);

  const host = typeof window !== "undefined" ? (window as unknown as { nubiHost?: NubiHostBridge }).nubiHost : undefined;
  const isSleeping = !bubble && localAsleep && !emotion;
  const effectiveEmotion = emotion ?? (isSleeping ? "sleepy" : undefined);

  return (
    <div className="pointer-events-none flex h-screen w-screen flex-col items-center justify-end overflow-hidden bg-transparent pb-9 select-none">
      <style>{`
        html, body {
          background: transparent !important;
          background-color: transparent !important;
          overflow: hidden !important;
        }
        @keyframes syncro-z-right { 0% { transform: translate(28px, 10px) scale(.4) rotate(-8deg); opacity: 0; } 15% { opacity: 1; } 70% { opacity: 1; } 100% { transform: translate(58px, -70px) scale(1.15) rotate(10deg); opacity: 0; } }
        @keyframes syncro-z-left { 0% { transform: translate(38px, 10px) scale(.4) rotate(8deg); opacity: 0; } 15% { opacity: 1; } 70% { opacity: 1; } 100% { transform: translate(4px, -70px) scale(1.15) rotate(-10deg); opacity: 0; } }
      `}</style>

      {bubble && (
        <div
          onMouseEnter={() => host?.setInteractive?.(true)}
          onMouseLeave={() => {
            if (!dragStart.current) host?.setInteractive?.(false);
          }}
          className="pointer-events-auto mb-2 max-w-[230px] rounded-2xl border border-violet-400/45 bg-zinc-950/90 px-3 py-1.5 text-center text-[11.5px] font-semibold leading-snug text-white shadow-xl backdrop-blur-md"
        >
          {bubble}
        </div>
      )}

      <div className="relative" style={{ width: SIZE, height: SIZE }}>
        <span
          className="pointer-events-none absolute -bottom-2 left-1/2 h-3 w-16 rounded-full bg-black/40 blur-md"
          style={{ opacity: 0.22, transform: "translateX(-50%)" }}
        />

        <div
          role="button"
          tabIndex={0}
          aria-label="Nubi Escritorio"
          onMouseEnter={() => host?.setInteractive?.(true)}
          onPointerEnter={() => host?.setInteractive?.(true)}
          onMouseLeave={() => {
            if (!dragStart.current) host?.setInteractive?.(false);
          }}
          onPointerDown={(e) => {
            if (e.button !== 0) return;
            lastActivityRef.current = performance.now();
            setLocalAsleep(false);
            try {
              (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
            } catch {
              /* ignore */
            }
            dragStart.current = { x: e.screenX, y: e.screenY, moved: false };
            host?.grabStart?.();
          }}
          className="pointer-events-auto relative block touch-none select-none cursor-grab rounded-full outline-none active:cursor-grabbing"
          style={{ width: SIZE, height: SIZE }}
        >
          <span
            ref={bodyRef}
            className="block will-change-transform"
            style={{ transformOrigin: "50% 60%" }}
          >
            <SyncroAvatar size={SIZE} title="" emotion={effectiveEmotion} outfit={outfit} orbState={orbState} />
          </span>
        </div>

        {/* Asleep: exact glossy midnight-blue Zs rising one after another */}
        {isSleeping && (
          <span aria-hidden className={`pointer-events-none absolute -top-14 h-24 w-20 ${onRight ? "-left-6" : "-right-6"}`}>
            <SleepZ size={24} delay={0} toLeft={onRight} />
            <SleepZ size={31} delay={0.9} toLeft={onRight} />
            <SleepZ size={40} delay={1.8} toLeft={onRight} />
          </span>
        )}
      </div>
    </div>
  );
}
