-- Local synthetic portal provenance. Publication is append-only and tenant-scoped.
CREATE TABLE portal_fixture_instance(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1), fixture_only INTEGER NOT NULL CHECK(fixture_only=1)
) STRICT;
CREATE TABLE portal_publications(
 id INTEGER PRIMARY KEY, tenant_id TEXT NOT NULL, as_of TEXT NOT NULL,
 procurement_id TEXT NOT NULL, operations_id TEXT NOT NULL, customs_finance_id TEXT NOT NULL, cost_audit_id TEXT NOT NULL,
 published_by TEXT NOT NULL, created_ms INTEGER NOT NULL,
 FOREIGN KEY(tenant_id,procurement_id) REFERENCES reconciliation_runs(tenant_id,id),
 FOREIGN KEY(tenant_id,operations_id) REFERENCES reconciliation_runs(tenant_id,id),
 FOREIGN KEY(tenant_id,customs_finance_id) REFERENCES reconciliation_runs(tenant_id,id),
 FOREIGN KEY(tenant_id,cost_audit_id) REFERENCES reconciliation_runs(tenant_id,id),
 FOREIGN KEY(tenant_id,published_by) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE INDEX publication_scope ON portal_publications(tenant_id,id);
CREATE TRIGGER publication_groups BEFORE INSERT ON portal_publications WHEN
 NOT EXISTS(SELECT 1 FROM reconciliation_runs WHERE tenant_id=NEW.tenant_id AND id=NEW.procurement_id AND rule_group='procurement' AND as_of=NEW.as_of)
 OR NOT EXISTS(SELECT 1 FROM reconciliation_runs WHERE tenant_id=NEW.tenant_id AND id=NEW.operations_id AND rule_group='operations' AND as_of=NEW.as_of)
 OR NOT EXISTS(SELECT 1 FROM reconciliation_runs WHERE tenant_id=NEW.tenant_id AND id=NEW.customs_finance_id AND rule_group='customs_finance' AND as_of=NEW.as_of)
 OR NOT EXISTS(SELECT 1 FROM reconciliation_runs WHERE tenant_id=NEW.tenant_id AND id=NEW.cost_audit_id AND rule_group='cost_audit' AND as_of=NEW.as_of)
 BEGIN SELECT RAISE(ABORT,'Invalid publication scope'); END;
CREATE TRIGGER publication_no_update BEFORE UPDATE ON portal_publications BEGIN SELECT RAISE(ABORT,'Publication append only'); END;
CREATE TRIGGER publication_no_delete BEFORE DELETE ON portal_publications BEGIN SELECT RAISE(ABORT,'Publication append only'); END;
