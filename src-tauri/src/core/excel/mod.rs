pub mod agile;

use crate::core::scan::ScannedFile;
use crate::core::secret::{ExcelPasswordEntry, SecretText};
use crate::error::{AppError, AppResult};
use calamine::{open_workbook_auto, Data, Reader};
use rust_xlsxwriter::{Format, Workbook};
use serde::{Deserialize, Serialize};
use std::fs;
use std::path::Path;
use time::{Date, Duration};

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExcelColumnInfo {
    pub index: usize,
    pub header: String,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExcelColumnMapping {
    pub file_col: usize,
    pub folder_col: Option<usize>,
    pub user_pw_col: usize,
    pub owner_pw_col: Option<usize>,
}

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ExcelPreview {
    pub source_path: String,
    pub file_name: String,
    pub sheet_names: Vec<String>,
    pub active_sheet: String,
    pub columns: Vec<ExcelColumnInfo>,
    pub detected_file_col: Option<usize>,
    pub detected_folder_col: Option<usize>,
    pub detected_user_pw_col: Option<usize>,
    pub detected_owner_pw_col: Option<usize>,
    pub row_count: usize,
    pub empty_password_rows: usize,
    pub numeric_cell_rows: usize,
    pub date_cell_rows: usize,
    pub warnings: Vec<String>,
}

#[derive(Debug)]
pub struct ParsedExcelResult {
    pub preview: ExcelPreview,
    pub entries: Vec<ExcelPasswordEntry>,
}

#[derive(Debug, Clone)]
struct CoercedCell {
    value: String,
    trimmed_whitespace: bool,
    from_numeric: bool,
    from_date: bool,
}

fn normalize_header(s: &str) -> String {
    s.trim()
        .to_lowercase()
        .chars()
        .filter(|c| c.is_alphanumeric())
        .collect()
}

fn detect_columns(headers: &[String]) -> (Option<usize>, Option<usize>, Option<usize>, Option<usize>) {
    let mut file_col = None;
    let mut folder_col = None;
    let mut user_pw_col = None;
    let mut owner_pw_col = None;

    for (idx, h) in headers.iter().enumerate() {
        let norm = normalize_header(h);
        if file_col.is_none()
            && matches!(
                norm.as_str(),
                "namafilepdf"
                    | "namafile"
                    | "filepdf"
                    | "filename"
                    | "file"
                    | "dokumen"
                    | "namadokumen"
                    | "pdf"
                    | "kunci"
                    | "kode"
                    | "nik"
                    | "idkaryawan"
            )
        {
            file_col = Some(idx);
            continue;
        }
        if folder_col.is_none()
            && matches!(
                norm.as_str(),
                "folderasal" | "folder" | "subfolder" | "direktori" | "lokasi"
            )
        {
            folder_col = Some(idx);
            continue;
        }
        if owner_pw_col.is_none()
            && matches!(
                norm.as_str(),
                "passwordizin" | "ownerpassword" | "pwizin" | "izinpassword" | "passwordowner"
            )
        {
            owner_pw_col = Some(idx);
            continue;
        }
        if user_pw_col.is_none()
            && matches!(
                norm.as_str(),
                "passwordbuka"
                    | "password"
                    | "userpassword"
                    | "katasandi"
                    | "sandi"
                    | "pw"
                    | "pass"
                    | "pwd"
            )
        {
            user_pw_col = Some(idx);
        }
    }

    // Fallbacks if standard template column names weren't used
    if file_col.is_none() && !headers.is_empty() {
        file_col = Some(0);
    }
    if user_pw_col.is_none() && headers.len() >= 2 {
        let candidate = if file_col == Some(0) { 1 } else { 0 };
        user_pw_col = Some(candidate);
    }

    (file_col, folder_col, user_pw_col, owner_pw_col)
}

fn excel_serial_to_ddmmyyyy(serial: f64) -> String {
    let base = Date::from_calendar_date(1899, time::Month::December, 30).unwrap();
    let days = serial.floor() as i64;
    let date = base + Duration::days(days);
    format!(
        "{:02}{:02}{:04}",
        date.day(),
        u8::from(date.month()),
        date.year()
    )
}

fn coerce_calamine_cell(cell: &Data) -> CoercedCell {
    match cell {
        Data::Empty => CoercedCell {
            value: String::new(),
            trimmed_whitespace: false,
            from_numeric: false,
            from_date: false,
        },
        Data::String(s) => {
            let trimmed = s.trim();
            CoercedCell {
                trimmed_whitespace: trimmed.len() != s.len(),
                value: trimmed.to_string(),
                from_numeric: false,
                from_date: false,
            }
        }
        Data::Int(i) => CoercedCell {
            value: i.to_string(),
            trimmed_whitespace: false,
            from_numeric: true,
            from_date: false,
        },
        Data::Float(f) => {
            let formatted = if f.fract() == 0.0 && f.abs() < 1e15 {
                format!("{:.0}", f)
            } else {
                f.to_string()
            };
            CoercedCell {
                value: formatted,
                trimmed_whitespace: false,
                from_numeric: true,
                from_date: false,
            }
        }
        Data::DateTime(dt) => CoercedCell {
            value: excel_serial_to_ddmmyyyy(dt.as_f64()),
            trimmed_whitespace: false,
            from_numeric: false,
            from_date: true,
        },
        Data::DateTimeIso(s) => CoercedCell {
            value: s.trim().to_string(),
            trimmed_whitespace: false,
            from_numeric: false,
            from_date: true,
        },
        Data::DurationIso(s) => CoercedCell {
            value: s.trim().to_string(),
            trimmed_whitespace: false,
            from_numeric: false,
            from_date: false,
        },
        Data::Bool(b) => CoercedCell {
            value: if *b { "TRUE" } else { "FALSE" }.to_string(),
            trimmed_whitespace: false,
            from_numeric: false,
            from_date: false,
        },
        Data::Error(_) => CoercedCell {
            value: String::new(),
            trimmed_whitespace: false,
            from_numeric: false,
            from_date: false,
        },
    }
}

fn coerce_str_cell(raw: &str) -> CoercedCell {
    let trimmed = raw.trim();
    CoercedCell {
        trimmed_whitespace: trimmed.len() != raw.len(),
        value: trimmed.to_string(),
        from_numeric: false,
        from_date: false,
    }
}

fn decode_csv_text(bytes: &[u8]) -> String {
    let stripped = bytes.strip_prefix(&[0xEF, 0xBB, 0xBF]).unwrap_or(bytes);
    if let Ok(s) = std::str::from_utf8(stripped) {
        return s.to_string();
    }
    let (decoded, _, _) = encoding_rs::WINDOWS_1252.decode(stripped);
    decoded.into_owned()
}

fn sniff_csv_delimiter(text: &str) -> u8 {
    let first_line = text.lines().next().unwrap_or("");
    let semicolons = first_line.matches(';').count();
    let commas = first_line.matches(',').count();
    let tabs = first_line.matches('\t').count();
    if semicolons > commas && semicolons >= tabs {
        b';'
    } else if tabs > commas && tabs > semicolons {
        b'\t'
    } else {
        b','
    }
}

pub fn parse_mapping_file(
    path: &Path,
    sheet_name: Option<&str>,
    override_mapping: Option<&ExcelColumnMapping>,
) -> AppResult<ParsedExcelResult> {
    if !path.exists() {
        return Err(AppError::new(
            "EXCEL_NOT_FOUND",
            "File Excel/CSV tidak ditemukan.",
            Some("Pilih kembali file pemetaan password yang valid."),
        ));
    }

    let file_name = path
        .file_name()
        .map(|s| s.to_string_lossy().to_string())
        .unwrap_or_else(|| "mapping.xlsx".to_string());

    let ext = path
        .extension()
        .map(|e| e.to_string_lossy().to_lowercase())
        .unwrap_or_default();

    let (sheet_names, active_sheet, headers, raw_rows): (
        Vec<String>,
        String,
        Vec<String>,
        Vec<Vec<CoercedCell>>,
    ) = if ext == "csv" || ext == "txt" {
        let bytes = fs::read(path)?;
        let text = decode_csv_text(&bytes);
        let delimiter = sniff_csv_delimiter(&text);
        let mut rdr = csv::ReaderBuilder::new()
            .delimiter(delimiter)
            .flexible(true)
            .from_reader(text.as_bytes());

        let hdrs: Vec<String> = rdr
            .headers()
            .map_err(|e| {
                AppError::new(
                    "CSV_PARSE_ERROR",
                    format!("Gagal membaca header CSV: {e}"),
                    Some("Pastikan file CSV tidak rusak dan memiliki baris judul kolom."),
                )
            })?
            .iter()
            .map(|s| s.trim().to_string())
            .collect();

        let mut rows = Vec::new();
        for rec in rdr.records() {
            let rec = rec.map_err(|e| {
                AppError::new(
                    "CSV_PARSE_ERROR",
                    format!("Gagal membaca baris CSV: {e}"),
                    Some("Periksa tanda kutip atau pemisah kolom pada file CSV."),
                )
            })?;
            rows.push(rec.iter().map(coerce_str_cell).collect());
        }
        (vec!["CSV".to_string()], "CSV".to_string(), hdrs, rows)
    } else {
        let mut workbook = open_workbook_auto(path).map_err(|e| {
            AppError::new(
                "EXCEL_OPEN_ERROR",
                format!("Gagal membuka file Excel: {e}"),
                Some("Pastikan file tidak sedang dikunci password buka atau rusak. Gunakan format .xlsx/.xls/.csv."),
            )
        })?;
        let sheets = workbook.sheet_names().to_vec();
        if sheets.is_empty() {
            return Err(AppError::new(
                "EXCEL_EMPTY",
                "Workbook Excel tidak memiliki worksheet.",
                Some("Gunakan file Excel yang berisi minimal satu sheet data."),
            ));
        }
        let chosen = sheet_name
            .filter(|s| sheets.iter().any(|n| n == s))
            .map(|s| s.to_string())
            .unwrap_or_else(|| sheets[0].clone());

        let range = workbook.worksheet_range(&chosen).map_err(|e| {
            AppError::new(
                "EXCEL_SHEET_ERROR",
                format!("Gagal membaca sheet '{chosen}': {e}"),
                Some("Pilih sheet lain atau simpan ulang file di Excel."),
            )
        })?;

        let mut iter = range.rows();
        let header_row = iter.next().ok_or_else(|| {
            AppError::new(
                "EXCEL_EMPTY",
                "Sheet Excel kosong dan tidak memiliki baris judul kolom.",
                Some("Gunakan tombol 'Buat Template Excel' untuk membuat format yang benar."),
            )
        })?;

        let hdrs: Vec<String> = header_row
            .iter()
            .enumerate()
            .map(|(i, c)| {
                let s = coerce_calamine_cell(c).value;
                if s.is_empty() {
                    format!("Kolom {}", i + 1)
                } else {
                    s
                }
            })
            .collect();

        let mut rows = Vec::new();
        for row in iter {
            let coerced: Vec<CoercedCell> = row.iter().map(coerce_calamine_cell).collect();
            if coerced.iter().all(|c| c.value.is_empty()) {
                continue;
            }
            rows.push(coerced);
        }
        (sheets, chosen, hdrs, rows)
    };

    let (auto_file, auto_folder, auto_user_pw, auto_owner_pw) = detect_columns(&headers);
    let file_col = override_mapping
        .map(|m| Some(m.file_col))
        .unwrap_or(auto_file);
    let folder_col = override_mapping
        .map(|m| m.folder_col)
        .unwrap_or(auto_folder);
    let user_pw_col = override_mapping
        .map(|m| Some(m.user_pw_col))
        .unwrap_or(auto_user_pw);
    let owner_pw_col = override_mapping
        .map(|m| m.owner_pw_col)
        .unwrap_or(auto_owner_pw);

    let mut entries = Vec::with_capacity(raw_rows.len());
    let mut empty_password_rows = 0usize;
    let mut numeric_cell_rows = 0usize;
    let mut date_cell_rows = 0usize;

    if let (Some(f_idx), Some(u_idx)) = (file_col, user_pw_col) {
        for (i, row) in raw_rows.iter().enumerate() {
            let row_number = i + 2; // 1-indexed header is row 1
            let file_cell = row.get(f_idx);
            let file_key = file_cell.map(|c| c.value.clone()).unwrap_or_default();
            if file_key.is_empty() {
                continue;
            }

            let folder_key = folder_col
                .and_then(|idx| row.get(idx))
                .map(|c| c.value.clone())
                .filter(|s| !s.is_empty());

            let pw_cell = row.get(u_idx);
            let (pw_val, trimmed_ws, from_num, from_date) = match pw_cell {
                Some(c) => (
                    c.value.clone(),
                    c.trimmed_whitespace,
                    c.from_numeric,
                    c.from_date,
                ),
                None => (String::new(), false, false, false),
            };

            if pw_val.is_empty() {
                empty_password_rows += 1;
            }
            if from_num {
                numeric_cell_rows += 1;
            }
            if from_date {
                date_cell_rows += 1;
            }

            let owner_pw = owner_pw_col
                .and_then(|idx| row.get(idx))
                .map(|c| c.value.clone())
                .filter(|s| !s.is_empty())
                .map(SecretText::new);

            entries.push(ExcelPasswordEntry {
                row_number,
                file_key,
                folder_key,
                user_password: SecretText::new(pw_val),
                owner_password: owner_pw,
                trimmed_whitespace: trimmed_ws,
                from_numeric_cell: from_num,
                from_date_cell: from_date,
            });
        }
    }

    let mut warnings = Vec::new();
    if numeric_cell_rows > 0 {
        warnings.push(format!(
            "{numeric_cell_rows} sel password bertipe angka di Excel. Jika password diawali angka 0 (misal NIK/kode), format kolom sebagai Teks (@)."
        ));
    }
    if date_cell_rows > 0 {
        warnings.push(format!(
            "{date_cell_rows} sel password bertipe tanggal di Excel dan dibaca dengan format ddmmyyyy."
        ));
    }
    if empty_password_rows > 0 {
        warnings.push(format!(
            "{empty_password_rows} baris memiliki kolom Password_Buka yang masih kosong."
        ));
    }

    let columns = headers
        .into_iter()
        .enumerate()
        .map(|(index, header)| ExcelColumnInfo { index, header })
        .collect();

    let preview = ExcelPreview {
        source_path: path.to_string_lossy().to_string(),
        file_name,
        sheet_names,
        active_sheet,
        columns,
        detected_file_col: file_col,
        detected_folder_col: folder_col,
        detected_user_pw_col: user_pw_col,
        detected_owner_pw_col: owner_pw_col,
        row_count: entries.len(),
        empty_password_rows,
        numeric_cell_rows,
        date_cell_rows,
        warnings,
    };

    Ok(ParsedExcelResult { preview, entries })
}

/// Generate a ready-to-fill `.xlsx` template pre-populated with the scanned PDFs.
/// Password columns are explicitly formatted as Text (`@`) so Excel preserves leading zeros.
pub fn generate_template_xlsx(files: &[ScannedFile], output_path: &Path) -> AppResult<usize> {
    let mut wb = Workbook::new();
    let sheet = wb.add_worksheet();
    sheet
        .set_name("Template_Password")
        .map_err(|e| AppError::io(format!("Gagal membuat worksheet: {e}"), None::<&str>))?;

    let header_fmt = Format::new().set_bold();
    let text_fmt = Format::new().set_num_format("@");

    let headers = [
        "No",
        "Nama_File_PDF",
        "Folder_Asal",
        "Password_Buka",
        "Password_Izin",
    ];
    for (col, h) in headers.iter().enumerate() {
        sheet
            .write_string_with_format(0, col as u16, *h, &header_fmt)
            .map_err(|e| AppError::io(format!("Gagal menulis header template: {e}"), None::<&str>))?;
    }

    for (idx, file) in files.iter().enumerate() {
        let row = (idx + 1) as u32;
        sheet.write_number(row, 0, (idx + 1) as f64).ok();
        sheet.write_string_with_format(row, 1, &file.file_name, &text_fmt).ok();
        sheet.write_string_with_format(row, 2, &file.relative_folder, &text_fmt).ok();
        sheet.write_string_with_format(row, 3, "", &text_fmt).ok();
        sheet.write_string_with_format(row, 4, "", &text_fmt).ok();
    }

    sheet.set_column_format(3, &text_fmt).ok();
    sheet.set_column_format(4, &text_fmt).ok();
    sheet.set_freeze_panes(1, 0).ok();
    sheet.autofilter(0, 0, files.len() as u32, 4).ok();
    sheet.set_column_width(0, 7).ok();
    sheet.set_column_width(1, 38).ok();
    sheet.set_column_width(2, 26).ok();
    sheet.set_column_width(3, 24).ok();
    sheet.set_column_width(4, 24).ok();

    wb.save(output_path)
        .map_err(|e| AppError::io(format!("Gagal menyimpan template Excel: {e}"), None::<&str>))?;

    Ok(files.len())
}

/// Write a Master Password Vault `.xlsx` containing generated passwords per file.
/// When `vault_password` is provided and non-empty, encrypts the file using
/// ECMA-376 Agile Encryption (AES-256-CBC + SHA-512) so Excel prompts for a password on open.
pub fn write_master_password_vault(
    rows: &[(String, String, String, Option<String>)], // (file_name, folder, user_pw, owner_pw)
    output_path: &Path,
    vault_password: Option<&str>,
) -> AppResult<()> {
    let mut wb = Workbook::new();
    let sheet = wb.add_worksheet();
    sheet.set_name("Master_Password_Vault").ok();

    let header_fmt = Format::new().set_bold();
    let text_fmt = Format::new().set_num_format("@");

    let headers = [
        "No",
        "Nama_File_PDF",
        "Folder_Asal",
        "Password_Buka",
        "Password_Izin",
    ];
    for (c, h) in headers.iter().enumerate() {
        sheet.write_string_with_format(0, c as u16, *h, &header_fmt).ok();
    }

    for (idx, (fname, folder, upw, opw)) in rows.iter().enumerate() {
        let r = (idx + 1) as u32;
        sheet.write_number(r, 0, (idx + 1) as f64).ok();
        sheet.write_string_with_format(r, 1, fname, &text_fmt).ok();
        sheet.write_string_with_format(r, 2, folder, &text_fmt).ok();
        sheet.write_string_with_format(r, 3, upw, &text_fmt).ok();
        sheet
            .write_string_with_format(r, 4, opw.as_deref().unwrap_or(""), &text_fmt)
            .ok();
    }

    sheet.set_freeze_panes(1, 0).ok();
    sheet.set_column_width(0, 7).ok();
    sheet.set_column_width(1, 38).ok();
    sheet.set_column_width(2, 26).ok();
    sheet.set_column_width(3, 24).ok();
    sheet.set_column_width(4, 24).ok();

    let plain_bytes = wb
        .save_to_buffer()
        .map_err(|e| AppError::io(format!("Gagal menyusun file Master Password: {e}"), None::<&str>))?;

    if let Some(vp) = vault_password.filter(|s| !s.is_empty()) {
        let encrypted = agile::encrypt_xlsx_agile(&plain_bytes, vp)?;
        fs::write(output_path, encrypted)?;
    } else {
        fs::write(output_path, plain_bytes)?;
    }

    Ok(())
}

#[cfg(test)]
mod tests {
    use super::*;
    use tempfile::tempdir;

    #[test]
    fn template_roundtrip_and_csv_semicolon() {
        let dir = tempdir().unwrap();
        let files = vec![
            ScannedFile {
                id: "1".into(),
                path: "C:\\docs\\Slip_001.pdf".into(),
                file_name: "Slip_001.pdf".into(),
                relative_folder: "HRD".into(),
                root_folder: "C:\\docs".into(),
                size_bytes: 1200,
            },
            ScannedFile {
                id: "2".into(),
                path: "C:\\docs\\Slip_002.pdf".into(),
                file_name: "Slip_002.pdf".into(),
                relative_folder: "".into(),
                root_folder: "C:\\docs".into(),
                size_bytes: 2400,
            },
        ];

        let tpl_path = dir.path().join("template.xlsx");
        let count = generate_template_xlsx(&files, &tpl_path).expect("generate template");
        assert_eq!(count, 2);

        let parsed = parse_mapping_file(&tpl_path, None, None).expect("parse template");
        assert_eq!(parsed.preview.row_count, 2);
        assert_eq!(parsed.preview.detected_file_col, Some(1));
        assert_eq!(parsed.preview.detected_user_pw_col, Some(3));
        assert_eq!(parsed.entries[0].file_key, "Slip_001.pdf");

        // Test Indonesian Excel semicolon CSV with UTF-8 BOM
        let csv_path = dir.path().join("mapping.csv");
        fs::write(
            &csv_path,
            "\u{FEFF}Nama_File_PDF;Password_Buka;Password_Izin\r\nSlip_001.pdf;001234;Owner1\r\n",
        )
        .unwrap();
        let parsed_csv = parse_mapping_file(&csv_path, None, None).expect("parse csv");
        assert_eq!(parsed_csv.entries.len(), 1);
        assert_eq!(parsed_csv.entries[0].user_password.expose(), "001234");
        assert_eq!(
            parsed_csv.entries[0].owner_password.as_ref().unwrap().expose(),
            "Owner1"
        );
    }
}
