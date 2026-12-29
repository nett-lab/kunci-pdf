# Panduan Pembuatan & Penerbitan Lisensi KunciPDF (Admin / Vendor)

Dokumen ini menjelaskan arsitektur keamanan lisensi KunciPDF dan langkah operasional penerbitan lisensi secara aman tanpa membocorkan kunci privat ke repositori GitHub.

## 1. Arsitektur Keamanan Lisensi

- **Tanda Tangan Digital Ed25519 (Asimetris):**
  - Aplikasi `kuncipdf.exe` **hanya menyimpan Public Key (`EMBEDDED_PUBLIC_KEY`)** yang hanya bisa memverifikasi tanda tangan dan **tidak pernah** bisa membuat atau memalsukan lisensi.
  - Kunci privat (`vendor-private.key`) disimpan sepenuhnya terpisah (offline/air-gapped) di komputer vendor dan diblokir otomatis oleh `.gitignore`.
- **Hardware ID (HWID) dengan Toleransi 2-dari-3:**
  - Dihitung dari hash SHA-256 tiga komponen perangkat keras: SMBIOS motherboard/system UUID, CPUID processor signature, dan serial disk sistem.
  - Lisensi tetap sah apabila minimal **2 dari 3** komponen cocok, sehingga penggantian SSD/disk tidak memblokir pengguna sah.
- **Penyimpanan Lokal Terenkripsi (Windows DPAPI):**
  - Token `.lic` yang telah diverifikasi disimpan ke `license.bin` setelah dienkripsi menggunakan `CryptProtectData` yang terikat pada akun Windows aktif.

---

## 2. Pengaturan Awal (Sekali Saja Sebelum Rilis Publik)

### Langkah A: Buat Keypair Ed25519 Vendor
```powershell
cd tools\license-signer
cargo run --release -- keygen ..\..\signing-keys
```
Perintah ini menghasilkan dua file di folder `signing-keys/` (yang sudah diabaikan oleh `.gitignore`):
- `vendor-private.key` — **RAHASIA!** Simpan cadangan di media offline/password manager perusahaan. **Jangan pernah commit ke GitHub.**
- `vendor-public.hex` — kunci publik (aman dibagikan).

### Langkah B: Tanamkan Public Key ke Aplikasi
Salin blok `pub const EMBEDDED_PUBLIC_KEY: [u8; 32] = [...]` yang dicetak di terminal ke file:
`src-tauri/src/license/mod.rs`

Lalu bangun ulang aplikasi (`npm run tauri build`).

---

## 3. Penerbitan Lisensi Offline (Air-Gapped)

1. Pelanggan membuka menu **Pengaturan & Lisensi** di KunciPDF, lalu klik **1. Ekspor File .req (HWID)** dan mengirimkan file `.req` kepada Anda.
2. Di komputer vendor, tanda tangani file `.req` menjadi `.lic`:

```powershell
# Lisensi Pro permanen
.\tools\license-signer\target\release\license-signer.exe sign .\signing-keys\vendor-private.key .\client.req .\client.lic "PT Maju Sejahtera" pro KPDF-PRO-2026-0001

# Lisensi Business dengan masa berlaku sampai akhir 2027
.\tools\license-signer\target\release\license-signer.exe sign .\signing-keys\vendor-private.key .\client.req .\client.lic "PT Maju Sejahtera" business KPDF-BIZ-2026-0001 2027-12-31T23:59:59Z
```

3. Kirim file `client.lic` ke pelanggan.
4. Pelanggan klik **2. Impor File .lic** di menu **Pengaturan & Lisensi**. KunciPDF memverifikasi tanda tangan Ed25519 dan HWID secara 100% offline, lalu mengaktifkan lisensi secara instan.

---

## 4. Aktivasi Online (Opsional via Server Perusahaan)

Jika Anda mengoperasikan server lisensi sendiri, terapkan endpoint `POST /v1/activations` sesuai spesifikasi pada [docs/activation-api.md](activation-api.md). Server cukup menandatangani payload yang sama dengan `vendor-private.key` dan mengembalikan `{ "licenseToken": "<isi .lic>" }`.

Anda dapat menanamkan URL server default saat build melalui environment variable:
```powershell
$env:KUNCIPDF_ACTIVATION_URL = "https://lisensi.perusahaan.co.id/v1/activations"
npm run tauri build
```
Atau pengguna dapat memasukkannya langsung di kolom URL server kustom pada menu **Pengaturan & Lisensi**.
