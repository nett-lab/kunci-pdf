use crate::core::scan::ScannedFile;
use crate::core::secret::ExcelPasswordEntry;
use serde::{Deserialize, Serialize};
use std::collections::HashSet;
use unicode_normalization::UnicodeNormalization;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum MatchMode {
    Exact,
    Prefix,
    Keyword,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct UnmatchedExcelRow {
    pub row_number: usize,
    pub file_key: String,
    pub folder_key: Option<String>,
    pub reason: String,
}

#[derive(Debug, Clone)]
pub enum MatchOutcome<'a> {
    Matched {
        entry: &'a ExcelPasswordEntry,
        duplicate_warning: bool,
    },
    NotFound,
    Ambiguous {
        matched_rows: Vec<usize>,
    },
    ConflictingDuplicates {
        matched_rows: Vec<usize>,
    },
}

fn norm_text(s: &str) -> String {
    s.nfc().collect::<String>().trim().to_lowercase()
}

fn strip_pdf_ext(name: &str) -> &str {
    let lower = name.to_lowercase();
    if lower.ends_with(".pdf") && name.len() >= 4 {
        &name[..name.len() - 4]
    } else {
        name
    }
}

fn norm_folder(s: &str) -> String {
    norm_text(s)
        .replace('/', "\\")
        .trim_matches('\\')
        .to_string()
}

fn token_boundary_match(haystack: &str, needle: &str) -> bool {
    if needle.is_empty() {
        return false;
    }
    if haystack == needle {
        return true;
    }
    let is_sep = |b: u8| matches!(b, b'_' | b'-' | b' ' | b'.' | b'(' | b')' | b'[' | b']');
    let h = haystack.as_bytes();
    let n = needle.as_bytes();
    if n.len() > h.len() {
        return false;
    }
    let mut pos = 0;
    while pos + n.len() <= h.len() {
        if let Some(rel) = haystack[pos..].find(needle) {
            let start = pos + rel;
            let end = start + n.len();
            let left_ok = start == 0 || is_sep(h[start - 1]);
            let right_ok = end == h.len() || is_sep(h[end]);
            if left_ok && right_ok {
                return true;
            }
            pos = start + 1;
        } else {
            break;
        }
    }
    false
}

fn entry_matches_file(entry: &ExcelPasswordEntry, file: &ScannedFile, mode: MatchMode) -> bool {
    // If Excel specifies Folder_Asal, enforce folder match
    if let Some(folder_key) = &entry.folder_key {
        let fk = norm_folder(folder_key);
        if !fk.is_empty() && norm_folder(&file.relative_folder) != fk {
            return false;
        }
    }

    let key_norm = norm_text(strip_pdf_ext(&entry.file_key));
    let file_stem_norm = norm_text(strip_pdf_ext(&file.file_name));

    if key_norm.is_empty() {
        return false;
    }

    match mode {
        MatchMode::Exact => file_stem_norm == key_norm,
        MatchMode::Prefix => file_stem_norm.starts_with(&key_norm),
        MatchMode::Keyword => token_boundary_match(&file_stem_norm, &key_norm),
    }
}

pub fn match_files_to_excel<'a>(
    files: &[ScannedFile],
    entries: &'a [ExcelPasswordEntry],
    mode: MatchMode,
) -> (Vec<MatchOutcome<'a>>, Vec<UnmatchedExcelRow>) {
    let mut matched_entry_indices = HashSet::new();
    let mut outcomes = Vec::with_capacity(files.len());

    for file in files {
        let hits: Vec<(usize, &ExcelPasswordEntry)> = entries
            .iter()
            .enumerate()
            .filter(|(_, e)| entry_matches_file(e, file, mode))
            .collect();

        if hits.is_empty() {
            outcomes.push(MatchOutcome::NotFound);
        } else if hits.len() == 1 {
            let (idx, entry) = hits[0];
            matched_entry_indices.insert(idx);
            outcomes.push(MatchOutcome::Matched {
                entry,
                duplicate_warning: false,
            });
        } else {
            // Multiple rows matched. Check if they are duplicate identical keys with identical password.
            let first = hits[0].1;
            let same_key = hits
                .iter()
                .all(|(_, e)| norm_text(&e.file_key) == norm_text(&first.file_key));
            let same_pw = hits
                .iter()
                .all(|(_, e)| e.user_password.expose() == first.user_password.expose());

            for (idx, _) in &hits {
                matched_entry_indices.insert(*idx);
            }

            if same_key && same_pw {
                outcomes.push(MatchOutcome::Matched {
                    entry: first,
                    duplicate_warning: true,
                });
            } else if same_key {
                outcomes.push(MatchOutcome::ConflictingDuplicates {
                    matched_rows: hits.iter().map(|(_, e)| e.row_number).collect(),
                });
            } else {
                outcomes.push(MatchOutcome::Ambiguous {
                    matched_rows: hits.iter().map(|(_, e)| e.row_number).collect(),
                });
            }
        }
    }

    let unmatched = entries
        .iter()
        .enumerate()
        .filter(|(idx, _)| !matched_entry_indices.contains(idx))
        .map(|(_, e)| UnmatchedExcelRow {
            row_number: e.row_number,
            file_key: e.file_key.clone(),
            folder_key: e.folder_key.clone(),
            reason: "Tidak ditemukan file PDF yang cocok di daftar input.".to_string(),
        })
        .collect();

    (outcomes, unmatched)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::core::secret::SecretText;

    fn mk_file(name: &str, folder: &str) -> ScannedFile {
        ScannedFile {
            id: name.into(),
            path: format!("C:\\in\\{folder}\\{name}"),
            file_name: name.into(),
            relative_folder: folder.into(),
            root_folder: "C:\\in".into(),
            size_bytes: 100,
        }
    }

    fn mk_entry(row: usize, key: &str, pw: &str) -> ExcelPasswordEntry {
        ExcelPasswordEntry {
            row_number: row,
            file_key: key.into(),
            folder_key: None,
            user_password: SecretText::new(pw),
            owner_password: None,
            trimmed_whitespace: false,
            from_numeric_cell: false,
            from_date_cell: false,
        }
    }

    #[test]
    fn exact_prefix_keyword_and_unmatched() {
        let files = vec![
            mk_file("EMP-001_SlipGaji.pdf", ""),
            mk_file("EMP-002_SlipGaji.pdf", ""),
        ];
        let entries = vec![
            mk_entry(2, "EMP-001", "pw1"),
            mk_entry(3, "EMP-999", "pw999"),
        ];

        let (outcomes, unmatched) = match_files_to_excel(&files, &entries, MatchMode::Prefix);
        assert!(matches!(outcomes[0], MatchOutcome::Matched { .. }));
        assert!(matches!(outcomes[1], MatchOutcome::NotFound));
        assert_eq!(unmatched.len(), 1);
        assert_eq!(unmatched[0].file_key, "EMP-999");
    }
}
