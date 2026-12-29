# Panduan Merilis Update KunciPDF (`nett-lab/kunci-pdf`)

Setiap aplikasi `kuncipdf.exe` secara default memantau rilis terbaru dari:
**`https://github.com/nett-lab/kunci-pdf/releases/latest`**

Saat Anda mempublikasikan versi baru (misalnya `v1.0.1` atau `v1.1.0`), seluruh pengguna yang masih menjalankan versi lama akan otomatis melihat **Popup Pembaruan KunciPDF** begitu membuka aplikasi (dan badge biru *"Update v1.0.1 Tersedia"* di sidebar jika mereka memilih *"Nanti Saja"*).

---

## Cara Merilis Versi Baru

### Opsi 1: Otomatis via GitHub Actions (Paling Praktis)
1. Naikkan nomor versi (`1.0.0` -> `1.0.1`) di:
   - `package.json`
   - `src-tauri/tauri.conf.json`
   - `src-tauri/Cargo.toml`
2. Commit lalu push tag versi:
   ```powershell
   git add package.json src-tauri/Cargo.toml src-tauri/tauri.conf.json
   git commit -m "release: v1.0.1"
   git tag v1.0.1
   git push origin main --tags
   ```
3. GitHub Actions (`.github/workflows/release.yml`) otomatis membangun `kuncipdf.exe`, `KunciPDF_1.0.1_x64-setup.exe`, dan `checksums.sha256`, lalu menerbitkan GitHub Release publik.

### Opsi 2: Build Lokal 1 Perintah & Unggah Manual ke GitHub Releases
```powershell
.\scripts\prepare-release.ps1 -Version "1.0.1"
```
Script otomatis menaikkan versi, menjalankan `npm run tauri build`, menyiapkan 3 file di `release-artifacts\v1.0.1\` (`kuncipdf.exe`, `KunciPDF_1.0.1_x64-setup.exe`, dan `checksums.sha256`), lalu Anda tinggal mengunggah ketiganya di `https://github.com/nett-lab/kunci-pdf/releases/new` dengan tag `v1.0.1`.

---

## Yang Terjadi di Komputer Pengguna Saat Update
1. Pengguna membuka KunciPDF -> aplikasi mengecek `api.github.com/repos/nett-lab/kunci-pdf/releases/latest` di latar belakang (jika offline, diam-diam dilewati tanpa error).
2. Jika `latestVersion > currentVersion`, **Popup Pembaruan** langsung tampil menampilkan nomor versi, catatan rilis (changelog), ukuran file, dan status verifikasi **SHA-256**.
3. Pengguna klik **Unduh & Timpa .exe Otomatis** (untuk mode portable/writable) atau **Unduh & Jalankan Installer** (untuk mode terinstal).
4. KunciPDF mengunduh `.exe` sambil memverifikasi header PE Windows (`MZ`) + **checksum SHA-256** dari `checksums.sha256`.
5. File `.exe` lama diganti dengan backup rollback otomatis (`.bak`), lalu aplikasi terbuka kembali di versi baru. **Database `kuncipdf.db`, Riwayat Audit, Preset, dan `license.bin` tetap 100% aman dan tidak berubah.**
