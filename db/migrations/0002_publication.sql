CREATE TABLE job_lease (
  name TEXT PRIMARY KEY, owner TEXT NOT NULL, expires_at INTEGER NOT NULL CHECK (expires_at >= 0),
  token INTEGER NOT NULL CHECK (token > 0)
) STRICT;
CREATE TABLE job_run (
  job TEXT NOT NULL, due_at INTEGER NOT NULL CHECK (due_at >= 0),
  owner TEXT NOT NULL, token INTEGER NOT NULL CHECK (token > 0), started_at INTEGER NOT NULL,
  finished_at INTEGER, outcome TEXT CHECK (outcome IN ('success','failure','hold')),
  item_count INTEGER CHECK (item_count >= 0), reason TEXT,
  PRIMARY KEY (job, due_at)
) STRICT;

CREATE TABLE cost_control (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1), frozen INTEGER NOT NULL CHECK (frozen IN (0,1))
) STRICT;
INSERT INTO cost_control VALUES (1,0);
CREATE TABLE cost_period (
  period TEXT PRIMARY KEY, cap INTEGER NOT NULL CHECK (cap BETWEEN 0 AND 10000000),
  confirmed INTEGER NOT NULL DEFAULT 0 CHECK (confirmed BETWEEN 0 AND 9007199254740991),
  reserved INTEGER NOT NULL DEFAULT 0 CHECK (reserved BETWEEN 0 AND 9007199254740991),
  unknown INTEGER NOT NULL DEFAULT 0 CHECK (unknown BETWEEN 0 AND reserved)
) STRICT;
CREATE TABLE llm_usage (
  request_id TEXT PRIMARY KEY, payload_digest TEXT NOT NULL,
  logical_work_id TEXT NOT NULL, purpose TEXT NOT NULL, model TEXT NOT NULL, price_version TEXT NOT NULL,
  max_input INTEGER NOT NULL CHECK (max_input >= 0), max_output INTEGER NOT NULL CHECK (max_output >= 0),
  max_other INTEGER NOT NULL CHECK (max_other >= 0), bound INTEGER NOT NULL CHECK (bound BETWEEN 0 AND 10000000),
  status TEXT NOT NULL CHECK (status IN ('reserved','unknown','confirmed')),
  reserved_at INTEGER NOT NULL, settled_at INTEGER, charged_day TEXT,
  actual_input INTEGER CHECK (actual_input >= 0), actual_cached INTEGER CHECK (actual_cached BETWEEN 0 AND actual_input),
  actual_output INTEGER CHECK (actual_output >= 0), actual_cost INTEGER CHECK (actual_cost BETWEEN 0 AND 9007199254740991),
  evidence TEXT, settlement_digest TEXT
) STRICT;
CREATE INDEX usage_work ON llm_usage (logical_work_id, purpose);
CREATE TABLE usage_period (
  request_id TEXT NOT NULL REFERENCES llm_usage(request_id), period TEXT NOT NULL REFERENCES cost_period(period),
  PRIMARY KEY (request_id, period)
) STRICT;
CREATE INDEX usage_period_balance ON usage_period (period, request_id);

CREATE TABLE article_fetch (
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL UNIQUE REFERENCES source_item(id),
  input_digest TEXT NOT NULL CHECK (length(input_digest) = 64 AND input_digest NOT GLOB '*[^0-9a-f]*'),
  item_revision INTEGER NOT NULL CHECK (item_revision >= 0), adapter_version TEXT NOT NULL,
  status TEXT NOT NULL CHECK (status IN ('reserved','received','failed','unknown')),
  started_at INTEGER NOT NULL CHECK (started_at >= 0), finished_at INTEGER,
  body_digest TEXT CHECK (body_digest IS NULL OR (length(body_digest) = 64 AND body_digest NOT GLOB '*[^0-9a-f]*')),
  receipt_digest TEXT, reason TEXT,
  CHECK ((status = 'received') = (body_digest IS NOT NULL)),
  UNIQUE (id, item_id)
) STRICT;

CREATE TABLE extraction (
  id TEXT PRIMARY KEY, item_id TEXT NOT NULL REFERENCES source_item(id),
  fetch_attempt_id TEXT NOT NULL,
  body_digest TEXT NOT NULL CHECK (length(body_digest) = 64 AND body_digest NOT GLOB '*[^0-9a-f]*'),
  adapter_version TEXT NOT NULL, language TEXT NOT NULL, headline TEXT NOT NULL, perex TEXT NOT NULL,
  paragraphs TEXT NOT NULL CHECK (json_valid(paragraphs) AND json_type(paragraphs) = 'array'),
  captions TEXT NOT NULL CHECK (json_valid(captions) AND json_type(captions) = 'array'),
  byline TEXT, published_at INTEGER, source_url TEXT NOT NULL, image_credit_url TEXT,
  digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
  outcome TEXT NOT NULL CHECK (outcome IN ('clean','incomplete','contaminated')),
  UNIQUE (item_id, body_digest, adapter_version), UNIQUE (id, item_id),
  FOREIGN KEY (fetch_attempt_id, item_id) REFERENCES article_fetch(id, item_id)
) STRICT;
CREATE INDEX extraction_by_digest ON extraction (item_id, digest, outcome);

CREATE TABLE category (
  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, label TEXT NOT NULL CHECK (length(trim(label)) > 0),
  parent_id TEXT REFERENCES category(id), active INTEGER NOT NULL CHECK (active IN (0,1)),
  CHECK (id <> parent_id)
) STRICT;
CREATE TABLE category_ancestor (
  category_id TEXT NOT NULL REFERENCES category(id), ancestor_id TEXT NOT NULL REFERENCES category(id),
  PRIMARY KEY (category_id, ancestor_id)
) STRICT;
CREATE INDEX category_ancestor_members ON category_ancestor (ancestor_id, category_id);

CREATE TABLE joke (
  id TEXT PRIMARY KEY, source_id TEXT NOT NULL REFERENCES source(id), item_key TEXT NOT NULL,
  attribution_url TEXT NOT NULL, label TEXT NOT NULL, text TEXT NOT NULL,
  digest TEXT NOT NULL UNIQUE CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
  canonical_digest TEXT NOT NULL UNIQUE CHECK (length(canonical_digest) = 64 AND canonical_digest NOT GLOB '*[^0-9a-f]*'),
  similarity_signature TEXT NOT NULL, provenance TEXT NOT NULL, fit_rules_version TEXT NOT NULL,
  fit TEXT NOT NULL CHECK (fit IN ('pass','fail')), joke_review_id TEXT REFERENCES review(id),
  state TEXT NOT NULL DEFAULT 'candidate' CHECK (state IN ('candidate','rejected','approved','withdrawn')),
  reason TEXT, UNIQUE (source_id, item_key)
) STRICT;
CREATE INDEX joke_eligible ON joke (state, source_id, id);
CREATE TABLE joke_discovery (
  source_id TEXT NOT NULL REFERENCES source(id), item_key TEXT NOT NULL,
  joke_id TEXT NOT NULL REFERENCES joke(id), reason TEXT,
  PRIMARY KEY (source_id, item_key)
) STRICT;

CREATE TABLE review (
  id TEXT PRIMARY KEY, item_id TEXT REFERENCES source_item(id), joke_id TEXT REFERENCES joke(id),
  stage TEXT NOT NULL CHECK (stage IN ('summary','full','image','joke')),
  digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
  rubric_version TEXT NOT NULL, prompt_version TEXT NOT NULL, model TEXT NOT NULL,
  attempt INTEGER NOT NULL CHECK (attempt IN (0,1)), schema_version INTEGER NOT NULL CHECK (schema_version >= 1),
  stress REAL NOT NULL CHECK (stress BETWEEN 0 AND 100), interest REAL NOT NULL CHECK (interest BETWEEN 0 AND 100),
  credibility REAL NOT NULL CHECK (credibility BETWEEN 0 AND 100), novelty REAL NOT NULL CHECK (novelty BETWEEN 0 AND 100),
  confidence REAL NOT NULL CHECK (confidence BETWEEN 0 AND 1),
  flags TEXT NOT NULL CHECK (json_valid(flags) AND json_type(flags) = 'array'),
  tags TEXT NOT NULL CHECK (json_valid(tags) AND json_type(tags) = 'array'),
  reasons TEXT NOT NULL CHECK (json_valid(reasons) AND json_type(reasons) = 'array'),
  image_decision TEXT CHECK (image_decision IN ('pass','reject','hold')),
  raw_decision TEXT NOT NULL CHECK (raw_decision IN ('pass','reject','hold')),
  decision TEXT NOT NULL CHECK (decision IN ('pass','reject','hold')),
  usage_id TEXT UNIQUE REFERENCES llm_usage(request_id),
  CHECK ((stage = 'joke' AND joke_id IS NOT NULL AND item_id IS NULL)
    OR (stage <> 'joke' AND item_id IS NOT NULL AND joke_id IS NULL))
) STRICT;
CREATE UNIQUE INDEX review_item_attempt ON review (item_id, stage, digest, rubric_version, prompt_version, model, schema_version, attempt)
  WHERE item_id IS NOT NULL;
CREATE UNIQUE INDEX review_joke_attempt ON review (joke_id, stage, digest, rubric_version, prompt_version, model, schema_version, attempt)
  WHERE joke_id IS NOT NULL;

CREATE TABLE image (
  id TEXT PRIMARY KEY, origin TEXT NOT NULL CHECK (origin IN ('publisher','commons','stock')),
  source_id TEXT NOT NULL REFERENCES source(id), item_id TEXT REFERENCES source_item(id),
  source_page_url TEXT NOT NULL, asset_url TEXT NOT NULL, normalized_url TEXT NOT NULL,
  digest TEXT NOT NULL UNIQUE CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
  dhash TEXT NOT NULL CHECK (length(dhash) = 16 AND dhash NOT GLOB '*[^0-9a-f]*'),
  width INTEGER NOT NULL CHECK (width > 0), height INTEGER NOT NULL CHECK (height > 0),
  focal_x REAL NOT NULL CHECK (focal_x BETWEEN 0 AND 1), focal_y REAL NOT NULL CHECK (focal_y BETWEEN 0 AND 1),
  credit TEXT NOT NULL CHECK (length(trim(credit)) > 0), creator TEXT, license TEXT, license_url TEXT,
  illustration INTEGER NOT NULL CHECK (illustration IN (0,1)), alt TEXT NOT NULL CHECK (length(trim(alt)) > 0),
  family TEXT NOT NULL,
  CHECK ((origin = 'publisher' AND item_id IS NOT NULL) OR (origin <> 'publisher' AND illustration = 1))
) STRICT;
CREATE INDEX image_normalized ON image (normalized_url);

CREATE TABLE stored_object (
  key TEXT PRIMARY KEY,
  digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND 8000000000),
  state TEXT NOT NULL CHECK (state IN ('staged','ready','deleting','deleted')),
  verified_at INTEGER, created_at INTEGER NOT NULL, gc_generation INTEGER NOT NULL DEFAULT 0 CHECK (gc_generation >= 0),
  CHECK (state <> 'ready' OR verified_at IS NOT NULL)
) STRICT;
CREATE INDEX stored_object_state ON stored_object (state, created_at, key);
CREATE TABLE rendition (
  image_id TEXT NOT NULL REFERENCES image(id),
  role TEXT NOT NULL CHECK (role IN ('thumb','portrait','small-wide','card-wide','article-lead')),
  object_key TEXT NOT NULL REFERENCES stored_object(key), url TEXT NOT NULL,
  digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND CASE role
    WHEN 'thumb' THEN 20000 WHEN 'portrait' THEN 40000 WHEN 'small-wide' THEN 60000
    WHEN 'card-wide' THEN 100000 WHEN 'article-lead' THEN 180000 END),
  width INTEGER NOT NULL CHECK (width > 0), height INTEGER NOT NULL CHECK (height > 0),
  mime TEXT NOT NULL DEFAULT 'image/webp' CHECK (mime = 'image/webp'), recipe_version TEXT NOT NULL,
  verified INTEGER NOT NULL CHECK (verified IN (0,1)), PRIMARY KEY (image_id, role)
) STRICT;
CREATE INDEX rendition_object ON rendition (object_key, image_id);

CREATE TABLE article (
  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, cluster_id TEXT NOT NULL UNIQUE REFERENCES story_cluster(id),
  item_id TEXT NOT NULL REFERENCES source_item(id), extraction_id TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES category(id), image_id TEXT NOT NULL REFERENCES image(id),
  publisher_id TEXT NOT NULL REFERENCES publisher(id), summary_review_id TEXT NOT NULL REFERENCES review(id),
  full_review_id TEXT NOT NULL REFERENCES review(id), image_review_id TEXT NOT NULL REFERENCES review(id),
  item_revision INTEGER NOT NULL CHECK (item_revision >= 0), policy_version TEXT NOT NULL,
  state TEXT NOT NULL DEFAULT 'held' CHECK (state IN ('held','scheduled','published','withdrawn')),
  reason TEXT, due_at INTEGER CHECK (due_at >= 0), source_at INTEGER,
  released_at INTEGER CHECK (released_at >= 0), release_seq INTEGER UNIQUE CHECK (release_seq > 0),
  withdrawn_at INTEGER, withdrawal_reason TEXT, revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0),
  FOREIGN KEY (extraction_id, item_id) REFERENCES extraction(id, item_id),
  CHECK ((released_at IS NULL) = (release_seq IS NULL)),
  CHECK (state <> 'published' OR release_seq IS NOT NULL),
  CHECK (state <> 'scheduled' OR due_at IS NOT NULL)
) STRICT;
CREATE INDEX article_due ON article (state, due_at, id);
CREATE INDEX article_release ON article (state, release_seq DESC);
CREATE INDEX article_category_release ON article (category_id, state, release_seq DESC);
CREATE INDEX article_publisher_state ON article (publisher_id, state);
CREATE INDEX article_item ON article (item_id);
CREATE INDEX article_image ON article (image_id);

CREATE TABLE article_version (
  id TEXT PRIMARY KEY, article_id TEXT NOT NULL REFERENCES article(id),
  language TEXT COLLATE NOCASE NOT NULL CHECK (length(language) BETWEEN 2 AND 35),
  role TEXT NOT NULL CHECK (role IN ('original','translation')),
  headline TEXT NOT NULL CHECK (length(trim(headline)) > 0), perex TEXT NOT NULL CHECK (length(trim(perex)) > 0),
  paragraphs TEXT NOT NULL CHECK (json_valid(paragraphs) AND json_type(paragraphs) = 'array' AND json_array_length(paragraphs) > 0),
  captions TEXT NOT NULL CHECK (json_valid(captions) AND json_type(captions) = 'array'),
  extraction_id TEXT NOT NULL REFERENCES extraction(id),
  extraction_digest TEXT NOT NULL CHECK (length(extraction_digest) = 64 AND extraction_digest NOT GLOB '*[^0-9a-f]*'),
  original_version_id TEXT,
  translation_model TEXT, translation_version TEXT,
  deterministic_fidelity TEXT CHECK (deterministic_fidelity IN ('pass','hold','reject')),
  semantic_fidelity TEXT CHECK (semantic_fidelity IN ('pass','hold','reject')),
  escalation_usage_id TEXT REFERENCES llm_usage(request_id),
  UNIQUE (article_id, language), UNIQUE (id, article_id),
  FOREIGN KEY (original_version_id, article_id) REFERENCES article_version(id, article_id),
  CHECK ((role = 'original' AND original_version_id IS NULL AND translation_model IS NULL AND translation_version IS NULL
      AND deterministic_fidelity IS NULL AND semantic_fidelity IS NULL AND escalation_usage_id IS NULL)
    OR (role = 'translation' AND original_version_id IS NOT NULL AND translation_model IS NOT NULL
      AND translation_version IS NOT NULL AND deterministic_fidelity IS NOT NULL AND semantic_fidelity IS NOT NULL))
) STRICT;
CREATE UNIQUE INDEX article_one_original ON article_version (article_id) WHERE role='original';

CREATE TABLE article_tag (
  article_id TEXT NOT NULL REFERENCES article(id), tag TEXT NOT NULL,
  PRIMARY KEY (article_id, tag)
) STRICT;
CREATE INDEX article_tag_lookup ON article_tag (tag, article_id);

CREATE TABLE image_use (
  image_id TEXT NOT NULL REFERENCES image(id), article_id TEXT PRIMARY KEY REFERENCES article(id),
  release_seq INTEGER NOT NULL UNIQUE CHECK (release_seq > 0), used_at INTEGER NOT NULL CHECK (used_at >= 0),
  category_id TEXT NOT NULL REFERENCES category(id), family TEXT NOT NULL
) STRICT;
CREATE INDEX image_use_recent ON image_use (used_at DESC, image_id);
CREATE INDEX image_use_category ON image_use (category_id, release_seq DESC);
CREATE INDEX image_use_image ON image_use (image_id, used_at DESC);

CREATE TABLE joke_pool (
  revision INTEGER PRIMARY KEY CHECK (revision > 0), activation_bucket INTEGER NOT NULL UNIQUE CHECK (activation_bucket >= 0),
  checkpoint TEXT NOT NULL CHECK (json_valid(checkpoint) AND json_type(checkpoint) = 'array'),
  algorithm_version TEXT NOT NULL
) STRICT;
CREATE TABLE joke_member (
  revision INTEGER NOT NULL REFERENCES joke_pool(revision), joke_id TEXT NOT NULL REFERENCES joke(id),
  ordinal INTEGER NOT NULL CHECK (ordinal >= 0), PRIMARY KEY (revision, joke_id), UNIQUE (revision, ordinal)
) STRICT;
CREATE INDEX joke_member_reverse ON joke_member (joke_id, revision);

CREATE TABLE site_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  incarnation TEXT NOT NULL CHECK (length(incarnation) = 32 AND incarnation NOT GLOB '*[^0-9a-f]*'),
  revision INTEGER NOT NULL DEFAULT 0 CHECK (revision >= 0), visibility_epoch INTEGER NOT NULL DEFAULT 0 CHECK (visibility_epoch >= 0),
  last_release_seq INTEGER NOT NULL DEFAULT 0 CHECK (last_release_seq >= 0), last_release_at INTEGER
) STRICT;
CREATE TABLE featured_snapshot (
  hour INTEGER PRIMARY KEY CHECK (hour >= 0 AND hour % 3600000 = 0)
) STRICT;
CREATE TABLE featured (
  hour INTEGER NOT NULL REFERENCES featured_snapshot(hour), rank INTEGER NOT NULL CHECK (rank >= 0),
  article_id TEXT NOT NULL REFERENCES article(id), PRIMARY KEY (hour, rank), UNIQUE (hour, article_id)
) STRICT;
CREATE INDEX featured_article ON featured (article_id, hour);

CREATE TABLE refresh_event (
  id TEXT PRIMARY KEY, incarnation TEXT NOT NULL, revision INTEGER NOT NULL CHECK (revision >= 0),
  kind TEXT NOT NULL CHECK (kind IN ('release','withdraw','source-off','publisher-off','feature','categories','jokes','restore')),
  slugs TEXT NOT NULL CHECK (json_valid(slugs) AND json_type(slugs) = 'array'),
  categories TEXT NOT NULL CHECK (json_valid(categories) AND json_type(categories) = 'array'),
  created_at INTEGER NOT NULL, attempts INTEGER NOT NULL DEFAULT 0 CHECK (attempts >= 0),
  next_retry_at INTEGER NOT NULL, acknowledged_at INTEGER, UNIQUE (incarnation, revision)
) STRICT;
CREATE INDEX refresh_due ON refresh_event (incarnation, acknowledged_at, next_retry_at, revision);

CREATE TABLE public_category (
  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, label TEXT NOT NULL, parent_id TEXT REFERENCES public_category(id)
) STRICT;
CREATE TABLE public_article (
  id TEXT PRIMARY KEY, slug TEXT NOT NULL UNIQUE, category_id TEXT NOT NULL REFERENCES public_category(id),
  release_seq INTEGER NOT NULL UNIQUE CHECK (release_seq > 0), released_at INTEGER NOT NULL,
  headline TEXT NOT NULL, perex TEXT NOT NULL,
  image TEXT NOT NULL CHECK (json_valid(image) AND json_type(image) = 'object'),
  publisher TEXT NOT NULL CHECK (json_valid(publisher) AND json_type(publisher) = 'object'),
  czech TEXT NOT NULL CHECK (json_valid(czech) AND json_type(czech) = 'object'),
  original TEXT CHECK (original IS NULL OR (json_valid(original) AND json_type(original) = 'object')),
  translation_notice TEXT,
  CHECK ((original IS NULL) = (translation_notice IS NULL))
) STRICT;
CREATE INDEX public_article_scope ON public_article (category_id, release_seq DESC);
CREATE TABLE public_category_member (
  category_id TEXT NOT NULL REFERENCES public_category(id), article_id TEXT NOT NULL REFERENCES public_article(id),
  release_seq INTEGER NOT NULL CHECK (release_seq > 0),
  PRIMARY KEY (category_id, article_id), UNIQUE (category_id, release_seq)
) STRICT;
CREATE INDEX public_category_member_article ON public_category_member (article_id);
CREATE TABLE public_feature (
  hour INTEGER NOT NULL, rank INTEGER NOT NULL CHECK (rank >= 0),
  article_id TEXT NOT NULL REFERENCES public_article(id), PRIMARY KEY (hour, rank), UNIQUE (hour, article_id)
) STRICT;
CREATE INDEX public_feature_article ON public_feature (article_id, hour);

CREATE TABLE public_joke_pool_state (
  revision INTEGER PRIMARY KEY CHECK (revision > 0), activation_bucket INTEGER NOT NULL UNIQUE CHECK (activation_bucket >= 0),
  checkpoint TEXT NOT NULL CHECK (json_valid(checkpoint) AND json_type(checkpoint) = 'array'), algorithm_version TEXT NOT NULL
) STRICT;
CREATE TABLE public_joke_pool (
  revision INTEGER NOT NULL REFERENCES public_joke_pool_state(revision), ordinal INTEGER NOT NULL CHECK (ordinal >= 0),
  joke_id TEXT NOT NULL, text TEXT NOT NULL, label TEXT NOT NULL, attribution_url TEXT NOT NULL,
  PRIMARY KEY (revision, ordinal), UNIQUE (revision, joke_id)
) STRICT;
CREATE INDEX public_joke_member_by_id ON public_joke_pool (joke_id);

CREATE TABLE public_state (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
  incarnation TEXT NOT NULL CHECK (length(incarnation) = 32 AND incarnation NOT GLOB '*[^0-9a-f]*'),
  revision INTEGER NOT NULL CHECK (revision >= 0), visibility_epoch INTEGER NOT NULL CHECK (visibility_epoch >= 0),
  last_release_seq INTEGER NOT NULL CHECK (last_release_seq >= 0), last_release_at INTEGER
) STRICT;
CREATE TABLE public_change (
  id TEXT PRIMARY KEY, incarnation TEXT NOT NULL, revision INTEGER NOT NULL CHECK (revision >= 0),
  kind TEXT NOT NULL CHECK (kind IN ('release','withdraw','source-off','publisher-off','feature','categories','jokes','restore')),
  slugs TEXT NOT NULL CHECK (json_valid(slugs) AND json_type(slugs) = 'array'),
  categories TEXT NOT NULL CHECK (json_valid(categories) AND json_type(categories) = 'array'),
  UNIQUE (incarnation, revision)
) STRICT;

CREATE TABLE admin_action (
  request_id TEXT PRIMARY KEY, payload_digest TEXT NOT NULL,
  actor TEXT NOT NULL, target_kind TEXT NOT NULL CHECK (target_kind IN ('article','source','publisher')),
  target_id TEXT NOT NULL, reason TEXT NOT NULL, occurred_at INTEGER NOT NULL,
  receipt TEXT NOT NULL CHECK (json_valid(receipt) AND json_type(receipt) = 'object')
) STRICT;
CREATE INDEX admin_target ON admin_action (target_kind, target_id);

CREATE TABLE quota_control (
  singleton INTEGER PRIMARY KEY CHECK (singleton = 1), frozen INTEGER NOT NULL CHECK (frozen IN (0,1))
) STRICT;
INSERT INTO quota_control VALUES (1,0);
CREATE TABLE quota_window (
  service TEXT NOT NULL CHECK (service = 'r2'), period TEXT NOT NULL,
  starts_at INTEGER NOT NULL, ends_at INTEGER NOT NULL CHECK (ends_at > starts_at),
  measured_at INTEGER NOT NULL, valid_until INTEGER NOT NULL CHECK (valid_until > measured_at),
  allocated_bytes INTEGER NOT NULL CHECK (allocated_bytes BETWEEN 0 AND 8000000000),
  measured_bytes INTEGER NOT NULL CHECK (measured_bytes BETWEEN 0 AND 9007199254740991),
  peak_bytes INTEGER NOT NULL CHECK (peak_bytes >= measured_bytes),
  known_peak_bytes INTEGER NOT NULL DEFAULT 0 CHECK (known_peak_bytes >= 0),
  limit_a INTEGER NOT NULL CHECK (limit_a BETWEEN 0 AND 100000),
  limit_b INTEGER NOT NULL CHECK (limit_b BETWEEN 0 AND 100000),
  observed_a INTEGER NOT NULL CHECK (observed_a >= 0), observed_b INTEGER NOT NULL CHECK (observed_b >= 0),
  floor_a INTEGER NOT NULL DEFAULT 0 CHECK (floor_a >= 0), floor_b INTEGER NOT NULL DEFAULT 0 CHECK (floor_b >= 0),
  recovery_a INTEGER NOT NULL CHECK (recovery_a BETWEEN 0 AND limit_a),
  recovery_b INTEGER NOT NULL CHECK (recovery_b BETWEEN 0 AND limit_b),
  PRIMARY KEY (service, period), UNIQUE (period)
) STRICT;
CREATE TABLE object_operation (
  id TEXT PRIMARY KEY, payload_digest TEXT NOT NULL,
  period TEXT NOT NULL REFERENCES quota_window(period), kind TEXT NOT NULL CHECK (kind IN ('put','copy','delete','get','head','list')),
  class TEXT NOT NULL CHECK (class IN ('A','B')), key TEXT NOT NULL, digest TEXT,
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 0 AND 8000000000),
  recovery INTEGER NOT NULL DEFAULT 0 CHECK (recovery IN (0,1)),
  status TEXT NOT NULL CHECK (status IN ('reserved','unknown','confirmed','absent','failed')),
  created_at INTEGER NOT NULL, settled_at INTEGER, settlement_digest TEXT
) STRICT;
CREATE INDEX object_operation_window ON object_operation (period, class, recovery, created_at);
CREATE INDEX object_operation_pending ON object_operation (status, kind, key);
CREATE TABLE backup_run (
  id TEXT PRIMARY KEY, revision INTEGER NOT NULL CHECK (revision >= 0), started_at INTEGER NOT NULL,
  finished_at INTEGER, manifest_digest TEXT, file_digest TEXT,
  local_complete INTEGER NOT NULL DEFAULT 0 CHECK (local_complete IN (0,1)),
  off_host_complete INTEGER NOT NULL DEFAULT 0 CHECK (off_host_complete IN (0,1)),
  restore_verified_at INTEGER
) STRICT;
CREATE TABLE backup_object_pin (
  backup_id TEXT NOT NULL REFERENCES backup_run(id), object_key TEXT NOT NULL REFERENCES stored_object(key),
  PRIMARY KEY (backup_id, object_key)
) STRICT;
CREATE INDEX backup_pin_object ON backup_object_pin (object_key);
