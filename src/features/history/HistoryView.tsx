import React, { useEffect, useState } from "react";
import { save } from "@tauri-apps/plugin-dialog";
import {
  Search,
  Download,
  RefreshCw,
  FileSpreadsheet,
  FileText,
  Eye,
  Lock,
  Unlock,
  ShieldCheck,
  HelpCircle,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { StatusChip } from "@/components/ui/StatusChip";
import { Dialog } from "@/components/ui/Dialog";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { useAppStore } from "@/stores/appStore";
import { ipc, parseAppError } from "@/lib/ipc/commands";
import {
  formatBytes,
  formatDuration,
  formatNumber,
  formatTimestamp,
} from "@/lib/format";
import type {
  AppError,
  AuditSessionDetail,
  AuditSessionSummary,
} from "@/lib/ipc/types";

export const HistoryView: React.FC = () => {
  const [sessions, setSessions] = useState<AuditSessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [kindFilter, setKindFilter] = useState<string>("all");
  const [detail, setDetail] = useState<AuditSessionDetail | null>(null);
  const [loadingDetail, setLoadingDetail] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const pushToast = useAppStore((s) => s.pushToast);
  const openHelp = useAppStore((s) => s.openHelp);

  const load = async (q = search, k = kindFilter) => {
    setLoading(true);
    setError(null);
    try {
      const list = await ipc.listAuditSessions(q || null, k);
      setSessions(list);
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    void load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [kindFilter]);

  const handleOpenDetail = async (sessionId: string) => {
    setLoadingDetail(true);
    setError(null);
    try {
      const d = await ipc.getAuditSessionDetail(sessionId);
      setDetail(d);
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setLoadingDetail(false);
    }
  };

  const handleExportSession = async (sessionId: string, format: "xlsx" | "csv") => {
    const ext = format;
    const outPath = await save({
      title: `Ekspor Audit Log Sesi (${ext.toUpperCase()})`,
      defaultPath: `Audit_KunciPDF_${sessionId.slice(0, 8)}.${ext}`,
      filters: [
        {
          name: format === "xlsx" ? "Excel Workbook" : "CSV",
          extensions: [ext],
        },
      ],
    });
    if (!outPath) return;
    try {
      await ipc.exportAuditSession(sessionId, format, outPath);
      pushToast({
        tone: "success",
        title: "Laporan audit diekspor",
        description: `Berhasil disimpan ke format .${ext} (password tersamar ****).`,
      });
    } catch (err) {
      setError(parseAppError(err));
    }
  };

  const handleExportAll = async (format: "xlsx" | "csv") => {
    const outPath = await save({
      title: `Ekspor Ringkasan Semua Riwayat (${format.toUpperCase()})`,
      defaultPath: `Ringkasan_Audit_KunciPDF.${format}`,
      filters: [
        {
          name: format === "xlsx" ? "Excel Workbook" : "CSV",
          extensions: [format],
        },
      ],
    });
    if (!outPath) return;
    try {
      await ipc.exportAllAuditSummary(format, outPath);
      pushToast({
        tone: "success",
        title: "Ringkasan audit diekspor",
        description: `Seluruh riwayat sesi berhasil disimpan ke .${format}.`,
      });
    } catch (err) {
      setError(parseAppError(err));
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <header className="px-6 py-3.5 bg-surface border-b border-border flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-ink-primary">
            Riwayat & Audit Log
          </h1>
          <p className="text-xs text-ink-muted">
            Catatan kepatuhan lokal setiap sesi pemrosesan. Password asli tidak pernah disimpan (selalu disamarkan ****).
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button
            variant="secondary"
            size="sm"
            icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
            disabled={sessions.length === 0}
            onClick={() => handleExportAll("xlsx")}
          >
            Ekspor Excel
          </Button>
          <Button
            variant="secondary"
            size="sm"
            icon={<FileText className="w-3.5 h-3.5" />}
            disabled={sessions.length === 0}
            onClick={() => handleExportAll("csv")}
          >
            Ekspor CSV
          </Button>
          <Button
            variant="ghost"
            size="sm"
            icon={<HelpCircle className="w-4 h-4" />}
            onClick={() => openHelp("context")}
          >
            Panduan
          </Button>
        </div>
      </header>

      <div className="flex-1 min-h-0 p-5 flex flex-col gap-3.5 overflow-hidden">
        <ErrorBanner error={error} onDismiss={() => setError(null)} />

        {/* Filter bar */}
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <div className="relative">
              <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                onKeyDown={(e) => e.key === "Enter" && void load(search, kindFilter)}
                placeholder="Cari ID sesi, operator, mode, folder..."
                className="h-9 pl-8 pr-3 w-72 rounded-md bg-surface border border-border-strong text-xs text-ink-primary placeholder:text-ink-muted focus:border-accent focus:outline-none"
              />
            </div>
            <Button
              variant="secondary"
              size="sm"
              onClick={() => void load(search, kindFilter)}
            >
              Cari
            </Button>
          </div>

          <div className="flex items-center gap-2">
            <select
              value={kindFilter}
              onChange={(e) => setKindFilter(e.target.value)}
              className="h-9 px-3 rounded-md bg-surface border border-border-strong text-xs text-ink-primary"
            >
              <option value="all">Semua Jenis Proses</option>
              <option value="lock">Kunci PDF</option>
              <option value="unlock">Buka Kunci</option>
            </select>
            <Button
              variant="ghost"
              size="sm"
              icon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={() => void load(search, kindFilter)}
            >
              Muat Ulang
            </Button>
          </div>
        </div>

        {/* Sessions table */}
        <div className="flex-1 min-h-0 bg-surface border border-border rounded-lg overflow-hidden shadow-card flex flex-col">
          <div className="grid grid-cols-[150px_100px_130px_120px_90px_160px_90px_130px] gap-2 px-4 py-2.5 text-[11px] font-semibold uppercase tracking-wider text-ink-muted border-b border-border bg-subtle/30">
            <div>Waktu</div>
            <div>Jenis</div>
            <div>Operator</div>
            <div>Mode / Password</div>
            <div>Durasi</div>
            <div>Hasil (OK / Gagal / Lewat)</div>
            <div>Status</div>
            <div className="text-right">Aksi</div>
          </div>

          <div className="flex-1 overflow-y-auto">
            {loading ? (
              <div className="p-8 text-center text-xs text-ink-muted">
                Memuat riwayat sesi...
              </div>
            ) : sessions.length === 0 ? (
              <div className="p-10 text-center">
                <ShieldCheck className="w-10 h-10 text-ink-muted/60 mx-auto mb-2" />
                <p className="text-sm font-medium text-ink-primary">
                  Belum ada riwayat proses
                </p>
                <p className="text-xs text-ink-muted mt-1">
                  Setiap sesi Kunci PDF atau Buka Kunci otomatis tercatat di sini untuk keperluan audit.
                </p>
              </div>
            ) : (
              sessions.map((s) => (
                <div
                  key={s.id}
                  className="grid grid-cols-[150px_100px_130px_120px_90px_160px_90px_130px] gap-2 items-center px-4 py-2.5 border-b border-border/60 hover:bg-subtle/40 text-xs"
                >
                  <div>
                    <div className="font-medium text-ink-primary tabular-nums">
                      {formatTimestamp(s.startedAt)}
                    </div>
                    <div className="text-[10px] font-mono text-ink-muted truncate">
                      {s.id.slice(0, 12)}
                    </div>
                  </div>

                  <div>
                    {s.kind === "unlock" ? (
                      <StatusChip tone="neutral">
                        <Unlock className="w-3 h-3" /> Buka
                      </StatusChip>
                    ) : (
                      <StatusChip tone="accent">
                        <Lock className="w-3 h-3" /> Kunci
                      </StatusChip>
                    )}
                  </div>

                  <div className="truncate text-ink-primary">{s.windowsUser}</div>

                  <div>
                    <div className="text-ink-primary font-medium">{s.passwordMode}</div>
                    <div className="font-mono text-[11px] text-ink-muted">****</div>
                  </div>

                  <div className="tabular-nums text-ink-secondary">
                    {formatDuration(s.durationMs)}
                  </div>

                  <div className="tabular-nums">
                    <span className="text-status-success font-semibold">
                      {formatNumber(s.success)}
                    </span>{" "}
                    /{" "}
                    <span className="text-status-danger font-semibold">
                      {formatNumber(s.failed)}
                    </span>{" "}
                    /{" "}
                    <span className="text-ink-muted">{formatNumber(s.skipped)}</span>
                  </div>

                  <div>
                    <StatusChip
                      tone={s.outcome === "completed" ? "ready" : "warning"}
                    >
                      {s.outcome === "completed" ? "Selesai" : "Batal"}
                    </StatusChip>
                  </div>

                  <div className="flex items-center justify-end gap-1">
                    <Button
                      variant="ghost"
                      size="sm"
                      icon={<Eye className="w-3.5 h-3.5" />}
                      loading={loadingDetail}
                      onClick={() => handleOpenDetail(s.id)}
                    >
                      Detail
                    </Button>
                    <button
                      type="button"
                      title="Ekspor Excel sesi ini"
                      onClick={() => handleExportSession(s.id, "xlsx")}
                      className="p-1.5 rounded text-ink-secondary hover:text-accent hover:bg-subtle"
                    >
                      <Download className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))
            )}
          </div>
        </div>
      </div>

      {/* Session Detail Modal */}
      <Dialog
        open={!!detail}
        title="Detail Sesi Audit"
        subtitle={
          detail
            ? `ID ${detail.session.id} • Operator: ${detail.session.windowsUser} • Password: ****`
            : undefined
        }
        onClose={() => setDetail(null)}
        maxWidthClass="max-w-4xl"
        footer={
          detail && (
            <>
              <Button
                variant="secondary"
                size="sm"
                icon={<FileText className="w-3.5 h-3.5" />}
                onClick={() => handleExportSession(detail.session.id, "csv")}
              >
                Ekspor CSV
              </Button>
              <Button
                variant="primary"
                size="sm"
                icon={<FileSpreadsheet className="w-3.5 h-3.5" />}
                onClick={() => handleExportSession(detail.session.id, "xlsx")}
              >
                Ekspor Excel (.xlsx)
              </Button>
            </>
          )
        }
      >
        {detail && (
          <div className="space-y-3 text-xs">
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5 p-3 rounded-md bg-subtle/60 border border-border">
              <div>
                <div className="text-ink-muted">Waktu Mulai</div>
                <div className="font-medium text-ink-primary">
                  {formatTimestamp(detail.session.startedAt)}
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Mode / Sumber</div>
                <div className="font-medium text-ink-primary">
                  {detail.session.passwordMode} ({detail.session.passwordSource})
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Durasi</div>
                <div className="font-medium text-ink-primary tabular-nums">
                  {formatDuration(detail.session.durationMs)}
                </div>
              </div>
              <div>
                <div className="text-ink-muted">Berhasil / Gagal / Lewat</div>
                <div className="font-medium text-ink-primary tabular-nums">
                  {detail.session.success} / {detail.session.failed} / {detail.session.skipped}
                </div>
              </div>
            </div>

            <div className="border border-border rounded-md overflow-hidden">
              <div className="grid grid-cols-[100px_1fr_90px_1fr] gap-2 px-3 py-2 bg-subtle/40 font-semibold text-ink-muted border-b border-border">
                <div>Status</div>
                <div>File Asal</div>
                <div className="text-right">Ukuran</div>
                <div>Keterangan</div>
              </div>
              <div className="max-h-80 overflow-y-auto divide-y divide-border/60">
                {detail.files.map((f) => (
                  <div
                    key={f.id}
                    className="grid grid-cols-[100px_1fr_90px_1fr] gap-2 px-3 py-2 items-center"
                  >
                    <div>
                      <StatusChip
                        tone={
                          f.status === "success"
                            ? "ready"
                            : f.status === "skipped"
                              ? "skipped"
                              : "error"
                        }
                      >
                        {f.status === "success"
                          ? "Berhasil"
                          : f.status === "skipped"
                            ? "Dilewati"
                            : "Gagal"}
                      </StatusChip>
                    </div>
                    <div className="truncate font-mono text-[11px]" title={f.sourcePath}>
                      {f.sourcePath}
                    </div>
                    <div className="text-right tabular-nums text-ink-secondary">
                      {formatBytes(f.sizeBytes)}
                    </div>
                    <div className="text-ink-secondary">{f.message}</div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </Dialog>
    </div>
  );
};
