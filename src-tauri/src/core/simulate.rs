use crate::core::matching::{match_files_to_excel, MatchMode, MatchOutcome, UnmatchedExcelRow};
use crate::core::naming::{plan_output_path, ConflictPolicy, OutputConfig, PlannedPath};
use crate::core::password::{evaluate_strength, generate_random_owner_password};
use crate::core::pdf::{EncryptionAlgorithm, LopdfEngine, PdfEngine, PdfPermissionsConfig};
use crate::core::scan::ScannedFile;
use crate::core::secret::{SecretText, SessionVault};
use crate::error::{AppError, AppResult};
use crate::license::Entitlements;
use rayon::prelude::*;
use rust_xlsxwriter::{Format, Workbook};
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, OpenOptions};
use std::path::{Path, PathBuf};
use std::time::Instant;
use uuid::Uuid;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PasswordMode {
    Global,
    Excel,
    Generated,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct LockBatchConfig {
    pub files: Vec<ScannedFile>,
    pub password_mode: PasswordMode,
    pub match_mode: MatchMode,
    pub algorithm: EncryptionAlgorithm,
    pub permissions: PdfPermissionsConfig,
    pub output: OutputConfig,
    pub auto_verify: bool,
    pub excel_source_name: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnlockBatchConfig {
    pub files: Vec<ScannedFile>,
    pub password_mode: PasswordMode,
    pub match_mode: MatchMode,
    pub output: OutputConfig,
    pub excel_source_name: Option<String>,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum SimulationStatus {
    Ready,
    Warning,
    Error,
    Skipped,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SimulationItem {
    pub file_id: String,
    pub source_path: String,
    pub file_name: String,
    pub relative_folder: String,
    pub output_path: Option<String>,
    pub output_file_name: Option<String>,
    pub size_bytes: u64,
    pub has_password: bool,
    pub password_source_label: String,
    pub status: SimulationStatus,
    pub code: String,
    pub message: String,
    pub suggestion: Option<String>,
    pub warnings: Vec<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SimulationReport {
    pub plan_id: String,
    pub items: Vec<SimulationItem>,
    pub unmatched_rows: Vec<UnmatchedExcelRow>,
    pub ready_count: usize,
    pub warning_count: usize,
    pub error_count: usize,
    pub skipped_count: usize,
    pub processable_count: usize,
    pub trial_limited: bool,
    pub trial_max_files: Option<usize>,
    pub duration_ms: u64,
}

#[derive(Debug, Clone)]
pub enum PlanKind {
    Lock {
        algorithm: EncryptionAlgorithm,
        permissions: PdfPermissionsConfig,
        auto_verify: bool,
    },
    Unlock,
}

#[derive(Debug, Clone)]
pub struct ExecutableTask {
    pub file_id: String,
    pub source_path: PathBuf,
    pub file_name: String,
    pub output_path: PathBuf,
    pub size_bytes: u64,
    pub expected_pages: usize,
    pub user_password: SecretText,
    pub owner_password: Option<SecretText>,
    pub allow_overwrite: bool,
}

#[derive(Debug, Clone)]
pub struct SkippedOrFailedPlanItem {
    pub source_path: String,
    pub output_path: Option<String>,
    pub size_bytes: u64,
    pub status: &'static str,
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone)]
pub struct PreparedBatchPlan {
    pub plan_id: String,
    pub kind: PlanKind,
    pub password_mode_label: String,
    pub password_source_label: String,
    pub output_dir: PathBuf,
    pub conflict_policy: ConflictPolicy,
    pub tasks: Vec<ExecutableTask>,
    pub non_runnable: Vec<SkippedOrFailedPlanItem>,
    pub report: SimulationReport,
}

struct ResolvedSecret {
    user: SecretText,
    owner: Option<SecretText>,
    warnings: Vec<String>,
    source_label: String,
}

fn read_file_readonly(path: &Path) -> Result<Vec<u8>, std::io::Error> {
    use std::io::Read;
    let mut f = OpenOptions::new().read(true).open(path)?;
    let meta_len = f.metadata().map(|m| m.len() as usize).unwrap_or(0);
    let mut buf = Vec::with_capacity(meta_len);
    f.read_to_end(&mut buf)?;
    Ok(buf)
}

pub fn simulate_lock(
    config: &LockBatchConfig,
    vault: &SessionVault,
    entitlements: &Entitlements,
    cpu_threads: usize,
) -> AppResult<PreparedBatchPlan> {
    let start = Instant::now();
    if config.files.is_empty() {
        return Err(AppError::validation(
            "Belum ada file PDF yang dipilih.",
            "Tambahkan minimal satu file atau folder PDF pada Langkah 1.",
        ));
    }

    let plan_id = Uuid::now_v7().to_string();

    // 1. Serial phase: match Excel (if needed) + compute deterministic output paths
    let (excel_matches, unmatched_rows) = if config.password_mode == PasswordMode::Excel {
        let (outcomes, unmatched) =
            match_files_to_excel(&config.files, &vault.excel_entries, config.match_mode);
        (Some(outcomes), unmatched)
    } else {
        (None, Vec::new())
    };

    let mut claimed = HashSet::new();
    let planned_paths: Vec<PlannedPath> = config
        .files
        .iter()
        .map(|f| plan_output_path(f, &config.output, &mut claimed))
        .collect();

    // Resolve password material per file (still serial, fast, keeps SecretText out of WebView)
    let resolved_secrets: Vec<Result<ResolvedSecret, (&'static str, String, &'static str)>> = config
        .files
        .iter()
        .enumerate()
        .map(|(idx, f)| match config.password_mode {
            PasswordMode::Global => {
                let Some(upw) = &vault.global_user else {
                    return Err((
                        "EMPTY_PASSWORD",
                        "Password global belum diisi.".to_string(),
                        "Masukkan password buka pada Langkah 2.",
                    ));
                };
                if upw.is_empty() {
                    return Err((
                        "EMPTY_PASSWORD",
                        "Password global kosong.".to_string(),
                        "Masukkan password buka pada Langkah 2.",
                    ));
                }
                let mut warnings = Vec::new();
                if upw.len() > 127 {
                    return Err((
                        "PASSWORD_TOO_LONG",
                        "Password melebihi batas maksimum PDF (127 byte).".to_string(),
                        "Persingkat password hingga maksimal 127 karakter.",
                    ));
                }
                let strength = evaluate_strength(upw.expose());
                if strength.score <= 1 {
                    warnings.push(format!("Password lemah (skor {}/4).", strength.score));
                }
                if !upw.expose().is_ascii() {
                    warnings.push(
                        "Password mengandung karakter non-ASCII; pembaca PDF lawas mungkin tidak kompatibel."
                            .to_string(),
                    );
                }
                let owner = if let Some(opw) = &vault.global_owner {
                    Some(opw.clone())
                } else if config.permissions.has_any_restriction() {
                    warnings.push(
                        "Password izin dibuat acak karena pembatasan izin aktif tanpa Password Izin khusus."
                            .to_string(),
                    );
                    Some(SecretText::new(generate_random_owner_password()))
                } else {
                    None
                };
                Ok(ResolvedSecret {
                    user: upw.clone(),
                    owner,
                    warnings,
                    source_label: "Global".to_string(),
                })
            }
            PasswordMode::Excel => {
                let outcomes = excel_matches.as_ref().unwrap();
                match &outcomes[idx] {
                    MatchOutcome::NotFound => Err((
                        "NO_PASSWORD",
                        "Tidak ada baris Excel yang cocok untuk file ini.".to_string(),
                        "Tambahkan nama file di Excel atau coba mode pencocokan Awalan/Kata Kunci.",
                    )),
                    MatchOutcome::Ambiguous { matched_rows } => Err((
                        "AMBIGUOUS_MATCH",
                        format!("Cocok dengan beberapa baris Excel (baris {:?}).", matched_rows),
                        "Gunakan mode Pencocokan Tepat (Exact Match) atau perjelas nama kunci di Excel.",
                    )),
                    MatchOutcome::ConflictingDuplicates { matched_rows } => Err((
                        "CONFLICTING_DUPLICATE",
                        format!(
                            "Terdapat baris duplikat di Excel dengan password berbeda (baris {:?}).",
                            matched_rows
                        ),
                        "Hapus baris duplikat pada file Excel Anda.",
                    )),
                    MatchOutcome::Matched {
                        entry,
                        duplicate_warning,
                    } => {
                        if entry.user_password.is_empty() {
                            return Err((
                                "EMPTY_PASSWORD",
                                format!("Sel Password_Buka kosong pada baris Excel {}.", entry.row_number),
                                "Isi kolom Password_Buka di Excel lalu impor ulang.",
                            ));
                        }
                        if entry.user_password.len() > 127 {
                            return Err((
                                "PASSWORD_TOO_LONG",
                                format!(
                                    "Password pada baris Excel {} melebihi 127 byte.",
                                    entry.row_number
                                ),
                                "Persingkat password di Excel.",
                            ));
                        }
                        let mut warnings = Vec::new();
                        if *duplicate_warning {
                            warnings.push("Terdapat baris duplikat identik di Excel.".to_string());
                        }
                        if entry.trimmed_whitespace {
                            warnings.push(
                                "Spasi di awal/akhir password pada sel Excel otomatis dihapus."
                                    .to_string(),
                            );
                        }
                        if entry.from_numeric_cell {
                            warnings.push(
                                "Password berasal dari sel angka di Excel; pastikan angka 0 di depan tidak terpotong."
                                    .to_string(),
                            );
                        }
                        if entry.from_date_cell {
                            warnings.push(
                                "Password berasal dari sel tanggal di Excel (dibaca sebagai ddmmyyyy)."
                                    .to_string(),
                            );
                        }
                        if !entry.user_password.expose().is_ascii() {
                            warnings.push(
                                "Password berisi karakter non-ASCII; pembaca PDF lawas mungkin kesulitan."
                                    .to_string(),
                            );
                        }
                        let owner = if let Some(opw) = &entry.owner_password {
                            Some(opw.clone())
                        } else if let Some(global_opw) = &vault.global_owner {
                            Some(global_opw.clone())
                        } else if config.permissions.has_any_restriction() {
                            warnings.push("Password izin dibuat acak untuk file ini.".to_string());
                            Some(SecretText::new(generate_random_owner_password()))
                        } else {
                            None
                        };
                        Ok(ResolvedSecret {
                            user: entry.user_password.clone(),
                            owner,
                            warnings,
                            source_label: format!("Excel baris {}", entry.row_number),
                        })
                    }
                }
            }
            PasswordMode::Generated => {
                let Some(gen) = vault.generated_entries.get(&f.id) else {
                    return Err((
                        "NO_PASSWORD",
                        "Password acak belum dibuat untuk file ini.".to_string(),
                        "Klik 'Buat Password Acak' pada Langkah 2.",
                    ));
                };
                let mut warnings = Vec::new();
                let owner = if let Some(opw) = &gen.owner_password {
                    Some(opw.clone())
                } else if config.permissions.has_any_restriction() {
                    warnings.push("Password izin dibuat acak untuk file ini.".to_string());
                    Some(SecretText::new(generate_random_owner_password()))
                } else {
                    None
                };
                Ok(ResolvedSecret {
                    user: gen.user_password.clone(),
                    owner,
                    warnings,
                    source_label: "Password Acak".to_string(),
                })
            }
        })
        .collect();

    // 2. Parallel phase: inspect every PDF read-only (zero disk writes)
    let engine = LopdfEngine::new();
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(cpu_threads.max(1))
        .build()
        .map_err(|e| AppError::io(format!("Gagal membuat thread pool simulasi: {e}"), None::<&str>))?;

    let per_file: Vec<(SimulationItem, Option<ExecutableTask>, Option<SkippedOrFailedPlanItem>)> =
        pool.install(|| {
            config
                .files
                .par_iter()
                .enumerate()
                .map(|(idx, f)| {
                    let planned = &planned_paths[idx];
                    let secret_res = &resolved_secrets[idx];

                    let (out_path, mut warnings, path_err) = match planned {
                        PlannedPath::Ready {
                            path,
                            will_overwrite,
                            renamed_from_conflict,
                        } => {
                            let mut w = Vec::new();
                            if *will_overwrite {
                                w.push("File output sudah ada dan akan ditimpa.".to_string());
                            } else if *renamed_from_conflict {
                                w.push(
                                    "Nama file bentrok di folder output; otomatis diberi nomor urut."
                                        .to_string(),
                                );
                            }
                            (Some(path.clone()), w, None)
                        }
                        PlannedPath::SkipConflict { existing_path } => (
                            Some(existing_path.clone()),
                            Vec::new(),
                            Some((
                                SimulationStatus::Skipped,
                                "SKIPPED_CONFLICT",
                                "File output sudah ada (aturan: Lewati).".to_string(),
                                Some("Ubah aturan konflik jika ingin menimpa atau memberi nomor urut."),
                            )),
                        ),
                        PlannedPath::OutputEqualsSource => (
                            None,
                            Vec::new(),
                            Some((
                                SimulationStatus::Error,
                                "OUTPUT_IS_SOURCE",
                                "Lokasi output akan menimpa file sumber asli.".to_string(),
                                Some("Pilih folder output terpisah atau tambahkan akhiran nama file."),
                            )),
                        ),
                        PlannedPath::InvalidOutputDir => (
                            None,
                            Vec::new(),
                            Some((
                                SimulationStatus::Error,
                                "INVALID_OUTPUT_DIR",
                                "Folder output belum dipilih.".to_string(),
                                Some("Pilih folder tujuan penyimpanan pada Langkah 2."),
                            )),
                        ),
                    };

                    let out_str = out_path.as_ref().map(|p| p.to_string_lossy().to_string());
                    let out_name = out_path
                        .as_ref()
                        .and_then(|p| p.file_name())
                        .map(|n| n.to_string_lossy().to_string());

                    if let Some((status, code, msg, sugg)) = path_err {
                        let item = SimulationItem {
                            file_id: f.id.clone(),
                            source_path: f.path.clone(),
                            file_name: f.file_name.clone(),
                            relative_folder: f.relative_folder.clone(),
                            output_path: out_str.clone(),
                            output_file_name: out_name,
                            size_bytes: f.size_bytes,
                            has_password: secret_res.is_ok(),
                            password_source_label: secret_res
                                .as_ref()
                                .map(|s| s.source_label.clone())
                                .unwrap_or_else(|_| "-".to_string()),
                            status,
                            code: code.to_string(),
                            message: msg.clone(),
                            suggestion: sugg.map(String::from),
                            warnings,
                        };
                        let non_run = SkippedOrFailedPlanItem {
                            source_path: f.path.clone(),
                            output_path: out_str,
                            size_bytes: f.size_bytes,
                            status: if status == SimulationStatus::Skipped {
                                "skipped"
                            } else {
                                "failed"
                            },
                            code: code.to_string(),
                            message: msg,
                        };
                        return (item, None, Some(non_run));
                    }

                    // Check password error
                    let secret = match secret_res {
                        Ok(s) => {
                            warnings.extend(s.warnings.clone());
                            s
                        }
                        Err((code, msg, sugg)) => {
                            let item = SimulationItem {
                                file_id: f.id.clone(),
                                source_path: f.path.clone(),
                                file_name: f.file_name.clone(),
                                relative_folder: f.relative_folder.clone(),
                                output_path: out_str.clone(),
                                output_file_name: out_name,
                                size_bytes: f.size_bytes,
                                has_password: false,
                                password_source_label: "-".to_string(),
                                status: SimulationStatus::Error,
                                code: (*code).to_string(),
                                message: msg.clone(),
                                suggestion: Some((*sugg).to_string()),
                                warnings,
                            };
                            let non_run = SkippedOrFailedPlanItem {
                                source_path: f.path.clone(),
                                output_path: out_str,
                                size_bytes: f.size_bytes,
                                status: "failed",
                                code: (*code).to_string(),
                                message: msg.clone(),
                            };
                            return (item, None, Some(non_run));
                        }
                    };

                    // Read source read-only & inspect PDF structure
                    let bytes = match read_file_readonly(Path::new(&f.path)) {
                        Ok(b) => b,
                        Err(e) => {
                            let code = if e.kind() == std::io::ErrorKind::PermissionDenied {
                                "FILE_LOCKED"
                            } else {
                                "FILE_UNREADABLE"
                            };
                            let msg = if code == "FILE_LOCKED" {
                                "File sedang dibuka di aplikasi lain atau tidak memiliki izin baca."
                                    .to_string()
                            } else {
                                format!("File tidak dapat dibaca: {e}")
                            };
                            let item = SimulationItem {
                                file_id: f.id.clone(),
                                source_path: f.path.clone(),
                                file_name: f.file_name.clone(),
                                relative_folder: f.relative_folder.clone(),
                                output_path: out_str.clone(),
                                output_file_name: out_name,
                                size_bytes: f.size_bytes,
                                has_password: true,
                                password_source_label: secret.source_label.clone(),
                                status: SimulationStatus::Error,
                                code: code.to_string(),
                                message: msg.clone(),
                                suggestion: Some(
                                    "Tutup aplikasi yang membuka file ini lalu jalankan simulasi lagi."
                                        .to_string(),
                                ),
                                warnings,
                            };
                            let non_run = SkippedOrFailedPlanItem {
                                source_path: f.path.clone(),
                                output_path: out_str,
                                size_bytes: f.size_bytes,
                                status: "failed",
                                code: code.to_string(),
                                message: msg,
                            };
                            return (item, None, Some(non_run));
                        }
                    };

                    let inspect = match engine.inspect(&bytes) {
                        Ok(info) => info,
                        Err(err) => {
                            let msg = err.message_id();
                            let code = err.code().to_string();
                            let item = SimulationItem {
                                file_id: f.id.clone(),
                                source_path: f.path.clone(),
                                file_name: f.file_name.clone(),
                                relative_folder: f.relative_folder.clone(),
                                output_path: out_str.clone(),
                                output_file_name: out_name,
                                size_bytes: f.size_bytes,
                                has_password: true,
                                password_source_label: secret.source_label.clone(),
                                status: SimulationStatus::Error,
                                code: code.clone(),
                                message: msg.clone(),
                                suggestion: Some(err.suggestion_id().to_string()),
                                warnings,
                            };
                            let non_run = SkippedOrFailedPlanItem {
                                source_path: f.path.clone(),
                                output_path: out_str,
                                size_bytes: f.size_bytes,
                                status: "failed",
                                code,
                                message: msg,
                            };
                            return (item, None, Some(non_run));
                        }
                    };

                    if inspect.is_encrypted {
                        let msg = "File PDF sudah terkunci sebelumnya.".to_string();
                        let item = SimulationItem {
                            file_id: f.id.clone(),
                            source_path: f.path.clone(),
                            file_name: f.file_name.clone(),
                            relative_folder: f.relative_folder.clone(),
                            output_path: out_str.clone(),
                            output_file_name: out_name,
                            size_bytes: f.size_bytes,
                            has_password: true,
                            password_source_label: secret.source_label.clone(),
                            status: SimulationStatus::Error,
                            code: "ALREADY_ENCRYPTED".to_string(),
                            message: msg.clone(),
                            suggestion: Some(
                                "Buka kunci terlebih dahulu di menu Buka Kunci jika ingin mengganti password."
                                    .to_string(),
                            ),
                            warnings,
                        };
                        let non_run = SkippedOrFailedPlanItem {
                            source_path: f.path.clone(),
                            output_path: out_str,
                            size_bytes: f.size_bytes,
                            status: "failed",
                            code: "ALREADY_ENCRYPTED".to_string(),
                            message: msg,
                        };
                        return (item, None, Some(non_run));
                    }

                    let status = if warnings.is_empty() {
                        SimulationStatus::Ready
                    } else {
                        SimulationStatus::Warning
                    };
                    let code = if warnings.is_empty() {
                        "READY"
                    } else {
                        "READY_WITH_WARNING"
                    };
                    let message = if warnings.is_empty() {
                        format!("Siap dikunci ({} halaman)", inspect.page_count)
                    } else {
                        warnings.join(" ")
                    };

                    let task = ExecutableTask {
                        file_id: f.id.clone(),
                        source_path: PathBuf::from(&f.path),
                        file_name: f.file_name.clone(),
                        output_path: out_path.unwrap(),
                        size_bytes: f.size_bytes,
                        expected_pages: inspect.page_count,
                        user_password: secret.user.clone(),
                        owner_password: secret.owner.clone(),
                        allow_overwrite: config.output.conflict_policy == ConflictPolicy::Overwrite,
                    };

                    let item = SimulationItem {
                        file_id: f.id.clone(),
                        source_path: f.path.clone(),
                        file_name: f.file_name.clone(),
                        relative_folder: f.relative_folder.clone(),
                        output_path: out_str,
                        output_file_name: out_name,
                        size_bytes: f.size_bytes,
                        has_password: true,
                        password_source_label: secret.source_label.clone(),
                        status,
                        code: code.to_string(),
                        message,
                        suggestion: None,
                        warnings,
                    };

                    (item, Some(task), None)
                })
                .collect()
        });

    let mut items = Vec::with_capacity(per_file.len());
    let mut tasks = Vec::new();
    let mut non_runnable = Vec::new();
    let mut ready_count = 0usize;
    let mut warning_count = 0usize;
    let mut error_count = 0usize;
    let mut skipped_count = 0usize;

    for (item, task_opt, non_run_opt) in per_file {
        match item.status {
            SimulationStatus::Ready => ready_count += 1,
            SimulationStatus::Warning => warning_count += 1,
            SimulationStatus::Error => error_count += 1,
            SimulationStatus::Skipped => skipped_count += 1,
        }
        items.push(item);
        if let Some(t) = task_opt {
            tasks.push(t);
        }
        if let Some(nr) = non_run_opt {
            non_runnable.push(nr);
        }
    }

    let processable_count = tasks.len();
    let trial_limited = entitlements
        .max_files_per_batch
        .map(|cap| processable_count > cap)
        .unwrap_or(false);

    let report = SimulationReport {
        plan_id: plan_id.clone(),
        items,
        unmatched_rows,
        ready_count,
        warning_count,
        error_count,
        skipped_count,
        processable_count,
        trial_limited,
        trial_max_files: entitlements.max_files_per_batch,
        duration_ms: start.elapsed().as_millis() as u64,
    };

    let (mode_label, source_label) = match config.password_mode {
        PasswordMode::Global => ("Global".to_string(), "Password Tunggal".to_string()),
        PasswordMode::Excel => (
            "Excel".to_string(),
            config
                .excel_source_name
                .clone()
                .or_else(|| vault.excel_source_name.clone())
                .unwrap_or_else(|| "File Excel".to_string()),
        ),
        PasswordMode::Generated => ("Acak".to_string(), "Smart Password Builder".to_string()),
    };

    Ok(PreparedBatchPlan {
        plan_id,
        kind: PlanKind::Lock {
            algorithm: config.algorithm,
            permissions: config.permissions.clone(),
            auto_verify: config.auto_verify,
        },
        password_mode_label: mode_label,
        password_source_label: source_label,
        output_dir: PathBuf::from(config.output.output_dir.trim()),
        conflict_policy: config.output.conflict_policy,
        tasks,
        non_runnable,
        report,
    })
}

pub fn simulate_unlock(
    config: &UnlockBatchConfig,
    vault: &SessionVault,
    entitlements: &Entitlements,
    cpu_threads: usize,
) -> AppResult<PreparedBatchPlan> {
    let start = Instant::now();
    if config.files.is_empty() {
        return Err(AppError::validation(
            "Belum ada file PDF yang dipilih.",
            "Pilih minimal satu file PDF terkunci yang ingin dibuka.",
        ));
    }

    let plan_id = Uuid::now_v7().to_string();

    let (excel_matches, unmatched_rows) = if config.password_mode == PasswordMode::Excel {
        let (outcomes, unmatched) =
            match_files_to_excel(&config.files, &vault.excel_entries, config.match_mode);
        (Some(outcomes), unmatched)
    } else {
        (None, Vec::new())
    };

    let mut claimed = HashSet::new();
    let planned_paths: Vec<PlannedPath> = config
        .files
        .iter()
        .map(|f| plan_output_path(f, &config.output, &mut claimed))
        .collect();

    let resolved: Vec<Result<(SecretText, String), (&'static str, String, &'static str)>> = config
        .files
        .iter()
        .enumerate()
        .map(|(idx, _)| match config.password_mode {
            PasswordMode::Global => {
                let Some(upw) = &vault.global_user else {
                    return Err((
                        "EMPTY_PASSWORD",
                        "Password buka belum diisi.".to_string(),
                        "Masukkan password yang digunakan untuk membuka file PDF.",
                    ));
                };
                if upw.is_empty() {
                    return Err((
                        "EMPTY_PASSWORD",
                        "Password buka kosong.".to_string(),
                        "Masukkan password yang benar.",
                    ));
                }
                Ok((upw.clone(), "Global".to_string()))
            }
            _ => {
                let outcomes = excel_matches.as_ref().unwrap();
                match &outcomes[idx] {
                    MatchOutcome::Matched { entry, .. } => {
                        if entry.user_password.is_empty() {
                            return Err((
                                "EMPTY_PASSWORD",
                                format!("Sel password kosong pada baris Excel {}.", entry.row_number),
                                "Isi kolom password di Excel.",
                            ));
                        }
                        Ok((
                            entry.user_password.clone(),
                            format!("Excel baris {}", entry.row_number),
                        ))
                    }
                    MatchOutcome::NotFound => Err((
                        "NO_PASSWORD",
                        "Tidak ada baris Excel yang cocok untuk file ini.".to_string(),
                        "Tambahkan file di Excel atau ubah mode pencocokan.",
                    )),
                    MatchOutcome::Ambiguous { matched_rows } => Err((
                        "AMBIGUOUS_MATCH",
                        format!("Cocok dengan beberapa baris Excel ({:?}).", matched_rows),
                        "Gunakan Exact Match.",
                    )),
                    MatchOutcome::ConflictingDuplicates { matched_rows } => Err((
                        "CONFLICTING_DUPLICATE",
                        format!("Baris duplikat berbeda di Excel ({:?}).", matched_rows),
                        "Bersihkan duplikat di Excel.",
                    )),
                }
            }
        })
        .collect();

    let engine = LopdfEngine::new();
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(cpu_threads.max(1))
        .build()
        .map_err(|e| AppError::io(format!("Gagal membuat thread pool: {e}"), None::<&str>))?;

    let per_file: Vec<(SimulationItem, Option<ExecutableTask>, Option<SkippedOrFailedPlanItem>)> =
        pool.install(|| {
            config
                .files
                .par_iter()
                .enumerate()
                .map(|(idx, f)| {
                    let planned = &planned_paths[idx];
                    let secret_res = &resolved[idx];

                    let (out_path, warnings, path_err) = match planned {
                        PlannedPath::Ready {
                            path,
                            will_overwrite,
                            renamed_from_conflict,
                        } => {
                            let mut w = Vec::new();
                            if *will_overwrite {
                                w.push("File output sudah ada dan akan ditimpa.".to_string());
                            } else if *renamed_from_conflict {
                                w.push("Nama file bentrok; otomatis diberi nomor urut.".to_string());
                            }
                            (Some(path.clone()), w, None)
                        }
                        PlannedPath::SkipConflict { existing_path } => (
                            Some(existing_path.clone()),
                            Vec::new(),
                            Some((
                                SimulationStatus::Skipped,
                                "SKIPPED_CONFLICT",
                                "File output sudah ada (aturan: Lewati).".to_string(),
                                None,
                            )),
                        ),
                        PlannedPath::OutputEqualsSource => (
                            None,
                            Vec::new(),
                            Some((
                                SimulationStatus::Error,
                                "OUTPUT_IS_SOURCE",
                                "Output akan menimpa file asli.".to_string(),
                                Some("Pilih folder output berbeda."),
                            )),
                        ),
                        PlannedPath::InvalidOutputDir => (
                            None,
                            Vec::new(),
                            Some((
                                SimulationStatus::Error,
                                "INVALID_OUTPUT_DIR",
                                "Folder output belum dipilih.".to_string(),
                                Some("Pilih folder tujuan."),
                            )),
                        ),
                    };

                    let out_str = out_path.as_ref().map(|p| p.to_string_lossy().to_string());
                    let out_name = out_path
                        .as_ref()
                        .and_then(|p| p.file_name())
                        .map(|n| n.to_string_lossy().to_string());

                    if let Some((status, code, msg, sugg)) = path_err {
                        let item = SimulationItem {
                            file_id: f.id.clone(),
                            source_path: f.path.clone(),
                            file_name: f.file_name.clone(),
                            relative_folder: f.relative_folder.clone(),
                            output_path: out_str.clone(),
                            output_file_name: out_name,
                            size_bytes: f.size_bytes,
                            has_password: secret_res.is_ok(),
                            password_source_label: secret_res
                                .as_ref()
                                .map(|(_, l)| l.clone())
                                .unwrap_or_else(|_| "-".to_string()),
                            status,
                            code: code.to_string(),
                            message: msg.clone(),
                            suggestion: sugg.map(String::from),
                            warnings,
                        };
                        let nr = SkippedOrFailedPlanItem {
                            source_path: f.path.clone(),
                            output_path: out_str,
                            size_bytes: f.size_bytes,
                            status: if status == SimulationStatus::Skipped {
                                "skipped"
                            } else {
                                "failed"
                            },
                            code: code.to_string(),
                            message: msg,
                        };
                        return (item, None, Some(nr));
                    }

                    let (pw, label) = match secret_res {
                        Ok(pair) => pair,
                        Err((code, msg, sugg)) => {
                            let item = SimulationItem {
                                file_id: f.id.clone(),
                                source_path: f.path.clone(),
                                file_name: f.file_name.clone(),
                                relative_folder: f.relative_folder.clone(),
                                output_path: out_str.clone(),
                                output_file_name: out_name,
                                size_bytes: f.size_bytes,
                                has_password: false,
                                password_source_label: "-".to_string(),
                                status: SimulationStatus::Error,
                                code: (*code).to_string(),
                                message: msg.clone(),
                                suggestion: Some((*sugg).to_string()),
                                warnings,
                            };
                            let nr = SkippedOrFailedPlanItem {
                                source_path: f.path.clone(),
                                output_path: out_str,
                                size_bytes: f.size_bytes,
                                status: "failed",
                                code: (*code).to_string(),
                                message: msg.clone(),
                            };
                            return (item, None, Some(nr));
                        }
                    };

                    let bytes = match read_file_readonly(Path::new(&f.path)) {
                        Ok(b) => b,
                        Err(e) => {
                            let msg = format!("Gagal membaca file: {e}");
                            let item = SimulationItem {
                                file_id: f.id.clone(),
                                source_path: f.path.clone(),
                                file_name: f.file_name.clone(),
                                relative_folder: f.relative_folder.clone(),
                                output_path: out_str.clone(),
                                output_file_name: out_name,
                                size_bytes: f.size_bytes,
                                has_password: true,
                                password_source_label: label.clone(),
                                status: SimulationStatus::Error,
                                code: "FILE_UNREADABLE".to_string(),
                                message: msg.clone(),
                                suggestion: Some("Pastikan file tidak sedang dibuka aplikasi lain.".to_string()),
                                warnings,
                            };
                            let nr = SkippedOrFailedPlanItem {
                                source_path: f.path.clone(),
                                output_path: out_str,
                                size_bytes: f.size_bytes,
                                status: "failed",
                                code: "FILE_UNREADABLE".to_string(),
                                message: msg,
                            };
                            return (item, None, Some(nr));
                        }
                    };

                    let info = match engine.inspect(&bytes) {
                        Ok(i) => i,
                        Err(err) => {
                            let msg = err.message_id();
                            let code = err.code().to_string();
                            let item = SimulationItem {
                                file_id: f.id.clone(),
                                source_path: f.path.clone(),
                                file_name: f.file_name.clone(),
                                relative_folder: f.relative_folder.clone(),
                                output_path: out_str.clone(),
                                output_file_name: out_name,
                                size_bytes: f.size_bytes,
                                has_password: true,
                                password_source_label: label.clone(),
                                status: SimulationStatus::Error,
                                code: code.clone(),
                                message: msg.clone(),
                                suggestion: Some(err.suggestion_id().to_string()),
                                warnings,
                            };
                            let nr = SkippedOrFailedPlanItem {
                                source_path: f.path.clone(),
                                output_path: out_str,
                                size_bytes: f.size_bytes,
                                status: "failed",
                                code,
                                message: msg,
                            };
                            return (item, None, Some(nr));
                        }
                    };

                    if !info.is_encrypted {
                        let msg = "File PDF ini tidak terkunci.".to_string();
                        let item = SimulationItem {
                            file_id: f.id.clone(),
                            source_path: f.path.clone(),
                            file_name: f.file_name.clone(),
                            relative_folder: f.relative_folder.clone(),
                            output_path: out_str.clone(),
                            output_file_name: out_name,
                            size_bytes: f.size_bytes,
                            has_password: true,
                            password_source_label: label.clone(),
                            status: SimulationStatus::Skipped,
                            code: "NOT_ENCRYPTED".to_string(),
                            message: msg.clone(),
                            suggestion: Some("File tidak memerlukan proses Buka Kunci.".to_string()),
                            warnings,
                        };
                        let nr = SkippedOrFailedPlanItem {
                            source_path: f.path.clone(),
                            output_path: out_str,
                            size_bytes: f.size_bytes,
                            status: "skipped",
                            code: "NOT_ENCRYPTED".to_string(),
                            message: msg,
                        };
                        return (item, None, Some(nr));
                    }

                    let status = if warnings.is_empty() {
                        SimulationStatus::Ready
                    } else {
                        SimulationStatus::Warning
                    };
                    let msg = if warnings.is_empty() {
                        "Siap dibuka kuncinya".to_string()
                    } else {
                        warnings.join(" ")
                    };

                    let task = ExecutableTask {
                        file_id: f.id.clone(),
                        source_path: PathBuf::from(&f.path),
                        file_name: f.file_name.clone(),
                        output_path: out_path.unwrap(),
                        size_bytes: f.size_bytes,
                        expected_pages: info.page_count,
                        user_password: pw.clone(),
                        owner_password: None,
                        allow_overwrite: config.output.conflict_policy == ConflictPolicy::Overwrite,
                    };

                    let item = SimulationItem {
                        file_id: f.id.clone(),
                        source_path: f.path.clone(),
                        file_name: f.file_name.clone(),
                        relative_folder: f.relative_folder.clone(),
                        output_path: out_str,
                        output_file_name: out_name,
                        size_bytes: f.size_bytes,
                        has_password: true,
                        password_source_label: label.clone(),
                        status,
                        code: "READY".to_string(),
                        message: msg,
                        suggestion: None,
                        warnings,
                    };

                    (item, Some(task), None)
                })
                .collect()
        });

    let mut items = Vec::with_capacity(per_file.len());
    let mut tasks = Vec::new();
    let mut non_runnable = Vec::new();
    let mut ready_count = 0usize;
    let mut warning_count = 0usize;
    let mut error_count = 0usize;
    let mut skipped_count = 0usize;

    for (item, task_opt, non_run_opt) in per_file {
        match item.status {
            SimulationStatus::Ready => ready_count += 1,
            SimulationStatus::Warning => warning_count += 1,
            SimulationStatus::Error => error_count += 1,
            SimulationStatus::Skipped => skipped_count += 1,
        }
        items.push(item);
        if let Some(t) = task_opt {
            tasks.push(t);
        }
        if let Some(nr) = non_run_opt {
            non_runnable.push(nr);
        }
    }

    let processable_count = tasks.len();
    let trial_limited = entitlements
        .max_files_per_batch
        .map(|cap| processable_count > cap)
        .unwrap_or(false);

    let report = SimulationReport {
        plan_id: plan_id.clone(),
        items,
        unmatched_rows,
        ready_count,
        warning_count,
        error_count,
        skipped_count,
        processable_count,
        trial_limited,
        trial_max_files: entitlements.max_files_per_batch,
        duration_ms: start.elapsed().as_millis() as u64,
    };

    let (mode_label, source_label) = match config.password_mode {
        PasswordMode::Global => ("Global".to_string(), "Password Tunggal".to_string()),
        _ => (
            "Excel".to_string(),
            config
                .excel_source_name
                .clone()
                .or_else(|| vault.excel_source_name.clone())
                .unwrap_or_else(|| "File Excel".to_string()),
        ),
    };

    Ok(PreparedBatchPlan {
        plan_id,
        kind: PlanKind::Unlock,
        password_mode_label: mode_label,
        password_source_label: source_label,
        output_dir: PathBuf::from(config.output.output_dir.trim()),
        conflict_policy: config.output.conflict_policy,
        tasks,
        non_runnable,
        report,
    })
}

pub fn export_simulation_xlsx(report: &SimulationReport, output_path: &Path) -> AppResult<()> {
    let mut wb = Workbook::new();
    let bold = Format::new().set_bold();

    let sheet = wb.add_worksheet();
    sheet.set_name("Hasil_Simulasi").ok();
    let headers = [
        "No",
        "Nama File",
        "Folder Asal",
        "Status",
        "Kode",
        "Sumber Password",
        "File Output",
        "Keterangan",
        "Saran Perbaikan",
    ];
    for (c, h) in headers.iter().enumerate() {
        sheet.write_string_with_format(0, c as u16, *h, &bold).ok();
    }
    for (idx, item) in report.items.iter().enumerate() {
        let r = (idx + 1) as u32;
        sheet.write_number(r, 0, (idx + 1) as f64).ok();
        sheet.write_string(r, 1, &item.file_name).ok();
        sheet.write_string(r, 2, &item.relative_folder).ok();
        let status_id = match item.status {
            SimulationStatus::Ready => "Siap Diproses",
            SimulationStatus::Warning => "Peringatan",
            SimulationStatus::Error => "Gagal",
            SimulationStatus::Skipped => "Dilewati",
        };
        sheet.write_string(r, 3, status_id).ok();
        sheet.write_string(r, 4, &item.code).ok();
        sheet.write_string(r, 5, &item.password_source_label).ok();
        sheet
            .write_string(r, 6, item.output_path.as_deref().unwrap_or("-"))
            .ok();
        sheet.write_string(r, 7, &item.message).ok();
        sheet
            .write_string(r, 8, item.suggestion.as_deref().unwrap_or(""))
            .ok();
    }
    sheet.set_freeze_panes(1, 0).ok();
    sheet.set_column_width(0, 6).ok();
    sheet.set_column_width(1, 34).ok();
    sheet.set_column_width(2, 22).ok();
    sheet.set_column_width(3, 16).ok();
    sheet.set_column_width(4, 20).ok();
    sheet.set_column_width(5, 18).ok();
    sheet.set_column_width(6, 42).ok();
    sheet.set_column_width(7, 42).ok();
    sheet.set_column_width(8, 42).ok();

    if !report.unmatched_rows.is_empty() {
        let s2 = wb.add_worksheet();
        s2.set_name("Excel_Tanpa_File").ok();
        s2.write_string_with_format(0, 0, "Baris Excel", &bold).ok();
        s2.write_string_with_format(0, 1, "Nama File di Excel", &bold).ok();
        s2.write_string_with_format(0, 2, "Folder", &bold).ok();
        s2.write_string_with_format(0, 3, "Keterangan", &bold).ok();
        for (idx, u) in report.unmatched_rows.iter().enumerate() {
            let r = (idx + 1) as u32;
            s2.write_number(r, 0, u.row_number as f64).ok();
            s2.write_string(r, 1, &u.file_key).ok();
            s2.write_string(r, 2, u.folder_key.as_deref().unwrap_or("")).ok();
            s2.write_string(r, 3, &u.reason).ok();
        }
        s2.set_column_width(1, 34).ok();
        s2.set_column_width(3, 44).ok();
    }

    if let Some(parent) = output_path.parent() {
        fs::create_dir_all(parent).ok();
    }
    wb.save(output_path)
        .map_err(|e| AppError::io(format!("Gagal mengekspor hasil simulasi: {e}"), None::<&str>))?;
    Ok(())
}
