CREATE TABLE wards (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL UNIQUE CHECK (length(btrim(name)) BETWEEN 1 AND 160),
  type text NOT NULL CHECK (length(btrim(type)) BETWEEN 1 AND 160),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0)
);

CREATE TABLE beds (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  ward_id uuid NOT NULL REFERENCES wards(id),
  bed_no text NOT NULL CHECK (length(btrim(bed_no)) BETWEEN 1 AND 160),
  active boolean NOT NULL DEFAULT true,
  UNIQUE (ward_id, bed_no)
);

CREATE TABLE admissions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id),
  bed_id uuid NOT NULL REFERENCES beds(id),
  admitted_at timestamptz NOT NULL DEFAULT now() CHECK (isfinite(admitted_at)),
  discharged_at timestamptz CHECK (isfinite(discharged_at) AND discharged_at >= admitted_at),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0)
);
CREATE UNIQUE INDEX admissions_active_patient ON admissions (patient_id) WHERE discharged_at IS NULL;
CREATE UNIQUE INDEX admissions_active_bed ON admissions (bed_id) WHERE discharged_at IS NULL;
CREATE INDEX admissions_patient_history ON admissions (patient_id, admitted_at DESC, id);
CREATE INDEX admissions_bed_history ON admissions (bed_id, admitted_at DESC, id);

CREATE TABLE nurses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL UNIQUE REFERENCES users(id),
  registration_no text NOT NULL UNIQUE CHECK (length(btrim(registration_no)) BETWEEN 1 AND 160),
  duty_status text NOT NULL CHECK (length(btrim(duty_status)) BETWEEN 1 AND 160),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0)
);

CREATE TABLE nurse_shifts (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nurse_id uuid NOT NULL REFERENCES nurses(id),
  ward_id uuid NOT NULL REFERENCES wards(id),
  starts_at timestamptz NOT NULL CHECK (isfinite(starts_at)),
  ends_at timestamptz NOT NULL CHECK (isfinite(ends_at) AND ends_at > starts_at)
);
CREATE INDEX nurse_shifts_roster ON nurse_shifts (nurse_id, starts_at);
CREATE INDEX nurse_shifts_ward ON nurse_shifts (ward_id, starts_at);

CREATE FUNCTION reject_overlapping_nurse_shifts() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  -- A row write serializes validation and forces a serialization failure on a stale snapshot.
  UPDATE nurses SET version = version WHERE id = NEW.nurse_id;
  IF EXISTS (
    SELECT 1 FROM nurse_shifts
    WHERE nurse_id = NEW.nurse_id AND id <> NEW.id
      AND starts_at < NEW.ends_at AND ends_at > NEW.starts_at
  ) THEN
    RAISE exclusion_violation USING CONSTRAINT = 'nurse_shifts_no_overlap';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER nurse_shifts_no_overlap
BEFORE INSERT OR UPDATE OF nurse_id, starts_at, ends_at ON nurse_shifts
FOR EACH ROW EXECUTE FUNCTION reject_overlapping_nurse_shifts();
