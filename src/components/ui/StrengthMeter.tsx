import React from "react";
import clsx from "clsx";
import type { PasswordStrengthResult } from "@/lib/ipc/types";

interface StrengthMeterProps {
  strength: PasswordStrengthResult | null;
}

export const StrengthMeter: React.FC<StrengthMeterProps> = ({ strength }) => {
  const score = strength?.score ?? 0;
  const filledColor =
    score <= 1
      ? "bg-status-danger"
      : score === 2
        ? "bg-status-warning"
        : "bg-status-success";

  const textColor =
    !strength || strength.label === "Belum diisi"
      ? "text-ink-muted"
      : score <= 1
        ? "text-status-danger"
        : score === 2
          ? "text-status-warning"
          : "text-status-success";

  return (
    <div className="space-y-1.5">
      <div className="flex items-center justify-between text-xs">
        <span className="text-ink-secondary">Kekuatan password</span>
        <span className={clsx("font-medium", textColor)}>
          {strength?.label ?? "Belum diisi"}
        </span>
      </div>
      <div className="grid grid-cols-4 gap-1.5" aria-hidden="true">
        {[1, 2, 3, 4].map((seg) => {
          const active = strength && strength.label !== "Belum diisi" && score >= seg - 1 && (score > 0 || seg === 1);
          return (
            <div
              key={seg}
              className={clsx(
                "h-1.5 rounded-sm transition-colors",
                active ? filledColor : "bg-subtle"
              )}
            />
          );
        })}
      </div>
      {strength?.warning && (
        <p className="text-xs text-status-warning">{strength.warning}</p>
      )}
    </div>
  );
};
