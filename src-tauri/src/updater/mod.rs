//! Safe offline-friendly Auto-Updater for KunciPDF.
//! Supports GitHub Releases (`owner/repo`) and custom JSON manifest URLs.
//! Downloads the Windows `.exe` with streaming progress + PE header & SHA-256 verification,
//! and safely replaces the running `.exe` (with rollback backup) or launches the NSIS installer
//! without ever modifying SQLite audit logs, presets, or license files.

use crate::error::{AppError, AppResult};
use serde::{Deserialize, Serialize};
use sha2::{Digest, Sha256};
use std::fs::{self, File};
use std::io::{Read, Write};
use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Arc;
use std::time::{Duration, Instant};

pub const CURRENT_VERSION: &str = env!("CARGO_PKG_VERSION");
pub const DEFAULT_UPDATE_SOURCE: &str = "nett-lab/kunci-pdf";

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateCheckResult {
    pub current_version: String,
    pub latest_version: String,
    pub update_available: bool,
    pub skipped: bool,
    pub release_notes: String,
    pub published_at: Option<String>,
    pub asset_name: String,
    pub download_url: String,
    pub size_bytes: Option<u64>,
    pub sha256: Option<String>,
    pub is_installer: bool,
    pub release_page_url: Option<String>,
    pub can_overwrite_in_place: bool,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum UpdatePhase {
    Downloading,
    Verifying,
    Applying,
    Cancelled,
    Error,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UpdateProgressEvent {
    pub phase: UpdatePhase,
    pub bytes_downloaded: u64,
    pub total_bytes: Option<u64>,
    pub percent: u8,
    pub message: String,
}

#[derive(Debug, Deserialize)]
struct GitHubAsset {
    name: String,
    browser_download_url: String,
    size: Option<u64>,
    digest: Option<String>,
}

#[derive(Debug, Deserialize)]
struct GitHubRelease {
    tag_name: String,
    name: Option<String>,
    body: Option<String>,
    html_url: Option<String>,
    published_at: Option<String>,
    assets: Vec<GitHubAsset>,
}

#[derive(Debug, Deserialize)]
#[serde(rename_all = "camelCase")]
struct CustomManifest {
    version: String,
    release_notes: Option<String>,
    published_at: Option<String>,
    download_url: String,
    file_name: Option<String>,
    size_bytes: Option<u64>,
    sha256: Option<String>,
    is_installer: Option<bool>,
    release_page_url: Option<String>,
}

pub fn parse_semver(raw: &str) -> Option<(u64, u64, u64)> {
    let cleaned = raw.trim().trim_start_matches(['v', 'V']);
    let main_part = cleaned.split(['-', '+']).next()?;
    let mut parts = main_part.split('.');
    let major = parts.next()?.parse::<u64>().ok()?;
    let minor = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    let patch = parts.next().unwrap_or("0").parse::<u64>().ok()?;
    Some((major, minor, patch))
}

pub fn is_newer_version(current: &str, latest: &str) -> bool {
    match (parse_semver(current), parse_semver(latest)) {
        (Some(c), Some(l)) => l > c,
        _ => false,
    }
}

/// Normalize user input into either a GitHub Releases API URL or a direct HTTPS JSON manifest URL.
pub fn resolve_update_endpoint(source: &str) -> AppResult<(String, bool)> {
    let s = source.trim();
    if s.is_empty() {
        return Err(AppError::validation(
            "Sumber pembaruan (repository GitHub atau URL manifest) belum diatur.",
            "Isi format 'owner/nama-repo' (misal: username/kunci-pdf) atau URL HTTPS manifest JSON di menu Pengaturan.",
        ));
    }

    // Direct JSON manifest URL
    if s.starts_with("https://") && s.ends_with(".json") {
        return Ok((s.to_string(), false));
    }

    // GitHub API URL directly
    if s.starts_with("https://api.github.com/repos/") {
        return Ok((s.to_string(), true));
    }

    // GitHub web URL: https://github.com/owner/repo(.git)
    if let Some(rest) = s
        .strip_prefix("https://github.com/")
        .or_else(|| s.strip_prefix("http://github.com/"))
    {
        let parts: Vec<&str> = rest
            .trim_end_matches('/')
            .trim_end_matches(".git")
            .split('/')
            .filter(|p| !p.is_empty())
            .collect();
        if parts.len() >= 2 {
            return Ok((
                format!(
                    "https://api.github.com/repos/{}/{}/releases/latest",
                    parts[0], parts[1]
                ),
                true,
            ));
        }
    }

    // Short form: owner/repo
    let parts: Vec<&str> = s
        .trim_matches('/')
        .split('/')
        .filter(|p| !p.is_empty())
        .collect();
    if parts.len() == 2 && !s.contains("://") {
        return Ok((
            format!(
                "https://api.github.com/repos/{}/{}/releases/latest",
                parts[0], parts[1]
            ),
            true,
        ));
    }

    // Allow localhost HTTP for local testing only
    if s.starts_with("http://localhost") || s.starts_with("http://127.0.0.1") {
        return Ok((s.to_string(), false));
    }

    Err(AppError::validation(
        "Format sumber pembaruan tidak valid.",
        "Gunakan format 'owner/repo' GitHub atau URL HTTPS yang valid menuju file JSON manifest.",
    ))
}

fn check_exe_dir_writable() -> bool {
    let Ok(exe) = std::env::current_exe() else {
        return false;
    };
    let Some(dir) = exe.parent() else {
        return false;
    };
    let probe = dir.join(format!(".kuncipdf_write_probe_{}.tmp", std::process::id()));
    match File::create(&probe) {
        Ok(_) => {
            let _ = fs::remove_file(&probe);
            true
        }
        Err(_) => false,
    }
}

fn extract_sha256_from_digest(digest: Option<&str>) -> Option<String> {
    let raw = digest?.trim();
    let hex = raw.strip_prefix("sha256:").unwrap_or(raw).trim();
    if hex.len() == 64 && hex.chars().all(|c| c.is_ascii_hexdigit()) {
        Some(hex.to_lowercase())
    } else {
        None
    }
}

fn parse_sha256_for_asset(text: &str, asset_name: &str) -> Option<String> {
    let target = asset_name.to_lowercase();
    for line in text.lines() {
        let trimmed = line.trim();
        if trimmed.is_empty() {
            continue;
        }
        let mut parts = trimmed.split_whitespace();
        let first = parts.next()?;
        let rest = parts.next().map(|s| s.trim_start_matches('*').to_lowercase());
        if first.len() == 64 && first.chars().all(|c| c.is_ascii_hexdigit()) {
            // Single-hash `.sha256` file or matching filename entry in `checksums.sha256`
            if rest.is_none() || rest.as_deref() == Some(target.as_str()) {
                return Some(first.to_lowercase());
            }
        }
    }
    None
}

fn choose_windows_exe_asset(assets: &[GitHubAsset], prefer_standalone: bool) -> Option<&GitHubAsset> {
    let exe_assets: Vec<&GitHubAsset> = assets
        .iter()
        .filter(|a| a.name.to_lowercase().ends_with(".exe"))
        .collect();
    if exe_assets.is_empty() {
        return None;
    }

    let is_setup = |name: &str| {
        let lower = name.to_lowercase();
        lower.contains("setup") || lower.contains("installer")
    };

    if prefer_standalone {
        // Prefer raw standalone kuncipdf.exe that can be directly overwritten in place
        exe_assets
            .iter()
            .copied()
            .find(|a| !is_setup(&a.name))
            .or_else(|| exe_assets.first().copied())
    } else {
        // Installed mode: still allow direct standalone .exe if only standalone exists, or setup installer
        exe_assets
            .iter()
            .copied()
            .find(|a| is_setup(&a.name))
            .or_else(|| exe_assets.first().copied())
    }
}

pub fn check_for_updates(
    source: &str,
    is_portable: bool,
    skipped_version: Option<&str>,
    include_skipped: bool,
) -> AppResult<UpdateCheckResult> {
    let (url, is_github_api) = resolve_update_endpoint(source)?;
    let can_overwrite = check_exe_dir_writable();

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(8))
        .timeout_read(Duration::from_secs(12))
        .build();

    let mut req = agent
        .get(&url)
        .set("User-Agent", concat!("KunciPDF/", env!("CARGO_PKG_VERSION")));
    if is_github_api {
        req = req.set("Accept", "application/vnd.github+json");
    }

    let resp = match req.call() {
        Ok(r) => r,
        Err(ureq::Error::Status(404, _)) if is_github_api => {
            return Err(AppError::new(
                "UPDATE_NO_RELEASE_YET",
                "Belum ada rilis (Release) publik yang dipublikasikan di repositori GitHub.",
                Some("Publikasikan rilis pertama di GitHub Releases (misal tag v1.0.1 beserta file .exe) agar pengguna menerima notifikasi pembaruan."),
            ));
        }
        Err(e) => {
            return Err(AppError::new(
                "UPDATE_CHECK_FAILED",
                format!("Tidak dapat memeriksa pembaruan: {e}"),
                Some("Pastikan koneksi internet aktif dan repositori GitHub bersifat publik serta memiliki Release."),
            ));
        }
    };

    if is_github_api {
        let rel: GitHubRelease = resp.into_json().map_err(|e| {
            AppError::new(
                "UPDATE_PARSE_ERROR",
                format!("Respons GitHub Release tidak dapat dibaca: {e}"),
                Some("Pastikan repositori memiliki minimal satu Release publik."),
            )
        })?;

        let latest_clean = rel.tag_name.trim().trim_start_matches(['v', 'V']).to_string();
        let newer = is_newer_version(CURRENT_VERSION, &latest_clean);
        let skipped = !include_skipped
            && skipped_version
                .map(|sv| sv.trim().eq_ignore_ascii_case(&latest_clean))
                .unwrap_or(false);

        // If exe folder is writable, prefer direct standalone .exe overwrite in portable mode
        let asset = choose_windows_exe_asset(&rel.assets, is_portable || can_overwrite)
            .ok_or_else(|| {
                AppError::new(
                    "UPDATE_ASSET_MISSING",
                    "Rilis terbaru ditemukan, tetapi tidak memiliki file .exe Windows.",
                    Some("Unggah kuncipdf.exe atau KunciPDF_x.y.z_x64-setup.exe pada aset GitHub Release."),
                )
            })?;

        let lower_name = asset.name.to_lowercase();
        let is_installer = lower_name.contains("setup") || lower_name.contains("installer");
        let mut sha256 = extract_sha256_from_digest(asset.digest.as_deref());

        // Fallback: if release includes a `checksums.sha256` or `<asset>.sha256` file, fetch and parse it
        if sha256.is_none() {
            let sha_asset = rel.assets.iter().find(|a| {
                let n = a.name.to_lowercase();
                n == format!("{lower_name}.sha256")
                    || n == "checksums.sha256"
                    || n == "sha256sums.txt"
            });
            if let Some(sa) = sha_asset {
                if let Ok(r) = agent
                    .get(&sa.browser_download_url)
                    .set("User-Agent", concat!("KunciPDF/", env!("CARGO_PKG_VERSION")))
                    .call()
                {
                    if let Ok(txt) = r.into_string() {
                        sha256 = parse_sha256_for_asset(&txt, &asset.name);
                    }
                }
            }
        }

        let notes = rel
            .body
            .filter(|b| !b.trim().is_empty())
            .or(rel.name)
            .unwrap_or_else(|| "Perbaikan bug dan peningkatan performa.".to_string());

        Ok(UpdateCheckResult {
            current_version: CURRENT_VERSION.to_string(),
            latest_version: latest_clean,
            update_available: newer && !skipped,
            skipped,
            release_notes: notes,
            published_at: rel.published_at,
            asset_name: asset.name.clone(),
            download_url: asset.browser_download_url.clone(),
            size_bytes: asset.size,
            sha256,
            is_installer,
            release_page_url: rel.html_url,
            can_overwrite_in_place: can_overwrite,
        })
    } else {
        let manifest: CustomManifest = resp.into_json().map_err(|e| {
            AppError::new(
                "UPDATE_PARSE_ERROR",
                format!("Manifest pembaruan JSON tidak valid: {e}"),
                Some("Pastikan format JSON sesuai dokumentasi pembaruan KunciPDF."),
            )
        })?;

        let latest_clean = manifest.version.trim().trim_start_matches(['v', 'V']).to_string();
        let newer = is_newer_version(CURRENT_VERSION, &latest_clean);
        let skipped = !include_skipped
            && skipped_version
                .map(|sv| sv.trim().eq_ignore_ascii_case(&latest_clean))
                .unwrap_or(false);

        let asset_name = manifest.file_name.unwrap_or_else(|| {
            manifest
                .download_url
                .rsplit('/')
                .next()
                .unwrap_or("kuncipdf.exe")
                .to_string()
        });
        let lower_name = asset_name.to_lowercase();
        let is_installer = manifest
            .is_installer
            .unwrap_or_else(|| lower_name.contains("setup") || lower_name.contains("installer"));

        Ok(UpdateCheckResult {
            current_version: CURRENT_VERSION.to_string(),
            latest_version: latest_clean,
            update_available: newer && !skipped,
            skipped,
            release_notes: manifest
                .release_notes
                .unwrap_or_else(|| "Pembaruan versi terbaru KunciPDF.".to_string()),
            published_at: manifest.published_at,
            asset_name,
            download_url: manifest.download_url,
            size_bytes: manifest.size_bytes,
            sha256: extract_sha256_from_digest(manifest.sha256.as_deref()),
            is_installer,
            release_page_url: manifest.release_page_url,
            can_overwrite_in_place: can_overwrite,
        })
    }
}

fn hex_encode_lower(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut s, "{:02x}", b);
    }
    s
}

/// Download `.exe` with streaming progress, verify PE magic (`MZ`) and optional SHA-256,
/// then stage it safely without touching user databases, presets, or licenses.
pub fn download_and_stage_exe<F>(
    download_url: &str,
    file_name: &str,
    expected_sha256: Option<&str>,
    is_installer: bool,
    cancel_flag: Arc<AtomicBool>,
    mut emit: F,
) -> AppResult<PathBuf>
where
    F: FnMut(UpdateProgressEvent),
{
    if !download_url.starts_with("https://")
        && !download_url.starts_with("http://localhost")
        && !download_url.starts_with("http://127.0.0.1")
    {
        return Err(AppError::new(
            "UPDATE_URL_INSECURE",
            "Tautan unduhan pembaruan wajib menggunakan protokol HTTPS.",
            Some("Pastikan rilis berasal dari HTTPS resmi (seperti GitHub Releases)."),
        ));
    }

    let staged_path = if is_installer {
        let dir = std::env::temp_dir().join("KunciPDF_Update");
        fs::create_dir_all(&dir)?;
        let safe_name: String = file_name
            .chars()
            .filter(|c| c.is_ascii_alphanumeric() || matches!(c, '.' | '-' | '_'))
            .collect();
        dir.join(if safe_name.is_empty() {
            "KunciPDF-setup.exe".to_string()
        } else {
            safe_name
        })
    } else {
        let current_exe = std::env::current_exe().map_err(|e| {
            AppError::io(format!("Tidak dapat menemukan path executable aktif: {e}"), None::<&str>)
        })?;
        let exe_dir = current_exe.parent().ok_or_else(|| {
            AppError::io("Folder executable tidak ditemukan.", None::<&str>)
        })?;
        if !check_exe_dir_writable() {
            return Err(AppError::new(
                "UPDATE_DIR_READONLY",
                "Folder aplikasi saat ini dilindungi sistem sehingga file .exe tidak bisa ditimpa langsung.",
                Some("Jalankan aplikasi sebagai Administrator, atau unduh installer Setup (.exe) dari halaman rilis GitHub."),
            ));
        }
        exe_dir.join("kuncipdf.exe.new")
    };

    let part_path = staged_path.with_extension("part");

    emit(UpdateProgressEvent {
        phase: UpdatePhase::Downloading,
        bytes_downloaded: 0,
        total_bytes: None,
        percent: 0,
        message: "Menghubungkan ke server unduhan...".to_string(),
    });

    let agent = ureq::AgentBuilder::new()
        .timeout_connect(Duration::from_secs(15))
        .timeout_read(Duration::from_secs(30))
        .build();

    let resp = agent
        .get(download_url)
        .set("User-Agent", concat!("KunciPDF/", env!("CARGO_PKG_VERSION")))
        .call()
        .map_err(|e| {
            AppError::new(
                "UPDATE_DOWNLOAD_FAILED",
                format!("Gagal mengunduh file pembaruan: {e}"),
                Some("Periksa koneksi internet Anda lalu coba lagi."),
            )
        })?;

    let total_bytes = resp
        .header("Content-Length")
        .and_then(|v| v.parse::<u64>().ok());

    let mut reader = resp.into_reader();
    let mut out_file = File::create(&part_path)?;
    let mut hasher = Sha256::new();
    let mut buf = [0u8; 64 * 1024];
    let mut downloaded: u64 = 0;
    let mut first_two = [0u8; 2];
    let mut captured_magic = 0usize;
    let mut last_emit = Instant::now() - Duration::from_millis(200);

    loop {
        if cancel_flag.load(Ordering::SeqCst) {
            drop(out_file);
            let _ = fs::remove_file(&part_path);
            emit(UpdateProgressEvent {
                phase: UpdatePhase::Cancelled,
                bytes_downloaded: downloaded,
                total_bytes,
                percent: 0,
                message: "Unduhan pembaruan dibatalkan.".to_string(),
            });
            return Err(AppError::new(
                "UPDATE_CANCELLED",
                "Unduhan pembaruan dibatalkan oleh pengguna.",
                None::<&str>,
            ));
        }

        let n = reader.read(&mut buf).map_err(|e| {
            let _ = fs::remove_file(&part_path);
            AppError::new(
                "UPDATE_DOWNLOAD_INTERRUPTED",
                format!("Koneksi terputus saat mengunduh pembaruan: {e}"),
                Some("Coba unduh ulang saat koneksi internet stabil."),
            )
        })?;
        if n == 0 {
            break;
        }

        if captured_magic < 2 {
            let need = (2 - captured_magic).min(n);
            first_two[captured_magic..captured_magic + need].copy_from_slice(&buf[..need]);
            captured_magic += need;
        }

        out_file.write_all(&buf[..n])?;
        hasher.update(&buf[..n]);
        downloaded += n as u64;

        if last_emit.elapsed() >= Duration::from_millis(100) {
            let pct = total_bytes
                .filter(|&t| t > 0)
                .map(|t| ((downloaded.saturating_mul(100)) / t).min(100) as u8)
                .unwrap_or(0);
            emit(UpdateProgressEvent {
                phase: UpdatePhase::Downloading,
                bytes_downloaded: downloaded,
                total_bytes,
                percent: pct,
                message: "Mengunduh file pembaruan...".to_string(),
            });
            last_emit = Instant::now();
        }
    }

    out_file.sync_all()?;
    drop(out_file);

    emit(UpdateProgressEvent {
        phase: UpdatePhase::Verifying,
        bytes_downloaded: downloaded,
        total_bytes: total_bytes.or(Some(downloaded)),
        percent: 100,
        message: "Memverifikasi integritas file executable (.exe)...".to_string(),
    });

    // 1. Verify Windows PE magic header ('MZ')
    if downloaded < 1024 || first_two != *b"MZ" {
        let _ = fs::remove_file(&part_path);
        return Err(AppError::new(
            "UPDATE_INVALID_EXE",
            "File yang diunduh bukan executable Windows (.exe) yang valid.",
            Some("Pastikan aset rilis di GitHub adalah file .exe yang benar."),
        ));
    }

    // 2. Verify SHA-256 digest if provided by GitHub Release or manifest
    if let Some(expected) = expected_sha256.filter(|s| !s.is_empty()) {
        let actual = hex_encode_lower(&hasher.finalize());
        if !actual.eq_ignore_ascii_case(expected.trim()) {
            let _ = fs::remove_file(&part_path);
            return Err(AppError::new(
                "UPDATE_CHECKSUM_MISMATCH",
                "Verifikasi checksum SHA-256 gagal! File pembaruan tidak cocok atau rusak.",
                Some("Pembaruan dibatalkan demi keamanan. Coba unduh ulang atau periksa rilis resmi."),
            ));
        }
    }

    if staged_path.exists() {
        let _ = fs::remove_file(&staged_path);
    }
    fs::rename(&part_path, &staged_path)?;

    emit(UpdateProgressEvent {
        phase: UpdatePhase::Applying,
        bytes_downloaded: downloaded,
        total_bytes: total_bytes.or(Some(downloaded)),
        percent: 100,
        message: if is_installer {
            "Menjalankan installer pembaruan..."
        } else {
            "Menimpa file kuncipdf.exe dengan aman dan memulai ulang aplikasi..."
        }
        .to_string(),
    });

    Ok(staged_path)
}

/// Apply the verified staged `.exe`:
/// - If installer: launches the NSIS installer so it upgrades cleanly while keeping AppData intact.
/// - If standalone `.exe`: spawns a hidden self-deleting helper script that waits for this PID to exit,
///   backs up the old `.exe`, atomically overwrites it with the new `.exe` (with rollback on error),
///   preserves `KunciPDF-data/` & `portable.flag`, and relaunches the updated `kuncipdf.exe`.
pub fn launch_staged_update(staged_path: &Path, is_installer: bool) -> AppResult<()> {
    #[cfg(windows)]
    {
        use std::os::windows::process::CommandExt;
        const CREATE_NO_WINDOW: u32 = 0x0800_0000;

        if is_installer {
            std::process::Command::new(staged_path)
                .spawn()
                .map_err(|e| {
                    AppError::io(
                        format!("Gagal menjalankan installer pembaruan: {e}"),
                        Some("Coba jalankan file installer secara manual."),
                    )
                })?;
            return Ok(());
        }

        let current_exe = std::env::current_exe()?;
        let pid = std::process::id();
        let target_str = current_exe.to_string_lossy().to_string();
        let staged_str = staged_path.to_string_lossy().to_string();
        let backup_str = format!("{target_str}.bak");

        let script_path = std::env::temp_dir().join(format!("kuncipdf_updater_{pid}.cmd"));
        let script = format!(
            "@echo off\r\n\
             setlocal\r\n\
             set \"PID={pid}\"\r\n\
             set \"TARGET={target_str}\"\r\n\
             set \"STAGED={staged_str}\"\r\n\
             set \"BACKUP={backup_str}\"\r\n\
             set /a TRIES=0\r\n\
             :waitloop\r\n\
             tasklist /FI \"PID eq %PID%\" 2>NUL | find /I \"%PID%\" >NUL\r\n\
             if not errorlevel 1 (\r\n\
               set /a TRIES+=1\r\n\
               if %TRIES% GEQ 30 goto apply\r\n\
               timeout /t 1 /nobreak >NUL\r\n\
               goto waitloop\r\n\
             )\r\n\
             :apply\r\n\
             copy /Y \"%TARGET%\" \"%BACKUP%\" >NUL 2>&1\r\n\
             move /Y \"%STAGED%\" \"%TARGET%\" >NUL 2>&1\r\n\
             if errorlevel 1 (\r\n\
               if exist \"%BACKUP%\" move /Y \"%BACKUP%\" \"%TARGET%\" >NUL 2>&1\r\n\
               goto launch\r\n\
             )\r\n\
             if exist \"%BACKUP%\" del /F /Q \"%BACKUP%\" >NUL 2>&1\r\n\
             :launch\r\n\
             start \"\" \"%TARGET%\"\r\n\
             del /F /Q \"%~f0\" >NUL 2>&1\r\n"
        );

        fs::write(&script_path, script)?;

        std::process::Command::new("cmd.exe")
            .args(["/C", &script_path.to_string_lossy()])
            .creation_flags(CREATE_NO_WINDOW)
            .spawn()
            .map_err(|e| {
                AppError::io(
                    format!("Gagal memulai proses penggantian .exe: {e}"),
                    None::<&str>,
                )
            })?;

        Ok(())
    }

    #[cfg(not(windows))]
    {
        let _ = (staged_path, is_installer);
        Err(AppError::io(
            "Pembaruan otomatis .exe hanya didukung pada Windows.",
            None::<&str>,
        ))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn semver_comparison_works() {
        assert!(is_newer_version("1.0.0", "1.0.1"));
        assert!(is_newer_version("1.0.0", "v1.2.0"));
        assert!(is_newer_version("1.9.9", "2.0.0"));
        assert!(!is_newer_version("1.0.0", "1.0.0"));
        assert!(!is_newer_version("1.2.0", "1.1.9"));
    }

    #[test]
    fn resolve_github_and_custom_urls() {
        let (u1, gh1) = resolve_update_endpoint("acme/kunci-pdf").unwrap();
        assert!(gh1);
        assert_eq!(u1, "https://api.github.com/repos/acme/kunci-pdf/releases/latest");

        let (u2, gh2) = resolve_update_endpoint("https://github.com/acme/kunci-pdf/").unwrap();
        assert!(gh2);
        assert_eq!(u2, "https://api.github.com/repos/acme/kunci-pdf/releases/latest");

        let (u3, gh3) = resolve_update_endpoint("https://dl.kuncipdf.id/latest.json").unwrap();
        assert!(!gh3);
        assert_eq!(u3, "https://dl.kuncipdf.id/latest.json");
    }

    #[test]
    fn parses_checksums_sha256_file() {
        let h1 = "a".repeat(64);
        let h2 = "b".repeat(64);
        let content = format!("{h1}  kuncipdf.exe\n{h2}  KunciPDF_1.0.1_x64-setup.exe\n");
        assert_eq!(
            parse_sha256_for_asset(&content, "kuncipdf.exe").as_deref(),
            Some(h1.as_str())
        );
        assert_eq!(
            parse_sha256_for_asset(&content, "KunciPDF_1.0.1_x64-setup.exe").as_deref(),
            Some(h2.as_str())
        );
        assert_eq!(parse_sha256_for_asset(&content, "other.exe"), None);
    }
}
