-- Add only administrative creation and the reads needed by the corresponding forms.
SELECT pg_advisory_xact_lock(640011);
WITH additions AS (
  SELECT id, jsonb_agg(grant_name ORDER BY grant_name) AS grants
  FROM roles CROSS JOIN unnest(ARRAY[
    'patients.read','patients.create','doctors.read','doctors.create','doctors.slots.publish',
    'appointments.read','appointments.create','wards.read','wards.create','wards.beds',
    'nurses.read','nurses.create','nurses.shifts','surgeries.read','surgeries.create',
    'emergency-cases.read','emergency-cases.create','medicines.read','medicines.create',
    'bills.read','bills.create'
  ]) AS grant_name
  WHERE name='Super Admin' AND NOT (permissions ? grant_name)
  GROUP BY id
), changed AS (
  UPDATE roles r SET permissions=r.permissions || a.grants, version=r.version+1, updated_at=now()
  FROM additions a WHERE r.id=a.id RETURNING r.id
), evidence AS (
  INSERT INTO audit_logs(action,entity_type,entity_id,request_id,outcome,reason)
  SELECT 'roles.grant','role',id,gen_random_uuid()::text,'allowed','MIGRATION_015' FROM changed
  RETURNING entity_id
)
UPDATE sessions SET revoked_at=now(),updated_at=now(),version=version+1
WHERE revoked_at IS NULL AND user_id IN (
  SELECT user_id FROM user_roles JOIN evidence ON role_id=entity_id
);
