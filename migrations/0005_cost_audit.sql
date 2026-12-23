-- Preserve previous immutable runs; W08 reports carry structured results in the same row/transaction.
ALTER TABLE reconciliation_runs ADD COLUMN outputs_json TEXT CHECK(outputs_json IS NULL OR json_valid(outputs_json));
