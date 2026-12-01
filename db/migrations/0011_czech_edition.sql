CREATE TABLE czech_edition (
  id TEXT PRIMARY KEY,
  article_id TEXT NOT NULL UNIQUE REFERENCES article(id),
  original_version_id TEXT NOT NULL,
  scope TEXT NOT NULL CHECK (scope IN ('full','shortened')),
  payload TEXT NOT NULL CHECK (json_valid(payload) AND json_type(payload) = 'object'),
  model TEXT NOT NULL CHECK (length(trim(model)) > 0),
  model_version TEXT NOT NULL CHECK (length(trim(model_version)) > 0),
  fidelity_usage_id TEXT NOT NULL REFERENCES llm_usage(request_id),
  fidelity_digest TEXT NOT NULL CHECK (length(fidelity_digest)=64 AND fidelity_digest NOT GLOB '*[^0-9a-f]*'),
  full_review_id TEXT NOT NULL REFERENCES review(id),
  FOREIGN KEY (original_version_id,article_id) REFERENCES article_version(id,article_id)
) STRICT;

ALTER TABLE public_article ADD COLUMN edition_scope TEXT CHECK (edition_scope IN ('full','shortened'));
