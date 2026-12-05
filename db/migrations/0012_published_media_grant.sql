CREATE TABLE public_media_grant (
  digest TEXT NOT NULL CHECK (length(digest) = 64 AND digest NOT GLOB '*[^0-9a-f]*'),
  role TEXT NOT NULL CHECK (role IN ('thumb','portrait','small-wide','card-wide','article-lead')),
  object_key TEXT NOT NULL REFERENCES stored_object(key),
  bytes INTEGER NOT NULL CHECK (bytes BETWEEN 1 AND CASE role
    WHEN 'thumb' THEN 20000 WHEN 'portrait' THEN 40000 WHEN 'small-wide' THEN 60000
    WHEN 'card-wide' THEN 100000 WHEN 'article-lead' THEN 180000 END),
  PRIMARY KEY (digest, role, object_key)
) STRICT;
CREATE INDEX public_media_grant_object ON public_media_grant (object_key);
