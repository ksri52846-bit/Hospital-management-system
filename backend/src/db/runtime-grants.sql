-- Run once as the database owner with psql -v runtime_role=<role>.
REVOKE ALL ON audit_logs FROM PUBLIC;
GRANT USAGE ON SCHEMA public TO :"runtime_role";
GRANT SELECT ON roles TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE ON users, sessions, reset_tokens TO :"runtime_role";
GRANT SELECT, INSERT, DELETE ON user_roles TO :"runtime_role";
REVOKE ALL ON audit_logs FROM :"runtime_role";
GRANT INSERT ON audit_logs TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE ON patients, doctors, doctor_slots, appointments TO :"runtime_role";
GRANT SELECT, INSERT, UPDATE ON medical_records TO :"runtime_role";
GRANT SELECT ON record_files, lab_tests TO :"runtime_role";
GRANT SELECT, INSERT ON lab_orders TO :"runtime_role";
GRANT SELECT, INSERT ON prescriptions, medicines, medicine_batches TO :"runtime_role";
GRANT UPDATE (status, signed_at, dispensed_at, dispensed_by, dispense_key, cancellation_reason, version) ON prescriptions TO :"runtime_role";
GRANT UPDATE (sku, name, category, reorder_level, unit_price, version) ON medicines TO :"runtime_role";
GRANT UPDATE (quantity) ON medicine_batches TO :"runtime_role";
GRANT SELECT, INSERT ON prescription_items, stock_movements TO :"runtime_role";
GRANT DELETE ON prescription_items TO :"runtime_role";
GRANT SELECT, INSERT ON wards, nurses TO :"runtime_role";
GRANT UPDATE (name, type, active, version) ON wards TO :"runtime_role";
GRANT UPDATE (registration_no, duty_status, version) ON nurses TO :"runtime_role";
GRANT SELECT, INSERT ON beds, admissions, nurse_shifts TO :"runtime_role";
GRANT UPDATE (active) ON beds TO :"runtime_role";
GRANT UPDATE (discharged_at, version) ON admissions TO :"runtime_role";
GRANT SELECT ON theatres TO :"runtime_role";
GRANT SELECT, INSERT ON surgeries, surgery_staff, emergency_cases TO :"runtime_role";
GRANT UPDATE (theatre_id, doctor_id, procedure_name, starts_at, ends_at, status, cancellation_reason, version)
  ON surgeries TO :"runtime_role";
GRANT SELECT, INSERT ON emergency_case_nurses TO :"runtime_role";
GRANT UPDATE (removed_at) ON emergency_case_nurses TO :"runtime_role";
GRANT UPDATE (assigned_doctor_id, acuity, status, notes, admission_id, disposition_reason, version)
  ON emergency_cases TO :"runtime_role";
