import React from "react";
import { AlertCircle, CheckCircle2, Info, AlertTriangle, X } from "lucide-react";
import { useAppStore } from "@/stores/appStore";
import clsx from "clsx";

export const ToastContainer: React.FC = () => {
  const toasts = useAppStore((s) => s.toasts);
  const dismiss = useAppStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div
      aria-live="polite"
      className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 w-80 max-w-[calc(100vw-2rem)]"
    >
      {toasts.map((t) => {
        const Icon =
          t.tone === "success"
            ? CheckCircle2
            : t.tone === "error"
              ? AlertCircle
              : t.tone === "warning"
                ? AlertTriangle
                : Info;
        const iconColor =
          t.tone === "success"
            ? "text-status-success"
            : t.tone === "error"
              ? "text-status-danger"
              : t.tone === "warning"
                ? "text-status-warning"
                : "text-accent";
        return (
          <div
            key={t.id}
            className={clsx(
              "flex items-start gap-2.5 p-3 rounded-lg bg-elevated border border-border-strong shadow-dialog"
            )}
          >
            <Icon className={clsx("w-4 h-4 shrink-0 mt-0.5", iconColor)} />
            <div className="min-w-0 flex-1">
              <p className="text-xs font-semibold text-ink-primary">{t.title}</p>
              {t.description && (
                <p className="text-xs text-ink-secondary mt-0.5 break-words">
                  {t.description}
                </p>
              )}
            </div>
            <button
              type="button"
              onClick={() => dismiss(t.id)}
              aria-label="Tutup notifikasi"
              className="p-0.5 text-ink-muted hover:text-ink-primary"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        );
      })}
    </div>
  );
};
