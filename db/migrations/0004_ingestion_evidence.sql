ALTER TABLE extraction ADD COLUMN figures TEXT
  CHECK (figures IS NULL OR (json_valid(figures) AND json_type(figures) = 'array'));

CREATE TABLE ingestion_origin (
  origin TEXT PRIMARY KEY,
  last_started_at INTEGER NOT NULL CHECK (last_started_at >= 0),
  retry_at INTEGER NOT NULL DEFAULT 0 CHECK (retry_at >= 0),
  failures INTEGER NOT NULL DEFAULT 0 CHECK (failures >= 0),
  robots_text TEXT CHECK (robots_text IS NULL OR length(CAST(robots_text AS BLOB)) <= 512000),
  robots_expires_at INTEGER CHECK (robots_expires_at IS NULL OR robots_expires_at >= 0),
  CHECK ((robots_text IS NULL) = (robots_expires_at IS NULL))
) STRICT;
