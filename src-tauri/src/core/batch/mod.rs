use crate::core::pdf::{EncryptRequest, LopdfEngine, PdfEngine};
use crate::core::secret::SessionVault;
use crate::core::simulate::{ExecutableTask, PlanKind, PreparedBatchPlan};
use crate::error::{AppError, AppResult};
use crate::storage::db::{current_windows_user, NewAuditFileRow, Storage};
use crossbeam_channel::unbounded;
use parking_lot::{Condvar, Mutex};
use rayon::prelude::*;
use serde::{Deserialize, Serialize};
use std::fs::{self, File, OpenOptions};
use std::io::{Read, Write};
use std::path::Path;
use std::sync::atomic::{AtomicU8, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};
use uuid::Uuid;

const STATE_RUNNING: u8 = 0;
const STATE_PAUSED: u8 = 1;
const STATE_CANCELLED: u8 = 2;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum BatchPhase {
    Running,
    Paused,
    Cancelling,
    Completed,
    Cancelled,
    Failed,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RecentBatchError {
    pub file_name: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct BatchProgressEvent {
    pub session_id: String,
    pub phase: BatchPhase,
    pub total: usize,
    pub completed: usize,
    pub success: usize,
    pub failed: usize,
    pub skipped: usize,
    pub elapsed_ms: u64,
    pub eta_ms: Option<u64>,
    pub speed_fps: f64,
    pub current_file: Option<String>,
    pub recent_errors: Vec<RecentBatchError>,
}

pub struct BatchControl {
    state: AtomicU8,
    gate_lock: Mutex<()>,
    gate_cvar: Condvar,
}

impl BatchControl {
    pub fn new() -> Self {
        Self {
            state: AtomicU8::new(STATE_RUNNING),
            gate_lock: Mutex::new(()),
            gate_cvar: Condvar::new(),
        }
    }

    pub fn pause(&self) {
        let _ = self.state.compare_exchange(
            STATE_RUNNING,
            STATE_PAUSED,
            Ordering::SeqCst,
            Ordering::SeqCst,
        );
    }

    pub fn resume(&self) {
        if self
            .state
            .compare_exchange(
                STATE_PAUSED,
                STATE_RUNNING,
                Ordering::SeqCst,
                Ordering::SeqCst,
            )
            .is_ok()
        {
            let _guard = self.gate_lock.lock();
            self.gate_cvar.notify_all();
        }
    }

    pub fn cancel(&self) {
        self.state.store(STATE_CANCELLED, Ordering::SeqCst);
        let _guard = self.gate_lock.lock();
        self.gate_cvar.notify_all();
    }

    pub fn is_cancelled(&self) -> bool {
        self.state.load(Ordering::SeqCst) == STATE_CANCELLED
    }

    pub fn is_paused(&self) -> bool {
        self.state.load(Ordering::SeqCst) == STATE_PAUSED
    }

    /// Returns `false` if cancelled while waiting or before starting.
    pub fn wait_if_paused(&self) -> bool {
        loop {
            match self.state.load(Ordering::SeqCst) {
                STATE_RUNNING => return true,
                STATE_CANCELLED => return false,
                STATE_PAUSED => {
                    let mut guard = self.gate_lock.lock();
                    if self.state.load(Ordering::SeqCst) == STATE_PAUSED {
                        self.gate_cvar.wait(&mut guard);
                    }
                }
                _ => return false,
            }
        }
    }
}

impl Default for BatchControl {
    fn default() -> Self {
        Self::new()
    }
}

struct TaskOutcome {
    file_name: String,
    audit_row: NewAuditFileRow,
    ok: bool,
    skipped: bool,
}

fn read_source_readonly(path: &Path) -> Result<Vec<u8>, std::io::Error> {
    let mut f = OpenOptions::new().read(true).open(path)?;
    let len = f.metadata().map(|m| m.len() as usize).unwrap_or(0);
    let mut buf = Vec::with_capacity(len);
    f.read_to_end(&mut buf)?;
    Ok(buf)
}

/// Write output bytes to `<output_dir>/.kuncipdf-tmp/<uuid>.part`, flush + sync_all,
/// then atomically rename into place. Leaves zero half-written files on cancel or crash.
fn commit_output_atomic(
    tmp_dir: &Path,
    final_path: &Path,
    bytes: &[u8],
    allow_overwrite: bool,
) -> Result<(), String> {
    if let Some(parent) = final_path.parent() {
        fs::create_dir_all(parent)
            .map_err(|e| format!("Gagal membuat folder tujuan: {e}"))?;
    }
    fs::create_dir_all(tmp_dir)
        .map_err(|e| format!("Gagal membuat folder sementara: {e}"))?;

    let part_path = tmp_dir.join(format!("{}.part", Uuid::new_v4()));
    {
        let mut f = File::create(&part_path)
            .map_err(|e| format!("Gagal membuat file sementara: {e}"))?;
        f.write_all(bytes)
            .map_err(|e| format!("Gagal menulis file sementara: {e}"))?;
        f.sync_all()
            .map_err(|e| format!("Gagal menyinkronkan data ke disk: {e}"))?;
    }

    if final_path.exists() {
        if allow_overwrite {
            if let Err(e) = fs::remove_file(final_path) {
                let _ = fs::remove_file(&part_path);
                return Err(format!("Gagal menimpa file tujuan yang sudah ada: {e}"));
            }
        } else {
            let _ = fs::remove_file(&part_path);
            return Err("File tujuan sudah dibuat oleh proses lain.".to_string());
        }
    }

    if let Err(e) = fs::rename(&part_path, final_path) {
        // Fallback across volumes if needed (rare since tmp_dir is inside output_dir)
        if fs::copy(&part_path, final_path).is_ok() {
            let _ = fs::remove_file(&part_path);
        } else {
            let _ = fs::remove_file(&part_path);
            return Err(format!("Gagal memindahkan file hasil ke tujuan: {e}"));
        }
    }

    Ok(())
}

pub fn cleanup_temp_dir(tmp_dir: &Path) {
    if tmp_dir.exists() {
        let _ = fs::remove_dir_all(tmp_dir);
    }
}

fn process_one_task(
    engine: &dyn PdfEngine,
    kind: &PlanKind,
    task: &ExecutableTask,
    tmp_dir: &Path,
) -> TaskOutcome {
    let bytes = match read_source_readonly(&task.source_path) {
        Ok(b) => b,
        Err(e) => {
            return TaskOutcome {
                file_name: task.file_name.clone(),
                audit_row: NewAuditFileRow {
                    source_path: task.source_path.to_string_lossy().to_string(),
                    output_path: Some(task.output_path.to_string_lossy().to_string()),
                    size_bytes: task.size_bytes,
                    status: "failed".to_string(),
                    code: "FILE_READ_ERROR".to_string(),
                    message: format!("Gagal membaca file sumber: {e}"),
                },
                ok: false,
                skipped: false,
            };
        }
    };

    let output_bytes = match kind {
        PlanKind::Lock {
            algorithm,
            permissions,
            auto_verify,
        } => {
            let owner_pw = task
                .owner_password
                .clone()
                .unwrap_or_else(|| task.user_password.clone());
            let req = EncryptRequest {
                user_password: task.user_password.clone(),
                owner_password: owner_pw,
                algorithm: *algorithm,
                permissions: permissions.clone(),
            };
            match engine.encrypt(&bytes, &req) {
                Ok(enc) => {
                    if *auto_verify {
                        if let Err(verr) = engine.verify_encrypted(
                            &enc,
                            &task.user_password,
                            task.expected_pages,
                            *algorithm,
                        ) {
                            return TaskOutcome {
                                file_name: task.file_name.clone(),
                                audit_row: NewAuditFileRow {
                                    source_path: task.source_path.to_string_lossy().to_string(),
                                    output_path: None,
                                    size_bytes: task.size_bytes,
                                    status: "failed".to_string(),
                                    code: verr.code().to_string(),
                                    message: verr.message_id(),
                                },
                                ok: false,
                                skipped: false,
                            };
                        }
                    }
                    enc
                }
                Err(err) => {
                    return TaskOutcome {
                        file_name: task.file_name.clone(),
                        audit_row: NewAuditFileRow {
                            source_path: task.source_path.to_string_lossy().to_string(),
                            output_path: None,
                            size_bytes: task.size_bytes,
                            status: "failed".to_string(),
                            code: err.code().to_string(),
                            message: err.message_id(),
                        },
                        ok: false,
                        skipped: false,
                    };
                }
            }
        }
        PlanKind::Unlock => match engine.decrypt(&bytes, &task.user_password) {
            Ok(dec) => dec,
            Err(err) => {
                return TaskOutcome {
                    file_name: task.file_name.clone(),
                    audit_row: NewAuditFileRow {
                        source_path: task.source_path.to_string_lossy().to_string(),
                        output_path: None,
                        size_bytes: task.size_bytes,
                        status: "failed".to_string(),
                        code: err.code().to_string(),
                        message: err.message_id(),
                    },
                    ok: false,
                    skipped: false,
                };
            }
        },
    };

    if let Err(err_msg) = commit_output_atomic(
        tmp_dir,
        &task.output_path,
        &output_bytes,
        task.allow_overwrite,
    ) {
        return TaskOutcome {
            file_name: task.file_name.clone(),
            audit_row: NewAuditFileRow {
                source_path: task.source_path.to_string_lossy().to_string(),
                output_path: Some(task.output_path.to_string_lossy().to_string()),
                size_bytes: task.size_bytes,
                status: "failed".to_string(),
                code: "COMMIT_ERROR".to_string(),
                message: err_msg,
            },
            ok: false,
            skipped: false,
        };
    }

    let ok_msg = match kind {
        PlanKind::Lock { auto_verify, .. } => {
            if *auto_verify {
                "Berhasil dikunci (AES-256) dan terverifikasi".to_string()
            } else {
                "Berhasil dikunci".to_string()
            }
        }
        PlanKind::Unlock => "Berhasil dibuka kuncinya".to_string(),
    };

    TaskOutcome {
        file_name: task.file_name.clone(),
        audit_row: NewAuditFileRow {
            source_path: task.source_path.to_string_lossy().to_string(),
            output_path: Some(task.output_path.to_string_lossy().to_string()),
            size_bytes: task.size_bytes,
            status: "success".to_string(),
            code: "OK".to_string(),
            message: ok_msg,
        },
        ok: true,
        skipped: false,
    }
}

/// Execute a prepared batch plan in parallel on a bounded `rayon` pool.
/// Streams throttled progress updates via `emit`, writes audit log rows (zero passwords),
/// cleans up temporary files, and clears `vault` on finish.
pub fn run_batch_sync<F>(
    session_id: String,
    plan: PreparedBatchPlan,
    control: Arc<BatchControl>,
    storage: Arc<Storage>,
    vault: Arc<Mutex<SessionVault>>,
    cpu_threads: usize,
    mut emit: F,
) -> AppResult<BatchProgressEvent>
where
    F: FnMut(BatchProgressEvent),
{
    let start = Instant::now();
    let kind_str = match plan.kind {
        PlanKind::Lock { .. } => "lock",
        PlanKind::Unlock => "unlock",
    };

    let pre_failed = plan
        .non_runnable
        .iter()
        .filter(|r| r.status == "failed")
        .count();
    let pre_skipped = plan
        .non_runnable
        .iter()
        .filter(|r| r.status == "skipped")
        .count();

    let total_runnable = plan.tasks.len();
    let total_all = total_runnable + plan.non_runnable.len();

    storage.create_session(
        &session_id,
        kind_str,
        &current_windows_user(),
        &plan.password_mode_label,
        &plan.password_source_label,
        &plan.output_dir.to_string_lossy(),
        total_all,
    )?;

    // Record pre-flight skipped/failed items in audit log
    if !plan.non_runnable.is_empty() {
        let rows: Vec<NewAuditFileRow> = plan
            .non_runnable
            .iter()
            .map(|nr| NewAuditFileRow {
                source_path: nr.source_path.clone(),
                output_path: nr.output_path.clone(),
                size_bytes: nr.size_bytes,
                status: nr.status.to_string(),
                code: nr.code.clone(),
                message: nr.message.clone(),
            })
            .collect();
        let _ = storage.insert_session_files(&session_id, &rows);
    }

    let tmp_dir = plan.output_dir.join(".kuncipdf-tmp");
    fs::create_dir_all(&plan.output_dir)?;

    let (tx, rx) = unbounded::<TaskOutcome>();
    let pool = rayon::ThreadPoolBuilder::new()
        .num_threads(cpu_threads.max(1))
        .build()
        .map_err(|e| AppError::io(format!("Gagal inisialisasi worker pool: {e}"), None::<&str>))?;

    let engine = Arc::new(LopdfEngine::new());
    let tasks = plan.tasks;
    let kind = plan.kind.clone();
    let ctrl_workers = Arc::clone(&control);
    let tmp_for_workers = tmp_dir.clone();

    // Worker producer thread
    let worker_handle = std::thread::spawn(move || {
        pool.install(|| {
            tasks.par_iter().for_each(|task| {
                if !ctrl_workers.wait_if_paused() {
                    return;
                }
                if ctrl_workers.is_cancelled() {
                    return;
                }
                let outcome = process_one_task(engine.as_ref(), &kind, task, &tmp_for_workers);
                let _ = tx.send(outcome);
            });
        });
    });

    // Aggregator loop (throttled ~10 Hz, batches audit inserts every 50 items)
    let mut completed = 0usize;
    let mut success = 0usize;
    let mut failed = pre_failed;
    let mut skipped = pre_skipped;
    let mut current_file: Option<String> = None;
    let mut recent_errors: Vec<RecentBatchError> = Vec::new();
    let mut audit_buffer: Vec<NewAuditFileRow> = Vec::with_capacity(64);
    let mut last_emit = Instant::now() - Duration::from_millis(200);
    let mut ewma_fps: f64 = 0.0;
    let mut last_sample_time = Instant::now();
    let mut last_sample_completed = 0usize;

    // Emit initial running event
    emit(BatchProgressEvent {
        session_id: session_id.clone(),
        phase: BatchPhase::Running,
        total: total_runnable,
        completed: 0,
        success: 0,
        failed,
        skipped,
        elapsed_ms: 0,
        eta_ms: None,
        speed_fps: 0.0,
        current_file: None,
        recent_errors: Vec::new(),
    });

    loop {
        match rx.recv_timeout(Duration::from_millis(80)) {
            Ok(outcome) => {
                completed += 1;
                current_file = Some(outcome.file_name.clone());
                if outcome.ok {
                    success += 1;
                } else if outcome.skipped {
                    skipped += 1;
                } else {
                    failed += 1;
                    if recent_errors.len() >= 15 {
                        recent_errors.remove(0);
                    }
                    recent_errors.push(RecentBatchError {
                        file_name: outcome.file_name,
                        message: outcome.audit_row.message.clone(),
                    });
                }
                audit_buffer.push(outcome.audit_row);
                if audit_buffer.len() >= 50 {
                    let _ = storage.insert_session_files(&session_id, &audit_buffer);
                    audit_buffer.clear();
                }
            }
            Err(crossbeam_channel::RecvTimeoutError::Timeout) => {}
            Err(crossbeam_channel::RecvTimeoutError::Disconnected) => break,
        }

        if last_emit.elapsed() >= Duration::from_millis(100) {
            let now = Instant::now();
            let dt = now.duration_since(last_sample_time).as_secs_f64();
            if dt >= 0.25 {
                let inst_fps = (completed - last_sample_completed) as f64 / dt;
                ewma_fps = if ewma_fps == 0.0 {
                    inst_fps
                } else {
                    0.35 * inst_fps + 0.65 * ewma_fps
                };
                last_sample_time = now;
                last_sample_completed = completed;
            }
            let remaining = total_runnable.saturating_sub(completed);
            let eta_ms = if ewma_fps > 0.05 && remaining > 0 {
                Some(((remaining as f64 / ewma_fps) * 1000.0) as u64)
            } else {
                None
            };
            let phase = if control.is_cancelled() {
                BatchPhase::Cancelling
            } else if control.is_paused() {
                BatchPhase::Paused
            } else {
                BatchPhase::Running
            };

            emit(BatchProgressEvent {
                session_id: session_id.clone(),
                phase,
                total: total_runnable,
                completed,
                success,
                failed,
                skipped,
                elapsed_ms: start.elapsed().as_millis() as u64,
                eta_ms,
                speed_fps: ewma_fps,
                current_file: current_file.clone(),
                recent_errors: recent_errors.clone(),
            });
            last_emit = now;
        }
    }

    let _ = worker_handle.join();

    if !audit_buffer.is_empty() {
        let _ = storage.insert_session_files(&session_id, &audit_buffer);
        audit_buffer.clear();
    }

    // Always clean up temporary directory
    cleanup_temp_dir(&tmp_dir);

    // Memory hygiene: wipe all password strings from SessionVault after batch completes/cancels
    vault.lock().clear_all();

    let elapsed_ms = start.elapsed().as_millis() as u64;
    let cancelled = control.is_cancelled();
    let final_phase = if cancelled {
        BatchPhase::Cancelled
    } else {
        BatchPhase::Completed
    };
    let outcome_str = if cancelled { "cancelled" } else { "completed" };
    let avg_fps = if elapsed_ms > 0 {
        (completed as f64) / (elapsed_ms as f64 / 1000.0)
    } else {
        0.0
    };

    let _ = storage.finalize_session(&session_id, success, failed, skipped, elapsed_ms, outcome_str);

    let final_event = BatchProgressEvent {
        session_id,
        phase: final_phase,
        total: total_runnable,
        completed,
        success,
        failed,
        skipped,
        elapsed_ms,
        eta_ms: Some(0),
        speed_fps: avg_fps,
        current_file,
        recent_errors,
    };

    emit(final_event.clone());
    Ok(final_event)
}
