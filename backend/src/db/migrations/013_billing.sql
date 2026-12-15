CREATE TABLE bills (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  patient_id uuid NOT NULL REFERENCES patients(id),
  bill_no text NOT NULL UNIQUE DEFAULT ('B-' || upper(replace(gen_random_uuid()::text,'-',''))),
  status text NOT NULL DEFAULT 'draft' CHECK (status IN ('draft','issued','paid','reconciled')),
  issued_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  version integer NOT NULL DEFAULT 1 CHECK (version > 0),
  CHECK ((status = 'draft') = (issued_at IS NULL))
);
CREATE INDEX bills_by_patient ON bills(patient_id,created_at DESC);
CREATE INDEX bills_by_status ON bills(status,created_at DESC);

CREATE TABLE bill_items (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id uuid NOT NULL REFERENCES bills(id),
  description text NOT NULL CHECK (length(trim(description)) BETWEEN 1 AND 160),
  quantity integer NOT NULL CHECK (quantity BETWEEN 1 AND 999999),
  unit_price numeric(12,2) NOT NULL CHECK (unit_price > 0 AND unit_price < 10000000000),
  source_type text NOT NULL DEFAULT 'manual' CHECK (source_type = 'manual'),
  source_id uuid CHECK (source_id IS NULL)
);
CREATE INDEX bill_items_by_bill ON bill_items(bill_id);

CREATE TABLE payments (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  bill_id uuid NOT NULL REFERENCES bills(id),
  amount numeric(12,2) NOT NULL CHECK (amount > 0 AND amount < 10000000000),
  kind text NOT NULL DEFAULT 'payment' CHECK (kind = 'payment'),
  method text NOT NULL CHECK (method IN ('cash','demo')),
  idempotency_key text NOT NULL UNIQUE,
  original_id uuid REFERENCES payments(id) CHECK (original_id IS NULL),
  actor_id uuid NOT NULL REFERENCES users(id),
  created_at timestamptz NOT NULL DEFAULT clock_timestamp()
);
CREATE INDEX payments_by_bill ON payments(bill_id,created_at);
CREATE INDEX payments_by_actor ON payments(actor_id);

CREATE FUNCTION prevent_payment_changes() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Payment history is immutable';
END;
$$;
CREATE TRIGGER payments_immutable BEFORE UPDATE OR DELETE ON payments
FOR EACH ROW EXECUTE FUNCTION prevent_payment_changes();

UPDATE roles SET permissions=roles.permissions || grants.permissions,version=version+1,updated_at=now()
FROM (VALUES
  ('Hospital Administrator','["bills.read"]'::jsonb),
  ('Billing Staff','["bills.read","bills.create","bills.update","bills.issue","bills.pay","bills.reconcile"]'::jsonb),
  ('Patient','["bills.read"]'::jsonb)
) AS grants(role_name,permissions)
WHERE name=grants.role_name;
