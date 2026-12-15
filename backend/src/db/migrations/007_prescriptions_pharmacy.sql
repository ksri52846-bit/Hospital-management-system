CREATE TABLE medicines (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sku text NOT NULL UNIQUE,
  name text NOT NULL,
  category text NOT NULL,
  reorder_level integer NOT NULL CHECK (reorder_level >= 0),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price >= 0 AND unit_price <> 'NaN'::numeric),
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE prescriptions (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  record_id uuid NOT NULL REFERENCES medical_records(id),
  doctor_id uuid NOT NULL REFERENCES doctors(id),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','signed','cancelled','dispensed')),
  signed_at timestamptz,
  dispensed_at timestamptz,
  dispensed_by uuid REFERENCES users(id),
  dispense_key uuid,
  cancellation_reason text,
  version integer NOT NULL DEFAULT 1,
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status NOT IN ('signed','dispensed') OR signed_at IS NOT NULL),
  CHECK ((status = 'dispensed') = (dispensed_at IS NOT NULL AND dispensed_by IS NOT NULL AND dispense_key IS NOT NULL)),
  CHECK ((status = 'cancelled') = (cancellation_reason IS NOT NULL)),
  UNIQUE (dispensed_by, dispense_key)
);
CREATE INDEX prescriptions_doctor ON prescriptions(doctor_id, created_at);
CREATE INDEX prescriptions_record ON prescriptions(record_id);

CREATE TABLE prescription_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prescription_id uuid NOT NULL REFERENCES prescriptions(id),
  medicine_id uuid NOT NULL REFERENCES medicines(id),
  medicine_name text NOT NULL,
  dose text NOT NULL,
  frequency text NOT NULL,
  duration text NOT NULL,
  quantity integer NOT NULL CHECK (quantity > 0)
);
CREATE INDEX prescription_items_prescription ON prescription_items(prescription_id);

CREATE FUNCTION guard_prescription_items() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE target uuid;
BEGIN
  IF TG_OP = 'UPDATE' THEN
    RAISE check_violation USING CONSTRAINT = 'prescription_item_history';
  END IF;
  target := CASE WHEN TG_OP = 'DELETE' THEN OLD.prescription_id ELSE NEW.prescription_id END;
  PERFORM 1 FROM prescriptions WHERE id = target AND status = 'draft' FOR UPDATE;
  IF NOT FOUND THEN
    RAISE check_violation USING CONSTRAINT = 'prescription_item_history';
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER prescription_item_history
BEFORE INSERT OR UPDATE OR DELETE ON prescription_items
FOR EACH ROW EXECUTE FUNCTION guard_prescription_items();

CREATE FUNCTION guard_prescription_transition() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.id, NEW.record_id, NEW.doctor_id, NEW.created_at) IS DISTINCT FROM
     (OLD.id, OLD.record_id, OLD.doctor_id, OLD.created_at)
    OR NEW.version <> OLD.version + 1
    OR OLD.status IN ('dispensed','cancelled')
    OR (OLD.status = 'draft' AND NEW.status NOT IN ('draft','signed','cancelled'))
    OR (OLD.status = 'signed' AND (NEW.status NOT IN ('dispensed','cancelled') OR NEW.signed_at IS DISTINCT FROM OLD.signed_at))
    OR (NEW.status = 'signed' AND NOT EXISTS (SELECT 1 FROM prescription_items WHERE prescription_id = NEW.id))
  THEN
    RAISE check_violation USING CONSTRAINT = 'prescription_history';
  END IF;
  RETURN NEW;
END;
$$;
CREATE TRIGGER prescription_history BEFORE UPDATE ON prescriptions
FOR EACH ROW EXECUTE FUNCTION guard_prescription_transition();

CREATE TABLE medicine_batches (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  medicine_id uuid NOT NULL REFERENCES medicines(id),
  batch_no text NOT NULL,
  expiry_date date NOT NULL,
  quantity integer NOT NULL CHECK (quantity >= 0),
  UNIQUE (medicine_id, batch_no)
);
CREATE INDEX medicine_batches_expiry ON medicine_batches(medicine_id, expiry_date, id);

CREATE TABLE stock_movements (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  batch_id uuid NOT NULL REFERENCES medicine_batches(id),
  prescription_item_id uuid REFERENCES prescription_items(id),
  delta integer NOT NULL,
  reason text NOT NULL,
  actor_user_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT now(),
  CHECK ((reason = 'receipt' AND delta > 0 AND prescription_item_id IS NULL)
      OR (reason = 'dispense' AND delta < 0 AND prescription_item_id IS NOT NULL)),
  UNIQUE (batch_id, prescription_item_id)
);
CREATE INDEX stock_movements_batch ON stock_movements(batch_id);

UPDATE roles SET permissions = roles.permissions || grants.permissions, version = roles.version + 1, updated_at = now()
FROM (VALUES
  ('Doctor', '["prescriptions.read","prescriptions.create","prescriptions.update","prescriptions.sign","prescriptions.cancel","medicines.read"]'::jsonb),
  ('Pharmacist', '["prescriptions.read","prescriptions.dispense","medicines.read","medicines.create","medicines.update","medicines.receive"]'::jsonb),
  ('Hospital Administrator', '["medicines.read"]'::jsonb)
) AS grants(name, permissions) WHERE roles.name = grants.name;
