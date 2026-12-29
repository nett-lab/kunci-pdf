use crate::core::scan::ScannedFile;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use std::path::{Path, PathBuf};

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum ConflictPolicy {
    AutoRename,
    Skip,
    Overwrite,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct OutputConfig {
    pub output_dir: String,
    pub preserve_subfolders: bool,
    pub prefix: String,
    pub suffix: String,
    pub conflict_policy: ConflictPolicy,
}

#[derive(Debug, Clone)]
pub enum PlannedPath {
    Ready {
        path: PathBuf,
        will_overwrite: bool,
        renamed_from_conflict: bool,
    },
    SkipConflict {
        existing_path: PathBuf,
    },
    OutputEqualsSource,
    InvalidOutputDir,
}

fn sanitize_affix(raw: &str) -> String {
    raw.chars()
        .filter(|c| !matches!(c, '<' | '>' | ':' | '"' | '/' | '\\' | '|' | '?' | '*'))
        .collect()
}

fn canonical_lower(path: &Path) -> String {
    let resolved = dunce::canonicalize(path).unwrap_or_else(|_| path.to_path_buf());
    resolved.to_string_lossy().to_lowercase()
}

/// Deterministically compute output path for a single file within a serial plan pass.
/// Tracks `claimed` lowercased paths so two files in the same batch never collide.
pub fn plan_output_path(
    file: &ScannedFile,
    output: &OutputConfig,
    claimed: &mut HashSet<String>,
) -> PlannedPath {
    let out_root = PathBuf::from(output.output_dir.trim());
    if output.output_dir.trim().is_empty() {
        return PlannedPath::InvalidOutputDir;
    }

    let base_dir = if output.preserve_subfolders && !file.relative_folder.trim().is_empty() {
        out_root.join(&file.relative_folder)
    } else {
        out_root
    };

    let src_path = Path::new(&file.path);
    let stem = src_path
        .file_stem()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "dokumen".to_string());
    let ext = src_path
        .extension()
        .map(|e| e.to_string_lossy().to_string())
        .unwrap_or_else(|| "pdf".to_string());

    let prefix = sanitize_affix(&output.prefix);
    let suffix = sanitize_affix(&output.suffix);
    let base_name = format!("{prefix}{stem}{suffix}");

    let src_canon = canonical_lower(src_path);

    let candidate_for = |counter: Option<usize>| -> PathBuf {
        match counter {
            None => base_dir.join(format!("{base_name}.{ext}")),
            Some(n) => base_dir.join(format!("{base_name} ({n}).{ext}")),
        }
    };

    let first = candidate_for(None);
    let first_key = canonical_lower(&first);

    // Non-destructive guarantee: never overwrite the original source file
    if first_key == src_canon {
        return PlannedPath::OutputEqualsSource;
    }

    let exists_on_disk = first.exists();
    let already_claimed = claimed.contains(&first_key);

    if !exists_on_disk && !already_claimed {
        claimed.insert(first_key);
        return PlannedPath::Ready {
            path: first,
            will_overwrite: false,
            renamed_from_conflict: false,
        };
    }

    match output.conflict_policy {
        ConflictPolicy::Skip => PlannedPath::SkipConflict {
            existing_path: first,
        },
        ConflictPolicy::Overwrite => {
            if already_claimed {
                // Two inputs in the same batch map to the same output; fall back to numbering so we don't clobber our own batch output
                let mut n = 2usize;
                loop {
                    let cand = candidate_for(Some(n));
                    let key = canonical_lower(&cand);
                    if key != src_canon && !claimed.contains(&key) {
                        claimed.insert(key);
                        let will_overwrite = cand.exists();
                        return PlannedPath::Ready {
                            path: cand,
                            will_overwrite,
                            renamed_from_conflict: true,
                        };
                    }
                    n += 1;
                }
            } else {
                claimed.insert(first_key);
                PlannedPath::Ready {
                    path: first,
                    will_overwrite: true,
                    renamed_from_conflict: false,
                }
            }
        }
        ConflictPolicy::AutoRename => {
            let mut n = 2usize;
            loop {
                let cand = candidate_for(Some(n));
                let key = canonical_lower(&cand);
                if key != src_canon && !cand.exists() && !claimed.contains(&key) {
                    claimed.insert(key);
                    return PlannedPath::Ready {
                        path: cand,
                        will_overwrite: false,
                        renamed_from_conflict: true,
                    };
                }
                n += 1;
            }
        }
    }
}
