//! ECMA-376 Agile Encryption (MS-OFFCRYPTO 2.3.4.10) for OOXML (.xlsx) workbooks.
//! Produces a standard OLE Compound Binary File containing `EncryptionInfo` and
//! `EncryptedPackage` streams using AES-256-CBC + SHA-512 (100,000 spin count)
//! that Microsoft Excel opens natively with a password prompt.

use crate::error::{AppError, AppResult};
use aes::cipher::{block_padding::NoPadding, BlockEncryptMut, KeyIvInit};
use base64::engine::general_purpose::STANDARD as B64;
use base64::Engine;
use hmac::{Hmac, Mac};
use rand::rngs::OsRng;
use rand::RngCore;
use sha2::{Digest, Sha512};
use std::io::{Cursor, Write};
use zeroize::Zeroize;

type Aes256CbcEnc = cbc::Encryptor<aes::Aes256>;
type HmacSha512 = Hmac<Sha512>;

const SPIN_COUNT: u32 = 100_000;
const SEGMENT_SIZE: usize = 4096;

// MS-OFFCRYPTO Agile Encryption Block Keys
const BLK_VERIFIER_HASH_INPUT: [u8; 8] = [0xfe, 0xa7, 0xd2, 0x76, 0x3b, 0x4b, 0x9e, 0x79];
const BLK_VERIFIER_HASH_VALUE: [u8; 8] = [0xd7, 0xaa, 0x0f, 0x6d, 0x30, 0x61, 0x34, 0x4e];
const BLK_ENCRYPTED_KEY_VALUE: [u8; 8] = [0x14, 0x6e, 0x0b, 0xe7, 0xab, 0xac, 0xd0, 0xd6];
const BLK_DATA_INTEGRITY_KEY: [u8; 8] = [0x5f, 0xb2, 0xad, 0x01, 0x0c, 0xb9, 0xe1, 0xf6];
const BLK_DATA_INTEGRITY_HMAC: [u8; 8] = [0xa0, 0x67, 0x7f, 0x02, 0xb2, 0x2c, 0x84, 0x33];

fn sha512(parts: &[&[u8]]) -> [u8; 64] {
    let mut hasher = Sha512::new();
    for p in parts {
        hasher.update(p);
    }
    hasher.finalize().into()
}

fn pad_or_truncate(hash: &[u8], target_len: usize, pad_byte: u8) -> Vec<u8> {
    if hash.len() >= target_len {
        hash[..target_len].to_vec()
    } else {
        let mut out = Vec::with_capacity(target_len);
        out.extend_from_slice(hash);
        out.resize(target_len, pad_byte);
        out
    }
}

/// Derive base password hash H_final per MS-OFFCRYPTO 2.3.4.11
fn derive_password_hash(password: &str, salt: &[u8; 16], spin_count: u32) -> [u8; 64] {
    let mut utf16 = Vec::with_capacity(password.len() * 2);
    for unit in password.encode_utf16() {
        utf16.extend_from_slice(&unit.to_le_bytes());
    }
    let mut h = sha512(&[salt, &utf16]);
    utf16.zeroize();

    for i in 0..spin_count {
        let iter_bytes = i.to_le_bytes();
        h = sha512(&[&iter_bytes, &h]);
    }
    h
}

fn derive_block_key(base_hash: &[u8; 64], block_key: &[u8], key_len: usize) -> Vec<u8> {
    let h = sha512(&[base_hash, block_key]);
    pad_or_truncate(&h, key_len, 0x36)
}

fn derive_iv(salt: &[u8], block_key: &[u8], block_size: usize) -> Vec<u8> {
    let h = sha512(&[salt, block_key]);
    pad_or_truncate(&h, block_size, 0x36)
}

fn aes256_cbc_encrypt_nopad(key: &[u8], iv: &[u8], data: &[u8]) -> AppResult<Vec<u8>> {
    assert_eq!(key.len(), 32);
    assert_eq!(iv.len(), 16);
    assert_eq!(data.len() % 16, 0);
    let mut buf = data.to_vec();
    let enc = Aes256CbcEnc::new_from_slices(key, iv)
        .map_err(|e| AppError::io(format!("Kesalahan inisialisasi AES-256: {e}"), None::<&str>))?;
    enc.encrypt_padded_mut::<NoPadding>(&mut buf, data.len())
        .map_err(|e| AppError::io(format!("Kesalahan enkripsi blok AES-256: {e}"), None::<&str>))?;
    Ok(buf)
}

/// Encrypt raw `.xlsx` ZIP bytes into an ECMA-376 Agile Encrypted OLE file.
pub fn encrypt_xlsx_agile(plain_xlsx: &[u8], password: &str) -> AppResult<Vec<u8>> {
    let mut rng = OsRng;

    let mut key_data_salt = [0u8; 16];
    let mut password_salt = [0u8; 16];
    let mut secret_key = [0u8; 32]; // 256-bit document encryption key
    let mut verifier_input = [0u8; 16];
    let mut hmac_key = [0u8; 64];

    rng.fill_bytes(&mut key_data_salt);
    rng.fill_bytes(&mut password_salt);
    rng.fill_bytes(&mut secret_key);
    rng.fill_bytes(&mut verifier_input);
    rng.fill_bytes(&mut hmac_key);

    // 1. Encrypt package in 4096-byte segments with per-segment IV
    let mut encrypted_package = Vec::with_capacity(8 + plain_xlsx.len() + 16);
    encrypted_package.extend_from_slice(&(plain_xlsx.len() as u64).to_le_bytes());

    for (seg_idx, chunk) in plain_xlsx.chunks(SEGMENT_SIZE).enumerate() {
        let seg_bytes = (seg_idx as u32).to_le_bytes();
        let iv = derive_iv(&key_data_salt, &seg_bytes, 16);
        let padded_len = ((chunk.len() + 15) / 16) * 16;
        let mut padded = vec![0u8; padded_len.max(16)];
        padded[..chunk.len()].copy_from_slice(chunk);
        let enc_chunk = aes256_cbc_encrypt_nopad(&secret_key, &iv, &padded)?;
        encrypted_package.extend_from_slice(&enc_chunk);
    }

    // 2. Compute DataIntegrity (HMAC-SHA512 over EncryptedPackage)
    let mut mac = <HmacSha512 as Mac>::new_from_slice(&hmac_key)
        .map_err(|e| AppError::io(format!("Kesalahan HMAC: {e}"), None::<&str>))?;
    mac.update(&encrypted_package);
    let hmac_value = mac.finalize().into_bytes();

    let iv_hmac_key = derive_iv(&key_data_salt, &BLK_DATA_INTEGRITY_KEY, 16);
    let encrypted_hmac_key = aes256_cbc_encrypt_nopad(&secret_key, &iv_hmac_key, &hmac_key)?;

    let iv_hmac_val = derive_iv(&key_data_salt, &BLK_DATA_INTEGRITY_HMAC, 16);
    let encrypted_hmac_val = aes256_cbc_encrypt_nopad(&secret_key, &iv_hmac_val, &hmac_value)?;

    // 3. Password key encryptor
    let mut base_hash = derive_password_hash(password, &password_salt, SPIN_COUNT);

    let key_ver_input = derive_block_key(&base_hash, &BLK_VERIFIER_HASH_INPUT, 32);
    let encrypted_verifier_input =
        aes256_cbc_encrypt_nopad(&key_ver_input, &password_salt, &verifier_input)?;

    let verifier_hash = sha512(&[&verifier_input]);
    let key_ver_val = derive_block_key(&base_hash, &BLK_VERIFIER_HASH_VALUE, 32);
    let encrypted_verifier_value =
        aes256_cbc_encrypt_nopad(&key_ver_val, &password_salt, &verifier_hash)?;

    let key_secret = derive_block_key(&base_hash, &BLK_ENCRYPTED_KEY_VALUE, 32);
    let encrypted_key_value = aes256_cbc_encrypt_nopad(&key_secret, &password_salt, &secret_key)?;

    // Zeroize sensitive key material
    base_hash.zeroize();
    secret_key.zeroize();
    hmac_key.zeroize();

    // 4. Build EncryptionInfo stream (Version 4.4, Flags 0x00000040, XML descriptor)
    let xml = format!(
        r#"<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<encryption xmlns="http://schemas.microsoft.com/office/2006/encryption" xmlns:p="http://schemas.microsoft.com/office/2006/keyEncryptor/password" xmlns:c="http://schemas.microsoft.com/office/2006/keyEncryptor/certificate"><keyData saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="{}"/><dataIntegrity encryptedHmacKey="{}" encryptedHmacValue="{}"/><keyEncryptors><keyEncryptor uri="http://schemas.microsoft.com/office/2006/keyEncryptor/password"><p:encryptedKey spinCount="{}" saltSize="16" blockSize="16" keyBits="256" hashSize="64" cipherAlgorithm="AES" cipherChaining="ChainingModeCBC" hashAlgorithm="SHA512" saltValue="{}" encryptedVerifierHashInput="{}" encryptedVerifierHashValue="{}" encryptedKeyValue="{}"/></keyEncryptor></keyEncryptors></encryption>"#,
        B64.encode(key_data_salt),
        B64.encode(encrypted_hmac_key),
        B64.encode(encrypted_hmac_val),
        SPIN_COUNT,
        B64.encode(password_salt),
        B64.encode(encrypted_verifier_input),
        B64.encode(encrypted_verifier_value),
        B64.encode(encrypted_key_value),
    );

    let mut encryption_info = Vec::with_capacity(8 + xml.len());
    encryption_info.extend_from_slice(&4u16.to_le_bytes()); // vMajor = 4
    encryption_info.extend_from_slice(&4u16.to_le_bytes()); // vMinor = 4
    encryption_info.extend_from_slice(&0x0000_0040u32.to_le_bytes()); // fAgile
    encryption_info.extend_from_slice(xml.as_bytes());

    // 5. Write OLE Compound Binary File with `EncryptionInfo` and `EncryptedPackage`
    let cursor = Cursor::new(Vec::new());
    let mut comp = cfb::CompoundFile::create(cursor)
        .map_err(|e| AppError::io(format!("Gagal membuat kontainer Excel terenkripsi: {e}"), None::<&str>))?;

    {
        let mut s = comp
            .create_stream("/EncryptionInfo")
            .map_err(|e| AppError::io(format!("Gagal membuat stream EncryptionInfo: {e}"), None::<&str>))?;
        s.write_all(&encryption_info)?;
    }
    {
        let mut s = comp
            .create_stream("/EncryptedPackage")
            .map_err(|e| AppError::io(format!("Gagal membuat stream EncryptedPackage: {e}"), None::<&str>))?;
        s.write_all(&encrypted_package)?;
    }
    comp.flush()?;

    Ok(comp.into_inner().into_inner())
}

#[cfg(test)]
mod tests {
    use super::*;
    use std::io::Read;

    #[test]
    fn agile_encryption_writes_valid_ole_streams() {
        let dummy_zip = b"PK\x03\x04dummy-xlsx-content-for-encryption-verification-test";
        let encrypted = encrypt_xlsx_agile(dummy_zip, "VaultPass#2026").expect("encrypt");

        // Verify OLE signature (D0 CF 11 E0 A1 B1 1A E1)
        assert_eq!(&encrypted[..8], &[0xD0, 0xCF, 0x11, 0xE0, 0xA1, 0xB1, 0x1A, 0xE1]);

        // Verify streams exist inside CFB
        let mut comp = cfb::CompoundFile::open(Cursor::new(encrypted)).expect("open cfb");
        let mut info = Vec::new();
        comp.open_stream("/EncryptionInfo")
            .expect("EncryptionInfo")
            .read_to_end(&mut info)
            .expect("read");
        let xml = String::from_utf8_lossy(&info[8..]);
        assert!(xml.contains("cipherAlgorithm=\"AES\""));
        assert!(xml.contains("keyBits=\"256\""));
        assert!(xml.contains("spinCount=\"100000\""));

        let mut pkg = Vec::new();
        comp.open_stream("/EncryptedPackage")
            .expect("EncryptedPackage")
            .read_to_end(&mut pkg)
            .expect("read pkg");
        let orig_len = u64::from_le_bytes(pkg[..8].try_into().unwrap());
        assert_eq!(orig_len as usize, dummy_zip.len());
    }
}
