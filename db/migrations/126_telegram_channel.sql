-- Kanal Telegram per company: bot, klaim pembeli (Mayar -> link VIP), antrean posting channel.
-- Token bot dienkripsi pgcrypto (pola mayar_connections). Tanpa company default: semua baris berkunci company_id.

-- Pesan Telegram dicatat di inbound_messages supaya riwayat/ingatan AI jalan seperti WhatsApp.
ALTER TABLE inbound_messages DROP CONSTRAINT IF EXISTS inbound_messages_provider_check;
ALTER TABLE inbound_messages
  ADD CONSTRAINT inbound_messages_provider_check CHECK (provider IN ('whatsapp_web', 'cloud_api', 'telegram'));

CREATE TABLE IF NOT EXISTS telegram_bots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL UNIQUE REFERENCES companies(id) ON DELETE CASCADE,
  bot_token_enc BYTEA NOT NULL,
  bot_id BIGINT NOT NULL,
  bot_username TEXT NOT NULL,
  -- Pengenal di URL webhook (/webhook/telegram/:key) dan rahasia header Telegram; acak, tidak ditebak.
  webhook_key TEXT NOT NULL UNIQUE,
  webhook_secret TEXT NOT NULL,
  mayar_webhook_key TEXT NOT NULL UNIQUE,
  enabled BOOLEAN NOT NULL DEFAULT true,
  dm_enabled BOOLEAN NOT NULL DEFAULT true,
  group_enabled BOOLEAN NOT NULL DEFAULT true,
  vip_channel_id TEXT,
  vip_invite_ttl_hours SMALLINT NOT NULL DEFAULT 24 CHECK (vip_invite_ttl_hours BETWEEN 1 AND 168),
  -- Kata kunci nama produk Mayar yang memberi akses VIP (huruf kecil). Kosong = semua pembayaran sukses.
  mayar_product_match TEXT[] NOT NULL DEFAULT '{}',
  post_enabled BOOLEAN NOT NULL DEFAULT false,
  post_channel_id TEXT,
  post_hours SMALLINT[] NOT NULL DEFAULT '{9,19}',
  post_timezone TEXT NOT NULL DEFAULT 'Asia/Jakarta',
  mix_tips SMALLINT NOT NULL DEFAULT 60,
  mix_ebook SMALLINT NOT NULL DEFAULT 25,
  mix_affiliate SMALLINT NOT NULL DEFAULT 15,
  greeting TEXT,
  last_post_slot TEXT,
  status TEXT NOT NULL DEFAULT 'connected',
  last_error TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  CONSTRAINT telegram_bots_mix_sum CHECK (mix_tips >= 0 AND mix_ebook >= 0 AND mix_affiliate >= 0 AND mix_tips + mix_ebook + mix_affiliate = 100)
);
CREATE UNIQUE INDEX IF NOT EXISTS telegram_bots_bot_id_idx ON telegram_bots (bot_id);

-- Pembeli dari webhook Mayar. Satu email per company, hanya bisa diklaim satu akun Telegram.
CREATE TABLE IF NOT EXISTS telegram_buyers (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  email TEXT NOT NULL,
  name TEXT,
  product TEXT,
  mayar_tx_id TEXT,
  paid_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  claimed_by_tg_user_id BIGINT,
  claimed_chat_id TEXT,
  claimed_at TIMESTAMPTZ,
  invite_count SMALLINT NOT NULL DEFAULT 0,
  last_invite_at TIMESTAMPTZ,
  UNIQUE (company_id, email)
);
CREATE UNIQUE INDEX IF NOT EXISTS telegram_buyers_tx_idx ON telegram_buyers (company_id, mayar_tx_id) WHERE mayar_tx_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS telegram_buyers_claimer_idx ON telegram_buyers (company_id, claimed_by_tg_user_id) WHERE claimed_by_tg_user_id IS NOT NULL;

-- Antrean konten channel. Item 'posted' tidak pernah diambil lagi.
CREATE TABLE IF NOT EXISTS telegram_content_queue (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('tips', 'ebook', 'affiliate')),
  body TEXT NOT NULL,
  link_url TEXT,
  photo_url TEXT,
  status TEXT NOT NULL DEFAULT 'queued' CHECK (status IN ('queued', 'posting', 'posted', 'failed')),
  attempts SMALLINT NOT NULL DEFAULT 0,
  last_error TEXT,
  tg_message_id BIGINT,
  taken_at TIMESTAMPTZ,
  posted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS telegram_queue_pick_idx ON telegram_content_queue (company_id, status, kind, created_at);

-- Channel dan grup tempat bot dijadikan admin, dari update my_chat_member. Layar memakainya supaya
-- supervisor memilih channel, bukan mencari ID -100... sendiri. Per bot: ganti bot = daftar baru.
CREATE TABLE IF NOT EXISTS telegram_chats (
  company_id UUID NOT NULL REFERENCES companies(id) ON DELETE CASCADE,
  bot_id BIGINT NOT NULL,
  chat_id BIGINT NOT NULL,
  chat_type TEXT NOT NULL,
  title TEXT,
  username TEXT,
  can_post BOOLEAN NOT NULL DEFAULT FALSE,
  can_invite BOOLEAN NOT NULL DEFAULT FALSE,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  PRIMARY KEY (company_id, bot_id, chat_id)
);
