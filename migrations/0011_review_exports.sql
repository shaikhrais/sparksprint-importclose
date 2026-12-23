-- W21 explicit, immutable release of a redacted customer-facing evidence snapshot.
CREATE TABLE review_exports(
 id INTEGER PRIMARY KEY,
 tenant_id TEXT NOT NULL,
 publication_id INTEGER NOT NULL,
 snapshot_json TEXT NOT NULL CHECK(json_valid(snapshot_json) AND length(snapshot_json)<=1048576),
 snapshot_sha TEXT NOT NULL CHECK(length(snapshot_sha)=64),
 refs_json TEXT NOT NULL CHECK(json_valid(refs_json) AND length(refs_json)<=1048576),
 approval_sha TEXT NOT NULL CHECK(length(approval_sha)=64),
 released_by TEXT NOT NULL,
 created_ms INTEGER NOT NULL CHECK(created_ms>=0),
 UNIQUE(tenant_id,id),UNIQUE(tenant_id,publication_id,approval_sha),
 FOREIGN KEY(tenant_id,publication_id) REFERENCES exception_publications(tenant_id,publication_id),
 FOREIGN KEY(tenant_id,released_by) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE INDEX review_export_scope ON review_exports(tenant_id,id);
CREATE TABLE review_export_receipts(
 tenant_id TEXT NOT NULL, export_id INTEGER NOT NULL, actor_id TEXT NOT NULL,
 snapshot_sha TEXT NOT NULL CHECK(length(snapshot_sha)=64), created_ms INTEGER NOT NULL CHECK(created_ms>=0),
 PRIMARY KEY(tenant_id,export_id),
 FOREIGN KEY(tenant_id,export_id) REFERENCES review_exports(tenant_id,id),
 FOREIGN KEY(tenant_id,actor_id) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE TRIGGER review_export_current_publication BEFORE INSERT ON review_exports WHEN NEW.publication_id!=(
 SELECT max(id) FROM portal_publications WHERE tenant_id=NEW.tenant_id
) BEGIN SELECT RAISE(ABORT,'Cannot release superseded publication'); END;
CREATE TRIGGER review_export_receipt_digest BEFORE INSERT ON review_export_receipts WHEN NOT EXISTS(
 SELECT 1 FROM review_exports WHERE tenant_id=NEW.tenant_id AND id=NEW.export_id AND snapshot_sha=NEW.snapshot_sha
) BEGIN SELECT RAISE(ABORT,'Invalid release receipt digest'); END;
CREATE TRIGGER review_export_no_update BEFORE UPDATE ON review_exports BEGIN SELECT RAISE(ABORT,'Review export append only'); END;
CREATE TRIGGER review_export_no_delete BEFORE DELETE ON review_exports BEGIN SELECT RAISE(ABORT,'Review export append only'); END;
CREATE TRIGGER review_receipt_no_update BEFORE UPDATE ON review_export_receipts BEGIN SELECT RAISE(ABORT,'Review receipt append only'); END;
CREATE TRIGGER review_receipt_no_delete BEFORE DELETE ON review_export_receipts BEGIN SELECT RAISE(ABORT,'Review receipt append only'); END;
