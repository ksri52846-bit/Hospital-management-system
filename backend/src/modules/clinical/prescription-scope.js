export async function ownsPrescribingEncounter(client, { recordId, doctorId }, actorId) {
  const result = await client.query(`SELECT r.id FROM medical_records r
    JOIN doctors d ON d.id = r.doctor_id JOIN patients p ON p.id = r.patient_id
    WHERE r.id = $1 AND d.id = $2 AND d.user_id = $3
      AND d.availability <> 'inactive' AND p.archived_at IS NULL
    FOR SHARE OF r, d, p`, [recordId, doctorId, actorId])
  return result.rowCount > 0
}
