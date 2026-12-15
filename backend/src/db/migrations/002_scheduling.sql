CREATE TABLE patients (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid UNIQUE REFERENCES users(id),
  patient_no text NOT NULL UNIQUE DEFAULT ('CP-' || upper(replace(gen_random_uuid()::text, '-', ''))),
  full_name text NOT NULL CHECK (length(trim(full_name)) BETWEEN 1 AND 160),
  birth_date date,
  gender text,
  phone text,
  archived_at timestamptz,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE doctors (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id),
  registration_no text NOT NULL UNIQUE,
  specialty text NOT NULL,
  availability text NOT NULL DEFAULT 'available' CHECK (availability IN ('available', 'on_leave', 'inactive')),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE doctor_slots (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  doctor_id uuid NOT NULL REFERENCES doctors(id),
  starts_at timestamptz NOT NULL,
  ends_at timestamptz NOT NULL CHECK (ends_at > starts_at),
  status text NOT NULL DEFAULT 'published' CHECK (status IN ('published', 'withdrawn')),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX doctor_slots_schedule ON doctor_slots (doctor_id, starts_at);

CREATE FUNCTION reject_overlapping_doctor_slots() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- Serialize publication for the same doctor, including direct database writes.
  UPDATE doctors SET updated_at = updated_at WHERE id = NEW.doctor_id;
  IF NEW.status = 'published' AND EXISTS (
    SELECT 1 FROM doctor_slots
    WHERE doctor_id = NEW.doctor_id AND id <> NEW.id AND status = 'published'
      AND starts_at < NEW.ends_at AND ends_at > NEW.starts_at
  ) THEN
    RAISE exclusion_violation USING CONSTRAINT = 'doctor_slots_no_overlap';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER doctor_slots_no_overlap
BEFORE INSERT OR UPDATE OF doctor_id, starts_at, ends_at, status ON doctor_slots
FOR EACH ROW EXECUTE FUNCTION reject_overlapping_doctor_slots();

CREATE TABLE appointments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id),
  slot_id uuid NOT NULL REFERENCES doctor_slots(id),
  status text NOT NULL DEFAULT 'booked' CHECK (status IN ('booked', 'checked_in', 'completed', 'cancelled')),
  reason text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX appointments_patient ON appointments (patient_id);
CREATE INDEX appointments_slot_status ON appointments (slot_id, status);
CREATE UNIQUE INDEX appointments_active_slot ON appointments (slot_id) WHERE status IN ('booked', 'checked_in');

UPDATE roles SET permissions = roles.permissions || grants.permissions, version = roles.version + 1, updated_at = now()
FROM (VALUES
  ('Hospital Administrator', '["patients.read","doctors.read","doctors.create","doctors.update","doctors.deactivate","doctors.slots.publish","appointments.read"]'::jsonb),
  ('Doctor', '["doctors.read","appointments.read","appointments.complete"]'::jsonb),
  ('Nurse', '["doctors.read"]'::jsonb),
  ('Receptionist', '["patients.read","patients.create","patients.update","doctors.read","appointments.read","appointments.create","appointments.cancel","appointments.reschedule","appointments.check_in"]'::jsonb),
  ('Patient', '["patients.read","doctors.read","appointments.read","appointments.create","appointments.cancel","appointments.reschedule"]'::jsonb),
  ('Billing Staff', '["patients.read"]'::jsonb)
) AS grants(name, permissions)
WHERE roles.name = grants.name;
