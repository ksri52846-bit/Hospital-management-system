-- An invited account has no credential until it redeems a password setup link.
ALTER TABLE users ALTER COLUMN password_hash DROP NOT NULL;
