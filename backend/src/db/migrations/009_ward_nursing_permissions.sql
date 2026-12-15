UPDATE roles
SET permissions = permissions || '[
  "wards.read","wards.create","wards.update","wards.beds",
  "nurses.read","nurses.create","nurses.update","nurses.shifts",
  "admissions.admit","admissions.transfer","admissions.discharge"
]'::jsonb
WHERE name = 'Hospital Administrator';

UPDATE roles SET permissions = permissions || '["wards.read","nurses.read"]'::jsonb WHERE name = 'Nurse';
UPDATE roles SET permissions = permissions || '["wards.read"]'::jsonb WHERE name = 'Receptionist';
