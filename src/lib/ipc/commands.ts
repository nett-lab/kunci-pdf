import { Channel, invoke } from "@tauri-apps/api/core";
import type {
  AppError,
  AppSettings,
  AuditSessionDetail,
  AuditSessionSummary,
  BatchProgressEvent,
  ExcelColumnMapping,
  ExcelPreview,
  GeneratedPasswordsSummary,
  LicenseStatus,
  LockBatchConfig,
  PasswordStrengthResult,
  PresetConfig,
  SavedPreset,
  ScannedFile,
  ScanResult,
  SimulationReport,
  ThemePreference,
  UnlockBatchConfig,
  UpdateCheckResult,
  UpdateProgressEvent,
} from "./types";

export function parseAppError(err: unknown): AppError {
  if (typeof err === "object" && err !== null && "code" in err && "message" in err) {
    const e = err as AppError;
    return {
      code: String(e.code),
      message: String(e.message),
      suggestion: e.suggestion ?? null,
    };
  }
  if (typeof err === "string") {
    try {
      const parsed = JSON.parse(err) as Partial<AppError>;
      if (parsed.message) {
        return {
          code: parsed.code ?? "UNKNOWN",
          message: parsed.message,
          suggestion: parsed.suggestion ?? null,
        };
      }
    } catch {
      // plain string
    }
    return { code: "UNKNOWN", message: err, suggestion: null };
  }
  return {
    code: "UNKNOWN",
    message: "Terjadi kesalahan yang tidak terduga.",
    suggestion: "Coba ulangi tindakan Anda.",
  };
}

export const ipc = {
  // Files
  scanPaths(paths: string[], includeSubfolders: boolean, excludeDir?: string | null) {
    return invoke<ScanResult>("scan_paths", {
      paths,
      includeSubfolders,
      excludeDir: excludeDir ?? null,
    });
  },

  // Password & Excel
  evaluatePasswordStrength(password: string) {
    return invoke<PasswordStrengthResult>("evaluate_password_strength", { password });
  },

  setGlobalPasswords(userPassword: string, ownerPassword: string | null) {
    return invoke<void>("set_global_passwords", {
      userPassword,
      ownerPassword,
    });
  },

  clearSessionSecrets() {
    return invoke<void>("clear_session_secrets");
  },

  importExcelMapping(path: string, sheetName?: string | null, mapping?: ExcelColumnMapping | null) {
    return invoke<ExcelPreview>("import_excel_mapping", {
      path,
      sheetName: sheetName ?? null,
      mapping: mapping ?? null,
    });
  },

  generateExcelTemplate(files: ScannedFile[], outputPath: string) {
    return invoke<number>("generate_excel_template", { files, outputPath });
  },

  generateRandomPasswords(
    files: ScannedFile[],
    length: number,
    includeSymbols: boolean,
    ownerPassword: string | null,
    vaultOutputPath: string | null,
    vaultPassword: string | null
  ) {
    return invoke<GeneratedPasswordsSummary>("generate_random_passwords", {
      files,
      length,
      includeSymbols,
      ownerPassword,
      vaultOutputPath,
      vaultPassword,
    });
  },

  // Simulation
  simulateLockBatch(config: LockBatchConfig) {
    return invoke<SimulationReport>("simulate_lock_batch", { config });
  },

  exportSimulationReport(planId: string, outputPath: string) {
    return invoke<void>("export_simulation_report", { planId, outputPath });
  },

  // Execution (Lock)
  startLockBatch(
    planId: string,
    onProgress: (event: BatchProgressEvent) => void
  ) {
    const channel = new Channel<BatchProgressEvent>();
    channel.onmessage = onProgress;
    return invoke<string>("start_lock_batch", { planId, channel });
  },

  // Unlock
  simulateUnlockBatch(config: UnlockBatchConfig) {
    return invoke<SimulationReport>("simulate_unlock_batch", { config });
  },

  startUnlockBatch(
    planId: string,
    onProgress: (event: BatchProgressEvent) => void
  ) {
    const channel = new Channel<BatchProgressEvent>();
    channel.onmessage = onProgress;
    return invoke<string>("start_unlock_batch", { planId, channel });
  },

  // Batch Controls
  pauseBatch(sessionId: string) {
    return invoke<void>("pause_batch", { sessionId });
  },

  resumeBatch(sessionId: string) {
    return invoke<void>("resume_batch", { sessionId });
  },

  cancelBatch(sessionId: string) {
    return invoke<void>("cancel_batch", { sessionId });
  },

  // Audit Log
  listAuditSessions(search?: string | null, kind?: string | null) {
    return invoke<AuditSessionSummary[]>("list_audit_sessions", {
      search: search ?? null,
      kind: kind ?? null,
    });
  },

  getAuditSessionDetail(sessionId: string) {
    return invoke<AuditSessionDetail>("get_audit_session_detail", { sessionId });
  },

  exportAuditSession(sessionId: string, format: "xlsx" | "csv", outputPath: string) {
    return invoke<void>("export_audit_session", { sessionId, format, outputPath });
  },

  exportAllAuditSummary(format: "xlsx" | "csv", outputPath: string) {
    return invoke<void>("export_all_audit_summary", { format, outputPath });
  },

  // Presets
  listPresets() {
    return invoke<SavedPreset[]>("list_presets");
  },

  savePreset(id: number | null, name: string, description: string, config: PresetConfig) {
    return invoke<SavedPreset>("save_preset", { id, name, description, config });
  },

  deletePreset(id: number) {
    return invoke<void>("delete_preset", { id });
  },

  // Settings
  getSettings() {
    return invoke<AppSettings>("get_settings");
  },

  updateSettings(cpuThreads: number, theme: ThemePreference) {
    return invoke<AppSettings>("update_settings", { cpuThreads, theme });
  },

  updateUpdaterSettings(updateSource: string, autoCheckUpdates: boolean) {
    return invoke<AppSettings>("update_updater_settings", {
      updateSource,
      autoCheckUpdates,
    });
  },

  skipUpdateVersion(version: string | null) {
    return invoke<void>("skip_update_version", { version });
  },

  checkForUpdates(sourceOverride?: string | null, includeSkipped = false) {
    return invoke<UpdateCheckResult>("check_for_updates", {
      sourceOverride: sourceOverride ?? null,
      includeSkipped,
    });
  },

  downloadAndInstallUpdate(
    downloadUrl: string,
    fileName: string,
    sha256: string | null,
    isInstaller: boolean,
    onProgress: (ev: UpdateProgressEvent) => void
  ) {
    const channel = new Channel<UpdateProgressEvent>();
    channel.onmessage = onProgress;
    return invoke<void>("download_and_install_update", {
      downloadUrl,
      fileName,
      sha256,
      isInstaller,
      channel,
    });
  },

  cancelUpdateDownload() {
    return invoke<void>("cancel_update_download");
  },

  // License
  getLicenseStatus() {
    return invoke<LicenseStatus>("get_license_status");
  },

  exportLicenseRequest(outputPath: string) {
    return invoke<string>("export_license_request", { outputPath });
  },

  importLicenseFile(inputPath: string) {
    return invoke<LicenseStatus>("import_license_file", { inputPath });
  },

  activateLicenseOnline(licenseKey: string, endpointUrl?: string | null) {
    return invoke<LicenseStatus>("activate_license_online", {
      licenseKey,
      endpointUrl: endpointUrl ?? null,
    });
  },

  deactivateLicense() {
    return invoke<LicenseStatus>("deactivate_license");
  },

  // Helper
  openFolderInExplorer(path: string) {
    return invoke<void>("open_folder_in_explorer", { path });
  },
};
