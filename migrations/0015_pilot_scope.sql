-- W09.D: append-only fictional pilot service scope and quote receipt; no real sales or billing.
CREATE TABLE pilot_scope_events(
 tenant_id TEXT NOT NULL,version INTEGER NOT NULL CHECK(version>0),
 request_id TEXT NOT NULL CHECK(length(request_id)=36),
 action TEXT NOT NULL CHECK(action IN ('request','draft_quote','acknowledge','withdraw')),
 state TEXT NOT NULL CHECK(state IN ('requested','quote_drafted','receipt_acknowledged','withdrawn')),
 actor_id TEXT NOT NULL,created_ms INTEGER NOT NULL CHECK(created_ms>=0),
 payload_json TEXT NOT NULL CHECK(json_valid(payload_json) AND length(payload_json)<=2048),
 scope_json TEXT NOT NULL CHECK(json_valid(scope_json) AND length(scope_json)<=2048),
 quote_json TEXT CHECK(quote_json IS NULL OR (json_valid(quote_json) AND length(quote_json)<=2048)),
 PRIMARY KEY(tenant_id,version),UNIQUE(tenant_id,request_id),
 FOREIGN KEY(tenant_id,actor_id) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE TRIGGER pilot_scope_version BEFORE INSERT ON pilot_scope_events
 WHEN NEW.version!=COALESCE((SELECT max(version)+1 FROM pilot_scope_events WHERE tenant_id=NEW.tenant_id),1)
 BEGIN SELECT RAISE(ABORT,'Pilot scope version conflict'); END;
CREATE TRIGGER pilot_scope_no_update BEFORE UPDATE ON pilot_scope_events BEGIN SELECT RAISE(ABORT,'Pilot scope append only'); END;
CREATE TRIGGER pilot_scope_no_delete BEFORE DELETE ON pilot_scope_events BEGIN SELECT RAISE(ABORT,'Pilot scope append only'); END;
