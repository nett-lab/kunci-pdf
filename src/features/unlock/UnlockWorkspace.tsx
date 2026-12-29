import React, { useState } from "react";
import { open } from "@tauri-apps/plugin-dialog";
import { FileSpreadsheet, FolderOpen, KeyRound, Upload, CheckCircle2, HelpCircle } from "lucide-react";
import { Stepper, type StepDef } from "@/components/layout/Stepper";
import { FileInputStep } from "@/features/lock/Step1Input";
import { SimulationStep } from "@/features/lock/Step3Simulation";
import { ExecutionStep } from "@/features/lock/Step4Execution";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { PasswordInput } from "@/components/ui/PasswordInput";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import { useUnlockStore } from "@/stores/unlockStore";
import { useAppStore } from "@/stores/appStore";
import { ipc, parseAppError } from "@/lib/ipc/commands";
import { formatNumber, previewOutputName } from "@/lib/format";
import type { AppError, ConflictPolicy, MatchMode } from "@/lib/ipc/types";
import clsx from "clsx";

const UNLOCK_STEPS: StepDef[] = [
  { number: 1, label: "Pilih File Terkunci" },
  { number: 2, label: "Password & Output" },
  { number: 3, label: "Simulasi" },
  { number: 4, label: "Proses Buka Kunci" },
];

export const UnlockWorkspace: React.FC = () => {
  const {
    step,
    files,
    totalSizeBytes,
    includeSubfolders,
    scanning,
    passwordMode,
    excelPreview,
    matchMode,
    output,
    simulating,
    simulation,
    activeSessionId,
    progress,
    setStep,
    setIncludeSubfolders,
    setScanning,
    addScannedFiles,
    removeFile,
    clearFiles,
    setPasswordMode,
    setExcelPreview,
    setMatchMode,
    setOutput,
    setSimulating,
    setSimulation,
    setActiveSession,
    setProgress,
    reset,
  } = useUnlockStore();

  const pushToast = useAppStore((s) => s.pushToast);
  const openHelp = useAppStore((s) => s.openHelp);
  const [globalPw, setGlobalPw] = useState("");
  const [busyExcel, setBusyExcel] = useState(false);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const isRunning =
    step === 4 &&
    (progress?.phase === "running" ||
      progress?.phase === "paused" ||
      progress?.phase === "cancelling");

  const handleImportExcel = async () => {
    setError(null);
    const selected = await open({
      multiple: false,
      title: "Pilih File Excel / CSV Password",
      filters: [{ name: "Excel / CSV", extensions: ["xlsx", "xls", "ods", "csv"] }],
    });
    if (!selected || Array.isArray(selected)) return;
    setBusyExcel(true);
    try {
      const preview = await ipc.importExcelMapping(selected);
      setExcelPreview(preview);
      pushToast({
        tone: "success",
        title: "File Excel berhasil dimuat",
        description: `${formatNumber(preview.rowCount)} baris password siap dicocokkan.`,
      });
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setBusyExcel(false);
    }
  };

  const handlePickOutput = async () => {
    const dir = await open({
      directory: true,
      multiple: false,
      title: "Pilih Folder Output PDF Terbuka",
    });
    if (dir && !Array.isArray(dir)) {
      setOutput({ outputDir: dir });
    }
  };

  const handleSimulate = async () => {
    setError(null);
    if (!output.outputDir.trim()) {
      setError({
        code: "OUTPUT_REQUIRED",
        message: "Folder output belum dipilih.",
        suggestion: "Pilih folder tujuan penyimpanan PDF hasil dekripsi.",
      });
      return;
    }

    if (passwordMode === "global") {
      if (!globalPw) {
        setError({
          code: "EMPTY_PASSWORD",
          message: "Masukkan password yang digunakan untuk membuka file PDF.",
          suggestion: "KunciPDF memerlukan password yang sah untuk membuka proteksi dokumen.",
        });
        return;
      }
      await ipc.setGlobalPasswords(globalPw, null);
      setGlobalPw("");
    } else if (!excelPreview) {
      setError({
        code: "EXCEL_REQUIRED",
        message: "File Excel/CSV pemetaan password belum dipilih.",
        suggestion: "Impor file Excel atau Master Password Vault terlebih dahulu.",
      });
      return;
    }

    setSimulating(true);
    try {
      const report = await ipc.simulateUnlockBatch({
        files,
        passwordMode,
        matchMode,
        output,
        excelSourceName: excelPreview?.fileName ?? null,
      });
      setSimulation(report);
      setStep(3);
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setSimulating(false);
    }
  };

  const handleExecute = async () => {
    if (!simulation) return;
    setError(null);
    setStarting(true);
    try {
      const sid = await ipc.startUnlockBatch(simulation.planId, (ev) => {
        setProgress(ev);
        if (ev.phase === "completed") {
          pushToast({
            tone: "success",
            title: "Proses Buka Kunci selesai",
            description: `${ev.success} file PDF berhasil dibuka proteksinya.`,
          });
        }
      });
      setActiveSession(sid);
      setStep(4);
    } catch (err) {
      setError(parseAppError(err));
    } finally {
      setStarting(false);
    }
  };

  return (
    <div className="flex flex-col h-full min-h-0">
      <header className="px-6 py-3.5 bg-surface border-b border-border flex flex-wrap items-center justify-between gap-3 shrink-0">
        <div>
          <h1 className="text-base font-semibold text-ink-primary">
            Buka Kunci (Batch Unlock PDF)
          </h1>
          <p className="text-xs text-ink-muted">
            Hapus proteksi password banyak PDF sekaligus menggunakan password sah atau daftar Excel.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Stepper
            steps={UNLOCK_STEPS}
            current={step}
            disabledNavigation={isRunning}
            onSelect={(s) => setStep(s)}
          />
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

      <div className="flex-1 min-h-0 p-5 flex flex-col gap-3 overflow-hidden">
        {error && <ErrorBanner error={error} onDismiss={() => setError(null)} />}

        {step === 1 && (
          <FileInputStep
            title="Pilih atau tarik file PDF terkunci ke area ini"
            subtitle="File sumber asli tidak diubah; salinan tanpa proteksi akan ditulis ke folder output."
            files={files}
            totalSizeBytes={totalSizeBytes}
            includeSubfolders={includeSubfolders}
            scanning={scanning}
            excludeDir={output.outputDir}
            onToggleSubfolders={setIncludeSubfolders}
            onSetScanning={setScanning}
            onAddFiles={(f) => addScannedFiles(f)}
            onRemoveFile={removeFile}
            onClearFiles={clearFiles}
            onNext={() => setStep(2)}
            nextLabel="Lanjut: Masukkan Password"
          />
        )}

        {step === 2 && (
          <div className="flex flex-col h-full min-h-0 gap-4">
            <div className="flex-1 overflow-y-auto pr-1 space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPasswordMode("global")}
                  className={clsx(
                    "text-left p-3.5 rounded-lg border transition-colors",
                    passwordMode === "global"
                      ? "bg-accent-soft/70 border-accent"
                      : "bg-surface border-border hover:border-border-strong"
                  )}
                >
                  <div className="flex items-center gap-2 font-semibold text-sm text-ink-primary">
                    <KeyRound className="w-4 h-4 text-accent" />
                    <span>Satu Password untuk Semua</span>
                  </div>
                  <p className="text-xs text-ink-secondary mt-1">
                    Cocok jika seluruh PDF terkunci menggunakan password yang sama.
                  </p>
                </button>
                <button
                  type="button"
                  onClick={() => setPasswordMode("excel")}
                  className={clsx(
                    "text-left p-3.5 rounded-lg border transition-colors",
                    passwordMode === "excel"
                      ? "bg-accent-soft/70 border-accent"
                      : "bg-surface border-border hover:border-border-strong"
                  )}
                >
                  <div className="flex items-center gap-2 font-semibold text-sm text-ink-primary">
                    <FileSpreadsheet className="w-4 h-4 text-accent" />
                    <span>Daftar Password dari Excel / CSV</span>
                  </div>
                  <p className="text-xs text-ink-secondary mt-1">
                    Cocok jika setiap file PDF memiliki password berbeda.
                  </p>
                </button>
              </div>

              {passwordMode === "global" ? (
                <Card
                  title="Password Pembuka PDF"
                  subtitle="Masukkan password saat ini yang mengunci dokumen PDF Anda."
                >
                  <div className="max-w-md">
                    <label
                      htmlFor="unlock-global-pw"
                      className="block text-xs font-medium text-ink-secondary mb-1.5"
                    >
                      Password PDF
                    </label>
                    <PasswordInput
                      id="unlock-global-pw"
                      value={globalPw}
                      onChange={setGlobalPw}
                      placeholder="Masukkan password buka PDF"
                    />
                  </div>
                </Card>
              ) : (
                <Card
                  title="Impor Daftar Password Excel / CSV"
                  subtitle="Pilih file pemetaan yang berisi Nama_File_PDF dan Password_Buka."
                >
                  <div className="space-y-3">
                    <Button
                      variant="primary"
                      icon={<Upload className="w-4 h-4" />}
                      loading={busyExcel}
                      onClick={handleImportExcel}
                    >
                      Impor Excel / CSV
                    </Button>
                    {excelPreview && (
                      <div className="p-3 rounded-md bg-subtle/60 border border-border text-xs flex items-center gap-2">
                        <CheckCircle2 className="w-4 h-4 text-status-success shrink-0" />
                        <span>
                          <strong>{excelPreview.fileName}</strong> ({formatNumber(excelPreview.rowCount)} baris dimuat)
                        </span>
                      </div>
                    )}
                    <div className="flex flex-wrap items-center gap-2 text-xs">
                      <span className="text-ink-secondary font-medium">Mode pencocokan:</span>
                      {(
                        [
                          { id: "exact", label: "Tepat" },
                          { id: "prefix", label: "Awalan" },
                          { id: "keyword", label: "Kata Kunci" },
                        ] as { id: MatchMode; label: string }[]
                      ).map((m) => (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => setMatchMode(m.id)}
                          className={clsx(
                            "h-7 px-2.5 rounded border text-xs font-medium",
                            matchMode === m.id
                              ? "bg-accent-soft border-accent text-accent"
                              : "bg-surface border-border-strong text-ink-secondary"
                          )}
                        >
                          {m.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </Card>
              )}

              <Card title="Folder Output & Penamaan File">
                <div className="space-y-3.5">
                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={output.outputDir}
                      onChange={(e) => setOutput({ outputDir: e.target.value })}
                      placeholder="Pilih folder penyimpanan hasil..."
                      className="flex-1 h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary"
                    />
                    <Button
                      variant="secondary"
                      icon={<FolderOpen className="w-4 h-4" />}
                      onClick={handlePickOutput}
                    >
                      Pilih Folder
                    </Button>
                  </div>

                  <div className="grid grid-cols-1 md:grid-cols-3 gap-3 items-end">
                    <div>
                      <label className="block text-xs font-medium text-ink-secondary mb-1">
                        Awalan
                      </label>
                      <input
                        type="text"
                        value={output.prefix}
                        onChange={(e) => setOutput({ prefix: e.target.value })}
                        className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary"
                      />
                    </div>
                    <div>
                      <label className="block text-xs font-medium text-ink-secondary mb-1">
                        Akhiran
                      </label>
                      <input
                        type="text"
                        value={output.suffix}
                        onChange={(e) => setOutput({ suffix: e.target.value })}
                        className="w-full h-9 px-3 rounded-md bg-surface border border-border-strong text-sm text-ink-primary"
                      />
                    </div>
                    <div className="p-2.5 rounded-md bg-subtle/60 border border-border text-xs font-mono truncate">
                      {previewOutputName(
                        files[0]?.fileName ?? "Dokumen.pdf",
                        output.prefix,
                        output.suffix
                      )}
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3 pt-2 border-t border-border text-xs">
                    <label className="inline-flex items-center gap-2 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={output.preserveSubfolders}
                        onChange={(e) => setOutput({ preserveSubfolders: e.target.checked })}
                      />
                      <span>Pertahankan struktur subfolder</span>
                    </label>
                    <div className="flex items-center gap-2">
                      <span className="text-ink-secondary">Konflik:</span>
                      {(
                        [
                          { id: "auto_rename", label: "Beri Nomor" },
                          { id: "skip", label: "Lewati" },
                          { id: "overwrite", label: "Timpa" },
                        ] as { id: ConflictPolicy; label: string }[]
                      ).map((c) => (
                        <button
                          key={c.id}
                          type="button"
                          onClick={() => setOutput({ conflictPolicy: c.id })}
                          className={clsx(
                            "h-7 px-2.5 rounded border text-xs font-medium",
                            output.conflictPolicy === c.id
                              ? "bg-accent-soft border-accent text-accent"
                              : "bg-surface border-border-strong text-ink-secondary"
                          )}
                        >
                          {c.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>
              </Card>
            </div>

            <div className="flex items-center justify-between pt-2 border-t border-border shrink-0">
              <Button variant="secondary" onClick={() => setStep(1)}>
                Kembali
              </Button>
              <Button
                variant="primary"
                size="lg"
                loading={simulating}
                onClick={handleSimulate}
              >
                Jalankan Simulasi Buka Kunci
              </Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <SimulationStep
            report={simulation}
            actionLabel="Mulai Buka Kunci"
            starting={starting}
            onBack={() => setStep(2)}
            onExecute={handleExecute}
          />
        )}

        {step === 4 && (
          <ExecutionStep
            modeLabel="buka kunci PDF"
            outputDir={output.outputDir}
            progress={progress}
            onPause={() => activeSessionId && void ipc.pauseBatch(activeSessionId)}
            onResume={() => activeSessionId && void ipc.resumeBatch(activeSessionId)}
            onCancel={() => activeSessionId && void ipc.cancelBatch(activeSessionId)}
            onNewBatch={() => {
              void ipc.clearSessionSecrets();
              reset();
            }}
          />
        )}
      </div>
    </div>
  );
};
