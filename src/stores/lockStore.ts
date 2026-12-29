import { create } from "zustand";
import type {
  BatchProgressEvent,
  ConflictPolicy,
  EncryptionAlgorithm,
  ExcelPreview,
  GeneratedPasswordsSummary,
  MatchMode,
  OutputConfig,
  PasswordMode,
  PdfPermissionsConfig,
  PresetConfig,
  ScannedFile,
  SimulationReport,
} from "@/lib/ipc/types";

export type LockStep = 1 | 2 | 3 | 4;

interface LockStoreState {
  step: LockStep;
  // Step 1
  files: ScannedFile[];
  totalSizeBytes: number;
  skippedNonPdf: number;
  includeSubfolders: boolean;
  scanning: boolean;

  // Step 2
  passwordMode: PasswordMode;
  globalPasswordSet: boolean;
  excelPreview: ExcelPreview | null;
  matchMode: MatchMode;
  generatedSummary: GeneratedPasswordsSummary | null;
  algorithm: EncryptionAlgorithm;
  permissions: PdfPermissionsConfig;
  output: OutputConfig;
  autoVerify: boolean;

  // Step 3
  simulating: boolean;
  simulation: SimulationReport | null;

  // Step 4
  activeSessionId: string | null;
  progress: BatchProgressEvent | null;

  // Actions
  setStep: (step: LockStep) => void;
  setIncludeSubfolders: (v: boolean) => void;
  setScanning: (v: boolean) => void;
  addScannedFiles: (files: ScannedFile[], skippedNonPdf: number) => void;
  removeFile: (id: string) => void;
  clearFiles: () => void;

  setPasswordMode: (mode: PasswordMode) => void;
  setGlobalPasswordSet: (v: boolean) => void;
  setExcelPreview: (preview: ExcelPreview | null) => void;
  setMatchMode: (mode: MatchMode) => void;
  setGeneratedSummary: (summary: GeneratedPasswordsSummary | null) => void;
  setAlgorithm: (alg: EncryptionAlgorithm) => void;
  setPermissions: (patch: Partial<PdfPermissionsConfig>) => void;
  setOutput: (patch: Partial<OutputConfig>) => void;
  setAutoVerify: (v: boolean) => void;

  setSimulating: (v: boolean) => void;
  setSimulation: (report: SimulationReport | null) => void;

  setActiveSession: (sessionId: string | null) => void;
  setProgress: (progress: BatchProgressEvent | null) => void;

  applyPreset: (cfg: PresetConfig) => void;
  toPresetConfig: () => PresetConfig;
  resetForNewBatch: () => void;
}

const DEFAULT_OUTPUT: OutputConfig = {
  outputDir: "",
  preserveSubfolders: true,
  prefix: "",
  suffix: "_LOCKED",
  conflictPolicy: "auto_rename",
};

const DEFAULT_PERMS: PdfPermissionsConfig = {
  print: "allow",
  blockCopy: false,
  blockEdit: false,
};

export const useLockStore = create<LockStoreState>((set, get) => ({
  step: 1,
  files: [],
  totalSizeBytes: 0,
  skippedNonPdf: 0,
  includeSubfolders: true,
  scanning: false,

  passwordMode: "global",
  globalPasswordSet: false,
  excelPreview: null,
  matchMode: "exact",
  generatedSummary: null,
  algorithm: "aes256",
  permissions: { ...DEFAULT_PERMS },
  output: { ...DEFAULT_OUTPUT },
  autoVerify: true,

  simulating: false,
  simulation: null,

  activeSessionId: null,
  progress: null,

  setStep: (step) => set({ step }),
  setIncludeSubfolders: (v) => set({ includeSubfolders: v }),
  setScanning: (v) => set({ scanning: v }),

  addScannedFiles: (incoming, skippedNonPdf) =>
    set((s) => {
      const existing = new Set(s.files.map((f) => f.path.toLowerCase()));
      const merged = [...s.files];
      for (const f of incoming) {
        if (!existing.has(f.path.toLowerCase())) {
          existing.add(f.path.toLowerCase());
          merged.push(f);
        }
      }
      const totalSizeBytes = merged.reduce((acc, f) => acc + f.sizeBytes, 0);
      // Suggest default output dir beside first file's folder if none set yet
      let nextOutput = s.output;
      if (!s.output.outputDir && merged.length > 0 && merged[0].rootFolder) {
        nextOutput = {
          ...s.output,
          outputDir: `${merged[0].rootFolder}\\KunciPDF_Output`,
        };
      }
      return {
        files: merged,
        totalSizeBytes,
        skippedNonPdf: s.skippedNonPdf + skippedNonPdf,
        output: nextOutput,
        simulation: null,
      };
    }),

  removeFile: (id) =>
    set((s) => {
      const next = s.files.filter((f) => f.id !== id);
      return {
        files: next,
        totalSizeBytes: next.reduce((acc, f) => acc + f.sizeBytes, 0),
        simulation: null,
      };
    }),

  clearFiles: () =>
    set({
      files: [],
      totalSizeBytes: 0,
      skippedNonPdf: 0,
      simulation: null,
      generatedSummary: null,
    }),

  setPasswordMode: (passwordMode) => set({ passwordMode, simulation: null }),
  setGlobalPasswordSet: (globalPasswordSet) => set({ globalPasswordSet }),
  setExcelPreview: (excelPreview) => set({ excelPreview, simulation: null }),
  setMatchMode: (matchMode) => set({ matchMode, simulation: null }),
  setGeneratedSummary: (generatedSummary) => set({ generatedSummary, simulation: null }),
  setAlgorithm: (algorithm) => set({ algorithm }),
  setPermissions: (patch) =>
    set((s) => ({ permissions: { ...s.permissions, ...patch } })),
  setOutput: (patch) =>
    set((s) => ({ output: { ...s.output, ...patch }, simulation: null })),
  setAutoVerify: (autoVerify) => set({ autoVerify }),

  setSimulating: (simulating) => set({ simulating }),
  setSimulation: (simulation) => set({ simulation }),

  setActiveSession: (activeSessionId) => set({ activeSessionId }),
  setProgress: (progress) => set({ progress }),

  applyPreset: (cfg) =>
    set((s) => ({
      passwordMode: cfg.passwordMode,
      matchMode: cfg.matchMode,
      algorithm: cfg.algorithm,
      permissions: { ...cfg.permissions },
      output: {
        outputDir: cfg.output.outputDir || s.output.outputDir,
        preserveSubfolders: cfg.output.preserveSubfolders,
        prefix: cfg.output.prefix,
        suffix: cfg.output.suffix,
        conflictPolicy: (cfg.output.conflictPolicy as ConflictPolicy) || "auto_rename",
      },
      autoVerify: cfg.autoVerify,
      simulation: null,
    })),

  toPresetConfig: () => {
    const s = get();
    return {
      passwordMode: s.passwordMode,
      matchMode: s.matchMode,
      algorithm: s.algorithm,
      permissions: { ...s.permissions },
      output: { ...s.output },
      autoVerify: s.autoVerify,
      excelPath: s.excelPreview?.sourcePath ?? null,
    };
  },

  resetForNewBatch: () =>
    set((s) => ({
      step: 1,
      files: [],
      totalSizeBytes: 0,
      skippedNonPdf: 0,
      globalPasswordSet: false,
      generatedSummary: null,
      simulation: null,
      activeSessionId: null,
      progress: null,
      output: { ...s.output },
    })),
}));
