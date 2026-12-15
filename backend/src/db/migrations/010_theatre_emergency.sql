CREATE TABLE theatres (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  active boolean NOT NULL DEFAULT true
);

CREATE TABLE surgeries (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id),
  theatre_id uuid NOT NULL REFERENCES theatres(id),
  doctor_id uuid NOT NULL REFERENCES doctors(id),
  procedure_name text NOT NULL CHECK (length(btrim(procedure_name)) BETWEEN 1 AND 160),
  starts_at timestamptz NOT NULL CHECK (isfinite(starts_at)),
  ends_at timestamptz NOT NULL CHECK (isfinite(ends_at) AND ends_at > starts_at),
  status text NOT NULL DEFAULT 'scheduled'
    CHECK (status IN ('scheduled','confirmed','in_progress','completed','cancelled')),
  cancellation_reason text,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK ((status = 'cancelled') = (cancellation_reason IS NOT NULL))
);

CREATE INDEX surgeries_theatre_window ON surgeries(theatre_id, starts_at);
CREATE INDEX surgeries_doctor_window ON surgeries(doctor_id, starts_at);

CREATE TABLE surgery_staff (
  surgery_id uuid NOT NULL REFERENCES surgeries(id),
  user_id uuid NOT NULL REFERENCES users(id),
  PRIMARY KEY (surgery_id, user_id)
);
CREATE INDEX surgery_staff_by_user ON surgery_staff(user_id, surgery_id);

CREATE TABLE emergency_cases (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id),
  assigned_doctor_id uuid REFERENCES doctors(id),
  acuity text,
  arrival_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  status text NOT NULL DEFAULT 'registered' CHECK (status = 'registered'),
  notes text,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0)
);
CREATE INDEX emergency_cases_arrival ON emergency_cases(arrival_at DESC, id);

UPDATE roles SET permissions = roles.permissions || grants.permissions, version = version + 1, updated_at = now()
FROM (VALUES
  ('Hospital Administrator', '["surgeries.read","surgeries.create","surgeries.update","surgeries.staff","surgeries.cancel","emergency-cases.read"]'::jsonb),
  ('Doctor', '["surgeries.read","surgeries.confirm","surgeries.start","surgeries.complete"]'::jsonb),
  ('Nurse', '["surgeries.read"]'::jsonb),
  ('Receptionist', '["emergency-cases.read","emergency-cases.create"]'::jsonb)
) AS grants(role_name, permissions)
WHERE name = grants.role_name;
