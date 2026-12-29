import React from "react";
import clsx from "clsx";
import { Check } from "lucide-react";

export interface StepDef {
  number: 1 | 2 | 3 | 4;
  label: string;
}

interface StepperProps {
  steps: StepDef[];
  current: number;
  onSelect?: (step: 1 | 2 | 3 | 4) => void;
  disabledNavigation?: boolean;
}

export const Stepper: React.FC<StepperProps> = ({
  steps,
  current,
  onSelect,
  disabledNavigation = false,
}) => {
  return (
    <ol className="flex items-center gap-2 overflow-x-auto pb-0.5" aria-label="Tahapan proses">
      {steps.map((s, idx) => {
        const done = s.number < current;
        const active = s.number === current;
        const clickable = !disabledNavigation && onSelect && s.number < current;

        return (
          <li key={s.number} className="flex items-center gap-2 shrink-0">
            <button
              type="button"
              disabled={!clickable}
              onClick={() => clickable && onSelect?.(s.number)}
              className={clsx(
                "flex items-center gap-2 px-2.5 py-1.5 rounded-md text-xs font-medium transition-colors",
                active
                  ? "bg-accent-soft text-accent border border-accent/25"
                  : done
                    ? "text-ink-primary hover:bg-subtle cursor-pointer"
                    : "text-ink-muted cursor-default"
              )}
            >
              <span
                className={clsx(
                  "w-5 h-5 rounded-full flex items-center justify-center text-[11px] font-semibold shrink-0",
                  active
                    ? "bg-accent text-accent-fg"
                    : done
                      ? "bg-status-success text-white"
                      : "bg-subtle text-ink-muted border border-border-strong"
                )}
              >
                {done ? <Check className="w-3 h-3" /> : s.number}
              </span>
              <span>{s.label}</span>
            </button>
            {idx < steps.length - 1 && (
              <div
                className={clsx(
                  "w-6 h-px shrink-0",
                  done ? "bg-status-success/60" : "bg-border-strong"
                )}
                aria-hidden="true"
              />
            )}
          </li>
        );
      })}
    </ol>
  );
};
