# KunciPDF

Aplikasi desktop lokal Windows (`.exe`) untuk mengenkripsi ribuan file PDF secara massal menggunakan standar **AES-256** (PDF 2.0 / V5 / R6), **100% offline tanpa telemetri**.

Dirancang khusus untuk kebutuhan tim **HRD, Payroll, Finance, Accounting, Sekolah, dan Admin** dalam mengamankan slip gaji, invoice, faktur pajak, rapor, dan dokumen rahasia perusahaan.

## Fitur Utama

1. **Alur Kerja Terpandu 4 Langkah (Kunci PDF):**
   - **Langkah 1 (Pilih File):** Tarik & lepas banyak PDF atau folder sekaligus dengan opsi pindai subfolder rekursif.
   - **Langkah 2 (Password & Izin):**
     - **Mode Password Tunggal (Global)** dengan Password Strength Meter.
     - **Mode Dinamis via Excel / CSV** (`.xlsx`, `.xls`, `.ods`, `.csv`) mendukung pencocokan Tepat (*Exact*), Awalan (*Prefix*), dan Kata Kunci (*Keyword*).
     - **Generator Template Excel Otomatis:** Satu klik membuat file `.xlsx` berisi daftar file PDF terpilih dengan kolom password berformat Teks (`@`) agar angka 0 di depan tidak terpotong.
     - **Smart Password Builder:** Membuat password acak kuat unik per file dan mengekspor file **Master Password Vault Excel** yang terenkripsi **ECMA-376 Agile AES-256** (terbuka native dengan prompt password di Microsoft Excel).
     - **Kontrol Hak Akses PDF (Owner Password):** Blokir cetak, salin teks/gambar, serta edit/anotasi/ekstraksi halaman.
     - **Output Non-Destruktif:** File asli hanya dibuka *Read-Only*; hasil ditulis ke folder output terpisah melalui file sementara atomik.
   - **Langkah 3 (Simulasi / Dry-Run):** Validasi menyeluruh tanpa menulis file untuk mendeteksi PDF korup, PDF sudah terkunci, password kosong/hilang, bentrok nama, hingga baris Excel tanpa file PDF.
   - **Langkah 4 (Eksekusi & Monitoring Real-Time):** Progress bar, statistik langsung, kecepatan (`file/detik`), ETA, tombol **Pause / Resume**, **Cancel** aman, **Auto-Verify** pasca-enkripsi, dan tombol cepat **Buka Folder Output**.
2. **Buka Kunci (Batch Unlock):** Membuka proteksi banyak file PDF sekaligus dengan password tunggal atau pemetaan Excel.
3. **Riwayat & Audit Log:** Tersimpan lokal di SQLite dengan ekspor 1 klik ke `.xlsx` dan `.csv`. **Password asli tidak pernah dicatat di log (selalu disamarkan `****`).**
4. **Preset / Profil:** Simpan dan muat ulang konfigurasi rutin bulanan tanpa menyimpan password.
5. **Pengaturan & Lisensi:** Atur jumlah thread CPU, Mode Terang / Gelap, serta aktivasi **Online** maupun **Offline (Air-Gapped `.req` -> `.lic` Ed25519)** yang terikat pada **Hardware ID (HWID)** dan disimpan terenkripsi menggunakan **Windows DPAPI**.

## Pengembangan & Build

### Prasyarat
- Windows 10 (1903+) / Windows 11 64-bit
- Rust stable (`x86_64-pc-windows-msvc`) + Visual Studio Build Tools (C++)
- Node.js 20+

### Perintah Utama

```powershell
# Instal dependensi frontend
npm install

# Jalankan mode pengembangan
npm run tauri dev

# Uji unit & integrasi Rust (enkripsi AES-256, Excel, Vault, Batch, Lisensi)
cd src-tauri; cargo test; cd ..

# Uji frontend
npm test
npm run build

# Build installer Windows (.exe NSIS) & binary release
npm run tauri build
```

### Mode Portable
Letakkan file kosong bernama `portable.flag` di samping `kuncipdf.exe` untuk menyimpan database dan lisensi di folder `.\KunciPDF-data\` (tanpa menulis ke `%APPDATA%` dan tanpa hak Administrator).

### Tool Penandatanganan Lisensi Offline (Vendor)
Aplikasi `kuncipdf.exe` **hanya menyimpan Public Key Ed25519** sehingga aman dipublikasikan ke GitHub. Untuk membuat keypair vendor (simpan kunci privat secara offline, diblokir `.gitignore`) dan menandatangani `.req` menjadi `.lic`:

```powershell
cd tools/license-signer

# 1. Buat keypair baru sekali saja (jangan pernah commit folder signing-keys!)
cargo run --release -- keygen ../../signing-keys

# 2. Salin array EMBEDDED_PUBLIC_KEY ke src-tauri/src/license/mod.rs, lalu build release

# 3. Tanda tangani file .req pelanggan menjadi .lic
cargo run --release -- sign ../../signing-keys/vendor-private.key client.req client.lic "PT Nama Perusahaan" pro KPDF-PRO-2026-0001
```

### Pembaruan Otomatis (Auto-Update `.exe`)
Di menu **Pengaturan, Pembaruan & Lisensi**, masukkan repositori GitHub (`owner/repo`) atau URL manifest JSON HTTPS. Saat rilis baru tersedia, popup pembaruan akan mengunduh file `.exe`, memverifikasi header PE & SHA-256, menimpa `kuncipdf.exe` dengan backup rollback otomatis (atau menjalankan installer Setup), lalu memulai ulang aplikasi tanpa menyentuh database, preset, maupun lisensi.

## Dokumentasi Teknis
- [ARCHITECTURE.md](ARCHITECTURE.md)
- [IMPLEMENTATION_PLAN.md](IMPLEMENTATION_PLAN.md)
- [docs/licensing-guide.md](docs/licensing-guide.md)
- [docs/activation-api.md](docs/activation-api.md)
- [docs/build.md](docs/build.md)
