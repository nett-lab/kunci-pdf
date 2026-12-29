use raw_cpuid::CpuId;
use sha2::{Digest, Sha256};

const HWID_SALT: &[u8] = b"KunciPDF-HWID-v1-2026";

#[derive(Debug, Clone)]
pub struct HardwareFingerprint {
    /// Three independently hashed component tokens: [smbios, cpu, disk]
    pub components: [String; 3],
    /// Human-readable short display ID (e.g. "KPDF-A1B2-C3D4-E5F6")
    pub display_id: String,
}

fn hash_component(tag: &str, raw: &[u8]) -> String {
    let mut hasher = Sha256::new();
    hasher.update(HWID_SALT);
    hasher.update(tag.as_bytes());
    hasher.update(raw);
    let digest = hasher.finalize();
    hex_encode(&digest[..16])
}

fn hex_encode(bytes: &[u8]) -> String {
    let mut s = String::with_capacity(bytes.len() * 2);
    for b in bytes {
        use std::fmt::Write;
        let _ = write!(&mut s, "{:02X}", b);
    }
    s
}

fn read_cpu_fingerprint() -> Vec<u8> {
    let cpuid = CpuId::new();
    let mut out = Vec::new();
    if let Some(vendor) = cpuid.get_vendor_info() {
        out.extend_from_slice(vendor.as_str().as_bytes());
    }
    if let Some(fi) = cpuid.get_feature_info() {
        out.extend_from_slice(&fi.family_id().to_le_bytes());
        out.extend_from_slice(&fi.model_id().to_le_bytes());
        out.extend_from_slice(&fi.stepping_id().to_le_bytes());
    }
    if let Some(brand) = cpuid.get_processor_brand_string() {
        out.extend_from_slice(brand.as_str().trim().as_bytes());
    }
    if out.is_empty() {
        out.extend_from_slice(b"cpu-fallback");
    }
    out
}

#[cfg(windows)]
fn read_smbios_fingerprint() -> Vec<u8> {
    use windows_sys::Win32::System::SystemInformation::GetSystemFirmwareTable;

    // 'RSMB' signature in little-endian u32
    const RSMB: u32 = u32::from_be_bytes(*b"RSMB");
    unsafe {
        let size = GetSystemFirmwareTable(RSMB, 0, std::ptr::null_mut(), 0);
        if size == 0 || size > 1024 * 1024 {
            return fallback_machine_id();
        }
        let mut buf = vec![0u8; size as usize];
        let written = GetSystemFirmwareTable(RSMB, 0, buf.as_mut_ptr() as *mut _, size);
        if written == 0 {
            return fallback_machine_id();
        }
        // RawSMBIOSData header is 8 bytes, followed by SMBIOS structures.
        // Extract Type 1 (System Information: UUID at offset 8..24) and Type 2 (Baseboard strings).
        let mut extracted = Vec::new();
        let data = &buf[8.min(buf.len())..];
        let mut i = 0usize;
        while i + 4 <= data.len() {
            let stype = data[i];
            let slen = data[i + 1] as usize;
            if slen < 4 || i + slen > data.len() {
                break;
            }
            if stype == 1 && slen >= 24 {
                extracted.extend_from_slice(&data[i + 8..i + 24]);
            }
            // Walk past formatted section + string-set terminated by double-NUL
            let mut j = i + slen;
            let str_start = j;
            while j + 1 < data.len() {
                if data[j] == 0 && data[j + 1] == 0 {
                    if stype == 1 || stype == 2 {
                        extracted.extend_from_slice(&data[str_start..j]);
                    }
                    j += 2;
                    break;
                }
                j += 1;
            }
            if j <= i {
                break;
            }
            i = j;
        }
        if extracted.is_empty() {
            // Fall back to first 256 bytes of SMBIOS table
            extracted.extend_from_slice(&data[..data.len().min(256)]);
        }
        extracted
    }
}

#[cfg(windows)]
fn read_disk_fingerprint() -> Vec<u8> {
    use windows_sys::Win32::Foundation::{CloseHandle, INVALID_HANDLE_VALUE};
    use windows_sys::Win32::Storage::FileSystem::{
        CreateFileW, GetVolumeInformationW, FILE_SHARE_READ, FILE_SHARE_WRITE, OPEN_EXISTING,
    };
    use windows_sys::Win32::System::Ioctl::{
        PropertyStandardQuery, StorageDeviceProperty, IOCTL_STORAGE_QUERY_PROPERTY,
        STORAGE_DEVICE_DESCRIPTOR, STORAGE_PROPERTY_QUERY,
    };
    use windows_sys::Win32::System::IO::DeviceIoControl;

    unsafe {
        // Attempt PhysicalDrive0 storage descriptor (works on most Windows setups with 0 desired access)
        let path: Vec<u16> = "\\\\.\\PhysicalDrive0\0".encode_utf16().collect();
        let handle = CreateFileW(
            path.as_ptr(),
            0,
            FILE_SHARE_READ | FILE_SHARE_WRITE,
            std::ptr::null(),
            OPEN_EXISTING,
            0,
            std::ptr::null_mut(),
        );
        if handle != INVALID_HANDLE_VALUE {
            let mut query: STORAGE_PROPERTY_QUERY = std::mem::zeroed();
            query.PropertyId = StorageDeviceProperty;
            query.QueryType = PropertyStandardQuery;
            let mut out_buf = vec![0u8; 1024];
            let mut returned: u32 = 0;
            let ok = DeviceIoControl(
                handle,
                IOCTL_STORAGE_QUERY_PROPERTY,
                &query as *const _ as *const _,
                std::mem::size_of::<STORAGE_PROPERTY_QUERY>() as u32,
                out_buf.as_mut_ptr() as *mut _,
                out_buf.len() as u32,
                &mut returned,
                std::ptr::null_mut(),
            );
            CloseHandle(handle);

            if ok != 0 && (returned as usize) >= std::mem::size_of::<STORAGE_DEVICE_DESCRIPTOR>() {
                let desc = &*(out_buf.as_ptr() as *const STORAGE_DEVICE_DESCRIPTOR);
                let mut serial_bytes = Vec::new();
                for offset in [desc.SerialNumberOffset, desc.ProductIdOffset] {
                    let off = offset as usize;
                    if off > 0 && off < returned as usize {
                        let end = out_buf[off..returned as usize]
                            .iter()
                            .position(|&b| b == 0)
                            .map(|p| off + p)
                            .unwrap_or(returned as usize);
                        serial_bytes.extend_from_slice(&out_buf[off..end]);
                    }
                }
                if !serial_bytes.is_empty() {
                    return serial_bytes;
                }
            }
        }

        // Fallback: C:\ volume serial number (always readable without admin rights)
        let root: Vec<u16> = "C:\\\0".encode_utf16().collect();
        let mut serial: u32 = 0;
        let ok = GetVolumeInformationW(
            root.as_ptr(),
            std::ptr::null_mut(),
            0,
            &mut serial,
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            std::ptr::null_mut(),
            0,
        );
        if ok != 0 && serial != 0 {
            return format!("VOL-{:08X}", serial).into_bytes();
        }
    }
    fallback_machine_id()
}

#[cfg(not(windows))]
fn read_smbios_fingerprint() -> Vec<u8> {
    fallback_machine_id()
}

#[cfg(not(windows))]
fn read_disk_fingerprint() -> Vec<u8> {
    fallback_machine_id()
}

fn fallback_machine_id() -> Vec<u8> {
    let host = std::env::var("COMPUTERNAME")
        .or_else(|_| std::env::var("HOSTNAME"))
        .unwrap_or_else(|_| "unknown-host".to_string());
    host.into_bytes()
}

pub fn collect_hwid() -> HardwareFingerprint {
    let smbios = hash_component("smbios:", &read_smbios_fingerprint());
    let cpu = hash_component("cpu:", &read_cpu_fingerprint());
    let disk = hash_component("disk:", &read_disk_fingerprint());

    let mut combined = Sha256::new();
    combined.update(smbios.as_bytes());
    combined.update(cpu.as_bytes());
    combined.update(disk.as_bytes());
    let digest = combined.finalize();
    let hex = hex_encode(&digest[..6]);
    let display_id = format!("KPDF-{}-{}-{}", &hex[0..4], &hex[4..8], &hex[8..12]);

    HardwareFingerprint {
        components: [smbios, cpu, disk],
        display_id,
    }
}

/// 2-of-3 tolerance: license remains valid if at least 2 of 3 hardware components match
/// (e.g., replacing an SSD or upgrading RAM won't lock out a legitimate customer).
pub fn hwid_matches(licensed: &[String], current: &[String; 3]) -> bool {
    if licensed.len() < 3 {
        return false;
    }
    let matches = licensed
        .iter()
        .take(3)
        .zip(current.iter())
        .filter(|(a, b)| a == b)
        .count();
    matches >= 2
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn hwid_two_of_three_tolerance() {
        let current = ["AAA".into(), "BBB".into(), "CCC".into()];
        assert!(hwid_matches(&["AAA".into(), "BBB".into(), "CCC".into()], &current));
        assert!(hwid_matches(&["AAA".into(), "BBB".into(), "ZZZ".into()], &current));
        assert!(!hwid_matches(&["AAA".into(), "YYY".into(), "ZZZ".into()], &current));
    }
}
