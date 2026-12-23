PRAGMA foreign_keys=ON;
-- Local foundation only. D1 remote compatibility and security acceptance are pending.
CREATE TABLE tenants (
 id TEXT PRIMARY KEY, label TEXT NOT NULL, fixture_only INTEGER NOT NULL CHECK(fixture_only=1),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
) STRICT;
CREATE TABLE users (id TEXT PRIMARY KEY, enabled INTEGER NOT NULL CHECK(enabled IN (0,1))) STRICT;
CREATE TABLE memberships (
 tenant_id TEXT NOT NULL REFERENCES tenants(id), user_id TEXT NOT NULL REFERENCES users(id),
 role TEXT NOT NULL CHECK(role IN ('customer_admin','analyst','warehouse','supplier','finance','customs_reviewer')),
 enabled INTEGER NOT NULL CHECK(enabled IN (0,1)), PRIMARY KEY(tenant_id,user_id)
) STRICT;
CREATE TABLE source_files(
 tenant_id TEXT NOT NULL REFERENCES tenants(id), id TEXT NOT NULL, dataset TEXT NOT NULL,
 sha256 TEXT NOT NULL CHECK(length(sha256)=64), row_count INTEGER NOT NULL CHECK(row_count>=0),
 stage TEXT NOT NULL CHECK(stage IN ('synthetic_verified','quarantined','normalized','rejected')),
 created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,dataset,sha256)
) STRICT;
CREATE TABLE canonical_rows(
 tenant_id TEXT NOT NULL, dataset TEXT NOT NULL, row_key TEXT NOT NULL, source_id TEXT NOT NULL,
 source_row INTEGER NOT NULL CHECK(source_row>0),
 revision INTEGER NOT NULL CHECK(revision>0), body TEXT NOT NULL CHECK(json_valid(body)),
 PRIMARY KEY(tenant_id,dataset,row_key,revision),
 FOREIGN KEY(tenant_id,source_id) REFERENCES source_files(tenant_id,id),
 UNIQUE(tenant_id,source_id,source_row)
) STRICT;
CREATE TABLE audit_events(
 id INTEGER PRIMARY KEY, tenant_id TEXT NOT NULL, actor_id TEXT NOT NULL, operation TEXT NOT NULL,
 target_dataset TEXT, target_id TEXT, outcome TEXT NOT NULL CHECK(outcome IN ('allowed','denied')),
 occurred_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
 FOREIGN KEY(tenant_id,actor_id) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE INDEX canonical_tenant_dataset ON canonical_rows(tenant_id,dataset,row_key);
CREATE INDEX audit_tenant_time ON audit_events(tenant_id,occurred_at,id);
CREATE TRIGGER audit_no_update BEFORE UPDATE ON audit_events BEGIN SELECT RAISE(ABORT,'Audit events append only'); END;
CREATE TRIGGER audit_no_delete BEFORE DELETE ON audit_events BEGIN SELECT RAISE(ABORT,'Audit events append only'); END;
