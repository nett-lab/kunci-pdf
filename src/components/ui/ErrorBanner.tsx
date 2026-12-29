import React from "react";
import { AlertCircle } from "lucide-react";
import type { AppError } from "@/lib/ipc/types";

interface ErrorBannerProps {
  error: AppError | null;
  onDismiss?: () => void;
}

export const ErrorBanner: React.FC<ErrorBannerProps> = ({ error, onDismiss }) => {
  if (!error) return null;
  return (
    <div
      role="alert"
      className="flex items-start gap-3 p-3.5 rounded-lg bg-status-dangerSoft border border-status-danger/30 text-sm"
    >
      <AlertCircle className="w-4 h-4 text-status-danger shrink-0 mt-0.5" />
      <div className="min-w-0 flex-1">
        <p className="font-semibold text-status-danger">{error.message}</p>
        {error.suggestion && (
          <p className="text-xs text-ink-secondary mt-0.5">
            Solusi: {error.suggestion}
          </p>
        )}
      </div>
      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          className="text-xs font-medium text-ink-secondary hover:text-ink-primary underline shrink-0"
        >
          Tutup
        </button>
      )}
    </div>
  );
};
