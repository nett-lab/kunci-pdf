use serde::{Deserialize, Serialize};
use std::fmt;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppError {
    pub code: String,
    pub message: String,
    pub suggestion: Option<String>,
}

impl AppError {
    pub fn new(
        code: impl Into<String>,
        message: impl Into<String>,
        suggestion: Option<impl Into<String>>,
    ) -> Self {
        Self {
            code: code.into(),
            message: message.into(),
            suggestion: suggestion.map(Into::into),
        }
    }

    pub fn validation(message: impl Into<String>, suggestion: impl Into<String>) -> Self {
        Self::new("VALIDATION_ERROR", message, Some(suggestion))
    }

    pub fn io(message: impl Into<String>, suggestion: Option<impl Into<String>>) -> Self {
        Self::new("IO_ERROR", message, suggestion)
    }

    pub fn storage(message: impl Into<String>) -> Self {
        Self::new(
            "STORAGE_ERROR",
            message,
            Some("Pastikan folder data aplikasi memiliki izin tulis yang cukup."),
        )
    }

    pub fn license(code: impl Into<String>, message: impl Into<String>, suggestion: impl Into<String>) -> Self {
        Self::new(code, message, Some(suggestion))
    }
}

impl fmt::Display for AppError {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        write!(f, "[{}] {}", self.code, self.message)
    }
}

impl std::error::Error for AppError {}

impl From<std::io::Error> for AppError {
    fn from(err: std::io::Error) -> Self {
        let suggestion = match err.kind() {
            std::io::ErrorKind::PermissionDenied => {
                "File mungkin sedang dibuka di aplikasi lain atau folder dilindungi. Tutup file lalu coba lagi."
            }
            std::io::ErrorKind::NotFound => {
                "File atau folder tidak ditemukan. Pastikan lokasi tersebut masih tersedia."
            }
            _ => "Periksa akses disk dan ruang penyimpanan yang tersedia.",
        };
        Self::io(format!("Kesalahan akses file: {}", err), Some(suggestion))
    }
}

impl From<rusqlite::Error> for AppError {
    fn from(err: rusqlite::Error) -> Self {
        Self::storage(format!("Kesalahan database lokal: {}", err))
    }
}

pub type AppResult<T> = Result<T, AppError>;
