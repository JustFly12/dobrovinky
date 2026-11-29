ALTER TABLE rendition ADD COLUMN delivery_origin TEXT;

ALTER TABLE article ADD COLUMN legacy_evidence INTEGER NOT NULL DEFAULT 0 CHECK (legacy_evidence IN (0,1));
UPDATE article SET legacy_evidence=1 WHERE state='published';

ALTER TABLE article_version ADD COLUMN fidelity_digest TEXT
  CHECK (fidelity_digest IS NULL OR (length(fidelity_digest)=64 AND fidelity_digest NOT GLOB '*[^0-9a-f]*'));
ALTER TABLE article_version ADD COLUMN fidelity_full_review_id TEXT REFERENCES review(id);

ALTER TABLE llm_usage ADD COLUMN evidence_digest TEXT
  CHECK (evidence_digest IS NULL OR (length(evidence_digest)=64 AND evidence_digest NOT GLOB '*[^0-9a-f]*'));
ALTER TABLE llm_usage ADD COLUMN actual_other INTEGER
  CHECK (actual_other IS NULL OR actual_other BETWEEN 0 AND 9007199254740991);

ALTER TABLE public_article ADD COLUMN delivery_verified INTEGER NOT NULL DEFAULT 0
  CHECK (delivery_verified IN (0,1));
UPDATE public_article SET image=json_set(image,'$.renditions',json('[]'));
