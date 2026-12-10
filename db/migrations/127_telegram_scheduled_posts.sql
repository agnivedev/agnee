-- Posting grup/channel Telegram terjadwal per company (10 Des 2026, kasus pertama Pustaka Opit VIP).
-- Generik: jam kirim tepat per item, HTML Telegram, album foto, persetujuan manusia, mode uji (dry-run).
-- Antrean bauran lama (tips/ebook/affiliate per jam) tetap jalan untuk item tanpa scheduled_at.

-- ── Item antrean: jenis baru, status persetujuan, jadwal, album ──
ALTER TABLE telegram_content_queue DROP CONSTRAINT IF EXISTS telegram_content_queue_kind_check;
ALTER TABLE telegram_content_queue ADD CONSTRAINT telegram_content_queue_kind_check
  CHECK (kind IN ('tips', 'ebook', 'affiliate', 'setup', 'promo', 'info', 'recap'));
-- draft = menunggu persetujuan manusia; queued = disetujui, menunggu jam kirim; posted = terkirim (atau
-- tercatat saja bila dry_run); cancelled = dibatalkan supervisor; expired = lewat batas waktu, tidak dikirim.
ALTER TABLE telegram_content_queue DROP CONSTRAINT IF EXISTS telegram_content_queue_status_check;
ALTER TABLE telegram_content_queue ADD CONSTRAINT telegram_content_queue_status_check
  CHECK (status IN ('draft', 'queued', 'posting', 'posted', 'failed', 'cancelled', 'expired'));

ALTER TABLE telegram_content_queue
  ADD COLUMN IF NOT EXISTS title TEXT,
  ADD COLUMN IF NOT EXISTS scheduled_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS expires_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS parse_mode TEXT CHECK (parse_mode IS NULL OR parse_mode = 'html'),
  -- Album: [{ "mediaId": uuid } | { "url": "https://..." }], 0-10 butir. Caption = body.
  ADD COLUMN IF NOT EXISTS media JSONB NOT NULL DEFAULT '[]'::jsonb,
  ADD COLUMN IF NOT EXISTS template_key TEXT,
  -- manual = disetujui orang (wajib untuk kind 'setup'); template = templat yang sudah disetujui.
  ADD COLUMN IF NOT EXISTS approval_source TEXT CHECK (approval_source IS NULL OR approval_source IN ('manual', 'template')),
  ADD COLUMN IF NOT EXISTS approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS approved_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS created_by UUID REFERENCES users(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS next_attempt_at TIMESTAMPTZ,
  ADD COLUMN IF NOT EXISTS message_count SMALLINT NOT NULL DEFAULT 1,
  ADD COLUMN IF NOT EXISTS dry_run BOOLEAN NOT NULL DEFAULT false,
  ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW();

-- Pagar terakhir di DB: setup trading tidak pernah bisa antre/terkirim tanpa persetujuan orang.
ALTER TABLE telegram_content_queue DROP CONSTRAINT IF EXISTS telegram_queue_setup_manual;
ALTER TABLE telegram_content_queue ADD CONSTRAINT telegram_queue_setup_manual CHECK (
  kind <> 'setup' OR status IN ('draft', 'cancelled', 'expired')
  OR (approval_source = 'manual' AND approved_by IS NOT NULL AND approved_at IS NOT NULL)
);

CREATE INDEX IF NOT EXISTS telegram_queue_due_idx ON telegram_content_queue (company_id, status, scheduled_at)
  WHERE scheduled_at IS NOT NULL;

-- ── Setelan bot ──
-- Bot lama tetap live (perilaku sebelumnya); bot baru mulai di dry_run sampai supervisor menyalakan live.
ALTER TABLE telegram_bots ADD COLUMN IF NOT EXISTS post_mode TEXT NOT NULL DEFAULT 'live'
  CHECK (post_mode IN ('dry_run', 'live'));
ALTER TABLE telegram_bots ALTER COLUMN post_mode SET DEFAULT 'dry_run';
ALTER TABLE telegram_bots
  -- Telegram membatasi sekitar 20 pesan per menit ke satu grup; album dihitung per foto.
  ADD COLUMN IF NOT EXISTS post_rate_per_minute SMALLINT NOT NULL DEFAULT 15 CHECK (post_rate_per_minute BETWEEN 1 AND 20),
  -- Kata yang tidak boleh ada di posting company ini (huruf kecil), di samping larangan janji hasil bawaan.
  ADD COLUMN IF NOT EXISTS post_banned_terms TEXT[] NOT NULL DEFAULT '{}',
  -- Kalimat risiko yang wajib ada di tiap posting kind 'setup'. Kosong = pakai kalimat bawaan.
  ADD COLUMN IF NOT EXISTS setup_disclaimer TEXT,
  -- false = bot hanya dipakai memposting (tanpa setWebhook), mis. token yang juga dipakai alat lain lewat getUpdates.
  ADD COLUMN IF NOT EXISTS webhook_enabled BOOLEAN NOT NULL DEFAULT true;

-- ── Templat posting rutin: disetujui sekali, item dari templat itu jalan otomatis ──
CREATE TABLE IF NOT EXISTS telegram_post_templates (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  key TEXT NOT NULL CHECK (key ~ '^[a-z0-9_]{2,40}$'),
  kind TEXT NOT NULL CHECK (kind IN ('tips', 'ebook', 'affiliate', 'setup', 'promo', 'info', 'recap')),
  title TEXT NOT NULL DEFAULT '',
  body TEXT NOT NULL,
  -- Sidik isi saat disetujui. Isi diubah -> sidik beda -> tidak lagi dianggap disetujui.
  approved_hash TEXT,
  approved_by UUID REFERENCES users(id) ON DELETE SET NULL,
  approved_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, key)
);

-- ── Gambar untuk posting (cover ebook dsb.), diunggah ke Telegram sekali lalu dipakai ulang lewat file_id ──
CREATE TABLE IF NOT EXISTS telegram_media (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  title TEXT NOT NULL DEFAULT '',
  mime_type TEXT NOT NULL CHECK (mime_type IN ('image/jpeg', 'image/png', 'image/webp')),
  size_bytes INTEGER NOT NULL CHECK (size_bytes > 0 AND size_bytes <= 5242880),
  sha256 TEXT NOT NULL,
  data BYTEA NOT NULL,
  tg_file_id TEXT,
  tg_bot_id BIGINT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (company_id, sha256)
);
