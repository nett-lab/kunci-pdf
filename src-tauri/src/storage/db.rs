use crate::core::pdf::{EncryptionAlgorithm, PdfPermissionsConfig};
use crate::error::{AppError, AppResult};
use crate::storage::paths::AppPaths;
use parking_lot::Mutex;
use rusqlite::{params, Connection};
use rust_xlsxwriter::{Format, Workbook};
use serde::{Deserialize, Serialize};
use std::path::Path;
use time::format_description::well_known::Rfc3339;
use time::OffsetDateTime;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditSessionSummary {
    pub id: String,
    pub kind: String,
    pub started_at: String,
    pub finished_at: Option<String>,
    pub windows_user: String,
    pub password_mode: String,
    pub password_source: String,
    pub output_dir: String,
    pub total: usize,
    pub success: usize,
    pub failed: usize,
    pub skipped: usize,
    pub duration_ms: u64,
    pub outcome: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditSessionFile {
    pub id: i64,
    pub session_id: String,
    pub source_path: String,
    pub output_path: Option<String>,
    pub size_bytes: u64,
    pub status: String,
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AuditSessionDetail {
    pub session: AuditSessionSummary,
    pub files: Vec<AuditSessionFile>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct NewAuditFileRow {
    pub source_path: String,
    pub output_path: Option<String>,
    pub size_bytes: u64,
    pub status: String,
    pub code: String,
    pub message: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetOutputConfig {
    pub output_dir: String,
    pub preserve_subfolders: bool,
    pub prefix: String,
    pub suffix: String,
    pub conflict_policy: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct PresetConfig {
    pub password_mode: String,
    pub match_mode: String,
    pub algorithm: EncryptionAlgorithm,
    pub permissions: PdfPermissionsConfig,
    pub output: PresetOutputConfig,
    pub auto_verify: bool,
    pub excel_path: Option<String>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SavedPreset {
    pub id: i64,
    pub name: String,
    pub description: String,
    pub config: PresetConfig,
    pub updated_at: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppSettings {
    pub cpu_threads: usize,
    pub max_cpu_threads: usize,
    pub theme: String,
    pub data_dir: String,
    pub is_portable: bool,
    pub app_version: String,
    pub update_source: String,
    pub auto_check_updates: bool,
    pub skipped_version: Option<String>,
}

pub struct Storage {
    conn: Mutex<Connection>,
    pub paths: AppPaths,
}

impl Storage {
    pub fn open(paths: AppPaths) -> AppResult<Self> {
        let conn = Connection::open(&paths.db_path)?;
        conn.execute_batch(
            "PRAGMA journal_mode = WAL;
             PRAGMA synchronous = NORMAL;
             PRAGMA foreign_keys = ON;",
        )?;
        let storage = Self {
            conn: Mutex::new(conn),
            paths,
        };
        storage.migrate()?;
        Ok(storage)
    }

    fn migrate(&self) -> AppResult<()> {
        let conn = self.conn.lock();
        conn.execute_batch(
            "CREATE TABLE IF NOT EXISTS schema_version (
                version INTEGER PRIMARY KEY
            );
            CREATE TABLE IF NOT EXISTS sessions (
                id TEXT PRIMARY KEY,
                kind TEXT NOT NULL,
                started_at TEXT NOT NULL,
                finished_at TEXT,
                windows_user TEXT NOT NULL,
                password_mode TEXT NOT NULL,
                password_source TEXT NOT NULL,
                output_dir TEXT NOT NULL,
                total INTEGER NOT NULL DEFAULT 0,
                success INTEGER NOT NULL DEFAULT 0,
                failed INTEGER NOT NULL DEFAULT 0,
                skipped INTEGER NOT NULL DEFAULT 0,
                duration_ms INTEGER NOT NULL DEFAULT 0,
                outcome TEXT NOT NULL DEFAULT 'running'
            );
            CREATE TABLE IF NOT EXISTS session_files (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                session_id TEXT NOT NULL,
                source_path TEXT NOT NULL,
                output_path TEXT,
                size_bytes INTEGER NOT NULL DEFAULT 0,
                status TEXT NOT NULL,
                code TEXT NOT NULL,
                message TEXT NOT NULL,
                FOREIGN KEY (session_id) REFERENCES sessions(id) ON DELETE CASCADE
            );
            CREATE INDEX IF NOT EXISTS idx_session_files_session_id ON session_files(session_id);
            CREATE TABLE IF NOT EXISTS presets (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                name TEXT NOT NULL,
                description TEXT NOT NULL DEFAULT '',
                config_json TEXT NOT NULL,
                updated_at TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS settings (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            );",
        )?;
        conn.execute("INSERT OR IGNORE INTO schema_version(version) VALUES (1)", [])?;
        Ok(())
    }

    pub fn now_iso() -> String {
        OffsetDateTime::now_utc()
            .format(&Rfc3339)
            .unwrap_or_else(|_| "1970-01-01T00:00:00Z".to_string())
    }

    pub fn create_session(
        &self,
        id: &str,
        kind: &str,
        windows_user: &str,
        password_mode: &str,
        password_source: &str,
        output_dir: &str,
        total: usize,
    ) -> AppResult<()> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT INTO sessions (id, kind, started_at, windows_user, password_mode, password_source, output_dir, total, outcome)
             VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, 'running')",
            params![
                id,
                kind,
                Self::now_iso(),
                windows_user,
                password_mode,
                password_source,
                output_dir,
                total as i64
            ],
        )?;
        Ok(())
    }

    pub fn insert_session_files(&self, session_id: &str, rows: &[NewAuditFileRow]) -> AppResult<()> {
        if rows.is_empty() {
            return Ok(());
        }
        let mut conn = self.conn.lock();
        let tx = conn.transaction()?;
        {
            let mut stmt = tx.prepare(
                "INSERT INTO session_files (session_id, source_path, output_path, size_bytes, status, code, message)
                 VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7)",
            )?;
            for row in rows {
                stmt.execute(params![
                    session_id,
                    row.source_path,
                    row.output_path,
                    row.size_bytes as i64,
                    row.status,
                    row.code,
                    row.message
                ])?;
            }
        }
        tx.commit()?;
        Ok(())
    }

    pub fn finalize_session(
        &self,
        session_id: &str,
        success: usize,
        failed: usize,
        skipped: usize,
        duration_ms: u64,
        outcome: &str,
    ) -> AppResult<()> {
        let conn = self.conn.lock();
        conn.execute(
            "UPDATE sessions
             SET finished_at = ?1, success = ?2, failed = ?3, skipped = ?4, duration_ms = ?5, outcome = ?6
             WHERE id = ?7",
            params![
                Self::now_iso(),
                success as i64,
                failed as i64,
                skipped as i64,
                duration_ms as i64,
                outcome,
                session_id
            ],
        )?;
        Ok(())
    }

    pub fn list_sessions(
        &self,
        search: Option<&str>,
        kind: Option<&str>,
    ) -> AppResult<Vec<AuditSessionSummary>> {
        let conn = self.conn.lock();
        let mut sql = String::from(
            "SELECT id, kind, started_at, finished_at, windows_user, password_mode, password_source, output_dir,
                    total, success, failed, skipped, duration_ms, outcome
             FROM sessions WHERE 1=1",
        );
        let mut binds: Vec<String> = Vec::new();
        if let Some(k) = kind.filter(|s| !s.is_empty() && *s != "all") {
            sql.push_str(" AND kind = ?");
            binds.push(k.to_string());
        }
        if let Some(q) = search.filter(|s| !s.trim().is_empty()) {
            sql.push_str(
                " AND (id LIKE ? OR windows_user LIKE ? OR password_mode LIKE ? OR password_source LIKE ? OR output_dir LIKE ?)",
            );
            let pat = format!("%{}%", q.trim());
            for _ in 0..5 {
                binds.push(pat.clone());
            }
        }
        sql.push_str(" ORDER BY started_at DESC LIMIT 500");

        let mut stmt = conn.prepare(&sql)?;
        let rows = stmt
            .query_map(rusqlite::params_from_iter(binds.iter()), |row| {
                Ok(AuditSessionSummary {
                    id: row.get(0)?,
                    kind: row.get(1)?,
                    started_at: row.get(2)?,
                    finished_at: row.get(3)?,
                    windows_user: row.get(4)?,
                    password_mode: row.get(5)?,
                    password_source: row.get(6)?,
                    output_dir: row.get(7)?,
                    total: row.get::<_, i64>(8)?.max(0) as usize,
                    success: row.get::<_, i64>(9)?.max(0) as usize,
                    failed: row.get::<_, i64>(10)?.max(0) as usize,
                    skipped: row.get::<_, i64>(11)?.max(0) as usize,
                    duration_ms: row.get::<_, i64>(12)?.max(0) as u64,
                    outcome: row.get(13)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn get_session_detail(&self, session_id: &str) -> AppResult<AuditSessionDetail> {
        let conn = self.conn.lock();
        let session = conn
            .query_row(
                "SELECT id, kind, started_at, finished_at, windows_user, password_mode, password_source, output_dir,
                        total, success, failed, skipped, duration_ms, outcome
                 FROM sessions WHERE id = ?1",
                params![session_id],
                |row| {
                    Ok(AuditSessionSummary {
                        id: row.get(0)?,
                        kind: row.get(1)?,
                        started_at: row.get(2)?,
                        finished_at: row.get(3)?,
                        windows_user: row.get(4)?,
                        password_mode: row.get(5)?,
                        password_source: row.get(6)?,
                        output_dir: row.get(7)?,
                        total: row.get::<_, i64>(8)?.max(0) as usize,
                        success: row.get::<_, i64>(9)?.max(0) as usize,
                        failed: row.get::<_, i64>(10)?.max(0) as usize,
                        skipped: row.get::<_, i64>(11)?.max(0) as usize,
                        duration_ms: row.get::<_, i64>(12)?.max(0) as u64,
                        outcome: row.get(13)?,
                    })
                },
            )
            .map_err(|_| {
                AppError::new(
                    "SESSION_NOT_FOUND",
                    "Sesi riwayat tidak ditemukan.",
                    Some("Muat ulang daftar riwayat."),
                )
            })?;

        let mut stmt = conn.prepare(
            "SELECT id, session_id, source_path, output_path, size_bytes, status, code, message
             FROM session_files WHERE session_id = ?1 ORDER BY id ASC",
        )?;
        let files = stmt
            .query_map(params![session_id], |row| {
                Ok(AuditSessionFile {
                    id: row.get(0)?,
                    session_id: row.get(1)?,
                    source_path: row.get(2)?,
                    output_path: row.get(3)?,
                    size_bytes: row.get::<_, i64>(4)?.max(0) as u64,
                    status: row.get(5)?,
                    code: row.get(6)?,
                    message: row.get(7)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;

        Ok(AuditSessionDetail { session, files })
    }

    pub fn export_session_report(
        &self,
        session_id: &str,
        format: &str,
        output_path: &Path,
    ) -> AppResult<()> {
        let detail = self.get_session_detail(session_id)?;
        match format {
            "csv" => {
                let mut wtr = csv::Writer::from_path(output_path)
                    .map_err(|e| AppError::io(format!("Gagal menulis CSV: {e}"), None::<&str>))?;
                wtr.write_record([
                    "ID_Sesi",
                    "Jenis",
                    "Waktu_Mulai",
                    "Operator_Windows",
                    "Mode_Password",
                    "Password_Tersamar",
                    "File_Asal",
                    "File_Output",
                    "Ukuran_Byte",
                    "Status",
                    "Kode",
                    "Keterangan",
                ])
                .map_err(|e| AppError::io(format!("Gagal menulis header CSV: {e}"), None::<&str>))?;

                for f in &detail.files {
                    wtr.write_record([
                        detail.session.id.as_str(),
                        detail.session.kind.as_str(),
                        detail.session.started_at.as_str(),
                        detail.session.windows_user.as_str(),
                        detail.session.password_mode.as_str(),
                        "****",
                        f.source_path.as_str(),
                        f.output_path.as_deref().unwrap_or("-"),
                        &f.size_bytes.to_string(),
                        f.status.as_str(),
                        f.code.as_str(),
                        f.message.as_str(),
                    ])
                    .map_err(|e| AppError::io(format!("Gagal menulis baris CSV: {e}"), None::<&str>))?;
                }
                wtr.flush()?;
                Ok(())
            }
            _ => {
                let mut workbook = Workbook::new();
                let header_fmt = Format::new().set_bold();

                // Sheet 1: Ringkasan
                let summary = workbook.add_worksheet();
                summary.set_name("Ringkasan_Sesi").ok();
                let meta: [(&str, String); 11] = [
                    ("ID Sesi", detail.session.id.clone()),
                    ("Jenis Proses", if detail.session.kind == "unlock" { "Buka Kunci" } else { "Kunci PDF" }.to_string()),
                    ("Waktu Mulai", detail.session.started_at.clone()),
                    ("Waktu Selesai", detail.session.finished_at.clone().unwrap_or_else(|| "-".to_string())),
                    ("Operator (Windows User)", detail.session.windows_user.clone()),
                    ("Mode Password", detail.session.password_mode.clone()),
                    ("Sumber Password", detail.session.password_source.clone()),
                    ("Password Tersimpan", "**** (Tidak pernah dicatat demi keamanan)".to_string()),
                    ("Folder Output", detail.session.output_dir.clone()),
                    ("Total / Berhasil / Gagal / Dilewati", format!("{} / {} / {} / {}", detail.session.total, detail.session.success, detail.session.failed, detail.session.skipped)),
                    ("Durasi (detik)", format!("{:.2}", detail.session.duration_ms as f64 / 1000.0)),
                ];
                for (r, (k, v)) in meta.iter().enumerate() {
                    summary.write_string_with_format(r as u32, 0, *k, &header_fmt).ok();
                    summary.write_string(r as u32, 1, v).ok();
                }
                summary.set_column_width(0, 32).ok();
                summary.set_column_width(1, 64).ok();

                // Sheet 2: Detail File
                let sheet = workbook.add_worksheet();
                sheet.set_name("Daftar_File").ok();
                let headers = [
                    "No",
                    "File Asal",
                    "File Output",
                    "Ukuran (Byte)",
                    "Password",
                    "Status",
                    "Kode",
                    "Keterangan",
                ];
                for (c, h) in headers.iter().enumerate() {
                    sheet.write_string_with_format(0, c as u16, *h, &header_fmt).ok();
                }
                for (idx, f) in detail.files.iter().enumerate() {
                    let row = (idx + 1) as u32;
                    sheet.write_number(row, 0, (idx + 1) as f64).ok();
                    sheet.write_string(row, 1, &f.source_path).ok();
                    sheet.write_string(row, 2, f.output_path.as_deref().unwrap_or("-")).ok();
                    sheet.write_number(row, 3, f.size_bytes as f64).ok();
                    sheet.write_string(row, 4, "****").ok();
                    sheet.write_string(row, 5, &f.status).ok();
                    sheet.write_string(row, 6, &f.code).ok();
                    sheet.write_string(row, 7, &f.message).ok();
                }
                sheet.set_freeze_panes(1, 0).ok();
                sheet.set_column_width(0, 6).ok();
                sheet.set_column_width(1, 48).ok();
                sheet.set_column_width(2, 48).ok();
                sheet.set_column_width(3, 14).ok();
                sheet.set_column_width(4, 12).ok();
                sheet.set_column_width(5, 14).ok();
                sheet.set_column_width(6, 20).ok();
                sheet.set_column_width(7, 44).ok();

                workbook
                    .save(output_path)
                    .map_err(|e| AppError::io(format!("Gagal menyimpan laporan Excel: {e}"), None::<&str>))?;
                Ok(())
            }
        }
    }

    pub fn export_all_sessions_summary(&self, format: &str, output_path: &Path) -> AppResult<()> {
        let sessions = self.list_sessions(None, None)?;
        match format {
            "csv" => {
                let mut wtr = csv::Writer::from_path(output_path)
                    .map_err(|e| AppError::io(format!("Gagal menulis CSV: {e}"), None::<&str>))?;
                wtr.write_record([
                    "ID_Sesi",
                    "Jenis",
                    "Waktu_Mulai",
                    "Operator",
                    "Mode_Password",
                    "Password",
                    "Total",
                    "Berhasil",
                    "Gagal",
                    "Dilewati",
                    "Durasi_Detik",
                    "Status_Akhir",
                ])
                .map_err(|e| AppError::io(format!("Gagal menulis CSV: {e}"), None::<&str>))?;
                for s in &sessions {
                    wtr.write_record([
                        s.id.as_str(),
                        s.kind.as_str(),
                        s.started_at.as_str(),
                        s.windows_user.as_str(),
                        s.password_mode.as_str(),
                        "****",
                        &s.total.to_string(),
                        &s.success.to_string(),
                        &s.failed.to_string(),
                        &s.skipped.to_string(),
                        &format!("{:.2}", s.duration_ms as f64 / 1000.0),
                        s.outcome.as_str(),
                    ])
                    .map_err(|e| AppError::io(format!("Gagal menulis CSV: {e}"), None::<&str>))?;
                }
                wtr.flush()?;
                Ok(())
            }
            _ => {
                let mut wb = Workbook::new();
                let header_fmt = Format::new().set_bold();
                let sheet = wb.add_worksheet();
                sheet.set_name("Riwayat_Audit").ok();
                let headers = [
                    "ID Sesi",
                    "Jenis",
                    "Waktu Mulai",
                    "Operator",
                    "Mode Password",
                    "Password",
                    "Total",
                    "Berhasil",
                    "Gagal",
                    "Dilewati",
                    "Durasi (detik)",
                    "Status Akhir",
                ];
                for (c, h) in headers.iter().enumerate() {
                    sheet.write_string_with_format(0, c as u16, *h, &header_fmt).ok();
                }
                for (idx, s) in sessions.iter().enumerate() {
                    let r = (idx + 1) as u32;
                    sheet.write_string(r, 0, &s.id).ok();
                    sheet.write_string(r, 1, &s.kind).ok();
                    sheet.write_string(r, 2, &s.started_at).ok();
                    sheet.write_string(r, 3, &s.windows_user).ok();
                    sheet.write_string(r, 4, &s.password_mode).ok();
                    sheet.write_string(r, 5, "****").ok();
                    sheet.write_number(r, 6, s.total as f64).ok();
                    sheet.write_number(r, 7, s.success as f64).ok();
                    sheet.write_number(r, 8, s.failed as f64).ok();
                    sheet.write_number(r, 9, s.skipped as f64).ok();
                    sheet.write_number(r, 10, s.duration_ms as f64 / 1000.0).ok();
                    sheet.write_string(r, 11, &s.outcome).ok();
                }
                sheet.set_freeze_panes(1, 0).ok();
                sheet.set_column_width(0, 36).ok();
                sheet.set_column_width(2, 24).ok();
                sheet.set_column_width(3, 20).ok();
                sheet.set_column_width(4, 18).ok();
                wb.save(output_path)
                    .map_err(|e| AppError::io(format!("Gagal menyimpan Excel: {e}"), None::<&str>))?;
                Ok(())
            }
        }
    }

    // Presets
    pub fn list_presets(&self) -> AppResult<Vec<SavedPreset>> {
        let conn = self.conn.lock();
        let mut stmt = conn.prepare(
            "SELECT id, name, description, config_json, updated_at FROM presets ORDER BY updated_at DESC",
        )?;
        let rows = stmt
            .query_map([], |row| {
                let json: String = row.get(3)?;
                let config: PresetConfig = serde_json::from_str(&json).unwrap_or(PresetConfig {
                    password_mode: "global".to_string(),
                    match_mode: "exact".to_string(),
                    algorithm: EncryptionAlgorithm::Aes256,
                    permissions: PdfPermissionsConfig::default(),
                    output: PresetOutputConfig {
                        output_dir: String::new(),
                        preserve_subfolders: true,
                        prefix: String::new(),
                        suffix: "_LOCKED".to_string(),
                        conflict_policy: "auto_rename".to_string(),
                    },
                    auto_verify: true,
                    excel_path: None,
                });
                Ok(SavedPreset {
                    id: row.get(0)?,
                    name: row.get(1)?,
                    description: row.get(2)?,
                    config,
                    updated_at: row.get(4)?,
                })
            })?
            .collect::<Result<Vec<_>, _>>()?;
        Ok(rows)
    }

    pub fn save_preset(
        &self,
        id: Option<i64>,
        name: &str,
        description: &str,
        config: &PresetConfig,
    ) -> AppResult<SavedPreset> {
        let trimmed = name.trim();
        if trimmed.is_empty() {
            return Err(AppError::validation(
                "Nama preset tidak boleh kosong.",
                "Masukkan nama yang mudah dikenali, misalnya 'Slip Gaji Bulanan'.",
            ));
        }
        let json = serde_json::to_string(config)
            .map_err(|e| AppError::storage(format!("Gagal menyimpan konfigurasi preset: {e}")))?;
        let now = Self::now_iso();
        let conn = self.conn.lock();

        let saved_id = if let Some(existing_id) = id {
            conn.execute(
                "UPDATE presets SET name = ?1, description = ?2, config_json = ?3, updated_at = ?4 WHERE id = ?5",
                params![trimmed, description.trim(), json, now, existing_id],
            )?;
            existing_id
        } else {
            conn.execute(
                "INSERT INTO presets (name, description, config_json, updated_at) VALUES (?1, ?2, ?3, ?4)",
                params![trimmed, description.trim(), json, now],
            )?;
            conn.last_insert_rowid()
        };

        Ok(SavedPreset {
            id: saved_id,
            name: trimmed.to_string(),
            description: description.trim().to_string(),
            config: config.clone(),
            updated_at: now,
        })
    }

    pub fn delete_preset(&self, id: i64) -> AppResult<()> {
        let conn = self.conn.lock();
        conn.execute("DELETE FROM presets WHERE id = ?1", params![id])?;
        Ok(())
    }

    // Settings
    pub fn get_settings(&self) -> AppResult<AppSettings> {
        let max_threads = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4);
        let default_threads = max_threads.saturating_sub(1).max(1);

        let conn = self.conn.lock();
        let cpu_threads = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'cpu_threads'",
                [],
                |row| row.get::<_, String>(0),
            )
            .ok()
            .and_then(|v| v.parse::<usize>().ok())
            .unwrap_or(default_threads)
            .clamp(1, max_threads);

        let theme = conn
            .query_row("SELECT value FROM settings WHERE key = 'theme'", [], |row| {
                row.get::<_, String>(0)
            })
            .unwrap_or_else(|_| "system".to_string());

        let update_source = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'update_source'",
                [],
                |row| row.get::<_, String>(0),
            )
            .unwrap_or_else(|_| {
                option_env!("KUNCIPDF_UPDATE_REPO")
                    .unwrap_or(crate::updater::DEFAULT_UPDATE_SOURCE)
                    .to_string()
            });

        let auto_check_updates = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'auto_check_updates'",
                [],
                |row| row.get::<_, String>(0),
            )
            .map(|v| v == "true" || v == "1")
            .unwrap_or(true);

        let skipped_version = conn
            .query_row(
                "SELECT value FROM settings WHERE key = 'skipped_version'",
                [],
                |row| row.get::<_, String>(0),
            )
            .ok()
            .filter(|s| !s.trim().is_empty());

        Ok(AppSettings {
            cpu_threads,
            max_cpu_threads: max_threads,
            theme,
            data_dir: self.paths.data_dir.to_string_lossy().to_string(),
            is_portable: self.paths.is_portable,
            app_version: env!("CARGO_PKG_VERSION").to_string(),
            update_source,
            auto_check_updates,
            skipped_version,
        })
    }

    pub fn update_settings(&self, cpu_threads: usize, theme: &str) -> AppResult<AppSettings> {
        let max_threads = std::thread::available_parallelism()
            .map(|n| n.get())
            .unwrap_or(4);
        let clamped = cpu_threads.clamp(1, max_threads);
        let clean_theme = match theme {
            "light" | "dark" | "system" => theme,
            _ => "system",
        };
        let conn = self.conn.lock();
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('cpu_threads', ?1)",
            params![clamped.to_string()],
        )?;
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('theme', ?1)",
            params![clean_theme],
        )?;
        drop(conn);
        self.get_settings()
    }

    pub fn update_updater_settings(
        &self,
        update_source: &str,
        auto_check_updates: bool,
    ) -> AppResult<AppSettings> {
        let conn = self.conn.lock();
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('update_source', ?1)",
            params![update_source.trim()],
        )?;
        conn.execute(
            "INSERT OR REPLACE INTO settings (key, value) VALUES ('auto_check_updates', ?1)",
            params![if auto_check_updates { "true" } else { "false" }],
        )?;
        drop(conn);
        self.get_settings()
    }

    pub fn set_skipped_version(&self, version: Option<&str>) -> AppResult<()> {
        let conn = self.conn.lock();
        match version.filter(|s| !s.trim().is_empty()) {
            Some(v) => {
                conn.execute(
                    "INSERT OR REPLACE INTO settings (key, value) VALUES ('skipped_version', ?1)",
                    params![v.trim()],
                )?;
            }
            None => {
                conn.execute("DELETE FROM settings WHERE key = 'skipped_version'", [])?;
            }
        }
        Ok(())
    }
}

pub fn current_windows_user() -> String {
    std::env::var("USERNAME")
        .or_else(|_| std::env::var("USER"))
        .unwrap_or_else(|_| "Operator".to_string())
}
