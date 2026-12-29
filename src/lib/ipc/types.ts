export type AppModule = "lock" | "unlock" | "history" | "presets" | "settings";

export type PasswordMode = "global" | "excel" | "generated";
export type MatchMode = "exact" | "prefix" | "keyword";
export type ConflictPolicy = "auto_rename" | "skip" | "overwrite";
export type EncryptionAlgorithm = "aes256" | "aes128";
export type PrintRestriction = "allow" | "low_res" | "block";
export type ThemePreference = "system" | "light" | "dark";

export interface AppError {
  code: string;
  message: string;
  suggestion?: string | null;
}

export interface ScannedFile {
  id: string;
  path: string;
  fileName: string;
  relativeFolder: string;
  rootFolder: string;
  sizeBytes: number;
}

export interface ScanResult {
  files: ScannedFile[];
  totalSizeBytes: number;
  skippedNonPdf: number;
}

export interface ExcelColumnInfo {
  index: number;
  header: string;
}

export interface ExcelPreview {
  sourcePath: string;
  fileName: string;
  sheetNames: string[];
  activeSheet: string;
  columns: ExcelColumnInfo[];
  detectedFileCol: number | null;
  detectedFolderCol: number | null;
  detectedUserPwCol: number | null;
  detectedOwnerPwCol: number | null;
  rowCount: number;
  emptyPasswordRows: number;
  numericCellRows: number;
  dateCellRows: number;
  warnings: string[];
}

export interface ExcelColumnMapping {
  fileCol: number;
  folderCol: number | null;
  userPwCol: number;
  ownerPwCol: number | null;
}

export interface PasswordStrengthResult {
  score: number; // 0..4
  label: string;
  warning: string | null;
  suggestions: string[];
}

export interface PdfPermissionsConfig {
  print: PrintRestriction;
  blockCopy: boolean;
  blockEdit: boolean;
}

export interface OutputConfig {
  outputDir: string;
  preserveSubfolders: boolean;
  prefix: string;
  suffix: string;
  conflictPolicy: ConflictPolicy;
}

export interface LockBatchConfig {
  files: ScannedFile[];
  passwordMode: PasswordMode;
  matchMode: MatchMode;
  algorithm: EncryptionAlgorithm;
  permissions: PdfPermissionsConfig;
  output: OutputConfig;
  autoVerify: boolean;
  excelSourceName: string | null;
}

export type SimulationStatus = "ready" | "warning" | "error" | "skipped";

export interface SimulationItem {
  fileId: string;
  sourcePath: string;
  fileName: string;
  relativeFolder: string;
  outputPath: string | null;
  outputFileName: string | null;
  sizeBytes: number;
  hasPassword: boolean;
  passwordSourceLabel: string;
  status: SimulationStatus;
  code: string;
  message: string;
  suggestion: string | null;
  warnings: string[];
}

export interface UnmatchedExcelRow {
  rowNumber: number;
  fileKey: string;
  folderKey: string | null;
  reason: string;
}

export interface SimulationReport {
  planId: string;
  items: SimulationItem[];
  unmatchedRows: UnmatchedExcelRow[];
  readyCount: number;
  warningCount: number;
  errorCount: number;
  skippedCount: number;
  processableCount: number;
  trialLimited: boolean;
  trialMaxFiles: number | null;
  durationMs: number;
}

export type BatchPhase =
  | "running"
  | "paused"
  | "cancelling"
  | "completed"
  | "cancelled"
  | "failed";

export interface BatchProgressEvent {
  sessionId: string;
  phase: BatchPhase;
  total: number;
  completed: number;
  success: number;
  failed: number;
  skipped: number;
  elapsedMs: number;
  etaMs: number | null;
  speedFps: number;
  currentFile: string | null;
  recentErrors: { fileName: string; message: string }[];
}

export interface AuditSessionSummary {
  id: string;
  kind: "lock" | "unlock";
  startedAt: string;
  finishedAt: string | null;
  windowsUser: string;
  passwordMode: string;
  passwordSource: string;
  outputDir: string;
  total: number;
  success: number;
  failed: number;
  skipped: number;
  durationMs: number;
  outcome: string;
}

export interface AuditSessionFile {
  id: number;
  sessionId: string;
  sourcePath: string;
  outputPath: string | null;
  sizeBytes: number;
  status: string;
  code: string;
  message: string;
}

export interface AuditSessionDetail {
  session: AuditSessionSummary;
  files: AuditSessionFile[];
}

export interface PresetConfig {
  passwordMode: PasswordMode;
  matchMode: MatchMode;
  algorithm: EncryptionAlgorithm;
  permissions: PdfPermissionsConfig;
  output: OutputConfig;
  autoVerify: boolean;
  excelPath: string | null;
}

export interface SavedPreset {
  id: number;
  name: string;
  description: string;
  config: PresetConfig;
  updatedAt: string;
}

export interface AppSettings {
  cpuThreads: number;
  maxCpuThreads: number;
  theme: ThemePreference;
  dataDir: string;
  isPortable: boolean;
  appVersion: string;
  updateSource: string;
  autoCheckUpdates: boolean;
  skippedVersion: string | null;
}

export interface UpdateCheckResult {
  currentVersion: string;
  latestVersion: string;
  updateAvailable: boolean;
  skipped: boolean;
  releaseNotes: string;
  publishedAt: string | null;
  assetName: string;
  downloadUrl: string;
  sizeBytes: number | null;
  sha256: string | null;
  isInstaller: boolean;
  releasePageUrl: string | null;
  canOverwriteInPlace: boolean;
}

export type UpdatePhase =
  | "downloading"
  | "verifying"
  | "applying"
  | "cancelled"
  | "error";

export interface UpdateProgressEvent {
  phase: UpdatePhase;
  bytesDownloaded: number;
  totalBytes: number | null;
  percent: number;
  message: string;
}

export type LicenseTier = "trial" | "pro" | "business";

export interface Entitlements {
  maxFilesPerBatch: number | null;
  presetsEnabled: boolean;
  unlockEnabled: boolean;
  offlineActivationEnabled: boolean;
  fullAuditExport: boolean;
}

export interface LicenseStatus {
  tier: LicenseTier;
  active: boolean;
  licenseId: string | null;
  customer: string | null;
  issuedAt: string | null;
  expiresAt: string | null;
  hwidDisplay: string;
  entitlements: Entitlements;
  statusMessage: string;
}

export interface GeneratedPasswordsSummary {
  count: number;
  length: number;
  vaultSavedPath: string | null;
}

export interface UnlockBatchConfig {
  files: ScannedFile[];
  passwordMode: "global" | "excel";
  matchMode: MatchMode;
  output: OutputConfig;
  excelSourceName: string | null;
}
