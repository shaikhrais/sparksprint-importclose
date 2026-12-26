-- Persistent fixture-only mode identity. No production database admission.
CREATE TABLE controlled_portal_mode(
 singleton INTEGER PRIMARY KEY CHECK(singleton=1),
 fixture_only INTEGER NOT NULL CHECK(fixture_only=1)
) STRICT;
CREATE TRIGGER controlled_portal_mode_no_update BEFORE UPDATE ON controlled_portal_mode BEGIN SELECT RAISE(ABORT,'Controlled fixture mode is immutable'); END;
CREATE TRIGGER controlled_portal_mode_no_delete BEFORE DELETE ON controlled_portal_mode BEGIN SELECT RAISE(ABORT,'Controlled fixture mode is immutable'); END;
