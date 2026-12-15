ALTER TABLE users ADD COLUMN pending_staff_activation boolean NOT NULL DEFAULT false;
UPDATE users
SET pending_staff_activation = true, registration_code_hash = NULL
WHERE registration_code_hash IS NOT NULL;
