use crate::error::AppResult;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::fs::{self, File};
use std::io::Read;
use std::path::{Path, PathBuf};
use uuid::Uuid;
use walkdir::WalkDir;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScannedFile {
    pub id: String,
    pub path: String,
    pub file_name: String,
    pub relative_folder: String,
    pub root_folder: String,
    pub size_bytes: u64,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ScanResult {
    pub files: Vec<ScannedFile>,
    pub total_size_bytes: u64,
    pub skipped_non_pdf: usize,
}

fn has_pdf_extension(path: &Path) -> bool {
    path.extension()
        .map(|e| e.to_string_lossy().eq_ignore_ascii_case("pdf"))
        .unwrap_or(false)
}

/// Quick check whether a file looks like a PDF (extension `.pdf` or `%PDF-` magic header).
fn is_candidate_pdf(path: &Path) -> bool {
    if has_pdf_extension(path) {
        return true;
    }
    if let Ok(mut f) = File::open(path) {
        let mut buf = [0u8; 16];
        if let Ok(n) = f.read(&mut buf) {
            return buf[..n].windows(5).any(|w| w == b"%PDF-");
        }
    }
    false
}

fn canonical_key(path: &Path) -> String {
    let resolved = dunce::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    resolved.to_string_lossy().to_lowercase()
}

pub fn scan_paths(
    paths: &[String],
    include_subfolders: bool,
    exclude_dir: Option<&str>,
) -> AppResult<ScanResult> {
    let exclude_canon: Option<PathBuf> = exclude_dir
        .filter(|s| !s.trim().is_empty())
        .map(PathBuf::from)
        .map(|p| dunce::canonicalize(&p).unwrap_or(p));

    let mut seen = HashSet::new();
    let mut files = Vec::new();
    let mut total_size_bytes = 0u64;
    let mut skipped_non_pdf = 0usize;

    for raw in paths {
        let p = PathBuf::from(raw);
        if !p.exists() {
            continue;
        }
        if p.is_file() {
            if !is_candidate_pdf(&p) {
                skipped_non_pdf += 1;
                continue;
            }
            let key = canonical_key(&p);
            if !seen.insert(key) {
                continue;
            }
            let meta = fs::metadata(&p)?;
            let size_bytes = meta.len();
            total_size_bytes += size_bytes;
            let file_name = p
                .file_name()
                .map(|s| s.to_string_lossy().to_string())
                .unwrap_or_default();
            let root_folder = p
                .parent()
                .map(|d| d.to_string_lossy().to_string())
                .unwrap_or_default();
            files.push(ScannedFile {
                id: Uuid::new_v4().to_string(),
                path: p.to_string_lossy().to_string(),
                file_name,
                relative_folder: String::new(),
                root_folder,
                size_bytes,
            });
        } else if p.is_dir() {
            let root_canon = dunce::canonicalize(&p).unwrap_or_else(|_| p.clone());
            let mut walker = WalkDir::new(&p);
            if !include_subfolders {
                walker = walker.max_depth(1);
            }
            for entry in walker.into_iter().filter_map(Result::ok) {
                let ep = entry.path();
                // Skip temporary directories created by KunciPDF
                if ep
                    .components()
                    .any(|c| c.as_os_str().to_string_lossy().eq_ignore_ascii_case(".kuncipdf-tmp"))
                {
                    continue;
                }
                if let Some(ex) = &exclude_canon {
                    let ep_canon = dunce::canonicalize(ep).unwrap_or_else(|_| ep.to_path_buf());
                    if ep_canon.starts_with(ex) {
                        continue;
                    }
                }
                if !entry.file_type().is_file() {
                    continue;
                }
                if !has_pdf_extension(ep) {
                    skipped_non_pdf += 1;
                    continue;
                }
                let key = canonical_key(ep);
                if !seen.insert(key) {
                    continue;
                }
                let size_bytes = entry.metadata().map(|m| m.len()).unwrap_or(0);
                total_size_bytes += size_bytes;
                let file_name = ep
                    .file_name()
                    .map(|s| s.to_string_lossy().to_string())
                    .unwrap_or_default();
                let rel_folder = ep
                    .parent()
                    .and_then(|parent| {
                        let pc = dunce::canonicalize(parent).unwrap_or_else(|_| parent.to_path_buf());
                        pc.strip_prefix(&root_canon)
                            .ok()
                            .map(|r| r.to_string_lossy().to_string())
                    })
                    .unwrap_or_default();

                files.push(ScannedFile {
                    id: Uuid::new_v4().to_string(),
                    path: ep.to_string_lossy().to_string(),
                    file_name,
                    relative_folder: rel_folder,
                    root_folder: root_canon.to_string_lossy().to_string(),
                    size_bytes,
                });
            }
        }
    }

    // Deterministic order by relative folder then filename
    files.sort_by(|a, b| {
        a.relative_folder
            .to_lowercase()
            .cmp(&b.relative_folder.to_lowercase())
            .then_with(|| a.file_name.to_lowercase().cmp(&b.file_name.to_lowercase()))
    });

    Ok(ScanResult {
        files,
        total_size_bytes,
        skipped_non_pdf,
    })
}
