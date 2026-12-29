import React, { useState } from "react";
import {
  Download,
  RefreshCw,
  ShieldCheck,
  AlertTriangle,
  X,
  CheckCircle2,
} from "lucide-react";
import { Dialog } from "@/components/ui/Dialog";
import { Button } from "@/components/ui/Button";
import { StatusChip } from "@/components/ui/StatusChip";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { useAppStore } from "@/stores/appStore";
import { ipc, parseAppError } from "@/lib/ipc/commands";
import { formatBytes, formatTimestamp } from "@/lib/format";
import type { AppError, UpdateProgressEvent } from "@/lib/ipc/types";

export const UpdateDialog: React.FC = () => {
  const open = useAppStore((s) => s.updateModalOpen);
  const info = useAppStore((s) => s.updateInfo);
  const closeUpdateModal = useAppStore((s) => s.closeUpdateModal);
  const skipCurrentUpdate = useAppStore((s) => s.skipCurrentUpdate);

  const [progress, setProgress] = useState<UpdateProgressEvent | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  if (!open || !info) return null;

  const isDownloading =
    busy &&
    progress &&
    (progress.phase === "downloading" ||
      progress.phase === "verifying" ||
      progress.phase === "applying");

  const handleInstall = async () => {
    setError(null);
    setBusy(true);
    setProgress({
      phase: "downloading",
      bytesDownloaded: 0,
      totalBytes: info.sizeBytes,
      percent: 0,
      message: "Memulai unduhan pembaruan...",
    });

    try {
      await ipc.downloadAndInstallUpdate(
        info.downloadUrl,
        info.assetName,
        info.sha256,
        info.isInstaller,
        (ev) => {
          setProgress(ev);
          if (ev.phase === "error") {
            setBusy(false);
            setError({
              code: "UPDATE_ERROR",
              message: ev.message,
              suggestion:
                "Data, audit log, preset, dan lisensi Anda tetap aman. Anda dapat mencoba lagi nanti.",
            });
          } else if (ev.phase === "cancelled") {
            setBusy(false);
          }
        }
      );
    } catch (err) {
      setBusy(false);
      setProgress(null);
      setError(parseAppError(err));
    }
  };

  const handleCancelDownload = async () => {
    try {
      await ipc.cancelUpdateDownload();
    } finally {
      setBusy(false);
      setProgress(null);
    }
  };

  const handleClose = () => {
    if (isDownloading) return;
    setError(null);
    setProgress(null);
    closeUpdateModal();
  };

  return (
    <Dialog
      open={open}
      title="Pembaruan KunciPDF Tersedia"
      subtitle="Unduh file .exe terbaru dan perbarui aplikasi secara aman tanpa menghapus data atau lisensi."
      onClose={handleClose}
      maxWidthClass="max-w-xl"
      footer={
        isDownloading ? (
          <Button
            variant="secondary"
            icon={<X className="w-4 h-4" />}
            disabled={progress?.phase === "applying"}
            onClick={handleCancelDownload}
          >
            Batalkan Unduhan
          </Button>
        ) : (
          <div className="flex flex-wrap items-center justify-between gap-2 w-full">
            <Button variant="ghost" size="sm" onClick={() => void skipCurrentUpdate()}>
              Lewati Versi Ini
            </Button>
            <div className="flex items-center gap-2">
              <Button variant="secondary" onClick={handleClose}>
                Nanti Saja
              </Button>
              <Button
                variant="primary"
                icon={<Download className="w-4 h-4" />}
                onClick={handleInstall}
              >
                {info.isInstaller
                  ? "Unduh & Jalankan Installer"
                  : "Unduh & Timpa .exe Otomatis"}
              </Button>
            </div>
          </div>
        )
      }
    >
      <div className="space-y-4 text-xs">
        <ErrorBanner error={error} onDismiss={() => setError(null)} />

        {/* Version comparison banner */}
        <div className="p-3.5 rounded-lg bg-subtle/70 border border-border flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="w-9 h-9 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <RefreshCw className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <span className="font-mono text-ink-secondary">
                  v{info.currentVersion}
                </span>
                <span className="text-ink-muted">-&gt;</span>
                <span className="font-mono text-sm font-bold text-accent">
                  v{info.latestVersion}
                </span>
                <StatusChip tone="ready">Versi Baru</StatusChip>
              </div>
              <div className="text-[11px] text-ink-muted mt-0.5">
                File: <span className="font-mono text-ink-primary">{info.assetName}</span>
                {info.sizeBytes ? ` • ${formatBytes(info.sizeBytes)}` : ""}
                {info.publishedAt ? ` • Rilis ${formatTimestamp(info.publishedAt)}` : ""}
              </div>
            </div>
          </div>

          <StatusChip tone={info.sha256 ? "ready" : "neutral"}>
            <ShieldCheck className="w-3 h-3" />
            {info.sha256 ? "Verifikasi SHA-256" : "Verifikasi PE .exe"}
          </StatusChip>
        </div>

        {/* Mode explanation */}
        <div className="p-3 rounded-md bg-accent-soft/40 border border-accent/20 flex items-start gap-2.5 text-ink-secondary">
          <CheckCircle2 className="w-4 h-4 text-accent shrink-0 mt-0.5" />
          <div>
            <p className="font-medium text-ink-primary">
              {info.isInstaller
                ? "Mode Pembaruan: Installer Windows (.exe)"
                : "Mode Pembaruan: Timpa Langsung (Atomic Self-Replace .exe)"}
            </p>
            <p className="mt-0.5">
              {info.isInstaller
                ? "Installer akan diunduh ke folder sementara lalu dijalankan untuk memperbarui aplikasi. Database riwayat, preset, dan lisensi tidak tersentuh."
                : "Aplikasi akan mengunduh file .exe baru, memverifikasi integritasnya, menutup sebentar untuk menimpa file .exe lama (dengan backup rollback otomatis), lalu membuka ulang versi terbaru. Database, preset, dan lisensi tetap 100% aman."}
            </p>
          </div>
        </div>

        {!info.isInstaller && !info.canOverwriteInPlace && (
          <div className="p-3 rounded-md bg-status-warningSoft border border-status-warning/30 flex items-start gap-2 text-status-warning">
            <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5" />
            <span>
              Folder instalasi saat ini tidak memiliki izin tulis langsung. Jalankan KunciPDF sebagai Administrator atau gunakan paket Installer Setup.
            </span>
          </div>
        )}

        {/* Release Notes */}
        <div>
          <div className="font-semibold text-ink-primary mb-1.5">
            Catatan Rilis (Changelog)
          </div>
          <div className="p-3 rounded-md bg-surface border border-border max-h-44 overflow-y-auto whitespace-pre-wrap text-ink-secondary leading-relaxed">
            {info.releaseNotes}
          </div>
        </div>

        {/* Live download progress */}
        {progress && (
          <div className="space-y-2 pt-2 border-t border-border">
            <div className="flex items-center justify-between text-xs">
              <span className="font-medium text-ink-primary">{progress.message}</span>
              <span className="font-mono font-semibold tabular-nums text-accent">
                {progress.percent}%
              </span>
            </div>
            <div className="w-full h-2.5 rounded-full bg-subtle overflow-hidden border border-border">
              <div
                className="h-full bg-accent transition-all duration-150 rounded-full"
                style={{ width: `${progress.percent}%` }}
              />
            </div>
            <div className="flex items-center justify-between text-[11px] text-ink-muted tabular-nums">
              <span>
                {formatBytes(progress.bytesDownloaded)}
                {progress.totalBytes ? ` / ${formatBytes(progress.totalBytes)}` : ""}
              </span>
              <span>
                {progress.phase === "verifying" && "Memeriksa header PE & checksum..."}
                {progress.phase === "applying" && "Memulai ulang KunciPDF..."}
              </span>
            </div>
          </div>
        )}
      </div>
    </Dialog>
  );
};
