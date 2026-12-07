-- Pemasangan integrasi deklaratif per company (kontrak integrasi v1.0, 7 Des 2026).
--
-- Satu baris = satu paket zip yang sudah lolos validator (src/integration-contract.js)
-- dipasang di satu company. Isi paket disimpan utuh (manifest, panduan, digest)
-- supaya AI tidak membaca file dari disk; kredensial vendor dienkripsi pgcrypto
-- seperti dealpos_connections dan tidak pernah dikembalikan ke browser.
--
-- Status:
--   pending   = paket terpasang, kredensial belum diisi/diuji
--   connected = uji koneksi lulus
--   error     = uji koneksi gagal (last_error_code berisi kodenya)
-- AI hanya memakai baris connected + enabled, dan hanya bila saklar
-- INTEGRATION_CONTRACT menyala untuk company itu (mati bawaan).
-- Galat saat dipakai AI dicatat di last_error_code/last_error_at tanpa mengubah
-- status, supaya satu timeout tidak mematikan integrasi.
CREATE TABLE IF NOT EXISTS integration_installs (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  -- manifest.id, mis. "member-demo"
  integration_id TEXT NOT NULL,
  version TEXT NOT NULL,
  -- { manifest, guides: {id,en}, digest, checksums, fixtures, contractVersion }
  package JSONB NOT NULL,
  package_sha256 TEXT NOT NULL,
  icon_png BYTEA,
  -- JSON kredensial (pgp_sym_encrypt), NULL selama belum diisi
  credentials_enc BYTEA,
  status TEXT NOT NULL DEFAULT 'pending',
  enabled BOOLEAN NOT NULL DEFAULT false,
  last_checked_at TIMESTAMPTZ,
  last_error_code TEXT,
  last_error_at TIMESTAMPTZ,
  installed_by UUID REFERENCES users(id) ON DELETE SET NULL,
  -- Siapa yang memasang: 'agnive' (tim Agnive/platform admin, satu-satunya jalur di v1) atau
  -- 'vendor' (fase berikut: vendor memasang sendiri per company, paket wajib bertanda tangan).
  installer_kind TEXT NOT NULL DEFAULT 'agnive',
  -- manifest.signature.keyId saat dipasang (NULL bila paket tanpa tanda tangan); diverifikasi mulai fase vendor.
  signature_key_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, integration_id)
);

DO $$
BEGIN
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'integration_installs_status_check'
  ) THEN
    ALTER TABLE integration_installs
      ADD CONSTRAINT integration_installs_status_check
      CHECK (status IN ('pending', 'connected', 'error'));
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint WHERE conname = 'integration_installs_installer_kind_check'
  ) THEN
    ALTER TABLE integration_installs
      ADD CONSTRAINT integration_installs_installer_kind_check
      CHECK (installer_kind IN ('agnive', 'vendor'));
  END IF;
END $$;

CREATE INDEX IF NOT EXISTS integration_installs_company_idx ON integration_installs (company_id);
