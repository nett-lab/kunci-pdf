import React, { useState } from "react";
import { HelpCircle } from "lucide-react";
import { Stepper, type StepDef } from "@/components/layout/Stepper";
import { Button } from "@/components/ui/Button";
import { FileInputStep } from "./Step1Input";
import { Step2Security } from "./Step2Security";
import { SimulationStep } from "./Step3Simulation";
import { ExecutionStep } from "./Step4Execution";
import { useLockStore } from "@/stores/lockStore";
import { useAppStore } from "@/stores/appStore";
import { ipc, parseAppError } from "@/lib/ipc/commands";
import { ErrorBanner } from "@/components/ui/ErrorBanner";
import type { AppError } from "@/lib/ipc/types";

const LOCK_STEPS: StepDef[] = [
  { number: 1, label: "Pilih File PDF" },
  { number: 2, label: "Password & Izin" },
  { number: 3, label: "Simulasi" },
  { number: 4, label: "Proses Enkripsi" },
];

export const LockWorkspace: React.FC = () => {
  const {
    step,
    files,
    totalSizeBytes,
    includeSubfolders,
    scanning,
    passwordMode,
    excelPreview,
    matchMode,
    algorithm,
    permissions,
    output,
    autoVerify,
    simulation,
    activeSessionId,
    progress,
    setStep,
    setIncludeSubfolders,
    setScanning,
    addScannedFiles,
    removeFile,
    clearFiles,
    setSimulating,
    setSimulation,
    setActiveSession,
    setProgress,
    resetForNewBatch,
  } = useLockStore();

  const pushToast = useAppStore((s) => s.pushToast);
  const openHelp = useAppStore((s) => s.openHelp);
  const [starting, setStarting] = useState(false);
  const [error, setError] = useState<AppError | null>(null);

  const isRunning =
    step === 4 &&
    (progress?.phase === "running" ||
      progress?.phase === "paused" ||
      progress?.phase === "cancelling");

  const runSimulation = async () => {
    setError(null);
    setSimulating(true);
    try {
      const report = await ipc.simulateLockBatch({
        files,
        passwordMode,
        matchMode,
        algorithm,
        permissions,
        output,
        autoVerify,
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

  const startExecution = async () => {
    if (!simulation) return;
    setError(null);
    setStarting(true);
    try {
      const sid = await ipc.startLockBatch(simulation.planId, (ev) => {
        setProgress(ev);
        if (ev.phase === "completed") {
          pushToast({
            tone: "success",
            title: "Enkripsi massal selesai",
            description: `${ev.success} file berhasil dikunci dengan aman.`,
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
            Kunci PDF (Enkripsi Massal)
          </h1>
          <p className="text-xs text-ink-muted">
            Enkripsi dokumen PDF lokal AES-256 tanpa unggah ke internet.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-3">
          <Stepper
            steps={LOCK_STEPS}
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
            title="Tarik & lepas file PDF atau folder ke area ini"
            subtitle="Mendukung ratusan hingga ribuan file PDF sekaligus tanpa membuat aplikasi lambat."
            files={files}
            totalSizeBytes={totalSizeBytes}
            includeSubfolders={includeSubfolders}
            scanning={scanning}
            excludeDir={output.outputDir}
            onToggleSubfolders={setIncludeSubfolders}
            onSetScanning={setScanning}
            onAddFiles={addScannedFiles}
            onRemoveFile={removeFile}
            onClearFiles={clearFiles}
            onNext={() => setStep(2)}
            nextLabel="Lanjut: Atur Password & Izin"
          />
        )}

        {step === 2 && (
          <Step2Security
            onBack={() => setStep(1)}
            onSimulate={runSimulation}
          />
        )}

        {step === 3 && (
          <SimulationStep
            report={simulation}
            actionLabel="Mulai Kunci PDF"
            starting={starting}
            onBack={() => setStep(2)}
            onExecute={startExecution}
          />
        )}

        {step === 4 && (
          <ExecutionStep
            modeLabel="enkripsi PDF"
            outputDir={output.outputDir}
            progress={progress}
            onPause={() => activeSessionId && void ipc.pauseBatch(activeSessionId)}
            onResume={() => activeSessionId && void ipc.resumeBatch(activeSessionId)}
            onCancel={() => activeSessionId && void ipc.cancelBatch(activeSessionId)}
            onNewBatch={() => {
              void ipc.clearSessionSecrets();
              resetForNewBatch();
            }}
          />
        )}
      </div>
    </div>
  );
};
