-- Local synthetic ingestion only. No production upload endpoint.
CREATE TABLE source_uploads (
 tenant_id TEXT NOT NULL,
 id TEXT NOT NULL,
 dataset TEXT NOT NULL,
 submitted_by TEXT NOT NULL,
 filename TEXT NOT NULL,
 sha256 TEXT NOT NULL CHECK(length(sha256)=64),
 byte_count INTEGER NOT NULL CHECK(byte_count BETWEEN 1 AND 262144),
 payload BLOB NOT NULL CHECK(length(payload)=byte_count),
 mime TEXT NOT NULL CHECK(mime='text/csv'),
 fixture_only INTEGER NOT NULL CHECK(fixture_only=1),
 status TEXT NOT NULL CHECK(status IN ('quarantined','ready_for_mapping','rejected','manual_review')),
 header_json TEXT CHECK(header_json IS NULL OR json_valid(header_json)),
 schema_status TEXT CHECK(schema_status IS NULL OR schema_status IN ('known','mapping_needed')),
 row_count INTEGER CHECK(row_count IS NULL OR row_count BETWEEN 0 AND 1000),
 potential_formula_count INTEGER CHECK(potential_formula_count IS NULL OR potential_formula_count>=0),
 rejection_code TEXT,
 created_ms INTEGER NOT NULL,
 PRIMARY KEY(tenant_id,id),
 UNIQUE(tenant_id,dataset,sha256),
 FOREIGN KEY(tenant_id,submitted_by) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE TABLE ingestion_jobs (
 tenant_id TEXT NOT NULL,
 id TEXT NOT NULL,
 upload_id TEXT NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('queued','running','succeeded','rejected','dead')),
 attempts INTEGER NOT NULL DEFAULT 0 CHECK(attempts BETWEEN 0 AND 3),
 available_ms INTEGER NOT NULL,
 lease_token TEXT,
 lease_until_ms INTEGER,
 last_error TEXT,
 PRIMARY KEY(tenant_id,id), UNIQUE(tenant_id,upload_id),
 FOREIGN KEY(tenant_id,upload_id) REFERENCES source_uploads(tenant_id,id),
 CHECK((state='running' AND lease_token IS NOT NULL AND lease_until_ms IS NOT NULL) OR
       (state!='running' AND lease_token IS NULL AND lease_until_ms IS NULL))
) STRICT;
CREATE TABLE staged_csv_rows (
 tenant_id TEXT NOT NULL,
 upload_id TEXT NOT NULL,
 row_no INTEGER NOT NULL CHECK(row_no BETWEEN 2 AND 1001),
 cells TEXT NOT NULL CHECK(json_valid(cells) AND json_type(cells)='array'),
 formula_count INTEGER NOT NULL CHECK(formula_count>=0),
 PRIMARY KEY(tenant_id,upload_id,row_no),
 FOREIGN KEY(tenant_id,upload_id) REFERENCES source_uploads(tenant_id,id)
) STRICT;
CREATE INDEX ingestion_jobs_available ON ingestion_jobs(state,available_ms,lease_until_ms);
