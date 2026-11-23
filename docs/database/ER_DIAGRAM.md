# StudSRM Phase 1 — Entity-Relationship Diagram & Schema Reference

## Normalized PostgreSQL ER Diagram (22 Tables)

```mermaid
erDiagram
    users ||--o{ user_roles : "has"
    roles ||--o{ user_roles : "assigned_to"
    users ||--o{ verification_tokens : "issues"
    users ||--o{ refresh_tokens : "holds"
    users ||--o| students : "authenticates"
    users ||--o| faculty : "authenticates"
    users ||--o{ audit_logs : "performs"
    users ||--o{ notifications : "receives"

    departments ||--o{ programmes : "offers"
    departments ||--o{ batches : "owns"
    departments ||--o{ faculty : "employs"
    programmes ||--o{ batches : "runs"
    batches ||--o{ semesters : "progresses"
    batches ||--o{ sections : "divides_into"
    semesters ||--o{ sections : "current_term"

    faculty ||--o{ mentor_assignments : "mentors"
    sections ||--o{ mentor_assignments : "assigned_mentor"
    faculty ||--o{ faculty_assignments : "teaches"
    sections ||--o{ faculty_assignments : "assigned_faculty"

    departments ||--o{ students : "enrolls"
    programmes ||--o{ students : "enrolls"
    batches ||--o{ students : "cohort"
    semesters ||--o{ students : "active_sem"
    sections ||--o{ students : "class"
    faculty ||--o{ students : "primary_mentor"

    import_jobs ||--o{ import_job_errors : "records"
    import_jobs ||--o{ students : "provisioned_from"

    student_custom_fields ||--o{ student_custom_field_values : "defines"
    students ||--o{ student_custom_field_values : "stores"
    students ||--o{ change_requests : "subject_of"
```

## Key Data Integrity Guarantees
1. **Permanent Student Key**: `students.register_number` has a `UNIQUE` index (`uq_students_register_number`) and is immutable for students and mentors.
2. **Institutional Email Convention**: Auto-proposed as `{REGISTER_NUMBER}ist@gmail.com` with case-insensitive uniqueness enforced across both `users.email` and `students.institutional_email`.
3. **Non-Destructive Custom Fields**: `student_custom_field_values.custom_field_id` uses `ON DELETE RESTRICT` so historical custom attributes are never silently lost; fields are deactivated (`is_active = false`) instead of deleted.
4. **Controlled Import Rollback**: `students.import_job_id` links every imported student to its originating `import_jobs.id`. Rollback is permitted only if zero students from that batch have verified their email or transitioned to `ACTIVE`.
5. **Audit Immutability**: `audit_logs` stores `before_state` and `after_state` JSONB snapshots with sensitive fields (`password`, `passwordHash`, `tokenHash`) automatically stripped before persistence.
