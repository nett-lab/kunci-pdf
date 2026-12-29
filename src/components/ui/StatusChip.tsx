import React from "react";
import clsx from "clsx";

export type ChipTone = "ready" | "warning" | "error" | "skipped" | "neutral" | "accent";

const toneStyles: Record<ChipTone, string> = {
  ready:
    "bg-status-successSoft text-status-success border-status-success/25",
  warning:
    "bg-status-warningSoft text-status-warning border-status-warning/25",
  error:
    "bg-status-dangerSoft text-status-danger border-status-danger/25",
  skipped:
    "bg-subtle text-ink-secondary border-border-strong",
  neutral:
    "bg-subtle text-ink-secondary border-border",
  accent:
    "bg-accent-soft text-accent border-accent/25",
};

interface StatusChipProps {
  tone: ChipTone;
  children: React.ReactNode;
  className?: string;
}

export const StatusChip: React.FC<StatusChipProps> = ({
  tone,
  children,
  className,
}) => {
  return (
    <span
      className={clsx(
        "inline-flex items-center gap-1 px-2 py-0.5 rounded text-xs font-medium border whitespace-nowrap",
        toneStyles[tone],
        className
      )}
    >
      {children}
    </span>
  );
};
