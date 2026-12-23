-- W04 local fixture-only versioned mappings and promotion lineage.
CREATE TABLE mapping_versions(
 tenant_id TEXT NOT NULL,
 mapping_id TEXT NOT NULL,
 version INTEGER NOT NULL CHECK(version>0),
 dataset TEXT NOT NULL,
 headers_json TEXT NOT NULL CHECK(json_valid(headers_json) AND json_type(headers_json)='array'),
 fields_json TEXT NOT NULL CHECK(json_valid(fields_json) AND json_type(fields_json)='object'),
 ignored_json TEXT NOT NULL CHECK(json_valid(ignored_json) AND json_type(ignored_json)='array'),
 approved_by TEXT NOT NULL,
 approved_ms INTEGER NOT NULL,
 PRIMARY KEY(tenant_id,mapping_id,version),
 FOREIGN KEY(tenant_id,approved_by) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE TABLE promotion_batches(
 tenant_id TEXT NOT NULL,
 id TEXT NOT NULL,
 fingerprint TEXT NOT NULL CHECK(length(fingerprint)=64),
 approved_by TEXT NOT NULL,
 created_ms INTEGER NOT NULL,
 inserted_count INTEGER NOT NULL CHECK(inserted_count>=0),
 revised_count INTEGER NOT NULL CHECK(revised_count>=0),
 unchanged_count INTEGER NOT NULL CHECK(unchanged_count>=0),
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,fingerprint),
 FOREIGN KEY(tenant_id,approved_by) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE TABLE promotion_uploads(
 tenant_id TEXT NOT NULL, upload_id TEXT NOT NULL, batch_id TEXT NOT NULL,
 mapping_id TEXT NOT NULL, mapping_version INTEGER NOT NULL, preview_hash TEXT NOT NULL CHECK(length(preview_hash)=64),
 source_id TEXT NOT NULL,
 PRIMARY KEY(tenant_id,upload_id),
 FOREIGN KEY(tenant_id,upload_id) REFERENCES source_uploads(tenant_id,id),
 FOREIGN KEY(tenant_id,batch_id) REFERENCES promotion_batches(tenant_id,id),
 FOREIGN KEY(tenant_id,mapping_id,mapping_version) REFERENCES mapping_versions(tenant_id,mapping_id,version),
 FOREIGN KEY(tenant_id,source_id) REFERENCES source_files(tenant_id,id)
) STRICT;
CREATE TABLE promotion_rows(
 tenant_id TEXT NOT NULL, upload_id TEXT NOT NULL, logical_row INTEGER NOT NULL,
 dataset TEXT NOT NULL, row_key TEXT NOT NULL, revision INTEGER NOT NULL,
 disposition TEXT NOT NULL CHECK(disposition IN ('inserted','revised','unchanged')),
 PRIMARY KEY(tenant_id,upload_id,logical_row),
 FOREIGN KEY(tenant_id,upload_id) REFERENCES promotion_uploads(tenant_id,upload_id),
 FOREIGN KEY(tenant_id,upload_id,logical_row) REFERENCES staged_csv_rows(tenant_id,upload_id,row_no),
 FOREIGN KEY(tenant_id,dataset,row_key,revision) REFERENCES canonical_rows(tenant_id,dataset,row_key,revision)
) STRICT;
CREATE TRIGGER mapping_versions_no_update BEFORE UPDATE ON mapping_versions BEGIN SELECT RAISE(ABORT,'Mappings append only'); END;
CREATE TRIGGER mapping_versions_no_delete BEFORE DELETE ON mapping_versions BEGIN SELECT RAISE(ABORT,'Mappings append only'); END;
CREATE TRIGGER promotion_batches_no_update BEFORE UPDATE ON promotion_batches BEGIN SELECT RAISE(ABORT,'Promotions append only'); END;
CREATE TRIGGER promotion_batches_no_delete BEFORE DELETE ON promotion_batches BEGIN SELECT RAISE(ABORT,'Promotions append only'); END;
CREATE TRIGGER promotion_uploads_no_update BEFORE UPDATE ON promotion_uploads BEGIN SELECT RAISE(ABORT,'Promotions append only'); END;
CREATE TRIGGER promotion_uploads_no_delete BEFORE DELETE ON promotion_uploads BEGIN SELECT RAISE(ABORT,'Promotions append only'); END;
CREATE TRIGGER promotion_rows_no_update BEFORE UPDATE ON promotion_rows BEGIN SELECT RAISE(ABORT,'Promotions append only'); END;
CREATE TRIGGER promotion_rows_no_delete BEFORE DELETE ON promotion_rows BEGIN SELECT RAISE(ABORT,'Promotions append only'); END;
