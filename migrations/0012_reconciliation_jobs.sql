-- W22 local-only append-only schedule versions, pinned source snapshots and leased job attempts.
CREATE TABLE reconcile_job_schedules(
 tenant_id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0), enabled INTEGER NOT NULL CHECK(enabled IN (0,1)),
 mode TEXT NOT NULL CHECK(mode IN ('dry_run','publish_sample')), interval_minutes INTEGER NOT NULL CHECK(interval_minutes IN (60,1440)),
 first_due_ms INTEGER NOT NULL CHECK(first_due_ms>=0), created_by TEXT NOT NULL, created_ms INTEGER NOT NULL CHECK(created_ms>=0),
 PRIMARY KEY(tenant_id,version), FOREIGN KEY(tenant_id,created_by) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE TABLE reconcile_jobs(
 id INTEGER PRIMARY KEY, tenant_id TEXT NOT NULL, request_key TEXT NOT NULL CHECK(length(request_key)<=80),
 mode TEXT NOT NULL CHECK(mode IN ('dry_run','publish_sample')), as_of TEXT NOT NULL, due_ms INTEGER NOT NULL CHECK(due_ms>=0),
 source_refs_json TEXT NOT NULL CHECK(json_valid(source_refs_json) AND length(source_refs_json)<=1048576),
 source_sha TEXT NOT NULL CHECK(length(source_sha)=64),
 schedule_version INTEGER, skipped_slots INTEGER NOT NULL CHECK(skipped_slots>=0), created_by TEXT NOT NULL, created_ms INTEGER NOT NULL CHECK(created_ms>=0),
 UNIQUE(tenant_id,id), UNIQUE(tenant_id,request_key), UNIQUE(tenant_id,schedule_version,due_ms),
 FOREIGN KEY(tenant_id,created_by) REFERENCES memberships(tenant_id,user_id),
 FOREIGN KEY(tenant_id,schedule_version) REFERENCES reconcile_job_schedules(tenant_id,version),
 CHECK(schedule_version IS NOT NULL OR skipped_slots=0)
) STRICT;
CREATE TABLE reconcile_job_events(
 tenant_id TEXT NOT NULL, job_id INTEGER NOT NULL, version INTEGER NOT NULL CHECK(version>0),
 state TEXT NOT NULL CHECK(state IN ('queued','running','retry_wait','succeeded','failed','cancelled')),
 attempt INTEGER NOT NULL CHECK(attempt BETWEEN 0 AND 3), created_ms INTEGER NOT NULL CHECK(created_ms>=0),
 available_ms INTEGER, lease_until_ms INTEGER,
 error_code TEXT CHECK(error_code IN ('PROCESSING_ERROR','LEASE_EXPIRED','STALE_SOURCE_SNAPSHOT','STALE_REPORT_DATE','SOURCE_NOT_READY','AUTHORIZATION_REVOKED')),
 candidate_count INTEGER CHECK(candidate_count>=0), publication_id INTEGER REFERENCES portal_publications(id),
 PRIMARY KEY(tenant_id,job_id,version), FOREIGN KEY(tenant_id,job_id) REFERENCES reconcile_jobs(tenant_id,id),
 CHECK((state IN ('queued','retry_wait'))=(available_ms IS NOT NULL)),
 CHECK((state='running')=(lease_until_ms IS NOT NULL)),
 CHECK((state IN ('retry_wait','failed'))=(error_code IS NOT NULL)),
 CHECK((state='succeeded')=(candidate_count IS NOT NULL)),
 CHECK(publication_id IS NULL OR state='succeeded')
) STRICT;
CREATE INDEX reconcile_jobs_due ON reconcile_jobs(tenant_id,due_ms,id);
CREATE TRIGGER reconcile_schedule_version BEFORE INSERT ON reconcile_job_schedules WHEN NEW.version!=COALESCE((SELECT max(version)+1 FROM reconcile_job_schedules WHERE tenant_id=NEW.tenant_id),1)
 BEGIN SELECT RAISE(ABORT,'Schedule version conflict'); END;
CREATE TRIGGER reconcile_job_version BEFORE INSERT ON reconcile_job_events WHEN NEW.version!=COALESCE((SELECT max(version)+1 FROM reconcile_job_events WHERE tenant_id=NEW.tenant_id AND job_id=NEW.job_id),1)
 BEGIN SELECT RAISE(ABORT,'Job version conflict'); END;
CREATE TRIGGER reconcile_job_publication_scope BEFORE INSERT ON reconcile_job_events WHEN
 (NEW.state='succeeded' AND (SELECT mode FROM reconcile_jobs WHERE tenant_id=NEW.tenant_id AND id=NEW.job_id)='publish_sample' AND NEW.publication_id IS NULL)
 OR (NEW.publication_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM portal_publications p JOIN reconcile_jobs j ON j.tenant_id=p.tenant_id AND j.as_of=p.as_of WHERE p.id=NEW.publication_id AND j.tenant_id=NEW.tenant_id AND j.id=NEW.job_id AND j.mode='publish_sample'))
 BEGIN SELECT RAISE(ABORT,'Invalid job publication'); END;
CREATE TRIGGER reconcile_job_schedules_no_update BEFORE UPDATE ON reconcile_job_schedules BEGIN SELECT RAISE(ABORT,'Job journal append only'); END;
CREATE TRIGGER reconcile_job_schedules_no_delete BEFORE DELETE ON reconcile_job_schedules BEGIN SELECT RAISE(ABORT,'Job journal append only'); END;
CREATE TRIGGER reconcile_jobs_no_update BEFORE UPDATE ON reconcile_jobs BEGIN SELECT RAISE(ABORT,'Job journal append only'); END;
CREATE TRIGGER reconcile_jobs_no_delete BEFORE DELETE ON reconcile_jobs BEGIN SELECT RAISE(ABORT,'Job journal append only'); END;
CREATE TRIGGER reconcile_job_events_no_update BEFORE UPDATE ON reconcile_job_events BEGIN SELECT RAISE(ABORT,'Job journal append only'); END;
CREATE TRIGGER reconcile_job_events_no_delete BEFORE DELETE ON reconcile_job_events BEGIN SELECT RAISE(ABORT,'Job journal append only'); END;
