-- 知序企业 AI 诊断台 · SQLite 3 · 起始版本
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS sessions (
  id TEXT PRIMARY KEY NOT NULL,
  revision INTEGER NOT NULL CHECK (revision >= 0),
  status TEXT NOT NULL,
  last_active_ms INTEGER NOT NULL,
  session_json TEXT NOT NULL CHECK (json_valid(session_json) AND json_extract(session_json,'$.id') = id),
  interview_json TEXT NOT NULL CHECK (json_valid(interview_json))
) STRICT;
CREATE INDEX IF NOT EXISTS sessions_last_active ON sessions(last_active_ms);
CREATE TABLE IF NOT EXISTS reports (
  id TEXT PRIMARY KEY NOT NULL,
  session_id TEXT NOT NULL UNIQUE REFERENCES sessions(id) ON DELETE CASCADE,
  revision INTEGER NOT NULL,
  report_json TEXT NOT NULL CHECK (json_valid(report_json) AND json_extract(report_json,'$.id') = id)
) STRICT;
PRAGMA user_version = 1;
