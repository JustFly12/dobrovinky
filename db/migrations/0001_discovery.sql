CREATE TABLE publisher (
  id TEXT PRIMARY KEY,
  domain TEXT NOT NULL UNIQUE CHECK (domain = lower(domain) AND length(domain) > 0),
  name TEXT NOT NULL CHECK (length(trim(name)) > 0),
  language TEXT NOT NULL CHECK (length(language) BETWEEN 2 AND 35),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  notes TEXT,
  config_revision INTEGER NOT NULL DEFAULT 0 CHECK (config_revision >= 0)
) STRICT;

CREATE TABLE source (
  id TEXT PRIMARY KEY,
  kind TEXT NOT NULL CHECK (kind IN ('news', 'link', 'joke', 'image')),
  adapter_key TEXT NOT NULL,
  adapter_version TEXT NOT NULL,
  url TEXT NOT NULL,
  language TEXT NOT NULL CHECK (length(language) BETWEEN 2 AND 35),
  attribution TEXT NOT NULL,
  terms_url TEXT,
  rank INTEGER NOT NULL DEFAULT 0 CHECK (rank >= 0),
  enabled INTEGER NOT NULL DEFAULT 0 CHECK (enabled IN (0, 1)),
  period_ms INTEGER NOT NULL DEFAULT 900000 CHECK (period_ms >= 900000),
  host_paths TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(host_paths) AND json_type(host_paths) = 'array'),
  categories TEXT NOT NULL DEFAULT '[]' CHECK (json_valid(categories) AND json_type(categories) = 'array'),
  minimum_delay_ms INTEGER NOT NULL DEFAULT 3000 CHECK (minimum_delay_ms >= 3000),
  robots_policy TEXT NOT NULL DEFAULT 'respect' CHECK (robots_policy IN ('respect','exception')),
  robots_exception TEXT CHECK (robots_exception IS NULL OR (json_valid(robots_exception) AND json_type(robots_exception) = 'object')),
  config_revision INTEGER NOT NULL DEFAULT 0 CHECK (config_revision >= 0),
  CHECK ((robots_policy = 'exception') = (robots_exception IS NOT NULL))
) STRICT;
CREATE INDEX source_enabled_due ON source (enabled, kind, rank);

CREATE TABLE poll_state (
  source_id TEXT PRIMARY KEY REFERENCES source(id),
  etag TEXT,
  last_modified TEXT,
  next_due_at INTEGER NOT NULL DEFAULT 0 CHECK (next_due_at >= 0),
  failures INTEGER NOT NULL DEFAULT 0 CHECK (failures >= 0),
  last_attempt_at INTEGER,
  last_success_at INTEGER,
  last_error TEXT,
  watermark INTEGER NOT NULL DEFAULT 0 CHECK (watermark >= 0)
) STRICT;
CREATE INDEX poll_due ON poll_state (next_due_at, source_id);

CREATE TABLE story_cluster (
  id TEXT PRIMARY KEY,
  canonical_url TEXT NOT NULL UNIQUE,
  fingerprint TEXT NOT NULL CHECK (length(fingerprint) = 64 AND fingerprint NOT GLOB '*[^0-9a-f]*'),
  content_digest TEXT CHECK (content_digest IS NULL OR (length(content_digest) = 64 AND content_digest NOT GLOB '*[^0-9a-f]*')),
  headline_tokens TEXT NOT NULL,
  observed_at INTEGER NOT NULL CHECK (observed_at >= 0),
  selected_item_id TEXT REFERENCES source_item(id),
  winner_revision INTEGER NOT NULL DEFAULT 0 CHECK (winner_revision >= 0)
) STRICT;
CREATE UNIQUE INDEX cluster_exact_digest ON story_cluster (content_digest) WHERE content_digest IS NOT NULL;
CREATE INDEX cluster_fingerprint_recent ON story_cluster (fingerprint, observed_at DESC);
CREATE INDEX cluster_headline_recent ON story_cluster (headline_tokens, observed_at DESC);
CREATE INDEX cluster_recent ON story_cluster (observed_at DESC, id);

CREATE TABLE source_item (
  id TEXT PRIMARY KEY,
  source_id TEXT NOT NULL REFERENCES source(id),
  publisher_id TEXT NOT NULL REFERENCES publisher(id),
  canonical_url TEXT NOT NULL,
  external_id TEXT,
  discovery_url TEXT,
  score INTEGER,
  headline TEXT NOT NULL,
  description TEXT,
  lead_url TEXT,
  language TEXT NOT NULL CHECK (length(language) BETWEEN 2 AND 35),
  published_at INTEGER,
  observed_at INTEGER NOT NULL CHECK (observed_at >= 0),
  fetched_at INTEGER,
  content_digest TEXT NOT NULL CHECK (length(content_digest) = 64 AND content_digest NOT GLOB '*[^0-9a-f]*'),
  stage_digest TEXT NOT NULL CHECK (length(stage_digest) = 64 AND stage_digest NOT GLOB '*[^0-9a-f]*'),
  cluster_id TEXT NOT NULL REFERENCES story_cluster(id),
  stage TEXT NOT NULL DEFAULT 'discovered'
    CHECK (stage IN ('discovered','prefiltered','summary-passed','extracted','full-passed','ready','held','rejected','blocked')),
  reason TEXT,
  next_eligible_at INTEGER CHECK (next_eligible_at >= 0),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  UNIQUE (source_id, canonical_url),
  UNIQUE (id, source_id)
) STRICT;
CREATE UNIQUE INDEX source_item_external ON source_item (source_id, external_id) WHERE external_id IS NOT NULL;
CREATE INDEX source_item_queue ON source_item (stage, next_eligible_at, observed_at, id);
CREATE INDEX source_item_publisher ON source_item (publisher_id, stage, id);
CREATE INDEX source_item_cluster ON source_item (cluster_id, id);

CREATE TABLE item_alias (
  source_id TEXT NOT NULL REFERENCES source(id),
  alias TEXT NOT NULL,
  item_id TEXT NOT NULL,
  PRIMARY KEY (source_id, alias),
  FOREIGN KEY (item_id, source_id) REFERENCES source_item(id, source_id)
) STRICT;
CREATE INDEX item_alias_by_item ON item_alias (item_id);
