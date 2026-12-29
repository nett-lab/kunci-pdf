//! Secure local storage wrapper using Windows DPAPI (`CryptProtectData` / `CryptUnprotectData`),
//! bound to the current Windows user account.

use crate::error::{AppError, AppResult};

#[cfg(windows)]
pub fn protect_bytes(plain: &[u8]) -> AppResult<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptProtectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let in_blob = CRYPT_INTEGER_BLOB {
        cbData: plain.len() as u32,
        pbData: plain.as_ptr() as *mut u8,
    };
    let mut out_blob = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };
    let desc: Vec<u16> = "KunciPDF License\0".encode_utf16().collect();

    unsafe {
        let ok = CryptProtectData(
            &in_blob,
            desc.as_ptr(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        );
        if ok == 0 {
            return Err(AppError::storage(
                "Gagal mengenkripsi status lisensi menggunakan Windows DPAPI.",
            ));
        }
        let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
        let result = slice.to_vec();
        LocalFree(out_blob.pbData as *mut _);
        Ok(result)
    }
}

#[cfg(windows)]
pub fn unprotect_bytes(cipher: &[u8]) -> AppResult<Vec<u8>> {
    use windows_sys::Win32::Foundation::LocalFree;
    use windows_sys::Win32::Security::Cryptography::{
        CryptUnprotectData, CRYPTPROTECT_UI_FORBIDDEN, CRYPT_INTEGER_BLOB,
    };

    let in_blob = CRYPT_INTEGER_BLOB {
        cbData: cipher.len() as u32,
        pbData: cipher.as_ptr() as *mut u8,
    };
    let mut out_blob = CRYPT_INTEGER_BLOB {
        cbData: 0,
        pbData: std::ptr::null_mut(),
    };

    unsafe {
        let ok = CryptUnprotectData(
            &in_blob,
            std::ptr::null_mut(),
            std::ptr::null(),
            std::ptr::null_mut(),
            std::ptr::null(),
            CRYPTPROTECT_UI_FORBIDDEN,
            &mut out_blob,
        );
        if ok == 0 {
            return Err(AppError::license(
                "LICENSE_DPAPI_FAIL",
                "File lisensi lokal tidak dapat didekripsi pada akun Windows ini.",
                "Lakukan aktivasi ulang menggunakan License Key atau file .lic Anda.",
            ));
        }
        let slice = std::slice::from_raw_parts(out_blob.pbData, out_blob.cbData as usize);
        let result = slice.to_vec();
        LocalFree(out_blob.pbData as *mut _);
        Ok(result)
    }
}

#[cfg(not(windows))]
pub fn protect_bytes(plain: &[u8]) -> AppResult<Vec<u8>> {
    Ok(plain.to_vec())
}

#[cfg(not(windows))]
pub fn unprotect_bytes(cipher: &[u8]) -> AppResult<Vec<u8>> {
    Ok(cipher.to_vec())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn dpapi_roundtrip() {
        let secret = b"kuncipdf-license-test-payload";
        let encrypted = protect_bytes(secret).expect("protect");
        #[cfg(windows)]
        assert_ne!(encrypted.as_slice(), secret);
        let decrypted = unprotect_bytes(&encrypted).expect("unprotect");
        assert_eq!(decrypted.as_slice(), secret);
    }
}
