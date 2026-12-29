import React from "react";
import {
  Pause,
  Play,
  Square,
  FolderOpen,
  History,
  RotateCcw,
  CheckCircle2,
  XCircle,
  AlertCircle,
  ShieldCheck,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { StatusChip } from "@/components/ui/StatusChip";
import { useAppStore } from "@/stores/appStore";
import { ipc, parseAppError } from "@/lib/ipc/commands";
import { formatDuration, formatNumber, formatSpeed } from "@/lib/format";
import type { BatchProgressEvent } from "@/lib/ipc/types";

interface ExecutionStepProps {
  modeLabel: string;
  outputDir: string;
  progress: BatchProgressEvent | null;
  onPause: () => void;
  onResume: () => void;
  onCancel: () => void;
  onNewBatch: () => void;
}

export const ExecutionStep: React.FC<ExecutionStepProps> = ({
  modeLabel,
  outputDir,
  progress,
  onPause,
  onResume,
  onCancel,
  onNewBatch,
}) => {
  const pushToast = useAppStore((s) => s.pushToast);
  const setActiveModule = useAppStore((s) => s.setActiveModule);

  const total = progress?.total ?? 0;
  const completed = progress?.completed ?? 0;
  const pct = total > 0 ? Math.min(100, Math.round((completed / total) * 100)) : 0;
  const phase = progress?.phase ?? "running";

  const isRunning = phase === "running" || phase === "paused" || phase === "cancelling";
  const isFinished = phase === "completed" || phase === "cancelled" || phase === "failed";

  const handleOpenFolder = async () => {
    try {
      await ipc.openFolderInExplorer(outputDir);
    } catch (err) {
      const e = parseAppError(err);
      pushToast({ tone: "error", title: e.message, description: e.suggestion ?? undefined });
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0 gap-4 overflow-y-auto">
      {/* Main Progress Card */}
      <Card>
        <div className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              {phase === "completed" ? (
                <CheckCircle2 className="w-5 h-5 text-status-success" />
              ) : phase === "cancelled" ? (
                <AlertCircle className="w-5 h-5 text-status-warning" />
              ) : (
                <ShieldCheck className="w-5 h-5 text-accent" />
              )}
              <div>
                <h2 className="text-base font-semibold text-ink-primary">
                  {phase === "running" && `Sedang memproses ${modeLabel}...`}
                  {phase === "paused" && "Proses dijeda sementara"}
                  {phase === "cancelling" && "Membatalkan proses dan membersihkan file sementara..."}
                  {phase === "completed" && `Proses ${modeLabel} selesai`}
                  {phase === "cancelled" && "Proses dibatalkan oleh pengguna"}
                  {phase === "failed" && "Proses terhenti"}
                </h2>
                <p className="text-xs text-ink-muted mt-0.5 truncate max-w-xl">
                  {isRunning && progress?.currentFile
                    ? `File terakhir: ${progress.currentFile}`
                    : `Folder output: ${outputDir}`}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2">
              {phase === "running" && <StatusChip tone="accent">Berjalan</StatusChip>}
              {phase === "paused" && <StatusChip tone="warning">Dijeda</StatusChip>}
              {phase === "cancelling" && <StatusChip tone="warning">Membatalkan</StatusChip>}
              {phase === "completed" && <StatusChip tone="ready">Selesai</StatusChip>}
              {phase === "cancelled" && <StatusChip tone="skipped">Dibatalkan</StatusChip>}
              <span className="text-xl font-bold tabular-nums text-ink-primary">
                {pct}%
              </span>
            </div>
          </div>

          {/* Progress Bar */}
          <div
            className="w-full h-3 rounded-full bg-subtle overflow-hidden border border-border"
            role="progressbar"
            aria-valuenow={pct}
            aria-valuemin={0}
            aria-valuemax={100}
          >
            <div
              className="h-full transition-all duration-150 rounded-full bg-accent"
              style={{ width: `${pct}%` }}
            />
          </div>

          {/* Live Metrics Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-3 pt-1">
            <div className="p-3 rounded-md bg-subtle/60 border border-border">
              <div className="text-[11px] text-ink-muted">Progres File</div>
              <div className="text-sm font-bold tabular-nums text-ink-primary mt-0.5">
                {formatNumber(completed)} / {formatNumber(total)}
              </div>
            </div>

            <div className="p-3 rounded-md bg-subtle/60 border border-border">
              <div className="text-[11px] text-ink-muted">Berhasil</div>
              <div className="text-sm font-bold tabular-nums text-status-success mt-0.5">
                {formatNumber(progress?.success ?? 0)}
              </div>
            </div>

            <div className="p-3 rounded-md bg-subtle/60 border border-border">
              <div className="text-[11px] text-ink-muted">Gagal / Dilewati</div>
              <div className="text-sm font-bold tabular-nums text-status-danger mt-0.5">
                {formatNumber((progress?.failed ?? 0) + (progress?.skipped ?? 0))}
              </div>
            </div>

            <div className="p-3 rounded-md bg-subtle/60 border border-border">
              <div className="text-[11px] text-ink-muted">Durasi Berjalan</div>
              <div className="text-sm font-bold tabular-nums text-ink-primary mt-0.5">
                {formatDuration(progress?.elapsedMs ?? 0)}
              </div>
            </div>

            <div className="p-3 rounded-md bg-subtle/60 border border-border">
              <div className="text-[11px] text-ink-muted">Estimasi Sisa (ETA)</div>
              <div className="text-sm font-bold tabular-nums text-ink-primary mt-0.5">
                {isFinished
                  ? "00:00"
                  : progress?.etaMs !== null && progress?.etaMs !== undefined
                    ? formatDuration(progress.etaMs)
                    : "Menghitung..."}
              </div>
            </div>

            <div className="p-3 rounded-md bg-subtle/60 border border-border">
              <div className="text-[11px] text-ink-muted">Kecepatan</div>
              <div className="text-sm font-bold tabular-nums text-ink-primary mt-0.5">
                {formatSpeed(progress?.speedFps ?? 0)}
              </div>
            </div>
          </div>

          {/* Controls */}
          <div className="flex flex-wrap items-center justify-between gap-3 pt-3 border-t border-border">
            {isRunning ? (
              <>
                <span className="text-xs text-ink-muted">
                  Membatalkan akan membersihkan file sementara secara aman tanpa meninggalkan file rusak.
                </span>
                <div className="flex items-center gap-2">
                  {phase === "paused" ? (
                    <Button
                      variant="primary"
                      icon={<Play className="w-4 h-4" />}
                      onClick={onResume}
                    >
                      Lanjutkan
                    </Button>
                  ) : (
                    <Button
                      variant="secondary"
                      icon={<Pause className="w-4 h-4" />}
                      disabled={phase === "cancelling"}
                      onClick={onPause}
                    >
                      Jeda (Pause)
                    </Button>
                  )}
                  <Button
                    variant="danger"
                    icon={<Square className="w-4 h-4" />}
                    disabled={phase === "cancelling"}
                    onClick={onCancel}
                  >
                    Batalkan
                  </Button>
                </div>
              </>
            ) : (
              <>
                <span className="text-xs text-ink-secondary">
                  Memori password telah dibersihkan otomatis dan sesi tercatat di Riwayat Audit.
                </span>
                <div className="flex flex-wrap items-center gap-2">
                  <Button
                    variant="primary"
                    icon={<FolderOpen className="w-4 h-4" />}
                    onClick={handleOpenFolder}
                  >
                    Buka Folder Output
                  </Button>
                  <Button
                    variant="secondary"
                    icon={<History className="w-4 h-4" />}
                    onClick={() => setActiveModule("history")}
                  >
                    Lihat Riwayat Audit
                  </Button>
                  <Button
                    variant="ghost"
                    icon={<RotateCcw className="w-4 h-4" />}
                    onClick={onNewBatch}
                  >
                    Mulai Batch Baru
                  </Button>
                </div>
              </>
            )}
          </div>
        </div>
      </Card>

      {/* Recent Errors feed if any */}
      {progress && progress.recentErrors.length > 0 && (
        <Card
          title={`Catatan File Gagal (${progress.recentErrors.length} terbaru)`}
          subtitle="Detail lengkap seluruh file tersedia di menu Riwayat & Audit."
        >
          <ul className="divide-y divide-border text-xs">
            {progress.recentErrors.map((err, i) => (
              <li key={i} className="py-2 flex items-start gap-2">
                <XCircle className="w-4 h-4 text-status-danger shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <span className="font-semibold text-ink-primary">{err.fileName}: </span>
                  <span className="text-ink-secondary">{err.message}</span>
                </div>
              </li>
            ))}
          </ul>
        </Card>
      )}
    </div>
  );
};
