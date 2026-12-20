-- CrabDL Rapor Toplayıcı ve Yönetim Botu (Cloudflare D1 / SQLite)

CREATE TABLE IF NOT EXISTS reports (
  report_id TEXT PRIMARY KEY,
  status TEXT NOT NULL DEFAULT 'new',
  category TEXT NOT NULL,
  severity TEXT NOT NULL,
  title TEXT NOT NULL,
  description TEXT NOT NULL,
  steps_to_reproduce TEXT NOT NULL DEFAULT '',
  app_version TEXT NOT NULL DEFAULT 'unknown',
  os TEXT NOT NULL DEFAULT 'unknown',
  arch TEXT NOT NULL DEFAULT 'unknown',
  ytdlp_version TEXT NOT NULL DEFAULT '',
  ffmpeg_version TEXT NOT NULL DEFAULT '',
  recent_error_count INTEGER NOT NULL DEFAULT 0,
  payload_json TEXT NOT NULL,
  markdown TEXT NOT NULL,
  github_issue_number INTEGER,
  github_issue_url TEXT,
  telegram_message_id INTEGER,
  resolution_note TEXT NOT NULL DEFAULT '',
  ip_hash TEXT NOT NULL DEFAULT '',
  created_at INTEGER NOT NULL,
  updated_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_reports_status_created ON reports (status, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_reports_version ON reports (app_version);
CREATE INDEX IF NOT EXISTS idx_reports_category ON reports (category);
CREATE INDEX IF NOT EXISTS idx_reports_severity ON reports (severity);

CREATE TABLE IF NOT EXISTS rate_limits (
  bucket_key TEXT PRIMARY KEY,
  hits INTEGER NOT NULL DEFAULT 1,
  expires_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_rate_limits_expires ON rate_limits (expires_at);
