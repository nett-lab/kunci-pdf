import type { AppModule } from "@/lib/ipc/types";

export interface GuideStep {
  title: string;
  body: string;
}

export interface ModuleGuide {
  title: string;
  summary: string;
  steps: GuideStep[];
  tips: string[];
}

export const MODULE_GUIDES: Record<AppModule, ModuleGuide> = {
  lock: {
    title: "Panduan Kunci PDF (Enkripsi Massal)",
    summary:
      "Alur kerja 4 langkah untuk mengenkripsi ratusan hingga ribuan dokumen PDF dengan standar AES-256 secara lokal tanpa mengunggah file ke internet.",
    steps: [
      {
        title: "Langkah 1: Pilih File atau Folder PDF",
        body: "Tarik dan lepas banyak file atau folder ke area input, atau gunakan tombol Pilih File PDF / Pilih Folder. Aktifkan 'Sertakan subfolder' untuk memindai seluruh subdirektori secara otomatis. File sumber hanya dibuka dalam mode Read-Only.",
      },
      {
        title: "Langkah 2: Atur Password, Izin PDF, & Folder Output",
        body: "Pilih salah satu dari 3 mode: (1) Satu Password untuk Semua, (2) Dinamis dari Excel/CSV menggunakan tombol 'Buat Template Excel' lalu isi password (bisa memakai VLOOKUP/XLOOKUP) dan impor kembali, atau (3) Smart Password Builder untuk membuat password acak unik beserta Master Vault Excel terenkripsi AES-256. Atur pembatasan Cetak/Salin/Edit dan folder output terpisah.",
      },
      {
        title: "Langkah 3: Jalankan Simulasi (Dry-Run)",
        body: "Simulasi memeriksa seluruh antrean tanpa menulis file apa pun. Anda langsung melihat file yang Siap Diproses, Peringatan (misal sel angka Excel atau password lemah), Gagal (PDF korup, sudah terkunci, password kosong), dan baris Excel tanpa file PDF.",
      },
      {
        title: "Langkah 4: Eksekusi Real-Time & Auto-Verify",
        body: "Proses berjalan multi-thread secara non-blocking. Anda dapat menekan Jeda (Pause), Lanjutkan, atau Batalkan kapan saja tanpa meninggalkan file setengah jadi. Jika Auto-Verify aktif, setiap PDF diuji buka di memori sebelum ditulis atomik ke folder output.",
      },
    ],
    tips: [
      "Selalu gunakan tombol 'Buat Template Excel' agar kolom Password_Buka otomatis berformat Teks (@) sehingga angka 0 di awal NIK/NIP tidak hilang di Microsoft Excel.",
      "Untuk pencocokan ID Karyawan yang ada di awal nama file (misal EMP-0042_SlipGaji.pdf), pilih mode Pencocokan 'Awalan (Prefix)'.",
      "Simpan konfigurasi bulanan sebagai Preset agar bulan depan cukup klik 1 tombol.",
    ],
  },
  unlock: {
    title: "Panduan Buka Kunci (Batch Unlock PDF)",
    summary:
      "Membuka proteksi banyak file PDF sekaligus apabila terjadi kesalahan distribusi password atau kebutuhan pengarsipan ulang.",
    steps: [
      {
        title: "Langkah 1: Pilih File PDF Terkunci",
        body: "Masukkan file atau folder berisi dokumen PDF terenkripsi. File asli tetap aman dan tidak akan diubah.",
      },
      {
        title: "Langkah 2: Masukkan Password Sah atau Impor Excel",
        body: "Gunakan Satu Password jika seluruh file memakai password sama, atau impor file Excel / Master Password Vault jika setiap dokumen memakai password berbeda.",
      },
      {
        title: "Langkah 3: Simulasi & Validasi",
        body: "Periksa daftar file. Dokumen yang ternyata tidak terenkripsi akan otomatis ditandai 'Dilewati' agar tidak membuang waktu.",
      },
      {
        title: "Langkah 4: Proses Buka Kunci",
        body: "Salinan PDF tanpa proteksi ditulis secara atomik ke folder output terpisah dan tercatat di Riwayat Audit.",
      },
    ],
    tips: [
      "KunciPDF hanya membuka proteksi menggunakan password sah yang Anda miliki (tidak melakukan brute-force atau pembobolan password).",
      "Jika password salah untuk sebagian file, file tersebut tercatat gagal dengan pesan 'Password salah' sementara file lain tetap selesai diproses.",
    ],
  },
  history: {
    title: "Panduan Riwayat & Audit Log",
    summary:
      "Jejak audit kepatuhan lokal (UU PDP & audit internal) untuk setiap sesi Kunci PDF maupun Buka Kunci.",
    steps: [
      {
        title: "Cari & Filter Sesi",
        body: "Gunakan kotak pencarian untuk mencari berdasarkan ID Sesi, nama operator Windows, mode password, nama file Excel sumber, atau folder output.",
      },
      {
        title: "Lihat Detail Per File",
        body: "Klik tombol 'Detail' pada baris sesi untuk meninjau status setiap file (Berhasil, Gagal, Dilewati), ukuran, kode status, dan alasan error.",
      },
      {
        title: "Ekspor Laporan Audit (.xlsx / .csv)",
        body: "Ekspor ringkasan seluruh sesi atau detail satu sesi tertentu ke format Excel (2 sheet: Ringkasan + Daftar File) atau CSV untuk dokumentasi HRD/Finance.",
      },
    ],
    tips: [
      "Demi keamanan data sensitif, password asli TIDAK PERNAH disimpan di database SQLite maupun hasil ekspor laporan (selalu ditampilkan sebagai ****).",
    ],
  },
  presets: {
    title: "Panduan Preset / Profil Konfigurasi",
    summary:
      "Simpan pengaturan berulang seperti 'Slip Gaji Bulanan' atau 'Invoice Klien' agar konsisten dan cepat dipakai kembali.",
    steps: [
      {
        title: "Simpan Konfigurasi Aktif",
        body: "Atur mode password, izin cetak/salin/edit, awalan/akhiran nama file, dan folder output di Kunci PDF, lalu klik 'Simpan Preset' atau buat dari halaman ini.",
      },
      {
        title: "Terapkan Preset dengan 1 Klik",
        body: "Klik 'Gunakan Preset Ini' untuk langsung memuat seluruh konfigurasi ke workspace Kunci PDF.",
      },
    ],
    tips: [
      "Preset hanya menyimpan konfigurasi struktur dan izin; password tidak pernah disimpan ke dalam preset.",
    ],
  },
  settings: {
    title: "Panduan Pengaturan, Pembaruan, & Lisensi",
    summary:
      "Kelola performa CPU, tema tampilan, pembaruan aplikasi otomatis (.exe), dan aktivasi lisensi perangkat.",
    steps: [
      {
        title: "Optimasi Batas Thread CPU",
        body: "Secara default KunciPDF menyisakan 1 core CPU agar Windows tetap responsif. Anda bisa menaikkan jumlah thread untuk kecepatan maksimal atau menurunkannya saat bekerja multitasking.",
      },
      {
        title: "Pembaruan Aplikasi Otomatis (.exe)",
        body: "Masukkan nama repositori GitHub resmi (format owner/repo) atau URL manifest JSON. Saat versi baru tersedia, popup pembaruan akan muncul dan mengunduh file .exe terbaru lalu menimpanya dengan aman tanpa menghapus database, preset, maupun lisensi.",
      },
      {
        title: "Aktivasi Lisensi (Online & Offline Air-Gapped)",
        body: "Mode Trial memberi akses penuh seluruh fitur dengan batas 20 file per proses. Untuk menghapus batas file, aktifkan dengan License Key (Online) atau ekspor file .req dan impor file .lic bertanda tangan Ed25519 (Offline).",
      },
    ],
    tips: [
      "Untuk Mode Portable (tanpa instalasi / tanpa hak Admin), cukup buat file kosong bernama 'portable.flag' di folder yang sama dengan kuncipdf.exe.",
    ],
  },
};

export interface LicenseStep {
  step: string;
  title: string;
  description: string;
  command?: string;
}

export const LICENSE_CREATION_STEPS: LicenseStep[] = [
  {
    step: "01",
    title: "Buat Keypair Ed25519 Vendor (Cukup 1 Kali Sebelum Rilis)",
    description:
      "Jalankan CLI license-signer untuk menghasilkan kunci privat (vendor-private.key) dan kunci publik (vendor-public.hex). Simpan vendor-private.key di media offline/brankas perusahaan dan JANGAN PERNAH commit ke GitHub.",
    command:
      "cd tools\\license-signer && cargo run --release -- keygen ..\\..\\signing-keys",
  },
  {
    step: "02",
    title: "Tanamkan Public Key ke Aplikasi & Build Release",
    description:
      "Salin array 32-byte `EMBEDDED_PUBLIC_KEY` yang dicetak di terminal ke file `src-tauri/src/license/mod.rs`. Kunci publik hanya mampu memverifikasi tanda tangan dan tidak bisa membuat lisensi palsu, sehingga aman dipublikasikan di GitHub.",
    command: "npm run tauri build",
  },
  {
    step: "03",
    title: "Pelanggan Mengekspor File Permintaan (.req)",
    description:
      "Pada komputer target, buka menu Pengaturan & Lisensi lalu klik '1. Ekspor File .req (HWID)'. File ini hanya berisi hash SHA-256 3 komponen perangkat keras (SMBIOS, CPU, Disk) tanpa data pribadi apa pun.",
  },
  {
    step: "04",
    title: "Vendor Menandatangani .req Menjadi File Lisensi (.lic)",
    description:
      "Di komputer vendor, jalankan perintah sign di bawah ini (ganti tier 'pro' atau 'business', serta opsional tambahkan tanggal kedaluwarsa format ISO-8601 di argumen terakhir).",
    command:
      ".\\tools\\license-signer\\target\\release\\license-signer.exe sign .\\signing-keys\\vendor-private.key .\\client.req .\\client.lic \"PT Nama Pelanggan\" pro KPDF-PRO-2026-0001",
  },
  {
    step: "05",
    title: "Pelanggan Mengimpor File .lic (100% Offline)",
    description:
      "Kirim file .lic ke pelanggan. Pelanggan klik '2. Impor File .lic' di menu Pengaturan & Lisensi. KunciPDF memverifikasi tanda tangan Ed25519 + kecocokan HWID (toleransi 2-dari-3 komponen), lalu menyimpannya terenkripsi via Windows DPAPI.",
  },
];

export const FAQ_ITEMS: { q: string; a: string }[] = [
  {
    q: "Apakah pembaruan otomatis (.exe) menghapus riwayat audit, preset, atau lisensi saya?",
    a: "Tidak. Database SQLite (kuncipdf.db) dan lisensi terenkripsi (license.bin) tersimpan terpisah di %APPDATA%\\KunciPDF\\ (atau .\\KunciPDF-data\\ pada mode Portable). Proses pembaruan hanya mengganti file executable kuncipdf.exe dan menyimpan backup sementara untuk rollback otomatis jika gagal.",
  },
  {
    q: "Mengapa angka 0 di awal NIK/NIP hilang saat mengetik password di Excel?",
    a: "Microsoft Excel secara default menganggap angka panjang sebagai tipe Number dan memotong nol di depan. Gunakan tombol 'Buat Template Excel' di KunciPDF karena kolom Password_Buka sudah otomatis diformat sebagai Teks (@), atau ubah format kolom di Excel menjadi Text sebelum mengisi data.",
  },
  {
    q: "Muncul error 'File sedang dibuka di aplikasi lain', bagaimana solusinya?",
    a: "Tutup file PDF tersebut di Adobe Reader, browser (Edge/Chrome), atau Preview Pane Windows Explorer, lalu klik 'Jalankan Simulasi' kembali.",
  },
  {
    q: "Apakah file PDF yang sudah terkunci sebelumnya bisa dikunci ulang langsung?",
    a: "Demi mencegah kerusakan struktur dan konflik password ganda, KunciPDF otomatis menandai file yang sudah terenkripsi pada tahap Simulasi. Gunakan menu 'Buka Kunci' terlebih dahulu jika Anda ingin mengganti passwordnya.",
  },
  {
    q: "Bagaimana jika saya mengganti SSD/Harddisk di komputer yang sudah berlisensi?",
    a: "HWID KunciPDF memakai toleransi 2-dari-3 komponen (SMBIOS motherboard, CPU, Disk). Mengganti SSD saja tetap cocok 2-dari-3 sehingga lisensi Anda tetap aktif tanpa perlu aktivasi ulang.",
  },
];
