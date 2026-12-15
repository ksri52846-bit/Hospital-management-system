ALTER TABLE patients ADD COLUMN provisional boolean NOT NULL DEFAULT false;
ALTER TABLE patients ADD CONSTRAINT patients_provisional_identity
  CHECK (NOT provisional OR (user_id IS NULL AND patient_no LIKE 'TMP-%'));

ALTER TABLE emergency_cases DROP CONSTRAINT emergency_cases_status_check;
ALTER TABLE emergency_cases ALTER COLUMN acuity TYPE smallint USING acuity::smallint;
ALTER TABLE emergency_cases
  ADD COLUMN admission_id uuid UNIQUE REFERENCES admissions(id),
  ADD COLUMN disposition_reason text,
  ADD CONSTRAINT emergency_status CHECK (status IN ('registered','triaged','admission_requested','transferred','closed')),
  ADD CONSTRAINT emergency_acuity CHECK (acuity BETWEEN 1 AND 5),
  ADD CONSTRAINT emergency_triage CHECK (
    (status = 'registered' AND acuity IS NULL) OR
    (status <> 'registered' AND acuity IS NOT NULL AND assigned_doctor_id IS NOT NULL)
  ),
  ADD CONSTRAINT emergency_admission_link CHECK ((status = 'transferred') = (admission_id IS NOT NULL)),
  ADD CONSTRAINT emergency_disposition CHECK (
    (status IN ('admission_requested','transferred','closed')) = (disposition_reason IS NOT NULL)
  );
CREATE INDEX emergency_cases_doctor ON emergency_cases(assigned_doctor_id, arrival_at DESC);

CREATE TABLE emergency_case_nurses (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  case_id uuid NOT NULL REFERENCES emergency_cases(id),
  nurse_id uuid NOT NULL REFERENCES nurses(id),
  assigned_at timestamptz NOT NULL DEFAULT clock_timestamp(),
  removed_at timestamptz CHECK (removed_at >= assigned_at)
);
CREATE UNIQUE INDEX emergency_case_nurses_active ON emergency_case_nurses(case_id,nurse_id) WHERE removed_at IS NULL;
CREATE INDEX emergency_case_nurses_by_nurse ON emergency_case_nurses(nurse_id,case_id) WHERE removed_at IS NULL;

UPDATE roles SET permissions=roles.permissions || grants.permissions,version=version+1,updated_at=now()
FROM (VALUES
  ('Hospital Administrator','["emergency-cases.assign","emergency-cases.transfer"]'::jsonb),
  ('Doctor','["emergency-cases.read","emergency-cases.triage","emergency-cases.update","emergency-cases.request_admission","emergency-cases.close"]'::jsonb),
  ('Nurse','["emergency-cases.read"]'::jsonb)
) AS grants(role_name,permissions)
WHERE name=grants.role_name;
