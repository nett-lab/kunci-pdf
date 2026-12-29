import React, { useEffect, useRef, useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import { useVirtualizer } from "@tanstack/react-virtual";
import {
  FilePlus2,
  FolderOpen,
  Trash2,
  FileText,
  X,
  UploadCloud,
  Search,
} from "lucide-react";
import { Button } from "@/components/ui/Button";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { ipc, parseAppError } from "@/lib/ipc/commands";
import { formatBytes, formatNumber } from "@/lib/format";
import type { AppError, ScannedFile } from "@/lib/ipc/types";
import clsx from "clsx";

interface FileInputStepProps {
  title: string;
  subtitle: string;
  files: ScannedFile[];
  totalSizeBytes: number;
  includeSubfolders: boolean;
  scanning: boolean;
  excludeDir?: string;
  onToggleSubfolders: (v: boolean) => void;
  onSetScanning: (v: boolean) => void;
  onAddFiles: (files: ScannedFile[], skippedNonPdf: number) => void;
  onRemoveFile: (id: string) => void;
  onClearFiles: () => void;
  onNext: () => void;
  nextLabel: string;
}

export const FileInputStep: React.FC<FileInputStepProps> = ({
  title,
  subtitle,
  files,
  totalSizeBytes,
  includeSubfolders,
  scanning,
  excludeDir,
  onToggleSubfolders,
  onSetScanning,
  onAddFiles,
  onRemoveFile,
  onClearFiles,
  onNext,
  nextLabel,
}) => {
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState<AppError | null>(null);
  const [query, setQuery] = useState("");
  const scrollRef = useRef<HTMLDivElement | null>(null);

  const runScan = async (paths: string[]) => {
    if (paths.length === 0) return;
    setError(null);
    onSetScanning(true);
    try {
      const res = await ipc.scanPaths(paths, includeSubfolders, excludeDir || null);
      if (res.files.length === 0) {
        setError({
          code: "NO_PDF_FOUND",
          message: "Tidak ada file PDF yang ditemukan pada pilihan Anda.",
          suggestion:
            "Pastikan folder berisi file berekstensi .pdf atau aktifkan opsi 'Sertakan subfolder'.",
        });
      } else {
        onAddFiles(res.files, res.skippedNonPdf);
      }
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      onSetScanning(false);
    }
  };

  useEffect(() => {
    let unlisten: (() => void) | undefined;
    let active = true;

    getCurrentWebview()
      .onDragDropEvent((event) => {
        if (!active) return;
        if (event.payload.type === "over") {
          setDragging(true);
        } else if (event.payload.type === "leave") {
          setDragging(false);
        } else if (event.payload.type === "drop") {
          setDragging(false);
          if (event.payload.paths && event.payload.paths.length > 0) {
            void runScan(event.payload.paths);
          }
        }
      })
      .then((fn) => {
        if (active) unlisten = fn;
        else fn();
      })
      .catch(() => {
        // running outside Tauri webview (e.g. unit test)
      });

    return () => {
      active = false;
      unlisten?.();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [includeSubfolders, excludeDir]);

  const handlePickFiles = async () => {
    const selected = await open({
      multiple: true,
      title: "Pilih File PDF",
      filters: [{ name: "Dokumen PDF", extensions: ["pdf"] }],
    });
    if (!selected) return;
    const paths = Array.isArray(selected) ? selected : [selected];
    await runScan(paths);
  };

  const handlePickFolder = async () => {
    const selected = await open({
      directory: true,
      multiple: false,
      title: "Pilih Folder Berisi PDF",
    });
    if (!selected || Array.isArray(selected)) return;
    await runScan([selected]);
  };

  const filtered = query.trim()
    ? files.filter(
        (f) =>
          f.fileName.toLowerCase().includes(query.trim().toLowerCase()) ||
          f.relativeFolder.toLowerCase().includes(query.trim().toLowerCase())
      )
    : files;

  const rowVirtualizer = useVirtualizer({
    count: filtered.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => 40,
    overscan: 12,
  });

  return (
    <div className="flex flex-col h-full gap-4 min-h-0">
      <ErrorBanner error={error} onDismiss={() => setError(null)} />

      {/* Drop zone */}
      <div
        className={clsx(
          "rounded-lg border-2 border-dashed p-5 transition-colors bg-surface",
          dragging
            ? "border-accent bg-accent-soft/50"
            : "border-border-strong hover:border-accent/60"
        )}
      >
        <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
          <div className="flex items-start gap-3.5">
            <div className="w-10 h-10 rounded-lg bg-accent-soft text-accent flex items-center justify-center shrink-0">
              <UploadCloud className="w-5 h-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-ink-primary">{title}</h2>
              <p className="text-xs text-ink-secondary mt-0.5">{subtitle}</p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2 shrink-0">
            <Button
              variant="primary"
              icon={<FilePlus2 className="w-4 h-4" />}
              loading={scanning}
              onClick={handlePickFiles}
            >
              Pilih File PDF
            </Button>
            <Button
              variant="secondary"
              icon={<FolderOpen className="w-4 h-4" />}
              loading={scanning}
              onClick={handlePickFolder}
            >
              Pilih Folder
            </Button>
          </div>
        </div>

        <div className="mt-3.5 pt-3 border-t border-border flex flex-wrap items-center justify-between gap-3">
          <label className="inline-flex items-center gap-2 text-xs text-ink-secondary cursor-pointer select-none">
            <input
              type="checkbox"
              checked={includeSubfolders}
              onChange={(e) => onToggleSubfolders(e.target.checked)}
              className="w-4 h-4 rounded border-border-strong text-accent focus:ring-accent"
            />
            <span>Sertakan subfolder (pindai secara rekursif)</span>
          </label>
          <span className="text-xs text-ink-muted">
            File asli hanya dibaca (Read-Only) dan tidak pernah diubah.
          </span>
        </div>
      </div>

      {/* File list container */}
      <div className="flex-1 min-h-0 flex flex-col bg-surface border border-border rounded-lg overflow-hidden shadow-card">
        <div className="px-4 py-2.5 border-b border-border flex flex-wrap items-center justify-between gap-3 bg-subtle/40">
          <div className="flex items-center gap-3 text-xs">
            <span className="font-semibold text-ink-primary tabular-nums">
              {formatNumber(files.length)} file PDF
            </span>
            <span className="text-ink-muted">•</span>
            <span className="text-ink-secondary tabular-nums">
              Total {formatBytes(totalSizeBytes)}
            </span>
          </div>

          <div className="flex items-center gap-2">
            {files.length > 0 && (
              <>
                <div className="relative">
                  <Search className="w-3.5 h-3.5 text-ink-muted absolute left-2.5 top-1/2 -translate-y-1/2" />
                  <input
                    type="text"
                    value={query}
                    onChange={(e) => setQuery(e.target.value)}
                    placeholder="Cari nama file..."
                    className="h-8 pl-8 pr-3 w-48 rounded-md bg-surface border border-border-strong text-xs text-ink-primary placeholder:text-ink-muted focus:border-accent focus:outline-none"
                  />
                </div>
                <Button
                  variant="ghost"
                  size="sm"
                  icon={<Trash2 className="w-3.5 h-3.5" />}
                  onClick={onClearFiles}
                >
                  Hapus Semua
                </Button>
              </>
            )}
          </div>
        </div>

        {files.length === 0 ? (
          <div className="flex-1 flex flex-col items-center justify-center p-8 text-center">
            <FileText className="w-10 h-10 text-ink-muted/60 mb-2.5" />
            <p className="text-sm font-medium text-ink-primary">
              Belum ada file PDF dalam antrean
            </p>
            <p className="text-xs text-ink-muted mt-1 max-w-md">
              Tarik dan lepas file atau folder PDF ke kotak di atas, atau gunakan tombol Pilih File PDF / Pilih Folder.
            </p>
          </div>
        ) : (
          <>
            <div className="grid grid-cols-[1fr_200px_96px_44px] gap-2 px-4 py-2 text-[11px] font-semibold uppercase tracking-wider text-ink-muted border-b border-border bg-subtle/20">
              <div>Nama File</div>
              <div>Subfolder</div>
              <div className="text-right">Ukuran</div>
              <div />
            </div>
            <div ref={scrollRef} className="flex-1 overflow-y-auto">
              <div
                style={{
                  height: `${rowVirtualizer.getTotalSize()}px`,
                  position: "relative",
                  width: "100%",
                }}
              >
                {rowVirtualizer.getVirtualItems().map((vRow) => {
                  const file = filtered[vRow.index];
                  return (
                    <div
                      key={file.id}
                      style={{
                        position: "absolute",
                        top: 0,
                        left: 0,
                        width: "100%",
                        height: `${vRow.size}px`,
                        transform: `translateY(${vRow.start}px)`,
                      }}
                      className="grid grid-cols-[1fr_200px_96px_44px] gap-2 items-center px-4 border-b border-border/60 hover:bg-subtle/40 text-xs"
                    >
                      <div
                        className="flex items-center gap-2 min-w-0"
                        title={file.path}
                      >
                        <FileText className="w-3.5 h-3.5 text-accent shrink-0" />
                        <span className="truncate font-medium text-ink-primary">
                          {file.fileName}
                        </span>
                      </div>
                      <div
                        className="truncate text-ink-muted"
                        title={file.relativeFolder || "(Folder utama)"}
                      >
                        {file.relativeFolder || "-"}
                      </div>
                      <div className="text-right text-ink-secondary tabular-nums">
                        {formatBytes(file.sizeBytes)}
                      </div>
                      <div className="flex justify-end">
                        <button
                          type="button"
                          onClick={() => onRemoveFile(file.id)}
                          aria-label={`Hapus ${file.fileName}`}
                          className="p-1 rounded text-ink-muted hover:text-status-danger hover:bg-status-dangerSoft"
                        >
                          <X className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          </>
        )}
      </div>

      {/* Footer actions */}
      <div className="flex items-center justify-between pt-1 shrink-0">
        <span className="text-xs text-ink-muted">
          {files.length > 0
            ? `${formatNumber(files.length)} file siap dikonfigurasi`
            : "Tambahkan minimal 1 file PDF untuk melanjutkan"}
        </span>
        <Button
          variant="primary"
          size="lg"
          disabled={files.length === 0 || scanning}
          onClick={onNext}
        >
          {nextLabel}
        </Button>
      </div>
    </div>
  );
};
