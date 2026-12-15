export const previews = {
  bills: [
    ['Bill', 'Total', 'Paid', 'Balance', 'Status'],
    ['B-701', '150.00', '50.00', '100.00', 'Issued'],
    ['B-702', '75.00', '75.00', '0.00', 'Reconciled'],
  ],
  patients: [
    ['Patient number', 'Name', 'Status'],
    ['P-101', 'Sample patient A', 'Active'],
    ['P-102', 'Sample patient B', 'Archived'],
  ],
  doctors: [
    ['Doctor', 'Department', 'Availability'],
    ['Doctor A', 'General medicine', 'Available'],
    ['Doctor B', 'Cardiology', 'On leave'],
  ],
  appointments: [
    ['Time', 'Patient', 'Doctor', 'Status'],
    ['09:00', 'P-101', 'Doctor A', 'Checked in'],
    ['10:30', 'P-103', 'Doctor A', 'Booked'],
  ],
  'medical-records': [
    ['Encounter', 'Patient', 'Author', 'Status'],
    ['E-201', 'P-101', 'Doctor A', 'Draft'],
    ['E-202', 'P-103', 'Doctor B', 'Signed'],
  ],
  'lab-orders': [
    ['Order', 'Test', 'Status'],
    ['L-301', 'Blood count', 'Requested'],
    ['L-302', 'Lipid panel', 'Processing'],
  ],
  prescriptions: [
    ['Prescription', 'Prescriber', 'Status'],
    ['RX-401', 'Doctor A', 'Draft'],
    ['RX-402', 'Doctor B', 'Signed'],
  ],
  medicines: [
    ['SKU', 'Medicine', 'Available units', 'Stock'],
    ['M-501', 'Sample tablet A', '120', 'In stock'],
    ['M-502', 'Sample capsule B', '0', 'Out of stock'],
  ],
  wards: [
    ['Ward', 'Available beds', 'Status'],
    ['East', '4', 'Active'],
    ['West', '2', 'Active'],
  ],
  nurses: [
    ['Nurse', 'Ward', 'Status'],
    ['Nurse A', 'East', 'On shift'],
    ['Nurse B', 'West', 'Off duty'],
  ],
  surgeries: [
    ['Theatre', 'Start', 'End', 'Status'],
    ['Room A', '09:00', '10:00', 'Confirmed'],
    ['Room B', '11:00', '12:30', 'Scheduled'],
  ],
  'emergency-cases': [
    ['Case', 'Arrival', 'Status'],
    ['EC-601', '08:45', 'Triaged'],
    ['EC-602', '09:20', 'Registered'],
  ],
}
