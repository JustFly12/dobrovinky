CREATE TABLE joke_plan_archive (
  revision INTEGER PRIMARY KEY CHECK (revision > 0),
  activation_bucket INTEGER NOT NULL CHECK (activation_bucket >= 0),
  algorithm_version TEXT NOT NULL, legacy_checkpoint TEXT NOT NULL,
  seed TEXT NOT NULL, checkpoint TEXT NOT NULL CHECK (json_valid(checkpoint) AND json_type(checkpoint)='object'),
  membership TEXT NOT NULL CHECK (json_valid(membership) AND json_type(membership)='array'),
  archived_at INTEGER NOT NULL CHECK (archived_at >= 0)
) STRICT;

CREATE TABLE joke_fetch_admission (
  origin TEXT PRIMARY KEY, request_id TEXT NOT NULL UNIQUE,
  expires_at INTEGER NOT NULL CHECK (expires_at >= 0)
) STRICT;
