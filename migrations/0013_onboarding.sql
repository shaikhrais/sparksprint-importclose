-- W24 local-only versioned consent and evidence receipt. No real customer details.
CREATE TABLE onboarding_events(
 tenant_id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0),
 state TEXT NOT NULL CHECK(state IN ('proposed','authorized','accepted','intake_verified','revoked')),
 actor_id TEXT NOT NULL, created_ms INTEGER NOT NULL CHECK(created_ms>=0),
 expires_ms INTEGER NOT NULL CHECK(expires_ms>=0), scope_sha TEXT NOT NULL CHECK(length(scope_sha)=64),
 intake_sha TEXT CHECK(intake_sha IS NULL OR length(intake_sha)=64),
 PRIMARY KEY(tenant_id,version),
 FOREIGN KEY(tenant_id,actor_id) REFERENCES memberships(tenant_id,user_id),
 CHECK((state='intake_verified')=(intake_sha IS NOT NULL))
) STRICT;
CREATE TRIGGER onboarding_version BEFORE INSERT ON onboarding_events
 WHEN NEW.version!=COALESCE((SELECT max(version)+1 FROM onboarding_events WHERE tenant_id=NEW.tenant_id),1)
 BEGIN SELECT RAISE(ABORT,'Onboarding version conflict'); END;
CREATE TRIGGER onboarding_no_update BEFORE UPDATE ON onboarding_events BEGIN SELECT RAISE(ABORT,'Onboarding events append only'); END;
CREATE TRIGGER onboarding_no_delete BEFORE DELETE ON onboarding_events BEGIN SELECT RAISE(ABORT,'Onboarding events append only'); END;
