CREATE TABLE public_feature_snapshot (
  hour INTEGER PRIMARY KEY CHECK (hour >= 0 AND hour % 3600000 = 0)
) STRICT;
INSERT INTO public_feature_snapshot SELECT hour FROM featured_snapshot;

ALTER TABLE job_run ADD COLUMN retry_at INTEGER CHECK (retry_at >= due_at);
