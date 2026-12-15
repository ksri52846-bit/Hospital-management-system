# Module 02 · Patient Registry, Doctor Directory and Appointments

Blueprint references: §§2.03–2.05, 5, 7–10 in the [CarePlus technical blueprint](../../CarePlus_Project_Documentation.pdf). Shared conventions and role matrix are in the [module overview](MODULE_OVERVIEW.md).

## Purpose and boundaries

Own the patient registry, doctors’ profiles and available slots, and the appointment lifecycle. The patient record anchors clinical and operational references. Module 05 owns admissions, Module 03 owns encounter notes and Module 07 owns bills.

## Functionalities and workflow

- **Patient Management.** Register, validate identity and assign a unique patient number. Search, edit demographics, verify contact changes, show scoped admission history and archive. Link encounters by patient ID. Preserve historical references.
- **Doctor Management.** Manage profiles, specialties, availability and schedules. Create a profile, publish slots and update availability. Prevent overlapping slots and retain referenced doctors.
- **Appointment Management.** Select an authorized patient and future slot, book transactionally, reschedule or cancel, check in and complete. A reschedule must leave a consistent original or replacement booking. A bookable slot can have one active appointment.

## Inputs, outputs and API requirements


Each resource below keeps its own five primary routes. List filters and response envelopes follow the [shared REST contract](MODULE_OVERVIEW.md#shared-rest-contract). Read and update results use the owning resource’s scoped projection.

| Method and relative path | Input | Output |
| --- | --- | --- |
| `GET /patients` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /patients/:id` | Resource UUID | Scoped record |
| `POST /patients` | Validated registration and demographics | 201 scoped record |
| `PATCH /patients/:id` | Allowed demographic fields and version | Updated scoped record |
| `POST /patients/:id/actions` | Allowlisted archive action, version and reason where required | Scoped workflow result |
| `GET /doctors` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /doctors/:id` | Resource UUID | Scoped record |
| `POST /doctors` | Validated profile and specialty | 201 scoped record |
| `PATCH /doctors/:id` | Allowed profile and availability fields and version | Updated scoped record |
| `POST /doctors/:id/actions` | Allowlisted doctor workflow action, version and reason where required | Scoped workflow result |
| `GET /appointments` | Pagination, search, status and applicable filters | Scoped list and total |
| `GET /appointments/:id` | Resource UUID | Scoped record |
| `POST /appointments` | Authorized patientId and slotId | 201 scoped record |
| `PATCH /appointments/:id` | Allowed booking fields and version | Updated scoped record |
| `POST /appointments/:id/actions` | Allowlisted reschedule, cancellation, check-in or completion, version and reason where required | Scoped workflow result |


`GET /doctors/:id/slots` returns scoped availability. `POST /doctors/:id/slots` accepts startsAt and endsAt for an authorized admin and publishes a validated slot. The blueprint booking example accepts patientId and slotId, returns 201 with id, status `booked` and version, and returns 409 `SLOT_UNAVAILABLE` for a conflicting slot.

## Database requirements

- `patients`: optional unique user FK, unique patient_no, full_name, nullable birth_date, gender, phone and archived_at.
- `doctors`: unique user FK and registration_no, specialty and availability. `doctor_slots`: doctor FK, start/end instants and status. Check time ordering and prevent overlaps.
- `appointments`: patient and slot FKs, status and nullable reason. Index slot/status and use a partial unique slot index for `booked` and `checked_in`. Keep historical FKs restricted.

## Frontend requirements

Patient total/admitted/discharged cards, search, patient list, registration, demographics, and admission history. Doctor total/available/on-leave cards, directory and scheduling controls. Appointment today/upcoming/completed cards, appointment table and allowed booking actions. Refresh available slots on conflict and render scoped live counts.

## Backend and security requirements

Lock the slot and recheck scope, patient and doctor availability inside the transaction before inserting. Validate future dates, applicable versions and allowed transitions. Coordinate slot changes through the doctor service. Apply minimum demographic fields, verified contacts, scoped list totals and audited changes. Keep reception to registration/scheduling and limited fields, clinicians/nurses to their care scope and patients to own records and permitted bookings. Use the matrix for doctor directory and oversight reads.

## Dependencies and verification

Module 01 provides user IDs and security. Module 05 provides admission-history projections and assigned-ward context once available. Consume those through a read interface or composed query. Modules 03, 05, 06 and 07 use patient and/or scheduling references. Verify duplicate identifiers, invalid birth dates, unauthorized lookups, overlapping slots, unavailable doctors, concurrent booking, stale updates, cancellation and patient self access.

The blueprint does not define a standalone admission-history route or contact-verification contract. Resolve the approved interface and precise patient write grants before implementing those details.

## Implementation readiness

Use the [Module 02 engineering skill](../../skills/patient-scheduling/SKILL.md) and [strict constraints](../../CONSTRAINTS.md). Record owner decisions for the exact action and field grants, editable booking fields, availability changes that affect existing bookings, and the definitions of dashboard counts and reporting windows. Resolve the contact-verification workflow and admission-history projection before exposing either. Where assignment scope depends on Module 05, require that scope input before returning the affected records.

## Implemented behavior

The Scheduling dashboard shows Add doctor, Add patient and Add appointment with the corresponding read and create permissions. Patients load 20 authorized rows per page and Doctors load 50. Clearing a search restores the status-filtered list. Creation resets the filters and marks the new row. Appointment selection is independent. Patient View displays the same authorized fields as the current list row.

For the local development fixtures only, set SYNTHETIC_SEED=yes and run `npm.cmd run seed:demo -w backend -- --patients` after the operations seed. CAREPLUS_PATIENTS_V1 replaces five untouched, audit-linked provisional identities with registered identities and adds five registrations. The transaction keeps patient UUIDs, creation times and emergency links intact. Repeat runs leave the data unchanged. The registry has no blood group column. The UI omits missing fields and never derives a blood group.

GET /patients includes registeredAt from created_at for the demographic projection only. Age uses birthDate and the India calendar date. The limited projection retains number, name and archive state. Blood group has no registry field. GET /doctors includes doctorName from the linked user's full_name and supports search by name, registration or specialty. Specialty identifies the department. Neither list changes grants, write payloads, audit handling or lock order.

For local synthetic development with SYNTHETIC_SEED=yes, run `npm.cmd run seed:demo -w backend -- --doctors`. The dedicated CAREPLUS_DIRECTORY_V1 marker and account lock protect repeat runs. This transaction adds ten Doctor identities and profiles without creating patients, appointments or slots.

- Receptionists can register patients, edit permitted demographics, and manage booking, rescheduling, cancellation, and check-in. An intake phone number is demographic information only and carries no verification status. Hospital Administrator and Billing Staff patient reads return a limited projection. The patient self projection uses an existing account linkage. Patient account provisioning and contact changes remain closed until their contracts are approved.
- Hospital Administrators create and update doctor profiles, publish slots, and deactivate doctors. Unavailability and deactivation reject changes while affected active appointments extend into the future. Adjacent published slots are allowed.
- Appointment rescheduling creates a replacement and cancels the original in one transaction. Reception and linked patients can reschedule or cancel booked appointments in their scope. The doctor assigned through the slot can complete checked-in bookings. Appointment PATCH and patient archive stay denied under the seeded role policy pending precise grants and editable fields.
- List pagination totals reflect search and status filters. Summary counts reflect the caller's scope across pages. Today counts noncancelled appointments starting on the configured hospital date. Upcoming counts future booked appointments, and completed counts completed appointments. Module 05 supplies admission history and admitted/discharged counts when its scoped interface is approved.
- Scheduling writes acquire the Module 01 account-change transaction lock before locking actor and domain rows. This serializes local scheduling writes with staff lifecycle changes. Booking then locks the patient, doctor, and slot. Database constraints provide a separate guard for duplicate claims and overlapping slots. Required write audit records commit with the workflow.

Migration 015 allows Main Admin to create patients, doctor profiles, slots and appointments. Patient lists show number, name and archive state. Appointment lists include patient name and ID for booking. Doctor and nurse account selectors require users.read. Booking retains patient, doctor and slot locks and the active-slot uniqueness constraint.
