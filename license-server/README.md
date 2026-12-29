# Server Aktivasi Online & Portal Web KunciPDF (`pdf.idasyari.web.id`) — Vercel + Supabase

Aplikasi web serverless ringan (**0 dependensi npm eksternal**, Node.js bawaan `node:crypto` Ed25519 + Supabase REST API) yang menyediakan:
- **Halaman Publik (`/`):** Informasi produk KunciPDF, tautan unduhan `.exe`, dan panduan aktivasi.
- **API Aktivasi Online (`POST /v1/activations`):** Verifikasi License Key di Supabase, cek batas perangkat (*seats*) dengan toleransi HWID 2-dari-3, lalu mengembalikan token `.lic` bertanda tangan Ed25519 yang langsung diverifikasi oleh `kuncipdf.exe`.
- **Feed Auto-Update (`GET /latest.json`):** Sumber popup pembaruan otomatis aplikasi desktop.
- **Portal Admin (`/admin`):** Kelola License Key, Reset HWID, Cabut/Aktifkan lisensi, **Tanda Tangani Offline (`.req` -> `.lic`) langsung dari browser**, kelola rilis auto-update, dan pantau Log Aktivasi.

---

## Panduan Deploy ke Vercel + Supabase (`https://pdf.idasyari.web.id`)

### Langkah 1: Siapkan Database Supabase (2 Menit)
1. Masuk ke [supabase.com](https://supabase.com) -> klik **New Project** (paket gratis sudah lebih dari cukup).
2. Setelah proyek siap, buka menu **SQL Editor** -> **New Query**.
3. Salin seluruh isi file [supabase/schema.sql](supabase/schema.sql) lalu klik **Run**.
   * Ini membuat 4 tabel (`kuncipdf_licenses`, `kuncipdf_activations`, `kuncipdf_logs`, `kuncipdf_release`) dengan **Row Level Security (RLS) aktif tanpa policy publik**, sehingga kunci `anon` tidak bisa membaca apa pun.
4. Buka **Project Settings -> API**, catat dua nilai berikut:
   * **Project URL** (`https://xxxx.supabase.co`) -> untuk `SUPABASE_URL`
   * **service_role secret** (JANGAN bagikan ke publik!) -> untuk `SUPABASE_SERVICE_ROLE_KEY`

### Langkah 2: Deploy ke Vercel (2 Menit)
1. Push repositori `kunci-pdf` Anda ke GitHub (pastikan `signing-keys/` dan `.env` terabaikan oleh `.gitignore`).
2. Masuk ke [vercel.com](https://vercel.com) -> **Add New -> Project** -> pilih repositori `kunci-pdf`.
3. **PENTING — Root Directory:** Klik *Edit* pada **Root Directory**, lalu pilih folder **`license-server`**!
   * *Framework Preset:* `Other` (biarkan Build Command dan Output Directory kosong; `vercel.json` sudah mengatur semuanya).
4. Buka bagian **Environment Variables**, tambahkan 6 variabel berikut:
   | Nama Variabel | Nilai |
   | --- | --- |
   | `PUBLIC_DOMAIN` | `https://pdf.idasyari.web.id` |
   | `SUPABASE_URL` | URL Project Supabase Anda (`https://xxxx.supabase.co`) |
   | `SUPABASE_SERVICE_ROLE_KEY` | Kunci `service_role` Supabase Anda |
   | `VENDOR_PRIVATE_KEY_HEX` | Isi 64 karakter hex dari file lokal `signing-keys/vendor-private.key` |
   | `ADMIN_PASSWORD` | Password kuat minimal 10 karakter untuk login ke `/admin` |
   | `SESSION_SECRET` | String acak bebas minimal 32 karakter |
5. Klik **Deploy**!

### Langkah 3: Hubungkan Subdomain `pdf.idasyari.web.id` (1 Menit)
1. Di proyek Vercel Anda -> **Settings -> Domains** -> ketik `pdf.idasyari.web.id` -> **Add**.
2. Di panel DNS domain `idasyari.web.id` (Cloudflare / Niagahoster / DomaiNesia / dll.), tambahkan 1 record:
   * **Type:** `CNAME`
   * **Name / Host:** `pdf`
   * **Target / Value:** `cname.vercel-dns.com` *(atau nilai yang ditampilkan Vercel)*
3. Tunggu 1–5 menit hingga SSL HTTPS di Vercel berstatus **Valid Configuration**.

### Langkah 4: Verifikasi & Aktivasi Online dari `kuncipdf.exe`
1. Buka `https://pdf.idasyari.web.id/v1/health` -> pastikan muncul `"status": "ok"`, `"storage": "supabase"`, dan `"publicKeyHex"` cocok dengan `signing-keys/vendor-public.hex`.
2. Buka `https://pdf.idasyari.web.id/admin` -> login dengan `ADMIN_PASSWORD` -> buat 1 **License Key** baru (misal `KPDF-PRO-XXXX-XXXX-XXXX`).
3. Buka aplikasi desktop **`kuncipdf.exe`** -> menu **Pengaturan & Lisensi** -> masukkan License Key tersebut -> klik **Aktifkan Online** -> langsung aktif tanpa atur URL apa pun!

---

## Menjalankan Secara Lokal (Opsional untuk Pengujian)
```powershell
cd license-server
Copy-Item .env.example .env
# Edit .env (set COOKIE_SECURE=false, isi ADMIN_PASSWORD & VENDOR_PRIVATE_KEY_HEX atau VENDOR_PRIVATE_KEY_PATH)
# Jika SUPABASE_URL kosong di lokal, server otomatis memakai file JSON lokal sementara.
node server.mjs
```
