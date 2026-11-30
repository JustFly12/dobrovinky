ALTER TABLE source_item ADD COLUMN discovery_published_at INTEGER CHECK (discovery_published_at >= 0);
