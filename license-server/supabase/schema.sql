-- KunciPDF License Server Schema for Supabase (PostgreSQL)
-- Jalankan seluruh script ini sekali di Supabase Dashboard -> SQL Editor -> New Query -> Run.
-- RLS diaktifkan pada semua tabel tanpa policy anon/public sehingga HANYA server-side
-- SUPABASE_SERVICE_ROLE_KEY di Vercel yang dapat membaca atau mengubah data.

CREATE TABLE IF NOT EXISTS public.kuncipdf_licenses (
  license_key TEXT PRIMARY KEY,
  customer TEXT NOT NULL,
  contact TEXT NOT NULL DEFAULT '',
  tier TEXT NOT NULL CHECK (tier IN ('pro', 'business')) DEFAULT 'pro',
  seats INTEGER NOT NULL CHECK (seats >= 1 AND seats <= 500) DEFAULT 1,
  status TEXT NOT NULL CHECK (status IN ('active', 'revoked')) DEFAULT 'active',
  expires_at TIMESTAMPTZ NULL,
  note TEXT NOT NULL DEFAULT '',
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS public.kuncipdf_activations (
  id BIGSERIAL PRIMARY KEY,
  license_key TEXT NOT NULL REFERENCES public.kuncipdf_licenses(license_key) ON DELETE CASCADE,
  hwid_display TEXT NOT NULL,
  hwid_components JSONB NOT NULL,
  app_version TEXT NOT NULL DEFAULT 'unknown',
  activated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  last_seen_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE INDEX IF NOT EXISTS idx_kuncipdf_activations_license_key
  ON public.kuncipdf_activations (license_key);

CREATE TABLE IF NOT EXISTS public.kuncipdf_logs (
  id BIGSERIAL PRIMARY KEY,
  timestamp TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  event TEXT NOT NULL,
  license_key TEXT NULL,
  customer TEXT NULL,
  hwid_display TEXT NULL,
  reason TEXT NULL,
  app_version TEXT NULL,
  ip TEXT NULL
);

CREATE INDEX IF NOT EXISTS idx_kuncipdf_logs_timestamp
  ON public.kuncipdf_logs (timestamp DESC);

CREATE TABLE IF NOT EXISTS public.kuncipdf_release (
  id INTEGER PRIMARY KEY CHECK (id = 1),
  version TEXT NOT NULL DEFAULT '1.0.0',
  release_notes TEXT NOT NULL DEFAULT 'Rilis perdana KunciPDF v1.0.0 (Enkripsi PDF Massal Lokal AES-256).',
  published_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  download_url TEXT NOT NULL DEFAULT '',
  file_name TEXT NOT NULL DEFAULT 'KunciPDF_1.0.0_x64-setup.exe',
  size_bytes BIGINT NULL,
  sha256 TEXT NOT NULL DEFAULT '',
  is_installer BOOLEAN NOT NULL DEFAULT TRUE,
  release_page_url TEXT NOT NULL DEFAULT 'https://pdf.idasyari.web.id'
);

INSERT INTO public.kuncipdf_release (id)
VALUES (1)
ON CONFLICT (id) DO NOTHING;

-- Keamanan Ketat: aktifkan Row Level Security (RLS) pada semua tabel.
-- Tanpa policy publik, kunci anon tidak dapat membaca/menulis apa pun;
-- hanya SUPABASE_SERVICE_ROLE_KEY (server-side di Vercel) yang memiliki akses penuh.
ALTER TABLE public.kuncipdf_licenses ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kuncipdf_activations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kuncipdf_logs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.kuncipdf_release ENABLE ROW LEVEL SECURITY;
