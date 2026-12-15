ALTER TABLE users ADD COLUMN registration_code_hash text
  CHECK (registration_code_hash IS NULL OR registration_code_hash ~ '^[0-9a-f]{64}$');
