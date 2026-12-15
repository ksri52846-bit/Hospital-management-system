export async function lockAssignedCare(client, { patientId, doctorId, appointmentId, medicalRecordId }, actorId) {
  const patient = await client.query('SELECT id FROM patients WHERE id = $1 AND archived_at IS NULL FOR SHARE', [patientId])
  if (!patient.rowCount) return false
  const doctor = await client.query(
    "SELECT id FROM doctors WHERE id = $1 AND user_id = $2 AND availability <> 'inactive' FOR SHARE",
    [doctorId, actorId],
  )
  if (!doctor.rowCount) return false
  // The caller verifies a supplied encounter against both IDs under the clinician's scope.
  if (medicalRecordId) return true
  const appointment = await client.query(
    `SELECT a.id FROM appointments a JOIN doctor_slots s ON s.id = a.slot_id
     WHERE a.patient_id = $1 AND s.doctor_id = $2 AND a.status IN ('checked_in', 'completed')
       AND ($3::uuid IS NULL OR a.id = $3)
     ORDER BY a.id LIMIT 1 FOR SHARE OF a`, [patientId, doctorId, appointmentId],
  )
  return appointment.rowCount > 0
}
