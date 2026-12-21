"use client";

import { useEffect, useRef, useState } from "react";
import { SyncroAvatar, type AvatarEmotion } from "@/components/syncro-avatar";
import type { MascotOutfit } from "@/components/mascot/syncro-mascot-3d";
import type { OrbState } from "@/components/ui/thinking-orb";
import { isChristmasSeason, pickOutfit } from "@/lib/mascot";
import { currentAccountId } from "@/lib/auth-helpers";

type NubiHostBridge = {
  setInteractive?: (on: boolean) => void;
  moveBy?: (dx: number, dy: number) => void;
  tapped?: () => void;
  onState?: (cb: (payload: NubiWidgetState) => void) => () => void;
};

type NubiWidgetState = {
  emotion?: AvatarEmotion;
  outfit?: MascotOutfit;
  orbState?: OrbState | null;
  bubble?: string;
};

export default function NubiDesktopWidgetPage() {
  const [emotion, setEmotion] = useState<AvatarEmotion | undefined>(undefined);
  const [outfit, setOutfit] = useState<MascotOutfit>(() =>
    isChristmasSeason() ? pickOutfit(new Date(), currentAccountId() ?? "") : "none",
  );
  const [orbState, setOrbState] = useState<OrbState | null>("idle");
  const [bubble, setBubble] = useState<string>("");

  const dragStart = useRef<{ x: number; y: number; moved: boolean } | null>(null);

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
      if ("emotion" in next) setEmotion(next.emotion);
      if (next.outfit !== undefined) setOutfit(next.outfit);
      if ("orbState" in next) setOrbState(next.orbState ?? null);
      if (typeof next.bubble === "string") setBubble(next.bubble);
    });

    const onMove = (e: PointerEvent) => {
      const s = dragStart.current;
      if (!s) return;
      const dx = e.screenX - s.x;
      const dy = e.screenY - s.y;
      if (!s.moved && Math.abs(dx) + Math.abs(dy) > 4) s.moved = true;
      if (s.moved) {
        dragStart.current = { x: e.screenX, y: e.screenY, moved: true };
        host?.moveBy?.(dx, dy);
      }
    };
    const onUp = () => {
      const s = dragStart.current;
      dragStart.current = null;
      host?.setInteractive?.(false);
      if (s && !s.moved) host?.tapped?.();
    };

    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    return () => {
      html.style.background = prevHtmlBg;
      body.style.background = prevBodyBg;
      unsub?.();
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
    };
  }, []);

  const host = typeof window !== "undefined" ? (window as unknown as { nubiHost?: NubiHostBridge }).nubiHost : undefined;

  return (
    <div className="pointer-events-none flex h-screen w-screen flex-col items-center justify-end overflow-hidden bg-transparent pb-2 select-none">
      <style>{`
        html, body {
          background: transparent !important;
          background-color: transparent !important;
          overflow: hidden !important;
        }
      `}</style>
      {bubble && (
        <div
          onMouseEnter={() => host?.setInteractive?.(true)}
          onMouseLeave={() => {
            if (!dragStart.current) host?.setInteractive?.(false);
          }}
          className="pointer-events-auto mb-1 max-w-[224px] rounded-2xl border border-violet-400/45 bg-zinc-950/90 px-3 py-1.5 text-center text-[11.5px] font-semibold leading-snug text-white shadow-xl backdrop-blur-md"
        >
          {bubble}
        </div>
      )}
      <div
        role="button"
        tabIndex={0}
        aria-label="Nubi Escritorio"
        onMouseEnter={() => host?.setInteractive?.(true)}
        onMouseLeave={() => {
          if (!dragStart.current) host?.setInteractive?.(false);
        }}
        onPointerDown={(e) => {
          dragStart.current = { x: e.screenX, y: e.screenY, moved: false };
        }}
        className="pointer-events-auto flex size-[120px] cursor-grab items-center justify-center rounded-full active:cursor-grabbing"
      >
        <SyncroAvatar size={104} emotion={emotion} outfit={outfit} orbState={orbState} title="Nubi" />
      </div>
    </div>
  );
}
