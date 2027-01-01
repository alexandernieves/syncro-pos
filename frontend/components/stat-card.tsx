import { GlazedKpiCard, type GlazedAccent } from "@/components/ui/glazed-card";
import { cn } from "@/lib/utils";

type StatCardProps = {
  label: string;
  value: React.ReactNode;
  /** First footer line (bold) */
  title?: React.ReactNode;
  /** Second footer line (muted) */
  hint?: React.ReactNode;
  icon?: React.ReactNode;
  /** Colors the value and the footer title */
  tone?: "default" | "primary" | "good" | "warn" | "bad";
  onClick?: () => void;
  className?: string;
};

const TONE_MAP: Record<NonNullable<StatCardProps["tone"]>, GlazedAccent> = {
  default: "neutral",
  primary: "primary",
  good: "good",
  warn: "warn",
  bad: "bad",
};

/** KPI card with Nubi's glazed porcelain look, folded corner & floating outer icon. */
export function StatCard({ label, value, title, hint, icon, tone = "default", onClick, className }: StatCardProps) {
  return (
    <GlazedKpiCard
      label={label}
      value={value}
      footerTitle={title}
      footerHint={hint}
      icon={icon}
      accent={TONE_MAP[tone]}
      onClick={onClick}
      className={className}
    />
  );
}

/** Grid for StatCards, same spacing as the dashboard. */
export function StatGrid({ children, cols = 4 }: { children: React.ReactNode; cols?: 3 | 4 }) {
  return <div className={cn("grid grid-cols-1 gap-4 @xl/main:grid-cols-2", cols === 4 ? "@5xl/main:grid-cols-4" : "@5xl/main:grid-cols-3")}>{children}</div>;
}
