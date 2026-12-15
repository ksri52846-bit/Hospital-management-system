-- Project only event times, amounts and the staff scope keys needed by Module 08.
CREATE VIEW report_registrations WITH (security_barrier=true) AS
  SELECT created_at FROM patients WHERE NOT provisional;

CREATE VIEW report_appointments WITH (security_barrier=true) AS
  SELECT s.starts_at, d.user_id, d.specialty
  FROM appointments a JOIN doctor_slots s ON s.id=a.slot_id
  JOIN doctors d ON d.id=s.doctor_id
  WHERE a.status <> 'cancelled';

CREATE VIEW report_collections WITH (security_barrier=true) AS
  SELECT created_at, amount, actor_id FROM payments WHERE kind='payment';

CREATE INDEX reports_registration_time ON patients(created_at) WHERE NOT provisional;
CREATE INDEX reports_slot_time ON doctor_slots(starts_at);
CREATE INDEX reports_payment_time ON payments(created_at) WHERE kind='payment';

WITH changed AS (
  UPDATE roles r SET permissions=r.permissions || g.grants, version=version+1, updated_at=now()
  FROM (VALUES
    ('Super Admin','["reports.read"]'::jsonb),
    ('Hospital Administrator','["reports.read","reports.export"]'::jsonb),
    ('Doctor','["reports.read"]'::jsonb),
    ('Billing Staff','["reports.read"]'::jsonb)
  ) g(name,grants)
  WHERE r.name=g.name
  RETURNING r.id
), evidence AS (
  INSERT INTO audit_logs(action,entity_type,entity_id,request_id,outcome,reason)
  SELECT 'reports.grant','role',id,gen_random_uuid()::text,'allowed','MIGRATION_014' FROM changed
  RETURNING entity_id
)
UPDATE sessions SET revoked_at=now(),updated_at=now(),version=version+1
WHERE revoked_at IS NULL AND user_id IN (
  SELECT user_id FROM user_roles JOIN evidence ON role_id=entity_id
);
