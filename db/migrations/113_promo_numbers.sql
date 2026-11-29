-- Nomor WhatsApp yang dipromosikan per bahasa, diedit platform admin di /superhuman.
--
-- Bentuk: {"id": [{"number": "6287...", "label": "XL"}], "en": [...], "default": [...]}.
-- Urutan array = prioritas; yang pertama dipakai situs. Kunci "default" dipakai untuk
-- bahasa yang tidak punya entri sendiri. {} = tidak diatur, situs memakai bawaan kodenya.
-- Hanya angka nomor yang dipublikasikan (GET /v1/public/promo-numbers/:slug); label internal.
ALTER TABLE companies
  ADD COLUMN IF NOT EXISTS promo_numbers JSONB NOT NULL DEFAULT '{}'::jsonb;
