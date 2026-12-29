# Product Requirements Document (PRD): KunciPDF

| Atribut | Detail |
| --- | --- |
| **Nama Produk** | **KunciPDF** (Desktop Application) |
| **Versi Dokumen** | 1.0 (Master PRD) |
| **Platform Target** | Windows 10 / 11 (64-bit) — Native Local Executable (`.exe`) |
| **Target Pengguna** | Admin, Finance, HRD, Payroll, Accounting, Sekolah, Koperasi, Tim Operasional |
| **Model Distribusi** | Offline-First Desktop App (Freemium / Trial + Lisensi Aktivasi) |

---

## 1. Ringkasan Eksekutif & Latar Belakang

### Masalah Utama (Problem Statement)

Tim operasional seperti HRD, Finance, Payroll, dan admin sekolah rutin mendistribusikan ratusan hingga ribuan dokumen PDF sensitif (slip gaji, invoice, laporan pajak, rapor/dokumen siswa) setiap bulan. Saat ini mereka menghadapi tiga kendala utama:

1. **Proses Manual yang Lambat & Rawan Salah:** Mengunci file satu per satu memakan waktu berjam-jam dan berisiko salah memasukkan password per penerima.
2. **Risiko Kebocoran Data di Tools Online:** Mengunggah dokumen slip gaji atau laporan keuangan ke situs web gratis melanggar kebijakan privasi perusahaan (UU PDP / kepatuhan internal).
3. **Kurangnya Jejak Audit:** Tidak ada catatan sistematis mengenai file mana yang berhasil dikunci, mana yang gagal, atau file mana yang sudah terenkripsi sebelumnya.

### Solusi & Proposisi Nilai

**KunciPDF** adalah aplikasi desktop lokal (`.exe`) berperforma tinggi yang mampu mengenkripsi ribuan file PDF secara massal dalam hitungan detik—100% di komputer pengguna tanpa koneksi internet. Dirancang dengan antarmuka yang rapi, intuitif bagi pengguna non-teknis, dilengkapi simulasi pra-eksekusi, integrasi otomatis Excel, dan standar enkripsi tingkat korporasi (AES-256).

---

## 2. Target Pengguna & Kasus Penggunaan (Use Cases)

* **HRD & Payroll:** Mengunci 500+ slip gaji bulanan dengan password unik per karyawan (misalnya kombinasi NIK atau tanggal lahir) dari data Excel.
* **Finance & Accounting:** Mengunci invoice customer, faktur pajak, dan laporan keuangan menggunakan password berbeda per klien atau password standar internal.
* **Sekolah & Koperasi:** Mengunci dokumen nilai, tagihan SPP, atau laporan simpan-pinjam anggota secara cepat dan aman.
* **Tim Legal / Manajemen:** Mengamankan bundel dokumen rahasia perusahaan sekaligus membatasi hak akses (blokir cetak, salin teks, atau edit).

---

## 3. Spesifikasi Fitur Utama (Core Features)

### 3.1. Mesin Enkripsi Massal (Batch Processing Engine)

* **Input Fleksibel:** Mendukung *drag-and-drop* banyak file sekaligus, pemilihan satu folder penuh, serta opsi *Include Subfolders* (rekursif).
* **Skala Ribuan File:** Mampu memproses ribuan file PDF dalam satu antrean tanpa membuat aplikasi *freeze* (*non-blocking UI* dengan *multi-threading*).
* **Non-Destructive:** File PDF asli tidak pernah diubah atau ditimpa secara default; hasil enkripsi selalu ditulis ke folder output terpisah.

### 3.2. Manajemen Mode Password

1. **Mode Password Tunggal (Global Password):** Satu password yang sama diterapkan ke seluruh file PDF dalam antrean. Dilengkapi indikator kekuatan password (*Password Strength Meter*).
2. **Mode Password Dinamis (Per File / Customer via Excel):**
* Membaca pemetaan `Nama File PDF` dan `Password` dari file `.xlsx` atau `.csv`.
* Mendukung pencocokan tepat (*Exact Match*) maupun pencocokan parsial (*Prefix/Keyword Match*, misalnya ID Karyawan di nama file).


3. **Generator Template Excel Otomatis:**
* Aplikasi memindai folder sumber PDF lalu mengekspor file `.xlsx` siap pakai berisi kolom: `No`, `Nama_File_PDF`, `Folder_Asal` (opsional), `Password_Buka` (User Password), dan `Password_Izin` (Owner Password - opsional).
* Pengguna tinggal mengisi kolom password di Excel (atau pakai rumus `VLOOKUP`/`XLOOKUP`) lalu mengimpornya kembali ke KunciPDF.



### 3.3. Mode Simulasi (Dry-Run / Pre-Flight Check)

Sebelum proses enkripsi dijalankan, pengguna dapat menekan tombol **Simulasi** untuk memvalidasi seluruh antrean tanpa menulis file apa pun:

* Mendeteksi file PDF yang korup atau tidak valid.
* Mendeteksi file PDF yang **sudah terkunci sebelumnya** (*already encrypted*).
* Mendeteksi ketidakcocokan antara daftar file di folder dan baris di Excel (file tidak punya password di Excel, atau baris Excel tidak punya file PDF-nya).
* Mendeteksi sel password kosong atau mengandung spasi tidak disengaja.
* Menampilkan ringkasan status: **Siap Diproses**, **Peringatan (Warning)**, dan **Gagal/Dilewati (Error)**.

### 3.4. Monitoring Proses Real-Time

Saat proses berjalan, antarmuka menampilkan panel progres interaktif:

* **Progress Bar & Persentase (%)** yang akurat per file.
* **Statistik Live:** Jumlah file selesai / total, jumlah sukses, jumlah dilewati/gagal.
* **Metrik Kinerja:** Durasi berjalan (*Elapsed Time*), estimasi sisa waktu (*ETA*), dan kecepatan proses (*file/detik*).
* **Kontrol Proses:** Tombol **Pause / Resume** dan **Cancel** yang aman (tidak meninggalkan file rusak/setengah jadi di folder output).

### 3.5. Manajemen Folder Output & Penamaan File

* Pemilihan folder output bebas (dengan tombol cepat *"Buka Folder Output"* setelah selesai).
* **Pertahankan Struktur Folder:** Opsi untuk meniru struktur subfolder asli di dalam folder output.
* **Aturan Penamaan (Naming Convention):** Opsi menambah awalan/akhiran (contoh: `SlipGaji_Budi_LOCKED.pdf` atau tetap sama).
* **Penanganan Konflik File:** Pilihan jika file dengan nama sama sudah ada di output: *Lewati (Skip)*, *Timpa (Overwrite)*, atau *Tambah Nomor Urut (Auto-Rename)*.

### 3.6. Audit Log Proses

* Mencatat setiap sesi proses secara otomatis: ID Sesi, Tanggal & Waktu, Operator (Nama User Windows), Mode Password, Daftar File, Status (Sukses/Gagal), Ukuran File, Durasi, dan Alasan Error jika gagal.
* **Ekspor Laporan:** Dapat diekspor ke format **Excel (`.xlsx`)** dan **CSV** untuk dokumentasi kepatuhan/audit internal.
* **Privasi Log:** Password asli **tidak disimpan** dalam log secara default (ditampilkan dalam bentuk tersamar seperti `****` atau hash).

### 3.7. Sistem Lisensi & Aktivasi

* **Mode Trial:** Akses penuh fitur dengan batasan terukur (misal: maksimal 20 file per proses atau masa aktif 14 hari, tanpa watermark yang merusak dokumen).
* **Aktivasi License Key:** Aktivasi menggunakan kode serial unik yang terikat pada **Hardware ID (HWID)** perangkat agar tidak mudah disalahgunakan lintas komputer.
* **Aktivasi Offline & Online:** Mendukung aktivasi instan via internet maupun aktivasi manual (*Request File -> Activation File*) untuk komputer perusahaan yang sepenuhnya terisolasi dari internet (*air-gapped*).

---

## 4. Fitur Tambahan & Nilai Jual Lebih (Recommended Enhancements)

Untuk menjadikan KunciPDF jauh lebih unggul dibandingkan skrip sederhana atau kompetitor, tambahkan fitur bernilai tinggi berikut:

### 4.1. Kontrol Hak Akses PDF (PDF Permissions / Restrictions)

Selain *User Password* (password untuk membuka file), sediakan *Owner Password* untuk mengunci izin dokumen:

* Blokir **Print / Cetak** (atau hanya izinkan cetak resolusi rendah).
* Blokir **Copy Text & Gambar** (mencegah isi dokumen disalin).
* Blokir **Edit, Anotasi, & Ekstraksi Halaman**.

### 4.2. Pembuat Password Otomatis & Pola Dinamis (Smart Password Builder)

* **Generator Password Acak:** Jika admin ingin setiap PDF punya password acak yang kuat (misal 8 karakter alfanumerik), aplikasi dapat menghasilkan password otomatis untuk ribuan file sekaligus mengekspor file Excel master (*Password Vault Sheet*) yang juga terproteksi.
* **Pola dari Nama File:** Membuat password otomatis berdasarkan pola tertentu (misal mengambil 6 digit terakhir dari nama file `Invoice_2026_884921.pdf`).

### 4.3. Verifikasi Integritas Otomatis (Auto-Verify)

Opsi pasca-enkripsi di mana aplikasi secara cepat mencoba membuka header file hasil enkripsi dengan password yang baru diterapkan untuk menjamin 100% file tidak korup dan dapat dibuka oleh penerima.

### 4.4. Preset Konfigurasi (Saved Profiles)

Admin HRD dan Finance melakukan tugas yang sama setiap bulan. Sediakan fitur simpan preset (contoh: *"Preset Slip Gaji Bulanan"*, *"Preset Invoice Klien"*) yang menyimpan pengaturan folder, aturan penamaan, dan konfigurasi izin PDF.

### 4.5. Batch Unlock / Decrypt PDF (Fitur Pro)

Memungkinkan admin membuka proteksi banyak PDF sekaligus (menggunakan password tunggal atau daftar Excel) apabila terjadi kesalahan password atau kebutuhan pengarsipan ulang.

### 4.6. Integrasi Pembantu Distribusi (Opsional Fase 2)

* Ekspor daftar file hasil beserta path-nya untuk memudahkan *Mail Merge* email atau *WhatsApp Blast* pihak ketiga.

---

## 5. Keamanan & Privasi (Security Architecture)

Karena aplikasi ini menangani dokumen paling sensitif di perusahaan, keamanan adalah nilai jual utama:

| Aspek Keamanan | Standar Implementasi |
| --- | --- |
| **Standar Enkripsi PDF** | Wajib **AES-256** (standar PDF 1.7 Ext 3 / PDF 2.0) sebagai default. Hindari RC4-40/128 karena sudah usang dan mudah dibobol. Sediakan opsi AES-128 hanya untuk kompatibilitas pembaca PDF lawas. |
| **Zero-Cloud & Zero-Telemetry** | 100% pemrosesan berjalan secara lokal di RAM & disk pengguna. Tidak ada pengiriman metadata dokumen, nama file, atau password ke server mana pun. |
| **Keamanan Memori & Temp File** | Password di memori segera dibersihkan (*zeroize/wipe*) setelah sesi selesai. File sementara (jika ada) langsung dihapus secara aman saat proses selesai atau dibatalkan. |
| **Perlindungan File Asli** | Aplikasi hanya membuka file sumber dalam mode *Read-Only* untuk mencegah kerusakan data sumber jika terjadi mati lampu atau crash. |
| **Keamanan Binary `.exe`** | Wajib menggunakan **Code Signing Certificate (EV/OV)** agar aplikasi dipercaya oleh Windows Defender SmartScreen dan tidak terdeteksi sebagai *false positive* oleh antivirus korporat. |
| **Proteksi Anti-Tampering** | Enkripsi penyimpanan lisensi lokal (menggunakan Windows DPAPI) dan proteksi kode terhadap *reverse engineering* dasar pada modul lisensi. |

---

## 6. Desain UI/UX & Alur Pengguna (User Experience)

### Prinsip Desain

* **Modern Windows Desktop Feel:** Mengikuti gaya visual bersih (setara Windows 11 Fluent Design), kontras tinggi, tipografi rapi, serta dukungan **Light Mode & Dark Mode**.
* **Responsif terhadap Ukuran Jendela:** Tata letak fleksibel mulai dari layar laptop 13 inci (1366x768) hingga monitor eksternal lebar tanpa elemen yang terpotong.
* **Ramah Pengguna Non-Teknis:** Bahasa Indonesia yang lugas, bebas istilah teknis membingungkan, dengan pesan error yang selalu menyertakan solusi (contoh: *"Gagal: File sedang dibuka di aplikasi lain. Tutup file tersebut lalu coba lagi."*).

### Struktur Navigasi (Sidebar Kiri)

1. **Kunci PDF (Workspace Utama)** — Alur kerja terpadu dalam 4 langkah jelas (*Stepper*):
* *Langkah 1:* Pilih File / Folder PDF.
* *Langkah 2:* Atur Password & Izin Dokumen (Tunggal / Excel + Generate Template).
* *Langkah 3:* Simulasi & Validasi (Tabel preview status per file).
* *Langkah 4:* Proses Enkripsi & Ringkasan Hasil.


2. **Buka Kunci (Batch Unlock)** — (Fitur Pro).
3. **Riwayat & Audit Log** — Pencarian riwayat sesi, filter tanggal, dan tombol ekspor Excel/CSV.
4. **Preset / Profil** — Manajemen konfigurasi tersimpan.
5. **Pengaturan & Lisensi** — Preferensi performa (jumlah *CPU thread*), tema, bahasa, dan status aktivasi lisensi.

---

## 7. Arsitektur Teknis & Rekomendasi Tech Stack

Untuk menghasilkan file `.exe` yang cepat, stabil, ringan di RAM, dan tampilannya profesional, berikut dua opsi arsitektur terbaik:

### Opsi A (Direkomendasikan — Performa & Ukuran Optimal): **Tauri (Rust) + React/TypeScript**

* **Backend Engine (Rust):** Sangat cepat untuk *multi-threading* ribuan file, aman secara memori, dan sulit di-*reverse engineer*. Menggunakan library PDF performa tinggi (misal binding ke `QPDF` via C++ FFI atau crate PDF Rust native yang mendukung AES-256 penuh).
* **Frontend UI (React + Tailwind CSS):** Menghasilkan antarmuka modern, responsif, dan sangat rapi.
* **Keunggulan:** Ukuran installer sangat kecil (kurang dari 15 MB), konsumsi RAM rendah, startup instan.

### Opsi B (Alternatif Ekosistem Windows Native): **C# (.NET 8) + WPF / WinUI 3**

* **Engine:** Menggunakan `iText` (lisensi komersial) atau `PDFsharp` / wrapper `QPDF`.
* **Keunggulan:** Integrasi sangat mulus dengan Windows OS, dukungan Excel native sangat matang (`ClosedXML` / `EPPlus`), dan sangat familiar bagi tim developer korporasi Windows.

*Catatan Arsitektur:* Untuk manipulasi PDF massal skala ribuan file, penggunaan engine berbasis C/C++ seperti **QPDF** (sebagai *embedded static/dynamic library*, bukan memanggil CLI berulang kali yang lambat) atau **MuPDF** sangat disarankan karena terbukti sangat stabil menghadapi variasi struktur file PDF yang tidak standar.

---

## 8. Non-Functional Requirements (NFR)

* **Target Performa:** Mampu mengenkripsi 1.000 file PDF ukuran standar (100 KB – 500 KB per file) dalam waktu kurang dari 30 detik pada laptop modern (Intel Core i5 / Ryzen 5, SSD, RAM 8 GB).
* **Stabilitas Memori:** Penggunaan RAM tetap stabil (di bawah 500 MB) meskipun memproses 5.000+ file secara beruntun (*streaming/batch queue*, bukan memuat semua PDF ke RAM sekaligus).
* **Kompatibilitas OS:** Windows 10 (versi 1903 ke atas) dan Windows 11 (64-bit).
* **Distribusi:** Tersedia dalam dua format: **Installer (`.exe` / `.msi`)** dan versi **Portable (`.exe`)** untuk staf kantor yang tidak memiliki hak akses Administrator Windows untuk menginstal software.
* **Dukungan Offline Penuh:** Aplikasi tetap berjalan 100% normal di komputer tanpa koneksi internet setelah aktivasi.

---

## 9. Skema Lisensi & Tiering Produk (Rekomendasi Bisnis)

| Fitur | Trial (Gratis) | Pro (Individu / UKM) | Business / Enterprise |
| --- | --- | --- | --- |
| Batas File per Proses | Maks. 20 file | Tanpa Batas | Tanpa Batas |
| Password Tunggal & Excel | Ya | Ya | Ya |
| Generator Template Excel | Ya | Ya | Ya |
| Mode Simulasi (Dry-Run) | Ya | Ya | Ya |
| Enkripsi AES-256 & Izin PDF | Ya | Ya | Ya |
| Ekspor Audit Log (Excel/CSV) | Ringkasan saja | Penuh | Penuh |
| Preset Profil & Batch Unlock | Tidak | Ya | Ya |
| Aktivasi Offline (Air-Gapped) | Tidak | Tidak | Ya |
| Jumlah Perangkat | 1 Laptop | 1–2 Laptop | Multi-seat / Volume |

---

## 10. Roadmap Pengembangan

### Fase 1: MVP (Minimum Viable Product) — Target 6–8 Minggu

* Core Engine enkripsi AES-256 multi-thread.
* Mode Password Tunggal, Mode Excel, & Generator Template Excel otomatis.
* Mode Simulasi (Dry-Run) dengan deteksi error dasar.
* Real-time progress bar, durasi, kecepatan, dan folder output.
* Audit log dasar (ekspor CSV/Excel).
* Sistem Trial & Aktivasi Lisensi online (HWID-bound).

### Fase 2: V1.1 (Produktivitas & Keamanan Lanjutan) — Target +4 Minggu

* Kontrol Hak Akses PDF (Owner Password: blokir print/copy/edit).
* Smart Password Generator & Auto-Verify pasca-enkripsi.
* Fitur Preset/Profil konfigurasi.
* Mode Portable `.exe` & dukungan Aktivasi Offline.
* Code Signing Certificate untuk distribusi publik.

### Fase 3: V2.0 (Ekspansi Korporasi) — Target +6 Minggu

* Batch Unlock / Decrypt PDF.
* Dukungan Pola Password berbasis Regex/Nama File.
* Watch Folder (otomatis mengunci PDF baru yang masuk ke folder tertentu).
* Dukungan Bahasa Inggris (siap ekspansi pasar global).