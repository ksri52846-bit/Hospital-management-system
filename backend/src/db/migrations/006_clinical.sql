CREATE TABLE medical_records (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id),
  doctor_id uuid NOT NULL REFERENCES doctors(id),
  appointment_id uuid REFERENCES appointments(id),
  previous_record_id uuid UNIQUE REFERENCES medical_records(id),
  notes text NOT NULL CHECK (length(notes) <= 4000),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft', 'signed', 'released')),
  signed_at timestamptz,
  released_at timestamptz,
  amendment_reason text,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status = 'draft') = (signed_at IS NULL)),
  CHECK ((status = 'released') = (released_at IS NOT NULL)),
  CHECK ((previous_record_id IS NULL) = (amendment_reason IS NULL))
);
CREATE INDEX medical_records_patient_status ON medical_records(patient_id, status, created_at);
CREATE INDEX medical_records_doctor_status ON medical_records(doctor_id, status, created_at);
CREATE INDEX medical_records_appointment ON medical_records(appointment_id);

CREATE FUNCTION check_record_history() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (OLD.patient_id, OLD.doctor_id, OLD.appointment_id, OLD.previous_record_id, OLD.amendment_reason, OLD.created_at)
     IS DISTINCT FROM
     (NEW.patient_id, NEW.doctor_id, NEW.appointment_id, NEW.previous_record_id, NEW.amendment_reason, NEW.created_at)
     OR OLD.status = 'released'
     OR (OLD.status = 'signed' AND
         (NEW.status <> 'released' OR OLD.notes IS DISTINCT FROM NEW.notes OR OLD.signed_at IS DISTINCT FROM NEW.signed_at))
     OR (OLD.status = 'draft' AND NEW.status = 'released') THEN
    RAISE check_violation USING CONSTRAINT = 'medical_record_history';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER medical_record_history BEFORE UPDATE ON medical_records
FOR EACH ROW EXECUTE FUNCTION check_record_history();

CREATE TABLE record_files (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id uuid NOT NULL REFERENCES medical_records(id),
  object_key uuid NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  mime_type text NOT NULL,
  size_bytes integer NOT NULL CHECK (size_bytes > 0),
  sha256 text NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  scan_status text NOT NULL DEFAULT 'quarantined' CHECK (scan_status IN ('quarantined', 'clean', 'rejected')),
  released_at timestamptz CHECK (released_at IS NULL OR scan_status = 'clean')
);
CREATE INDEX record_files_record ON record_files(record_id);

CREATE TABLE lab_tests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  code text NOT NULL UNIQUE CHECK (length(trim(code)) BETWEEN 1 AND 40),
  name text NOT NULL CHECK (length(trim(name)) BETWEEN 1 AND 160),
  price numeric(12,2) NOT NULL CHECK (price >= 0 AND price <> 'NaN'::numeric)
);

CREATE TABLE lab_orders (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id),
  doctor_id uuid NOT NULL REFERENCES doctors(id),
  test_id uuid NOT NULL REFERENCES lab_tests(id),
  medical_record_id uuid REFERENCES medical_records(id),
  status text NOT NULL DEFAULT 'requested' CHECK (status IN ('requested', 'collected', 'processing', 'verified', 'released')),
  specimen text,
  result text,
  unit text,
  verifier_user_id uuid REFERENCES users(id),
  previous_order_id uuid UNIQUE REFERENCES lab_orders(id),
  correction_reason text,
  released_at timestamptz,
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((status IN ('verified', 'released')) = (verifier_user_id IS NOT NULL)),
  CHECK ((status = 'released') = (released_at IS NOT NULL)),
  CHECK ((previous_order_id IS NULL) = (correction_reason IS NULL)),
  CHECK (status NOT IN ('verified', 'released') OR
    (result IS NOT NULL AND length(trim(result)) > 0 AND
     (trim(result) !~ '^[+-]?([0-9]+([.][0-9]*)?|[.][0-9]+)([eE][+-]?[0-9]+)?$'
       OR (unit IS NOT NULL AND length(trim(unit)) > 0))))
);
CREATE INDEX lab_orders_status ON lab_orders(status, created_at);
CREATE INDEX lab_orders_patient ON lab_orders(patient_id);
CREATE INDEX lab_orders_doctor ON lab_orders(doctor_id);
CREATE INDEX lab_orders_test ON lab_orders(test_id);
CREATE INDEX lab_orders_record ON lab_orders(medical_record_id);

UPDATE roles SET permissions = roles.permissions || grants.permissions, version = roles.version + 1, updated_at = now()
FROM (VALUES
  ('Doctor', '["records.read","records.create","records.update","records.sign","records.amend","records.release","lab-orders.read","lab-orders.create","lab-tests.read"]'::jsonb),
  ('Patient', '["records.read","lab-orders.read"]'::jsonb)
) AS grants(name, permissions) WHERE roles.name = grants.name;
