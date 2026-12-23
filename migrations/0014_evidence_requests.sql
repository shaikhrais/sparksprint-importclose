-- W09.B: immutable synthetic customer requests and append-only replies.
CREATE TABLE evidence_requests(
 tenant_id TEXT NOT NULL,id TEXT NOT NULL,issue_id TEXT NOT NULL,exception_version INTEGER NOT NULL,
 dataset TEXT NOT NULL,kind TEXT NOT NULL CHECK(kind IN ('confirm_record','explain_discrepancy')),
 created_by TEXT NOT NULL,created_ms INTEGER NOT NULL CHECK(created_ms>=0),
 PRIMARY KEY(tenant_id,id),
 FOREIGN KEY(tenant_id,issue_id,exception_version) REFERENCES exception_events(tenant_id,issue_id,version),
 FOREIGN KEY(tenant_id,created_by) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE INDEX evidence_requests_tenant ON evidence_requests(tenant_id,created_ms,id);
CREATE TABLE evidence_request_events(
 tenant_id TEXT NOT NULL,request_id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),
 state TEXT NOT NULL CHECK(state IN ('requested','responded','closed','cancelled')),
 response TEXT CHECK(response IN ('matches_sample','correction_needed','unavailable')),
 actor_id TEXT NOT NULL,created_ms INTEGER NOT NULL CHECK(created_ms>=0),
 PRIMARY KEY(tenant_id,request_id,version),
 FOREIGN KEY(tenant_id,request_id) REFERENCES evidence_requests(tenant_id,id),
 FOREIGN KEY(tenant_id,actor_id) REFERENCES memberships(tenant_id,user_id),
 CHECK((state='responded')=(response IS NOT NULL))
) STRICT;
CREATE TRIGGER evidence_request_version BEFORE INSERT ON evidence_request_events
 WHEN NEW.version!=COALESCE((SELECT max(version)+1 FROM evidence_request_events WHERE tenant_id=NEW.tenant_id AND request_id=NEW.request_id),1)
 BEGIN SELECT RAISE(ABORT,'Request version conflict'); END;
CREATE TRIGGER evidence_requests_no_update BEFORE UPDATE ON evidence_requests BEGIN SELECT RAISE(ABORT,'Evidence requests append only'); END;
CREATE TRIGGER evidence_requests_no_delete BEFORE DELETE ON evidence_requests BEGIN SELECT RAISE(ABORT,'Evidence requests append only'); END;
CREATE TRIGGER evidence_request_events_no_update BEFORE UPDATE ON evidence_request_events BEGIN SELECT RAISE(ABORT,'Evidence request events append only'); END;
CREATE TRIGGER evidence_request_events_no_delete BEFORE DELETE ON evidence_request_events BEGIN SELECT RAISE(ABORT,'Evidence request events append only'); END;
