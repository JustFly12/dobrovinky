CREATE TABLE editorial_model_result (
  usage_id TEXT PRIMARY KEY REFERENCES llm_usage(request_id),
  request_digest TEXT NOT NULL CHECK (length(request_digest) = 64),
  response_json TEXT NOT NULL CHECK (json_valid(response_json) AND length(response_json) <= 1000000)
) STRICT;

CREATE TABLE editorial_image_selection (
  item_id TEXT NOT NULL REFERENCES source_item(id),
  extraction_digest TEXT NOT NULL,
  category_id TEXT NOT NULL REFERENCES category(id),
  image_id TEXT NOT NULL REFERENCES image(id),
  review_id TEXT NOT NULL REFERENCES review(id),
  source_revision INTEGER NOT NULL,
  PRIMARY KEY(item_id, extraction_digest, category_id)
) STRICT;
