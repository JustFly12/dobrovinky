CREATE TABLE joke_observation (
  source_id TEXT NOT NULL REFERENCES source(id), item_key TEXT NOT NULL,
  digest TEXT NOT NULL CHECK (length(digest)=64 AND digest NOT GLOB '*[^0-9a-f]*'),
  provenance_digest TEXT NOT NULL CHECK (length(provenance_digest)=64 AND provenance_digest NOT GLOB '*[^0-9a-f]*'),
  joke_id TEXT NOT NULL REFERENCES joke(id), attribution_url TEXT NOT NULL,
  text TEXT NOT NULL, provenance TEXT NOT NULL, fit_reason TEXT NOT NULL,
  disposition TEXT NOT NULL CHECK (disposition IN ('candidate','rejected','exact-duplicate','canonical-duplicate','near-duplicate')),
  PRIMARY KEY (source_id,item_key,digest,provenance_digest)
) STRICT;

CREATE TABLE joke_sequence (
  revision INTEGER PRIMARY KEY REFERENCES joke_pool(revision),
  seed TEXT NOT NULL, checkpoint TEXT NOT NULL CHECK (json_valid(checkpoint) AND json_type(checkpoint)='object')
) STRICT;

CREATE TABLE public_joke_sequence (
  revision INTEGER PRIMARY KEY REFERENCES public_joke_pool_state(revision),
  prefix_length INTEGER NOT NULL CHECK (prefix_length >= 0),
  cycle_length INTEGER NOT NULL CHECK (cycle_length > 0)
) STRICT;

CREATE TABLE public_joke_bucket (
  revision INTEGER NOT NULL REFERENCES public_joke_sequence(revision),
  block_index INTEGER NOT NULL CHECK (block_index >= 0),
  first_ordinal INTEGER CHECK (first_ordinal >= 0), second_ordinal INTEGER CHECK (second_ordinal >= 0),
  PRIMARY KEY (revision,block_index), CHECK (first_ordinal IS NULL OR first_ordinal IS NOT second_ordinal)
) STRICT;
