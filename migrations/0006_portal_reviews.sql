-- Synthetic workflow annotations; never modify the reconciliation finding itself.
CREATE TABLE finding_reviews(
 id INTEGER PRIMARY KEY, tenant_id TEXT NOT NULL, run_id TEXT NOT NULL, issue_id TEXT NOT NULL,
 actor_id TEXT NOT NULL, state TEXT NOT NULL CHECK(state IN ('reviewed','needs_evidence','reopened')),
 created_ms INTEGER NOT NULL,
 FOREIGN KEY(tenant_id,run_id,issue_id) REFERENCES reconciliation_findings(tenant_id,run_id,issue_id),
 FOREIGN KEY(tenant_id,actor_id) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE INDEX review_scope ON finding_reviews(tenant_id,run_id,issue_id,id);
CREATE TRIGGER finding_reviews_no_update BEFORE UPDATE ON finding_reviews BEGIN SELECT RAISE(ABORT,'Review events append only'); END;
CREATE TRIGGER finding_reviews_no_delete BEFORE DELETE ON finding_reviews BEGIN SELECT RAISE(ABORT,'Review events append only'); END;
