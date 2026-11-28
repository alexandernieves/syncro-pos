"use client";

import { useEffect } from "react";
import { X } from "lucide-react";

type ModalProps = {
  open: boolean;
  onClose: () => void;
  label: string;
  children: React.ReactNode;
};

/** Centered dialog on desktop, bottom sheet on mobile. */
export function Modal({ open, onClose, label, children }: ModalProps) {
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    document.addEventListener("keydown", onKey);
    document.body.style.overflow = "hidden";
    return () => {
      document.removeEventListener("keydown", onKey);
      document.body.style.overflow = "";
    };
  }, [open, onClose]);

  if (!open) return null;
  return (
    <div className="fixed inset-0 z-[90] flex items-end justify-center bg-ink-900/50 backdrop-blur-[2px] md:items-center md:p-6" onClick={onClose}>
      <div
        role="dialog"
        aria-modal="true"
        aria-label={label}
        onClick={(e) => e.stopPropagation()}
        className="relative max-h-[92dvh] w-full overflow-y-auto rounded-t-3xl bg-surface p-5 shadow-2xl md:max-w-lg md:rounded-3xl md:p-7"
      >
        <button type="button" onClick={onClose} aria-label="Cerrar" className="absolute right-4 top-4 rounded-full p-1.5 text-ink-500 hover:bg-ink-100">
          <X className="h-5 w-5" />
        </button>
        {children}
      </div>
    </div>
  );
}
