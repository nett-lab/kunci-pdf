use crate::error::{AppError, AppResult};
use std::fs;
use std::path::PathBuf;

#[derive(Debug, Clone)]
pub struct AppPaths {
    pub data_dir: PathBuf,
    pub db_path: PathBuf,
    pub license_path: PathBuf,
    pub is_portable: bool,
}

impl AppPaths {
    pub fn resolve() -> AppResult<Self> {
        let exe_dir = std::env::current_exe()
            .ok()
            .and_then(|p| p.parent().map(|d| d.to_path_buf()));

        if let Some(dir) = &exe_dir {
            if dir.join("portable.flag").exists() {
                let data_dir = dir.join("KunciPDF-data");
                fs::create_dir_all(&data_dir)?;
                return Ok(Self {
                    db_path: data_dir.join("kuncipdf.db"),
                    license_path: data_dir.join("license.bin"),
                    data_dir,
                    is_portable: true,
                });
            }
        }

        let base = std::env::var_os("APPDATA")
            .map(PathBuf::from)
            .or_else(|| std::env::var_os("HOME").map(|h| PathBuf::from(h).join(".config")))
            .ok_or_else(|| {
                AppError::storage("Tidak dapat menentukan lokasi folder data aplikasi (APPDATA).")
            })?;

        let data_dir = base.join("KunciPDF");
        fs::create_dir_all(&data_dir)?;
        Ok(Self {
            db_path: data_dir.join("kuncipdf.db"),
            license_path: data_dir.join("license.bin"),
            data_dir,
            is_portable: false,
        })
    }

    #[cfg(test)]
    pub fn for_temp(dir: PathBuf) -> AppResult<Self> {
        fs::create_dir_all(&dir)?;
        Ok(Self {
            db_path: dir.join("kuncipdf.db"),
            license_path: dir.join("license.bin"),
            data_dir: dir,
            is_portable: true,
        })
    }
}
