# StudSRM 2.0 — Backup & Disaster Recovery Plan (Stage 11)

## 1. Scope of Recoverable Assets

All stateful StudSRM 2.0 data is consolidated into PostgreSQL (simplifying point-in-time consistency):
1. **Primary Relational Data (64 PostgreSQL Tables):** Users, roles, students, custom fields, attendance sessions/records, internal marks, semester results, SGPA/CGPA snapshots, OD applications/approvals, internships, certifications, service requests, Smart Query history, placement criteria, and audit logs.
2. **Private Supporting Documents & Generated Reports:** Currently stored atomically inside PostgreSQL (`od_attachments.content_base64`, `student_service_documents.content_base64`, `generated_reports.content_base64`), guaranteeing transactional backup parity with metadata records. *(If migrated to Cloud Storage/S3 in future, enable bucket versioning + cross-region replication.)*
3. **Configuration & Secrets:** Environment variables and secrets managed externally in Cloud Secret Manager (or encrypted `.env` vault), backed up independently from database dumps.

---

## 2. Backup Schedule & Retention Targets

| Target | Managed Cloud SQL (Recommended) | Self-Hosted Docker PostgreSQL |
|---|---|---|
| **Automated Full Backups** | Daily automated backups (02:00 IST), retained 30 days | Nightly `pg_dump -Fc` cron job encrypted via GPG/KMS, uploaded to off-host object storage, retained 30 days |
| **Point-in-Time Recovery (PITR)** | WAL archiving enabled (7-day continuous PITR window) | Continuous WAL archiving (`archive_mode=on`) to S3/GCS |
| **Pre-Release Snapshots** | Mandatory on-demand backup before any schema migration | Mandatory `pg_dump -Fc` before `docker compose up` upgrade |
| **Target RPO / RTO** | RPO <= 5 minutes (PITR) · RTO <= 30 minutes | RPO <= 24 hours (nightly dump) · RTO <= 45 minutes |

---

## 3. Logical Backup Command (Self-Hosted / Pre-Migration)

```bash
# Create compressed, verifiable custom-format PostgreSQL dump
TIMESTAMP=$(date -u +"%Y%m%dT%H%M%SZ")
docker compose exec -T postgres pg_dump \
  -U "${SQL_USER:-studsrm_admin}" \
  -d "${SQL_DB_NAME:-studsrm}" \
  -Fc --no-owner --no-acl > "studsrm_backup_${TIMESTAMP}.dump"

# Generate SHA-256 integrity checksum
sha256sum "studsrm_backup_${TIMESTAMP}.dump" > "studsrm_backup_${TIMESTAMP}.dump.sha256"
```

---

## 4. Verified Restoration Procedure

> **Rule:** Always test restoration into a **staging / clone database** first before cutting over production traffic. Never drop a live production database without an immutable verified backup.

### Option A — Cloud SQL Point-in-Time Recovery (PITR)
1. Identify the exact UTC timestamp immediately prior to the incident from `audit_logs`.
2. Create a PITR clone instance in Cloud SQL (`asia-south1`) at that timestamp:
   ```bash
   gcloud sql instances clone <prod-instance> <recovery-instance> \
     --point-in-time="2026-11-23T10:30:00.000Z"
   ```
3. Run post-restore integrity checks against the clone:
   - Verify 64 base tables exist (`information_schema.tables`).
   - Verify `COUNT(*) = COUNT(DISTINCT register_number)` on `students`.
   - Verify `0` duplicate `(student_id, session_id)` pairs in `attendance_records`.
   - Verify latest expected rows in `audit_logs`, `attendance_records`, and `semester_results`.
4. Update application `SQL_HOST` secret to point to the verified recovery instance and restart/roll out the app container.

### Option B — Logical Dump Restore (`pg_restore`)
```bash
# 1. Verify checksum
sha256sum -c studsrm_backup_<timestamp>.dump.sha256

# 2. Restore into a clean target database
createdb -h "$SQL_HOST" -U "$SQL_ADMIN_USER" studsrm_restore
pg_restore -h "$SQL_HOST" -U "$SQL_ADMIN_USER" -d studsrm_restore \
  --single-transaction --exit-on-error studsrm_backup_<timestamp>.dump
```

---

## 5. Quarterly Restore Drill Checklist
- [ ] Restore latest automated backup into an isolated staging database.
- [ ] Verify row counts across all 5 phase table groups (`students`, `attendance_records`, `internal_marks`, `semester_results`, `od_applications`, `generated_reports`).
- [ ] Verify `GET /api/v1/health/database` returns `UP` and login/dashboard queries succeed.
- [ ] Record actual drill RTO duration and sign off in operations log.
