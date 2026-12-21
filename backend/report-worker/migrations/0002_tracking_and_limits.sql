-- CrabDL Rapor Takibi, Kullanici Bazli Limit, Cooldown ve Tekrar Engelleme

ALTER TABLE reports ADD COLUMN client_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE reports ADD COLUMN content_hash TEXT NOT NULL DEFAULT '';
ALTER TABLE reports ADD COLUMN tracking_token_hash TEXT NOT NULL DEFAULT '';

CREATE INDEX IF NOT EXISTS idx_reports_client_created ON reports (client_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_content_created ON reports (content_hash, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_ip_created ON reports (ip_hash, created_at DESC);
