-- W20: tenant-scoped, append-only local exception workflow. No notification transport.
CREATE TABLE exception_publications(
 tenant_id TEXT NOT NULL REFERENCES tenants(id), publication_id INTEGER NOT NULL REFERENCES portal_publications(id),
 PRIMARY KEY(tenant_id,publication_id)
) STRICT;
CREATE TRIGGER exception_publication_scope BEFORE INSERT ON exception_publications WHEN NOT EXISTS(
 SELECT 1 FROM portal_publications p WHERE p.id=NEW.publication_id AND p.tenant_id=NEW.tenant_id
) BEGIN SELECT RAISE(ABORT,'Invalid exception publication scope'); END;
CREATE TABLE exception_events(
 tenant_id TEXT NOT NULL, issue_id TEXT NOT NULL, version INTEGER NOT NULL CHECK(version>0),
 publication_id INTEGER NOT NULL, run_id TEXT NOT NULL, finding_sha TEXT NOT NULL CHECK(length(finding_sha)=64),
 event_kind TEXT NOT NULL CHECK(event_kind IN ('opened','relinked','evidence_changed','absent','reappeared','assigned','state_changed')),
 state TEXT NOT NULL CHECK(state IN ('open','in_review','needs_evidence','reviewed','not_in_current_report')),
 reviewer_id TEXT NOT NULL CHECK(reviewer_id IN ('procurement','operations','finance','customs','audit')),
 actor_id TEXT NOT NULL, created_ms INTEGER NOT NULL CHECK(created_ms>=0), due_ms INTEGER NOT NULL CHECK(due_ms>=0),
 PRIMARY KEY(tenant_id,issue_id,version),
 FOREIGN KEY(tenant_id,publication_id) REFERENCES exception_publications(tenant_id,publication_id),
 FOREIGN KEY(tenant_id,run_id,issue_id) REFERENCES reconciliation_findings(tenant_id,run_id,issue_id),
 FOREIGN KEY(tenant_id,actor_id) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE TRIGGER exception_event_version BEFORE INSERT ON exception_events WHEN NEW.version!=COALESCE(
 (SELECT max(version)+1 FROM exception_events WHERE tenant_id=NEW.tenant_id AND issue_id=NEW.issue_id),1
) OR (NEW.version=1)!=(NEW.event_kind='opened')
 BEGIN SELECT RAISE(ABORT,'Invalid exception event version'); END;
CREATE TRIGGER exception_event_scope BEFORE INSERT ON exception_events WHEN
 NEW.state!='not_in_current_report' AND NOT EXISTS(
 SELECT 1 FROM portal_publications p WHERE p.id=NEW.publication_id AND p.tenant_id=NEW.tenant_id
 AND NEW.run_id IN(p.procurement_id,p.operations_id,p.customs_finance_id,p.cost_audit_id)
 ) BEGIN SELECT RAISE(ABORT,'Invalid exception evidence scope'); END;
CREATE TABLE exception_notifications(
 id INTEGER PRIMARY KEY, tenant_id TEXT NOT NULL, issue_id TEXT NOT NULL, event_version INTEGER NOT NULL,
 kind TEXT NOT NULL CHECK(kind IN ('assignment','evidence_changed','needs_evidence','overdue')),
 created_ms INTEGER NOT NULL CHECK(created_ms>=0),
 UNIQUE(tenant_id,issue_id,event_version,kind),
 FOREIGN KEY(tenant_id,issue_id,event_version) REFERENCES exception_events(tenant_id,issue_id,version)
) STRICT;
CREATE TABLE exception_notification_acks(
 notification_id INTEGER PRIMARY KEY REFERENCES exception_notifications(id), tenant_id TEXT NOT NULL,
 actor_id TEXT NOT NULL, created_ms INTEGER NOT NULL,
 FOREIGN KEY(tenant_id,actor_id) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE TRIGGER exception_ack_scope BEFORE INSERT ON exception_notification_acks WHEN NOT EXISTS(
 SELECT 1 FROM exception_notifications n WHERE n.id=NEW.notification_id AND n.tenant_id=NEW.tenant_id
) BEGIN SELECT RAISE(ABORT,'Invalid notification scope'); END;
CREATE TRIGGER exception_publications_no_update BEFORE UPDATE ON exception_publications BEGIN SELECT RAISE(ABORT,'Exception journal append only'); END;
CREATE TRIGGER exception_publications_no_delete BEFORE DELETE ON exception_publications BEGIN SELECT RAISE(ABORT,'Exception journal append only'); END;
CREATE TRIGGER exception_events_no_update BEFORE UPDATE ON exception_events BEGIN SELECT RAISE(ABORT,'Exception journal append only'); END;
CREATE TRIGGER exception_events_no_delete BEFORE DELETE ON exception_events BEGIN SELECT RAISE(ABORT,'Exception journal append only'); END;
CREATE TRIGGER exception_notifications_no_update BEFORE UPDATE ON exception_notifications BEGIN SELECT RAISE(ABORT,'Exception journal append only'); END;
CREATE TRIGGER exception_notifications_no_delete BEFORE DELETE ON exception_notifications BEGIN SELECT RAISE(ABORT,'Exception journal append only'); END;
CREATE TRIGGER exception_notification_acks_no_update BEFORE UPDATE ON exception_notification_acks BEGIN SELECT RAISE(ABORT,'Exception journal append only'); END;
CREATE TRIGGER exception_notification_acks_no_delete BEFORE DELETE ON exception_notification_acks BEGIN SELECT RAISE(ABORT,'Exception journal append only'); END;
