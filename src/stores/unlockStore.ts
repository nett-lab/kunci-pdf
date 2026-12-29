import { create } from "zustand";
import type {
  BatchProgressEvent,
  ExcelPreview,
  MatchMode,
  OutputConfig,
  ScannedFile,
  SimulationReport,
} from "@/lib/ipc/types";

export type UnlockStep = 1 | 2 | 3 | 4;

interface UnlockStoreState {
  step: UnlockStep;
  files: ScannedFile[];
  totalSizeBytes: number;
  includeSubfolders: boolean;
  scanning: boolean;

  passwordMode: "global" | "excel";
  excelPreview: ExcelPreview | null;
  matchMode: MatchMode;
  output: OutputConfig;

  simulating: boolean;
  simulation: SimulationReport | null;
  activeSessionId: string | null;
  progress: BatchProgressEvent | null;

  setStep: (step: UnlockStep) => void;
  setIncludeSubfolders: (v: boolean) => void;
  setScanning: (v: boolean) => void;
  addScannedFiles: (files: ScannedFile[]) => void;
  removeFile: (id: string) => void;
  clearFiles: () => void;

  setPasswordMode: (mode: "global" | "excel") => void;
  setExcelPreview: (preview: ExcelPreview | null) => void;
  setMatchMode: (mode: MatchMode) => void;
  setOutput: (patch: Partial<OutputConfig>) => void;

  setSimulating: (v: boolean) => void;
  setSimulation: (report: SimulationReport | null) => void;
  setActiveSession: (id: string | null) => void;
  setProgress: (ev: BatchProgressEvent | null) => void;
  reset: () => void;
}

export const useUnlockStore = create<UnlockStoreState>((set) => ({
  step: 1,
  files: [],
  totalSizeBytes: 0,
  includeSubfolders: true,
  scanning: false,

  passwordMode: "global",
  excelPreview: null,
  matchMode: "exact",
  output: {
    outputDir: "",
    preserveSubfolders: true,
    prefix: "",
    suffix: "_UNLOCKED",
    conflictPolicy: "auto_rename",
  },

  simulating: false,
  simulation: null,
  activeSessionId: null,
  progress: null,

  setStep: (step) => set({ step }),
  setIncludeSubfolders: (includeSubfolders) => set({ includeSubfolders }),
  setScanning: (scanning) => set({ scanning }),

  addScannedFiles: (incoming) =>
    set((s) => {
      const seen = new Set(s.files.map((f) => f.path.toLowerCase()));
      const merged = [...s.files];
      for (const f of incoming) {
        if (!seen.has(f.path.toLowerCase())) {
          seen.add(f.path.toLowerCase());
          merged.push(f);
        }
      }
      let nextOutput = s.output;
      if (!s.output.outputDir && merged.length > 0 && merged[0].rootFolder) {
        nextOutput = {
          ...s.output,
          outputDir: `${merged[0].rootFolder}\\KunciPDF_Terbuka`,
        };
      }
      return {
        files: merged,
        totalSizeBytes: merged.reduce((acc, f) => acc + f.sizeBytes, 0),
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

  clearFiles: () => set({ files: [], totalSizeBytes: 0, simulation: null }),
  setPasswordMode: (passwordMode) => set({ passwordMode, simulation: null }),
  setExcelPreview: (excelPreview) => set({ excelPreview, simulation: null }),
  setMatchMode: (matchMode) => set({ matchMode, simulation: null }),
  setOutput: (patch) =>
    set((s) => ({ output: { ...s.output, ...patch }, simulation: null })),
  setSimulating: (simulating) => set({ simulating }),
  setSimulation: (simulation) => set({ simulation }),
  setActiveSession: (activeSessionId) => set({ activeSessionId }),
  setProgress: (progress) => set({ progress }),
  reset: () =>
    set((s) => ({
      step: 1,
      files: [],
      totalSizeBytes: 0,
      simulation: null,
      activeSessionId: null,
      progress: null,
      output: { ...s.output },
    })),
}));
