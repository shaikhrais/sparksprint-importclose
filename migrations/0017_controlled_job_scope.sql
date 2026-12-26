-- A one-time controlled fixture job is explicitly bound to an immutable intake event.
CREATE TABLE controlled_job_scopes(
 tenant_id TEXT NOT NULL, job_id INTEGER NOT NULL,
 onboarding_version INTEGER NOT NULL CHECK(onboarding_version>0),
 scope_sha TEXT NOT NULL CHECK(length(scope_sha)=64),
 intake_sha TEXT NOT NULL CHECK(length(intake_sha)=64),
 expires_ms INTEGER NOT NULL CHECK(expires_ms>=0),
 fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64),
 PRIMARY KEY(tenant_id,job_id),
 FOREIGN KEY(tenant_id,job_id) REFERENCES reconcile_jobs(tenant_id,id),
 FOREIGN KEY(tenant_id,onboarding_version) REFERENCES onboarding_events(tenant_id,version)
) STRICT;
CREATE TRIGGER controlled_job_scope_valid BEFORE INSERT ON controlled_job_scopes WHEN
 NOT EXISTS(SELECT 1 FROM controlled_portal_mode) OR NOT EXISTS(
  SELECT 1 FROM reconcile_jobs j JOIN onboarding_events e ON e.tenant_id=j.tenant_id
  WHERE j.tenant_id=NEW.tenant_id AND j.id=NEW.job_id AND j.schedule_version IS NULL
  AND e.version=NEW.onboarding_version AND e.state='intake_verified'
  AND e.version=(SELECT max(x.version) FROM onboarding_events x WHERE x.tenant_id=e.tenant_id)
  AND e.scope_sha=NEW.scope_sha AND e.intake_sha=NEW.intake_sha AND e.expires_ms=NEW.expires_ms
  AND j.created_ms>=e.created_ms AND j.created_ms<e.expires_ms AND j.due_ms>=e.created_ms AND j.due_ms<e.expires_ms)
 BEGIN SELECT RAISE(ABORT,'Invalid controlled job scope'); END;
CREATE TRIGGER controlled_job_scope_no_update BEFORE UPDATE ON controlled_job_scopes BEGIN SELECT RAISE(ABORT,'Controlled job scope append only'); END;
CREATE TRIGGER controlled_job_scope_no_delete BEFORE DELETE ON controlled_job_scopes BEGIN SELECT RAISE(ABORT,'Controlled job scope append only'); END;
