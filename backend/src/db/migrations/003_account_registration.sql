ALTER TABLE users ADD COLUMN full_name text
  CHECK (full_name IS NULL OR length(trim(full_name)) BETWEEN 1 AND 160);
