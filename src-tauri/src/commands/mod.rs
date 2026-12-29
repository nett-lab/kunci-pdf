use crate::core::batch::{run_batch_sync, BatchControl, BatchProgressEvent};
use crate::core::excel::{
    generate_template_xlsx, parse_mapping_file, write_master_password_vault, ExcelColumnMapping,
    ExcelPreview,
};
use crate::core::password::{evaluate_strength, generate_strong_password, PasswordStrengthResult};
use crate::core::scan::{scan_paths as do_scan_paths, ScanResult, ScannedFile};
use crate::core::secret::{GeneratedPasswordEntry, SecretText};
use crate::core::simulate::{
    export_simulation_xlsx, simulate_lock, simulate_unlock, LockBatchConfig, PlanKind,
    SimulationReport, UnlockBatchConfig,
};
use crate::error::{AppError, AppResult};
use crate::license::{
    activate_online, deactivate, export_request_file, load_license_status, save_verified_license,
    LicenseStatus,
};
use crate::state::AppState;
use crate::storage::db::{
    AppSettings, AuditSessionDetail, AuditSessionSummary, PresetConfig, SavedPreset,
};
use crate::updater::{
    check_for_updates as do_check_updates, download_and_stage_exe, launch_staged_update,
    UpdateCheckResult, UpdatePhase, UpdateProgressEvent,
};
use serde::{Deserialize, Serialize};
use std::collections::HashMap;
use std::fs;
use std::path::PathBuf;
use std::sync::atomic::Ordering;
use std::sync::Arc;
use tauri::ipc::Channel;
use tauri::{AppHandle, State};
use uuid::Uuid;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct GeneratedPasswordsSummary {
    pub count: usize,
    pub length: usize,
    pub vault_saved_path: Option<String>,
}

#[tauri::command]
pub fn scan_paths(
    paths: Vec<String>,
    include_subfolders: bool,
    exclude_dir: Option<String>,
) -> AppResult<ScanResult> {
    do_scan_paths(&paths, include_subfolders, exclude_dir.as_deref())
}

#[tauri::command]
pub fn evaluate_password_strength(password: String) -> PasswordStrengthResult {
    evaluate_strength(&password)
}

#[tauri::command]
pub fn set_global_passwords(
    state: State<'_, AppState>,
    user_password: String,
    owner_password: Option<String>,
) -> AppResult<()> {
    state.vault.lock().set_global(user_password, owner_password);
    Ok(())
}

#[tauri::command]
pub fn clear_session_secrets(state: State<'_, AppState>) -> AppResult<()> {
    state.vault.lock().clear_all();
    state.prepared_plans.lock().clear();
    Ok(())
}

#[tauri::command]
pub fn import_excel_mapping(
    state: State<'_, AppState>,
    path: String,
    sheet_name: Option<String>,
    mapping: Option<ExcelColumnMapping>,
) -> AppResult<ExcelPreview> {
    let parsed = parse_mapping_file(
        &PathBuf::from(&path),
        sheet_name.as_deref(),
        mapping.as_ref(),
    )?;
    state
        .vault
        .lock()
        .set_excel(parsed.preview.file_name.clone(), parsed.entries);
    Ok(parsed.preview)
}

#[tauri::command]
pub fn generate_excel_template(files: Vec<ScannedFile>, output_path: String) -> AppResult<usize> {
    if files.is_empty() {
        return Err(AppError::validation(
            "Belum ada file PDF untuk dibuatkan template.",
            "Pilih file atau folder PDF pada Langkah 1 terlebih dahulu.",
        ));
    }
    generate_template_xlsx(&files, &PathBuf::from(output_path))
}

#[tauri::command]
pub fn generate_random_passwords(
    state: State<'_, AppState>,
    files: Vec<ScannedFile>,
    length: usize,
    include_symbols: bool,
    owner_password: Option<String>,
    vault_output_path: Option<String>,
    vault_password: Option<String>,
) -> AppResult<GeneratedPasswordsSummary> {
    if files.is_empty() {
        return Err(AppError::validation(
            "Belum ada file PDF yang dipilih.",
            "Tambahkan file PDF pada Langkah 1 terlebih dahulu.",
        ));
    }

    let target_len = length.clamp(6, 64);
    let clean_owner = owner_password.filter(|s| !s.is_empty());

    let mut map = HashMap::with_capacity(files.len());
    let mut vault_rows = Vec::with_capacity(files.len());

    for f in &files {
        let pw = generate_strong_password(target_len, include_symbols);
        vault_rows.push((
            f.file_name.clone(),
            f.relative_folder.clone(),
            pw.clone(),
            clean_owner.clone(),
        ));
        map.insert(
            f.id.clone(),
            GeneratedPasswordEntry {
                file_id: f.id.clone(),
                user_password: SecretText::new(pw),
                owner_password: clean_owner.clone().map(SecretText::new),
            },
        );
    }

    let saved_path = if let Some(out) = vault_output_path.filter(|s| !s.trim().is_empty()) {
        write_master_password_vault(&vault_rows, &PathBuf::from(&out), vault_password.as_deref())?;
        Some(out)
    } else {
        None
    };

    let count = map.len();
    state.vault.lock().set_generated(map);

    Ok(GeneratedPasswordsSummary {
        count,
        length: target_len,
        vault_saved_path: saved_path,
    })
}

#[tauri::command]
pub fn simulate_lock_batch(
    state: State<'_, AppState>,
    config: LockBatchConfig,
) -> AppResult<SimulationReport> {
    let settings = state.storage.get_settings()?;
    let lic = load_license_status(&state.storage.paths.license_path);
    let vault = state.vault.lock();
    let plan = simulate_lock(&config, &vault, &lic.entitlements, settings.cpu_threads)?;
    let report = plan.report.clone();
    let mut plans = state.prepared_plans.lock();
    plans.clear();
    plans.insert(plan.plan_id.clone(), plan);
    Ok(report)
}

#[tauri::command]
pub fn simulate_unlock_batch(
    state: State<'_, AppState>,
    config: UnlockBatchConfig,
) -> AppResult<SimulationReport> {
    let settings = state.storage.get_settings()?;
    let lic = load_license_status(&state.storage.paths.license_path);
    let vault = state.vault.lock();
    let plan = simulate_unlock(&config, &vault, &lic.entitlements, settings.cpu_threads)?;
    let report = plan.report.clone();
    let mut plans = state.prepared_plans.lock();
    plans.clear();
    plans.insert(plan.plan_id.clone(), plan);
    Ok(report)
}

#[tauri::command]
pub fn export_simulation_report(
    state: State<'_, AppState>,
    plan_id: String,
    output_path: String,
) -> AppResult<()> {
    let plans = state.prepared_plans.lock();
    let plan = plans.get(&plan_id).ok_or_else(|| {
        AppError::new(
            "PLAN_NOT_FOUND",
            "Data simulasi tidak ditemukan atau sudah kedaluwarsa.",
            Some("Jalankan ulang tombol Simulasi."),
        )
    })?;
    export_simulation_xlsx(&plan.report, &PathBuf::from(output_path))
}

fn launch_batch(
    state: &State<'_, AppState>,
    plan_id: String,
    expected_unlock: bool,
    channel: Channel<BatchProgressEvent>,
) -> AppResult<String> {
    let plan = {
        let mut plans = state.prepared_plans.lock();
        plans.remove(&plan_id).ok_or_else(|| {
            AppError::new(
                "PLAN_NOT_FOUND",
                "Rencana eksekusi tidak ditemukan.",
                Some("Jalankan Simulasi terlebih dahulu sebelum memproses."),
            )
        })?
    };

    let is_unlock = matches!(plan.kind, PlanKind::Unlock);
    if is_unlock != expected_unlock {
        return Err(AppError::validation(
            "Jenis rencana batch tidak cocok.",
            "Jalankan ulang simulasi dari halaman yang sesuai.",
        ));
    }

    if plan.tasks.is_empty() {
        return Err(AppError::validation(
            "Tidak ada file yang siap diproses.",
            "Perbaiki error pada daftar simulasi terlebih dahulu.",
        ));
    }

    // Authoritative backend license / trial cap enforcement
    let lic = load_license_status(&state.storage.paths.license_path);
    if let Some(cap) = lic.entitlements.max_files_per_batch {
        if plan.tasks.len() > cap {
            return Err(AppError::license(
                "TRIAL_LIMIT_EXCEEDED",
                format!(
                    "Mode Trial dibatasi maksimal {} file per proses (antrean Anda: {} file).",
                    cap,
                    plan.tasks.len()
                ),
                "Kurangi jumlah file hingga maksimal 20 file, atau aktifkan Lisensi Pro/Business di menu Pengaturan & Lisensi.",
            ));
        }
    }

    let settings = state.storage.get_settings()?;
    let session_id = Uuid::now_v7().to_string();
    let control = Arc::new(BatchControl::new());

    state
        .active_batches
        .lock()
        .insert(session_id.clone(), Arc::clone(&control));

    let storage = Arc::clone(&state.storage);
    let vault = Arc::clone(&state.vault);
    let active_map = Arc::clone(&state.active_batches);
    let sid_bg = session_id.clone();
    let threads = settings.cpu_threads;

    std::thread::spawn(move || {
        let _ = run_batch_sync(
            sid_bg.clone(),
            plan,
            control,
            storage,
            vault,
            threads,
            move |ev| {
                let _ = channel.send(ev);
            },
        );
        active_map.lock().remove(&sid_bg);
    });

    Ok(session_id)
}

#[tauri::command]
pub fn start_lock_batch(
    state: State<'_, AppState>,
    plan_id: String,
    channel: Channel<BatchProgressEvent>,
) -> AppResult<String> {
    launch_batch(&state, plan_id, false, channel)
}

#[tauri::command]
pub fn start_unlock_batch(
    state: State<'_, AppState>,
    plan_id: String,
    channel: Channel<BatchProgressEvent>,
) -> AppResult<String> {
    launch_batch(&state, plan_id, true, channel)
}

#[tauri::command]
pub fn pause_batch(state: State<'_, AppState>, session_id: String) -> AppResult<()> {
    if let Some(ctrl) = state.active_batches.lock().get(&session_id) {
        ctrl.pause();
    }
    Ok(())
}

#[tauri::command]
pub fn resume_batch(state: State<'_, AppState>, session_id: String) -> AppResult<()> {
    if let Some(ctrl) = state.active_batches.lock().get(&session_id) {
        ctrl.resume();
    }
    Ok(())
}

#[tauri::command]
pub fn cancel_batch(state: State<'_, AppState>, session_id: String) -> AppResult<()> {
    if let Some(ctrl) = state.active_batches.lock().get(&session_id) {
        ctrl.cancel();
    }
    Ok(())
}

// Audit Log
#[tauri::command]
pub fn list_audit_sessions(
    state: State<'_, AppState>,
    search: Option<String>,
    kind: Option<String>,
) -> AppResult<Vec<AuditSessionSummary>> {
    state
        .storage
        .list_sessions(search.as_deref(), kind.as_deref())
}

#[tauri::command]
pub fn get_audit_session_detail(
    state: State<'_, AppState>,
    session_id: String,
) -> AppResult<AuditSessionDetail> {
    state.storage.get_session_detail(&session_id)
}

#[tauri::command]
pub fn export_audit_session(
    state: State<'_, AppState>,
    session_id: String,
    format: String,
    output_path: String,
) -> AppResult<()> {
    state
        .storage
        .export_session_report(&session_id, &format, &PathBuf::from(output_path))
}

#[tauri::command]
pub fn export_all_audit_summary(
    state: State<'_, AppState>,
    format: String,
    output_path: String,
) -> AppResult<()> {
    state
        .storage
        .export_all_sessions_summary(&format, &PathBuf::from(output_path))
}

// Presets
#[tauri::command]
pub fn list_presets(state: State<'_, AppState>) -> AppResult<Vec<SavedPreset>> {
    state.storage.list_presets()
}

#[tauri::command]
pub fn save_preset(
    state: State<'_, AppState>,
    id: Option<i64>,
    name: String,
    description: String,
    config: PresetConfig,
) -> AppResult<SavedPreset> {
    state.storage.save_preset(id, &name, &description, &config)
}

#[tauri::command]
pub fn delete_preset(state: State<'_, AppState>, id: i64) -> AppResult<()> {
    state.storage.delete_preset(id)
}

// Settings
#[tauri::command]
pub fn get_settings(state: State<'_, AppState>) -> AppResult<AppSettings> {
    state.storage.get_settings()
}

#[tauri::command]
pub fn update_settings(
    state: State<'_, AppState>,
    cpu_threads: usize,
    theme: String,
) -> AppResult<AppSettings> {
    state.storage.update_settings(cpu_threads, &theme)
}

// License
#[tauri::command]
pub fn get_license_status(state: State<'_, AppState>) -> LicenseStatus {
    load_license_status(&state.storage.paths.license_path)
}

#[tauri::command]
pub fn export_license_request(output_path: String) -> AppResult<String> {
    export_request_file(&PathBuf::from(output_path))
}

#[tauri::command]
pub fn import_license_file(
    state: State<'_, AppState>,
    input_path: String,
) -> AppResult<LicenseStatus> {
    let token = fs::read_to_string(&input_path).map_err(|e| {
        AppError::io(
            format!("Gagal membaca file lisensi: {e}"),
            Some("Pastikan file .lic masih ada dan dapat dibaca."),
        )
    })?;
    save_verified_license(&state.storage.paths.license_path, &token)
}

#[tauri::command]
pub fn activate_license_online(
    state: State<'_, AppState>,
    license_key: String,
    endpoint_url: Option<String>,
) -> AppResult<LicenseStatus> {
    activate_online(
        &state.storage.paths.license_path,
        &license_key,
        endpoint_url.as_deref(),
    )
}

#[tauri::command]
pub fn deactivate_license(state: State<'_, AppState>) -> AppResult<LicenseStatus> {
    deactivate(&state.storage.paths.license_path)
}

#[tauri::command]
pub fn update_updater_settings(
    state: State<'_, AppState>,
    update_source: String,
    auto_check_updates: bool,
) -> AppResult<AppSettings> {
    state
        .storage
        .update_updater_settings(&update_source, auto_check_updates)
}

#[tauri::command]
pub fn skip_update_version(state: State<'_, AppState>, version: Option<String>) -> AppResult<()> {
    state.storage.set_skipped_version(version.as_deref())
}

#[tauri::command]
pub fn check_for_updates(
    state: State<'_, AppState>,
    source_override: Option<String>,
    include_skipped: bool,
) -> AppResult<UpdateCheckResult> {
    let settings = state.storage.get_settings()?;
    let source = source_override
        .map(|s| s.trim().to_string())
        .filter(|s| !s.is_empty())
        .unwrap_or(settings.update_source);
    do_check_updates(
        &source,
        settings.is_portable,
        settings.skipped_version.as_deref(),
        include_skipped,
    )
}

#[tauri::command]
pub fn download_and_install_update(
    app: AppHandle,
    state: State<'_, AppState>,
    download_url: String,
    file_name: String,
    sha256: Option<String>,
    is_installer: bool,
    channel: Channel<UpdateProgressEvent>,
) -> AppResult<()> {
    // Safety guard: never allow replacing the .exe while a PDF batch is running!
    if !state.active_batches.lock().is_empty() {
        return Err(AppError::validation(
            "Tidak dapat memperbarui saat proses batch PDF sedang berjalan.",
            "Tunggu hingga proses enkripsi/dekripsi selesai atau batalkan terlebih dahulu.",
        ));
    }

    state.update_cancel.store(false, Ordering::SeqCst);
    let cancel_flag = Arc::clone(&state.update_cancel);
    let vault = Arc::clone(&state.vault);

    std::thread::spawn(move || {
        match download_and_stage_exe(
            &download_url,
            &file_name,
            sha256.as_deref(),
            is_installer,
            cancel_flag,
            |ev| {
                let _ = channel.send(ev);
            },
        ) {
            Ok(staged_path) => {
                // Zeroize any secrets before exiting
                vault.lock().clear_all();
                match launch_staged_update(&staged_path, is_installer) {
                    Ok(()) => {
                        std::thread::sleep(std::time::Duration::from_millis(250));
                        app.exit(0);
                    }
                    Err(err) => {
                        let _ = channel.send(UpdateProgressEvent {
                            phase: UpdatePhase::Error,
                            bytes_downloaded: 0,
                            total_bytes: None,
                            percent: 0,
                            message: err.message,
                        });
                    }
                }
            }
            Err(err) => {
                if err.code != "UPDATE_CANCELLED" {
                    let _ = channel.send(UpdateProgressEvent {
                        phase: UpdatePhase::Error,
                        bytes_downloaded: 0,
                        total_bytes: None,
                        percent: 0,
                        message: err.message,
                    });
                }
            }
        }
    });

    Ok(())
}

#[tauri::command]
pub fn cancel_update_download(state: State<'_, AppState>) -> AppResult<()> {
    state.update_cancel.store(true, Ordering::SeqCst);
    Ok(())
}

#[tauri::command]
pub fn open_folder_in_explorer(path: String) -> AppResult<()> {
    let p = PathBuf::from(&path);
    if !p.exists() {
        return Err(AppError::new(
            "FOLDER_NOT_FOUND",
            "Folder output tidak ditemukan.",
            Some("Pastikan folder tersebut belum dipindahkan atau dihapus."),
        ));
    }
    #[cfg(windows)]
    {
        std::process::Command::new("explorer.exe")
            .arg(&p)
            .spawn()
            .map_err(|e| AppError::io(format!("Gagal membuka Windows Explorer: {e}"), None::<&str>))?;
    }
    Ok(())
}
