# Panduan Build & Distribusi KunciPDF (Developer)

## 1. Prasyarat Lingkungan Windows

- **OS:** Windows 10 (1903+) atau Windows 11 64-bit
- **Rust:** `stable-x86_64-pc-windows-msvc` (minimal Rust 1.85)
- **Visual Studio Build Tools:** Workload *Desktop development with C++* + Windows 10/11 SDK
- **Node.js:** v20+ (`npm install`)

## 2. Verifikasi Lokal

```powershell
# Frontend typecheck, unit test, & bundle
npm run typecheck
npm test
npm run build

# Backend Rust unit + end-to-end integration tests
cd src-tauri
cargo test -- --nocapture

# Benchmark 1.000 file PDF (AES-256 + Auto-Verify)
cargo test --release --test perf_bench -- --ignored --nocapture
```

## 3. Build Windows Executable (`.exe`) & Installer (NSIS)

```powershell
npm run tauri build
```

Output build berada di:
- **Executable standalone:** `src-tauri/target/release/kuncipdf.exe`
- **NSIS Installer (per-user, tanpa hak Admin):** `src-tauri/target/release/bundle/nsis/KunciPDF_1.0.0_x64-setup.exe`

## 4. Paket Portable (`.exe`)

Buat folder baru, salin `src-tauri/target/release/kuncipdf.exe` ke dalamnya, lalu buat file kosong bernama `portable.flag` di samping `.exe`. Saat dijalankan, KunciPDF otomatis menyimpan database (`kuncipdf.db`) dan lisensi (`license.bin`) di folder `.\KunciPDF-data\`.

## 5. Code Signing (EV / OV Authenticode)

Untuk distribusi komersial publik agar tidak muncul peringatan Windows Defender SmartScreen, tambahkan konfigurasi `bundle.windows.signCommand` di `src-tauri/tauri.conf.json` menggunakan `signtool.exe` dan sertifikat EV/OV Anda.
