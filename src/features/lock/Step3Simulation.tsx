import React, { useMemo, useRef, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  CheckCircle2,
  AlertTriangle,
  XCircle,
  SkipForward,
  Download,
  Search,
  Lock,
  ShieldAlert,
  FileWarning,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { StatusChip } from "@/components/ui/StatusChip";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { useAppStore } from "@/stores/appStore";
import { ipc, parseAppError } from "@/lib/ipc/commands";
import { formatDuration, formatNumber } from "@/lib/format";
import type { AppError, SimulationReport, SimulationStatus } from "@/lib/ipc/types";
import clsx from "clsx";

type FilterTab = "all" | SimulationStatus | "unmatched";

interface SimulationStepProps {
  report: SimulationReport | null;
  actionLabel: string;
  starting: boolean;
  onBack: () => void;
  onExecute: () => void;
}

export const SimulationStep: React.FC<SimulationStepProps> = ({
  report,
  actionLabel,
  starting,
  onBack,
  onExecute,
}) => {
  const [tab, setTab] = useState<FilterTab>("all");
  const [query, setQuery] = useState("");
  const [exporting, setExporting] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const pushToast = useAppStore((s) => s.pushToast);
  const setActiveModule = useAppStore((s) => s.setActiveModule);

  const filteredItems = useMemo(() => {
    if (!report || tab === "unmatched") return [];
    const q = query.trim().toLowerCase();
    return report.items.filter((item) => {
      if (tab !== "all" && item.status !== tab) return false;
      if (!q) return true;
      return (
        item.fileName.toLowerCase().includes(q) ||
        item.message.toLowerCase().includes(q) ||
        item.code.toLowerCase().includes(q)
      );
    });
  }, [report, tab, query]);

  const rowVirtualizer = useVirtualizer({
    count: filteredItems.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 52,
    overscan: 12,
  });

  if (!report) {
    return (
      <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
        <p className="text-sm text-ink-secondary">
          Belum ada hasil simulasi. Kembali ke Langkah 2 dan jalankan simulasi.
        </p>
        <Button variant="secondary" className="mt-3" onClick={onBack}>
          Kembali ke Pengaturan
        </Button>
      </div>
    );
  }

  const handleExport = async () => {
    const outPath = await save({
      title: "Ekspor Hasil Simulasi ke Excel",
      defaultPath: "Hasil_Simulasi_KunciPDF.xlsx",
      filters: [{ name: "Excel Workbook", extensions: ["xlsx"] }],
    });
    if (!outPath) return;
    setExporting(true);
    setError(null);
    try {
      await ipc.exportSimulationReport(report.planId, outPath);
      pushToast({
        tone: "success",
        title: "Hasil simulasi diekspor",
        description: "Laporan Excel berhasil disimpan.",
      });
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setExporting(false);
    }
  };

  const tabs: { id: FilterTab; label: string; count: number; accentClass: string }[] = [
    {
      id: "all",
      label: "Semua File",
      count: report.items.length,
      accentClass: "text-ink-primary",
    },
    {
      id: "ready",
      label: "Siap Diproses",
      count: report.readyCount,
      accentClass: "text-status-success",
    },
    {
      id: "warning",
      label: "Peringatan",
      count: report.warningCount,
      accentClass: "text-status-warning",
    },
    {
      id: "error",
      label: "Gagal",
      count: report.errorCount,
      accentClass: "text-status-danger",
    },
    {
      id: "skipped",
      label: "Dilewati",
      count: report.skippedCount,
      accentClass: "text-ink-secondary",
    },
  ];

  if (report.unmatchedRows.length > 0) {
    tabs.push({
      id: "unmatched",
      label: "Baris Excel Tanpa File",
      count: report.unmatchedRows.length,
      accentClass: "text-status-warning",
    });
  }

  return (
    <div className="flex flex-col h-full min-h-0 gap-3.5">
      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {/* Trial limit warning */}
      {report.trialLimited && (
        <div
          role="alert"
          className="flex flex-wrap items-center justify-between gap-3 p-3.5 rounded-lg bg-status-warningSoft border border-status-warning/35 text-xs"
        >
          <div className="flex items-start gap-2.5">
            <ShieldAlert className="w-4 h-4 text-status-warning shrink-0 mt-0.5" />
            <div>
              <p className="font-semibold text-status-warning">
                Melebihi batas Mode Trial ({report.trialMaxFiles} file per proses)
              </p>
              <p className="text-ink-secondary mt-0.5">
                Terdapat {formatNumber(report.processableCount)} file siap diproses. Kurangi jumlah file
                menjadi maksimal {report.trialMaxFiles} file, atau aktifkan Lisensi Pro/Business untuk memproses ribuan file tanpa batas.
              </p>
            </div>
          </div>
          <Button
            variant="primary"
            size="sm"
            onClick={() => setActiveModule("settings")}
          >
            Aktifkan Lisensi
          </Button>
        </div>
      )}

      {/* Summary filter cards */}
      <div className="flex flex-wrap items-center gap-2">
        {tabs.map((t) => {
          const active = tab === t.id;
          return (
            <button
              key={t.id}
              type="button"
              onClick={() => setTab(t.id)}
              className={clsx(
                "px-3 py-2 rounded-lg border text-left transition-colors min-w-[110px]",
                active
                  ? "bg-accent-soft border-accent"
                  : "bg-surface border-border hover:border-border-strong"
              )}
            >
              <div className="text-[11px] text-ink-muted">{t.label}</div>
              <div className={clsx("text-base font-bold tabular-nums mt-0.5", t.accentClass)}>
                {formatNumber(t.count)}
              </div>
            </button>
          );
        })}

        <div className="ml-auto flex items-center gap-2">
          <div className="relative">
            <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Cari file atau pesan..."
              className="h-8 pl-8 pr-3 w-52 rounded-md bg-surface border border-border-strong text-xs text-ink-primary placeholder:text-ink-muted focus:border-accent focus:outline-none"
            />
          </div>
          <Button
            variant="secondary"
            size="sm"
            icon={<Download className="w-3.5 h-3.5" />}
            loading={exporting}
            onClick={handleExport}
          >
            Ekspor Excel
          </Button>
        </div>
      </div>

      {/* Results table */}
      <div className="flex-1 min-h-0 flex flex-col bg-surface border border-border rounded-lg overflow-hidden shadow-card">
        {tab === "unmatched" ? (
          <div className="flex-1 overflow-y-auto">
            <div className="grid grid-cols-[90px_1fr_180px_1fr] gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted border-b border-border bg-subtle/30">
              <div>Baris Excel</div>
              <div>Nama File di Excel</div>
              <div>Folder</div>
              <div>Keterangan</div>
            </div>
            {report.unmatchedRows.map((u) => (
              <div
                key={`${u.rowNumber}-${u.fileKey}`}
                className="grid grid-cols-[90px_1fr_180px_1fr] gap-2 px-4 py-2.5 text-xs border-b border-border/60 items-center"
              >
                <div className="font-mono text-ink-secondary">Baris {u.rowNumber}</div>
                <div className="font-medium text-ink-primary flex items-center gap-1.5">
                  <FileWarning className="w-3.5 h-3.5 text-status-warning shrink-0" />
                  <span className="truncate">{u.fileKey}</span>
                </div>
                <div className="text-ink-muted truncate">{u.folderKey || "-"}</div>
                <div className="text-ink-secondary">{u.reason}</div>
              </div>
            ))}
          </div>
        ) : (
          <>
            <div className="grid grid-cols-[120px_minmax(180px,1.2fr)_110px_minmax(160px,1fr)_minmax(220px,1.5fr)] gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted border-b border-border bg-subtle/30">
              <div>Status</div>
              <div>File Sumber</div>
              <div>Password</div>
              <div>File Output</div>
              <div>Keterangan & Saran</div>
            </div>

            {filteredItems.length === 0 ? (
              <div className="flex-1 flex items-center justify-center p-8 text-xs text-ink-muted">
                Tidak ada baris yang cocok dengan filter ini.
              </div>
            ) : (
              <div ref={scrollRef} className="flex-1 overflow-y-auto">
                <div
                  style={{
                    height: `${rowVirtualizer.getTotalSize()}px`,
                    position: "relative",
                    width: "100%",
                  }}
                >
                  {rowVirtualizer.getVirtualItems().map((vRow) => {
                    const item = filteredItems[vRow.index];
                    return (
                      <div
                        key={item.fileId}
                        style={{
                          position: "absolute",
                          top: 0,
                          left: 0,
                          width: "100%",
                          height: `${vRow.size}px`,
                          transform: `translateY(${vRow.start}px)`,
                        }}
                        className="grid grid-cols-[120px_minmax(180px,1.2fr)_110px_minmax(160px,1fr)_minmax(220px,1.5fr)] gap-2 items-center px-4 border-b border-border/60 hover:bg-subtle/40 text-xs"
                      >
                        <div>
                          {item.status === "ready" && (
                            <StatusChip tone="ready">
                              <CheckCircle2 className="w-3 h-3" /> Siap
                            </StatusChip>
                          )}
                          {item.status === "warning" && (
                            <StatusChip tone="warning">
                              <AlertTriangle className="w-3 h-3" /> Peringatan
                            </StatusChip>
                          )}
                          {item.status === "error" && (
                            <StatusChip tone="error">
                              <XCircle className="w-3 h-3" /> Gagal
                            </StatusChip>
                          )}
                          {item.status === "skipped" && (
                            <StatusChip tone="skipped">
                              <SkipForward className="w-3 h-3" /> Dilewati
                            </StatusChip>
                          )}
                        </div>

                        <div className="min-w-0" title={item.sourcePath}>
                          <div className="font-medium text-ink-primary truncate">
                            {item.fileName}
                          </div>
                          {item.relativeFolder && (
                            <div className="text-[11px] text-ink-muted truncate">
                              {item.relativeFolder}
                            </div>
                          )}
                        </div>

                        <div className="min-w-0">
                          <div className="font-mono text-ink-primary">
                            {item.hasPassword ? "••••••" : "(kosong)"}
                          </div>
                          <div className="text-[10px] text-ink-muted truncate">
                            {item.passwordSourceLabel}
                          </div>
                        </div>

                        <div
                          className="truncate font-mono text-[11px] text-ink-secondary"
                          title={item.outputPath ?? "-"}
                        >
                          {item.outputFileName ?? "-"}
                        </div>

                        <div className="min-w-0" title={item.message}>
                          <div className="truncate text-ink-primary">{item.message}</div>
                          {item.suggestion && (
                            <div className="truncate text-[11px] text-ink-muted">
                              {item.suggestion}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Footer */}
      <div className="flex flex-wrap items-center justify-between gap-3 pt-1 shrink-0">
        <div className="text-xs text-ink-muted">
          Simulasi selesai dalam {formatDuration(report.durationMs)} (tanpa menulis file). File
          berstatus Gagal/Dilewati otomatis tidak diproses.
        </div>
        <div className="flex items-center gap-2">
          <Button variant="secondary" onClick={onBack}>
            Kembali & Ubah
          </Button>
          <Button
            variant="primary"
            size="lg"
            icon={<Lock className="w-4 h-4" />}
            loading={starting}
            disabled={report.processableCount === 0 || report.trialLimited}
            onClick={onExecute}
          >
            {actionLabel} ({formatNumber(report.processableCount)} File)
          </Button>
        </div>
      </div>
    </div>
  );
};
