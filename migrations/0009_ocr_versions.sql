-- W19 migrate the immutable v8 journal to digest-scoped versions, retaining every original.
DROP TRIGGER ocr_import_link_valid;
DROP TRIGGER ocr_documents_no_update;
DROP TRIGGER ocr_documents_no_delete;
DROP TRIGGER ocr_reviews_no_update;
DROP TRIGGER ocr_reviews_no_delete;
DROP TRIGGER ocr_imports_no_update;
DROP TRIGGER ocr_imports_no_delete;
ALTER TABLE ocr_import_links RENAME TO ocr_import_links_v8;
ALTER TABLE ocr_review_events RENAME TO ocr_review_events_v8;
ALTER TABLE ocr_documents RENAME TO ocr_documents_v8;
-- W18: immutable, tenant-scoped synthetic review and import lineage.
CREATE TABLE ocr_documents(
 tenant_id TEXT NOT NULL, dataset TEXT NOT NULL CHECK(dataset IN ('invoices','receipts','customs')),
 review_digest TEXT NOT NULL CHECK(length(review_digest)=64),
 original_bytes BLOB NOT NULL CHECK(length(original_bytes) BETWEEN 1 AND 262144),
 image_bytes BLOB NOT NULL CHECK(length(image_bytes) BETWEEN 1 AND 262144),
 receipt_json TEXT NOT NULL CHECK(json_valid(receipt_json) AND json_type(receipt_json)='object'),
 extracted_by TEXT NOT NULL, created_ms INTEGER NOT NULL,
 document_version INTEGER NOT NULL DEFAULT 1 CHECK(document_version IN (1,2)),
 parent_digest TEXT, replacement_reason TEXT,
 PRIMARY KEY(tenant_id,dataset,document_version), UNIQUE(tenant_id,dataset,review_digest),
 FOREIGN KEY(tenant_id,dataset,parent_digest) REFERENCES ocr_documents(tenant_id,dataset,review_digest),
 CHECK((document_version=1 AND parent_digest IS NULL AND replacement_reason IS NULL) OR (document_version=2 AND parent_digest IS NOT NULL AND parent_digest<>review_digest AND replacement_reason IS NOT NULL AND length(replacement_reason) BETWEEN 8 AND 250)),
 FOREIGN KEY(tenant_id,extracted_by) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE TABLE ocr_review_events(
 tenant_id TEXT NOT NULL, dataset TEXT NOT NULL, review_digest TEXT NOT NULL,
 actor_id TEXT NOT NULL, created_ms INTEGER NOT NULL,
 state TEXT NOT NULL CHECK(state IN ('verified_sample','needs_replacement')),
 reason TEXT, request_hash TEXT, approval_json TEXT, approval_digest TEXT, derived_bytes BLOB,
 PRIMARY KEY(tenant_id,dataset,review_digest), UNIQUE(tenant_id,dataset,review_digest,approval_digest),
 FOREIGN KEY(tenant_id,dataset,review_digest) REFERENCES ocr_documents(tenant_id,dataset,review_digest),
 FOREIGN KEY(tenant_id,actor_id) REFERENCES memberships(tenant_id,user_id),
 CHECK((state='verified_sample' AND reason IS NULL AND request_hash IS NOT NULL AND length(request_hash)=64
   AND approval_json IS NOT NULL AND json_valid(approval_json) AND approval_digest IS NOT NULL AND length(approval_digest)=64
   AND derived_bytes IS NOT NULL AND length(derived_bytes) BETWEEN 1 AND 262144)
 OR (state='needs_replacement' AND reason IS NOT NULL AND length(reason) BETWEEN 8 AND 250
   AND request_hash IS NULL AND approval_json IS NULL AND approval_digest IS NULL AND derived_bytes IS NULL))
) STRICT;
CREATE TABLE ocr_import_links(
 tenant_id TEXT NOT NULL, dataset TEXT NOT NULL, review_digest TEXT NOT NULL,
 approval_digest TEXT NOT NULL, upload_id TEXT NOT NULL, batch_id TEXT NOT NULL,
 actor_id TEXT NOT NULL, created_ms INTEGER NOT NULL,
 PRIMARY KEY(tenant_id,dataset,review_digest), UNIQUE(tenant_id,upload_id),
 FOREIGN KEY(tenant_id,dataset,review_digest,approval_digest) REFERENCES ocr_review_events(tenant_id,dataset,review_digest,approval_digest),
 FOREIGN KEY(tenant_id,upload_id) REFERENCES promotion_uploads(tenant_id,upload_id),
 FOREIGN KEY(tenant_id,batch_id) REFERENCES promotion_batches(tenant_id,id),
 FOREIGN KEY(tenant_id,actor_id) REFERENCES memberships(tenant_id,user_id)
) STRICT;
INSERT INTO ocr_documents(tenant_id,dataset,review_digest,original_bytes,image_bytes,receipt_json,extracted_by,created_ms)
 SELECT tenant_id,dataset,review_digest,original_bytes,image_bytes,receipt_json,extracted_by,created_ms FROM ocr_documents_v8;
INSERT INTO ocr_review_events SELECT * FROM ocr_review_events_v8;
INSERT INTO ocr_import_links SELECT * FROM ocr_import_links_v8;
DROP TABLE ocr_import_links_v8;
DROP TABLE ocr_review_events_v8;
DROP TABLE ocr_documents_v8;
CREATE TRIGGER ocr_import_link_valid BEFORE INSERT ON ocr_import_links WHEN NOT EXISTS(
 SELECT 1 FROM promotion_uploads p JOIN source_uploads u ON u.tenant_id=p.tenant_id AND u.id=p.upload_id
 JOIN ocr_review_events e ON e.tenant_id=u.tenant_id AND e.dataset=u.dataset
 WHERE p.tenant_id=NEW.tenant_id AND p.upload_id=NEW.upload_id AND p.batch_id=NEW.batch_id
 AND u.dataset=NEW.dataset AND e.review_digest=NEW.review_digest AND e.approval_digest=NEW.approval_digest AND e.state='verified_sample'
 AND u.sha256=json_extract(e.approval_json,'$.derived_sha') AND u.payload=e.derived_bytes
) BEGIN SELECT RAISE(ABORT,'Invalid OCR import lineage'); END;
CREATE TRIGGER ocr_documents_no_update BEFORE UPDATE ON ocr_documents BEGIN SELECT RAISE(ABORT,'OCR documents append only'); END;
CREATE TRIGGER ocr_documents_no_delete BEFORE DELETE ON ocr_documents BEGIN SELECT RAISE(ABORT,'OCR documents append only'); END;
CREATE TRIGGER ocr_reviews_no_update BEFORE UPDATE ON ocr_review_events BEGIN SELECT RAISE(ABORT,'OCR reviews append only'); END;
CREATE TRIGGER ocr_reviews_no_delete BEFORE DELETE ON ocr_review_events BEGIN SELECT RAISE(ABORT,'OCR reviews append only'); END;
CREATE TRIGGER ocr_imports_no_update BEFORE UPDATE ON ocr_import_links BEGIN SELECT RAISE(ABORT,'OCR imports append only'); END;
CREATE TRIGGER ocr_imports_no_delete BEFORE DELETE ON ocr_import_links BEGIN SELECT RAISE(ABORT,'OCR imports append only'); END;
CREATE TRIGGER ocr_parent_valid BEFORE INSERT ON ocr_documents WHEN NEW.document_version=2 AND NOT EXISTS(
 SELECT 1 FROM ocr_documents d JOIN ocr_review_events e ON e.tenant_id=d.tenant_id AND e.dataset=d.dataset AND e.review_digest=d.review_digest
 WHERE d.tenant_id=NEW.tenant_id AND d.dataset=NEW.dataset AND d.document_version=1 AND d.review_digest=NEW.parent_digest
) BEGIN SELECT RAISE(ABORT,'Replacement requires finalized parent'); END;
CREATE TABLE ocr_import_publications(
 tenant_id TEXT NOT NULL,batch_id TEXT NOT NULL,prior_publication_id INTEGER,publication_id INTEGER NOT NULL,
 actor_id TEXT NOT NULL,created_ms INTEGER NOT NULL,PRIMARY KEY(tenant_id,batch_id),
 FOREIGN KEY(tenant_id,batch_id) REFERENCES promotion_batches(tenant_id,id),
 FOREIGN KEY(prior_publication_id) REFERENCES portal_publications(id),
 FOREIGN KEY(publication_id) REFERENCES portal_publications(id),
 FOREIGN KEY(tenant_id,actor_id) REFERENCES memberships(tenant_id,user_id)
) STRICT;
CREATE TRIGGER ocr_publication_scope BEFORE INSERT ON ocr_import_publications WHEN
 NOT EXISTS(SELECT 1 FROM portal_publications WHERE id=NEW.publication_id AND tenant_id=NEW.tenant_id)
 OR (NEW.prior_publication_id IS NOT NULL AND NOT EXISTS(SELECT 1 FROM portal_publications WHERE id=NEW.prior_publication_id AND tenant_id=NEW.tenant_id))
 OR NOT EXISTS(SELECT 1 FROM ocr_import_links WHERE tenant_id=NEW.tenant_id AND batch_id=NEW.batch_id)
 BEGIN SELECT RAISE(ABORT,'Invalid OCR publication scope'); END;
CREATE TRIGGER ocr_publication_no_update BEFORE UPDATE ON ocr_import_publications BEGIN SELECT RAISE(ABORT,'OCR publication links append only'); END;
CREATE TRIGGER ocr_publication_no_delete BEFORE DELETE ON ocr_import_publications BEGIN SELECT RAISE(ABORT,'OCR publication links append only'); END;
