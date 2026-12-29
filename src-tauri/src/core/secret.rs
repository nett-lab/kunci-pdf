use std::collections::HashMap;
use std::fmt;
use zeroize::{Zeroize, ZeroizeOnDrop};

/// Password wrapper that automatically wipes its heap buffer on drop
/// and never leaks plaintext through Debug or Serialize.
#[derive(Clone, Zeroize, ZeroizeOnDrop)]
pub struct SecretText {
    inner: String,
}

impl SecretText {
    pub fn new(value: impl Into<String>) -> Self {
        Self {
            inner: value.into(),
        }
    }

    pub fn expose(&self) -> &str {
        &self.inner
    }

    pub fn is_empty(&self) -> bool {
        self.inner.is_empty()
    }

    pub fn len(&self) -> usize {
        self.inner.len()
    }
}

impl fmt::Debug for SecretText {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str("SecretText([REDACTED])")
    }
}

/// One row of password material imported from Excel/CSV, kept strictly in Rust memory.
#[derive(Clone, Debug)]
pub struct ExcelPasswordEntry {
    pub row_number: usize,
    pub file_key: String,
    pub folder_key: Option<String>,
    pub user_password: SecretText,
    pub owner_password: Option<SecretText>,
    pub trimmed_whitespace: bool,
    pub from_numeric_cell: bool,
    pub from_date_cell: bool,
}

/// Generated password pair for a specific file ID.
#[derive(Clone, Debug)]
pub struct GeneratedPasswordEntry {
    pub file_id: String,
    pub user_password: SecretText,
    pub owner_password: Option<SecretText>,
}

/// In-memory vault holding active session password material.
/// Never persisted to SQLite and never serialized back to WebView.
#[derive(Default, Debug)]
pub struct SessionVault {
    pub global_user: Option<SecretText>,
    pub global_owner: Option<SecretText>,
    pub excel_source_name: Option<String>,
    pub excel_entries: Vec<ExcelPasswordEntry>,
    pub generated_entries: HashMap<String, GeneratedPasswordEntry>,
}

impl SessionVault {
    pub fn set_global(&mut self, user: String, owner: Option<String>) {
        self.global_user = Some(SecretText::new(user));
        self.global_owner = owner.filter(|s| !s.is_empty()).map(SecretText::new);
    }

    pub fn set_excel(&mut self, source_name: String, entries: Vec<ExcelPasswordEntry>) {
        self.excel_entries.clear();
        self.excel_source_name = Some(source_name);
        self.excel_entries = entries;
    }

    pub fn set_generated(&mut self, entries: HashMap<String, GeneratedPasswordEntry>) {
        self.generated_entries.clear();
        self.generated_entries = entries;
    }

    /// Explicitly wipe and release all password material.
    pub fn clear_all(&mut self) {
        self.global_user = None;
        self.global_owner = None;
        self.excel_source_name = None;
        self.excel_entries.clear();
        self.excel_entries.shrink_to_fit();
        self.generated_entries.clear();
        self.generated_entries.shrink_to_fit();
    }
}

impl Drop for SessionVault {
    fn drop(&mut self) {
        self.clear_all();
    }
}
