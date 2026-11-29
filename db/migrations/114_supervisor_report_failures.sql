-- Laporan supervisor yang gagal terkirim: dicatat supaya terlihat di layar
-- Laporan, dan supaya sweeper tidak menyusun ulang laporan (memanggil model)
-- tiap 10 menit. Dikosongkan lagi saat laporan berhasil terkirim.
ALTER TABLE supervisor_report_settings ADD COLUMN IF NOT EXISTS last_error TEXT;
ALTER TABLE supervisor_report_settings ADD COLUMN IF NOT EXISTS last_failed_at TIMESTAMPTZ;
-- NULL = boleh dicoba putaran berikutnya.
ALTER TABLE supervisor_report_settings ADD COLUMN IF NOT EXISTS retry_after TIMESTAMPTZ;
