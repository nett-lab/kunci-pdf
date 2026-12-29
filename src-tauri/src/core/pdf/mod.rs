use crate::core::secret::SecretText;
use lopdf::encryption::crypt_filters::{Aes128CryptFilter, Aes256CryptFilter, CryptFilter};
use lopdf::encryption::{EncryptionState, EncryptionVersion, Permissions};
use lopdf::{Document, LoadOptions, Object};
use rand::rngs::OsRng;
use rand::RngCore;
use serde::{Deserialize, Serialize};
use std::collections::BTreeMap;
use std::sync::Arc;
use zeroize::Zeroize;

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum EncryptionAlgorithm {
    Aes256,
    Aes128,
}

#[derive(Debug, Clone, Copy, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "snake_case")]
pub enum PrintRestriction {
    Allow,
    LowRes,
    Block,
}

#[derive(Debug, Clone, Serialize, Deserialize, PartialEq, Eq)]
#[serde(rename_all = "camelCase")]
pub struct PdfPermissionsConfig {
    pub print: PrintRestriction,
    pub block_copy: bool,
    pub block_edit: bool,
}

impl Default for PdfPermissionsConfig {
    fn default() -> Self {
        Self {
            print: PrintRestriction::Allow,
            block_copy: false,
            block_edit: false,
        }
    }
}

impl PdfPermissionsConfig {
    pub fn has_any_restriction(&self) -> bool {
        self.print != PrintRestriction::Allow || self.block_copy || self.block_edit
    }

    pub fn to_lopdf_permissions(&self) -> Permissions {
        let mut perms = Permissions::COPYABLE_FOR_ACCESSIBILITY;
        match self.print {
            PrintRestriction::Allow => {
                perms |= Permissions::PRINTABLE | Permissions::PRINTABLE_IN_HIGH_QUALITY;
            }
            PrintRestriction::LowRes => {
                perms |= Permissions::PRINTABLE;
            }
            PrintRestriction::Block => {}
        }
        if !self.block_copy {
            perms |= Permissions::COPYABLE;
        }
        if !self.block_edit {
            perms |= Permissions::MODIFIABLE
                | Permissions::ANNOTABLE
                | Permissions::FILLABLE
                | Permissions::ASSEMBLABLE;
        }
        perms
    }
}

#[derive(Debug, Clone)]
pub struct PdfInspectInfo {
    pub is_encrypted: bool,
    pub page_count: usize,
    pub version: String,
    pub repaired_minor: bool,
}

#[derive(Debug, Clone)]
pub struct EncryptRequest {
    pub user_password: SecretText,
    pub owner_password: SecretText,
    pub algorithm: EncryptionAlgorithm,
    pub permissions: PdfPermissionsConfig,
}

#[derive(Debug, Clone)]
pub enum PdfEngineError {
    Corrupt(String),
    AlreadyEncrypted,
    NotEncrypted,
    WrongPassword,
    EncryptFailed(String),
    VerifyFailed(String),
}

impl PdfEngineError {
    pub fn code(&self) -> &'static str {
        match self {
            Self::Corrupt(_) => "PDF_CORRUPT",
            Self::AlreadyEncrypted => "ALREADY_ENCRYPTED",
            Self::NotEncrypted => "NOT_ENCRYPTED",
            Self::WrongPassword => "PASSWORD_SALAH",
            Self::EncryptFailed(_) => "ENCRYPT_FAILED",
            Self::VerifyFailed(_) => "VERIFY_FAILED",
        }
    }

    pub fn message_id(&self) -> String {
        match self {
            Self::Corrupt(detail) => format!("File PDF rusak atau formatnya tidak valid ({detail})."),
            Self::AlreadyEncrypted => "File PDF sudah terkunci sebelumnya.".to_string(),
            Self::NotEncrypted => "File PDF ini tidak terkunci (tidak terenkripsi).".to_string(),
            Self::WrongPassword => "Password salah atau tidak cocok dengan file PDF ini.".to_string(),
            Self::EncryptFailed(detail) => format!("Gagal mengenkripsi PDF: {detail}"),
            Self::VerifyFailed(detail) => format!("Verifikasi pasca-enkripsi gagal: {detail}"),
        }
    }

    pub fn suggestion_id(&self) -> &'static str {
        match self {
            Self::Corrupt(_) => "Coba buka file di pembaca PDF lalu simpan ulang (Save As), kemudian proses kembali.",
            Self::AlreadyEncrypted => "Buka kunci file terlebih dahulu melalui menu Buka Kunci jika ingin mengganti password.",
            Self::NotEncrypted => "File tidak memerlukan proses Buka Kunci.",
            Self::WrongPassword => "Periksa kembali password di kolom input atau di file Excel.",
            Self::EncryptFailed(_) => "Pastikan file PDF tidak rusak dan coba lagi.",
            Self::VerifyFailed(_) => "File hasil tidak disimpan ke folder output demi keamanan. Coba proses ulang.",
        }
    }
}

pub trait PdfEngine: Send + Sync {
    fn inspect(&self, bytes: &[u8]) -> Result<PdfInspectInfo, PdfEngineError>;
    fn encrypt(&self, bytes: &[u8], req: &EncryptRequest) -> Result<Vec<u8>, PdfEngineError>;
    fn decrypt(&self, bytes: &[u8], password: &SecretText) -> Result<Vec<u8>, PdfEngineError>;
    fn verify_encrypted(
        &self,
        encrypted_bytes: &[u8],
        expected_user_password: &SecretText,
        expected_pages: usize,
        expected_algorithm: EncryptionAlgorithm,
    ) -> Result<(), PdfEngineError>;
}

/// Pure-Rust AES-256 (PDF 2.0 / V5 / R6 / AESV3) and AES-128 (V4 / R4 / AESV2) PDF engine
/// backed by `lopdf`.
pub struct LopdfEngine;

impl LopdfEngine {
    pub fn new() -> Self {
        Self
    }

    fn ensure_document_id(doc: &mut Document) {
        if !doc.trailer.has(b"ID") {
            let mut id_bytes = [0u8; 16];
            OsRng.fill_bytes(&mut id_bytes);
            doc.trailer.set(
                "ID",
                Object::Array(vec![
                    Object::String(id_bytes.to_vec(), lopdf::StringFormat::Hexadecimal),
                    Object::String(id_bytes.to_vec(), lopdf::StringFormat::Hexadecimal),
                ]),
            );
        }
    }

    fn check_header(bytes: &[u8]) -> Result<(), PdfEngineError> {
        let prefix = &bytes[..bytes.len().min(1024)];
        if !prefix.windows(5).any(|w| w == b"%PDF-") {
            return Err(PdfEngineError::Corrupt("Header %PDF- tidak ditemukan".to_string()));
        }
        Ok(())
    }
}

impl Default for LopdfEngine {
    fn default() -> Self {
        Self::new()
    }
}

impl PdfEngine for LopdfEngine {
    fn inspect(&self, bytes: &[u8]) -> Result<PdfInspectInfo, PdfEngineError> {
        Self::check_header(bytes)?;
        let doc = Document::load_mem(bytes)
            .map_err(|e| PdfEngineError::Corrupt(e.to_string()))?;
        let is_encrypted = doc.is_encrypted();
        let page_count = doc.get_pages().len();
        Ok(PdfInspectInfo {
            is_encrypted,
            page_count,
            version: doc.version.clone(),
            repaired_minor: false,
        })
    }

    fn encrypt(&self, bytes: &[u8], req: &EncryptRequest) -> Result<Vec<u8>, PdfEngineError> {
        Self::check_header(bytes)?;
        let mut doc = Document::load_mem(bytes)
            .map_err(|e| PdfEngineError::Corrupt(e.to_string()))?;

        if doc.is_encrypted() {
            return Err(PdfEngineError::AlreadyEncrypted);
        }

        Self::ensure_document_id(&mut doc);

        let permissions = req.permissions.to_lopdf_permissions();

        let state = match req.algorithm {
            EncryptionAlgorithm::Aes256 => {
                // Upgrade PDF header to 1.7 (Ext3) / 2.0 compatible for V5/R6 AES-256
                if doc.version.as_str() < "1.7" {
                    doc.version = "1.7".to_string();
                }
                let mut fek = [0u8; 32];
                OsRng.fill_bytes(&mut fek);

                let mut crypt_filters: BTreeMap<Vec<u8>, Arc<dyn CryptFilter>> = BTreeMap::new();
                crypt_filters.insert(b"StdCF".to_vec(), Arc::new(Aes256CryptFilter));

                let res = EncryptionState::try_from(EncryptionVersion::V5 {
                    encrypt_metadata: true,
                    crypt_filters,
                    file_encryption_key: &fek,
                    stream_filter: b"StdCF".to_vec(),
                    string_filter: b"StdCF".to_vec(),
                    owner_password: req.owner_password.expose(),
                    user_password: req.user_password.expose(),
                    permissions,
                });
                fek.zeroize();
                res.map_err(|e| PdfEngineError::EncryptFailed(e.to_string()))?
            }
            EncryptionAlgorithm::Aes128 => {
                if doc.version.as_str() < "1.6" {
                    doc.version = "1.6".to_string();
                }
                let mut crypt_filters: BTreeMap<Vec<u8>, Arc<dyn CryptFilter>> = BTreeMap::new();
                crypt_filters.insert(b"StdCF".to_vec(), Arc::new(Aes128CryptFilter));

                EncryptionState::try_from(EncryptionVersion::V4 {
                    document: &doc,
                    encrypt_metadata: true,
                    crypt_filters,
                    stream_filter: b"StdCF".to_vec(),
                    string_filter: b"StdCF".to_vec(),
                    owner_password: req.owner_password.expose(),
                    user_password: req.user_password.expose(),
                    permissions,
                })
                .map_err(|e| PdfEngineError::EncryptFailed(e.to_string()))?
            }
        };

        doc.encrypt(&state)
            .map_err(|e| PdfEngineError::EncryptFailed(e.to_string()))?;

        let mut out = Vec::with_capacity(bytes.len() + 2048);
        doc.save_to(&mut out)
            .map_err(|e| PdfEngineError::EncryptFailed(e.to_string()))?;

        Ok(out)
    }

    fn decrypt(&self, bytes: &[u8], password: &SecretText) -> Result<Vec<u8>, PdfEngineError> {
        Self::check_header(bytes)?;
        let probe = Document::load_mem(bytes)
            .map_err(|e| PdfEngineError::Corrupt(e.to_string()))?;

        if !probe.is_encrypted() {
            return Err(PdfEngineError::NotEncrypted);
        }

        let mut doc = Document::load_mem_with_options(
            bytes,
            LoadOptions::with_password(password.expose()),
        )
        .map_err(|_| PdfEngineError::WrongPassword)?;

        if doc.is_encrypted() {
            doc.decrypt(password.expose())
                .map_err(|_| PdfEngineError::WrongPassword)?;
        }

        // Ensure encryption dictionary is removed from trailer
        doc.trailer.remove(b"Encrypt");
        doc.encryption_state = None;

        let mut out = Vec::with_capacity(bytes.len());
        doc.save_to(&mut out)
            .map_err(|e| PdfEngineError::EncryptFailed(e.to_string()))?;

        Ok(out)
    }

    fn verify_encrypted(
        &self,
        encrypted_bytes: &[u8],
        expected_user_password: &SecretText,
        expected_pages: usize,
        expected_algorithm: EncryptionAlgorithm,
    ) -> Result<(), PdfEngineError> {
        let probe = Document::load_mem(encrypted_bytes)
            .map_err(|e| PdfEngineError::VerifyFailed(format!("Output tidak bisa dibaca: {e}")))?;

        if !probe.is_encrypted() {
            return Err(PdfEngineError::VerifyFailed(
                "Output tidak memiliki kamus enkripsi.".to_string(),
            ));
        }

        // Verify expected /V value in Encrypt dict
        let expected_v = match expected_algorithm {
            EncryptionAlgorithm::Aes256 => 5,
            EncryptionAlgorithm::Aes128 => 4,
        };
        if let Ok(enc_obj) = probe.trailer.get(b"Encrypt") {
            let enc_dict = match enc_obj {
                Object::Reference(id) => probe.get_dictionary(*id).ok(),
                Object::Dictionary(d) => Some(d),
                _ => None,
            };
            if let Some(d) = enc_dict {
                if let Ok(v) = d.get(b"V").and_then(Object::as_i64) {
                    if v != expected_v {
                        return Err(PdfEngineError::VerifyFailed(format!(
                            "Versi enkripsi tidak sesuai (V={v}, diharapkan V={expected_v})."
                        )));
                    }
                }
            }
        }

        // Empty password must fail when a non-empty user password was applied
        if !expected_user_password.is_empty() {
            if let Ok(empty_doc) =
                Document::load_mem_with_options(encrypted_bytes, LoadOptions::with_password(""))
            {
                if !empty_doc.is_encrypted() {
                    return Err(PdfEngineError::VerifyFailed(
                        "Output masih bisa dibuka tanpa password.".to_string(),
                    ));
                }
            }
        }

        // Opening with expected user password must succeed and preserve page count
        let doc = Document::load_mem_with_options(
            encrypted_bytes,
            LoadOptions::with_password(expected_user_password.expose()),
        )
        .map_err(|e| {
            PdfEngineError::VerifyFailed(format!("Password baru tidak dapat membuka hasil: {e}"))
        })?;

        if doc.is_encrypted() {
            return Err(PdfEngineError::VerifyFailed(
                "Password baru gagal mendekripsi output.".to_string(),
            ));
        }

        let actual_pages = doc.get_pages().len();
        if expected_pages > 0 && actual_pages != expected_pages {
            return Err(PdfEngineError::VerifyFailed(format!(
                "Jumlah halaman berubah (asli {expected_pages}, hasil {actual_pages})."
            )));
        }

        Ok(())
    }
}

/// Helper to create a valid minimal multi-page PDF in memory (for tests & benchmarks).
pub fn create_sample_pdf_bytes(title: &str, page_count: usize) -> Vec<u8> {
    use lopdf::{dictionary, Stream};

    let mut doc = Document::with_version("1.7");
    let pages_id = doc.new_object_id();
    let font_id = doc.add_object(dictionary! {
        "Type" => "Font",
        "Subtype" => "Type1",
        "BaseFont" => "Helvetica",
    });
    let resources_id = doc.add_object(dictionary! {
        "Font" => dictionary! {
            "F1" => font_id,
        },
    });

    let mut kids = Vec::with_capacity(page_count);
    for idx in 1..=page_count.max(1) {
        let content_str = format!(
            "BT /F1 14 Tf 72 720 Td ({} - Halaman {}) Tj ET",
            title.replace(['(', ')', '\\'], "_"),
            idx
        );
        let content_id = doc.add_object(Stream::new(dictionary! {}, content_str.into_bytes()));
        let page_id = doc.add_object(dictionary! {
            "Type" => "Page",
            "Parent" => pages_id,
            "Contents" => content_id,
            "Resources" => resources_id,
            "MediaBox" => vec![0.into(), 0.into(), 595.into(), 842.into()],
        });
        kids.push(Object::Reference(page_id));
    }

    doc.objects.insert(
        pages_id,
        Object::Dictionary(dictionary! {
            "Type" => "Pages",
            "Kids" => kids,
            "Count" => page_count.max(1) as i64,
        }),
    );

    let catalog_id = doc.add_object(dictionary! {
        "Type" => "Catalog",
        "Pages" => pages_id,
    });
    doc.trailer.set("Root", catalog_id);

    let mut out = Vec::new();
    doc.save_to(&mut out).expect("sample pdf save");
    out
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn aes256_encrypt_verify_decrypt_roundtrip() {
        let engine = LopdfEngine::new();
        let src = create_sample_pdf_bytes("Slip Gaji Budi", 2);

        let info = engine.inspect(&src).expect("inspect");
        assert!(!info.is_encrypted);
        assert_eq!(info.page_count, 2);

        let req = EncryptRequest {
            user_password: SecretText::new("Rahasia#2026"),
            owner_password: SecretText::new("Owner#Master99"),
            algorithm: EncryptionAlgorithm::Aes256,
            permissions: PdfPermissionsConfig {
                print: PrintRestriction::Block,
                block_copy: true,
                block_edit: true,
            },
        };

        let encrypted = engine.encrypt(&src, &req).expect("encrypt");
        engine
            .verify_encrypted(&encrypted, &req.user_password, 2, EncryptionAlgorithm::Aes256)
            .expect("verify");

        // Wrong password fails
        assert!(matches!(
            engine.decrypt(&encrypted, &SecretText::new("Salah123")),
            Err(PdfEngineError::WrongPassword)
        ));

        // Correct password decrypts cleanly
        let decrypted = engine
            .decrypt(&encrypted, &req.user_password)
            .expect("decrypt");
        let dec_info = engine.inspect(&decrypted).expect("inspect decrypted");
        assert!(!dec_info.is_encrypted);
        assert_eq!(dec_info.page_count, 2);
    }

    #[test]
    fn corrupt_pdf_rejected() {
        let engine = LopdfEngine::new();
        let err = engine.inspect(b"not a pdf file at all").unwrap_err();
        assert_eq!(err.code(), "PDF_CORRUPT");
    }
}
