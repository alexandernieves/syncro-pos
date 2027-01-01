import * as React from "react";
import { IconInbox } from "@tabler/icons-react";
import { cn } from "@/lib/utils";

type EmptyStateProps = {
  icon?: React.ReactNode;
  title: React.ReactNode;
  description?: React.ReactNode;
  action?: React.ReactNode;
  compact?: boolean;
  className?: string;
};

/** Consistent empty-state block across tables, cards and operational lists in all themes. */
export function EmptyState({
  icon,
  title,
  description,
  action,
  compact = false,
  className,
}: EmptyStateProps) {
  return (
    <div
      className={cn(
        "flex flex-col items-center justify-center text-center mx-auto max-w-md",
        compact ? "py-8 px-4 gap-2" : "py-12 px-6 gap-2.5",
        className,
      )}
    >
      <div className="flex size-11 items-center justify-center rounded-xl bg-[var(--surface-inset)] border border-border/70 text-muted-foreground mb-0.5">
        {icon ?? <IconInbox size={20} stroke={1.75} />}
      </div>
      <p className="text-sm font-semibold text-foreground leading-snug">{title}</p>
      {description && (
        <p className="text-xs text-muted-foreground leading-relaxed">{description}</p>
      )}
      {action && <div className="mt-2 flex flex-wrap justify-center gap-2">{action}</div>}
    </div>
  );
}
