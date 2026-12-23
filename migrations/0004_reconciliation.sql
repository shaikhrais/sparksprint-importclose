-- W05 synthetic reconciliation runs. Findings are derived evidence, never external actions.
CREATE TABLE reconciliation_runs(
 tenant_id TEXT NOT NULL, id TEXT NOT NULL, rule_group TEXT NOT NULL,
 rule_version TEXT NOT NULL, as_of TEXT NOT NULL,
 snapshot_sha TEXT NOT NULL CHECK(length(snapshot_sha)=64),
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json)),
 coverage_json TEXT NOT NULL CHECK(json_valid(coverage_json)),
 created_by TEXT NOT NULL, created_ms INTEGER NOT NULL,
 finding_count INTEGER NOT NULL CHECK(finding_count>=0),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,rule_group,rule_version,as_of,snapshot_sha),
 FOREIGN KEY(tenant_id,created_by) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE TABLE reconciliation_findings(
 tenant_id TEXT NOT NULL, run_id TEXT NOT NULL, issue_id TEXT NOT NULL,
 rule_code TEXT NOT NULL, layer TEXT NOT NULL, severity TEXT NOT NULL CHECK(severity IN ('review','high')),
 finding_json TEXT NOT NULL CHECK(json_valid(finding_json)),
 PRIMARY KEY(tenant_id,run_id,issue_id),
 FOREIGN KEY(tenant_id,run_id) REFERENCES reconciliation_runs(tenant_id,id)
) STRICT;
CREATE TRIGGER reconciliation_runs_no_update BEFORE UPDATE ON reconciliation_runs BEGIN SELECT RAISE(ABORT,'Rules runs append only'); END;
CREATE TRIGGER reconciliation_runs_no_delete BEFORE DELETE ON reconciliation_runs BEGIN SELECT RAISE(ABORT,'Rules runs append only'); END;
CREATE TRIGGER reconciliation_findings_no_update BEFORE UPDATE ON reconciliation_findings BEGIN SELECT RAISE(ABORT,'Findings append only'); END;
CREATE TRIGGER reconciliation_findings_no_delete BEFORE DELETE ON reconciliation_findings BEGIN SELECT RAISE(ABORT,'Findings append only'); END;
