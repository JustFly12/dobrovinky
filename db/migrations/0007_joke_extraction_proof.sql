ALTER TABLE joke ADD COLUMN requires_current_extraction INTEGER NOT NULL DEFAULT 0
  CHECK (requires_current_extraction IN (0,1));

CREATE TABLE joke_extraction_proof (
  joke_id TEXT PRIMARY KEY REFERENCES joke(id),
  adapter_version TEXT NOT NULL,
  digest TEXT NOT NULL CHECK (length(digest)=64 AND digest NOT GLOB '*[^0-9a-f]*'),
  capture_digest TEXT NOT NULL CHECK (length(capture_digest)=64 AND capture_digest NOT GLOB '*[^0-9a-f]*')
) STRICT;
