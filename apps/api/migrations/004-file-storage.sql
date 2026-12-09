-- Private file metadata. No public URLs or storage credentials in the database.
-- The application role cannot approve a malware scan through any API route.
CREATE TABLE IF NOT EXISTS storage_files (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES users(id),
  object_key TEXT NOT NULL UNIQUE,
  filename TEXT NOT NULL CHECK (char_length(filename) BETWEEN 1 AND 120),
  content_type TEXT NOT NULL CHECK (content_type IN ('image/png','image/jpeg','application/pdf')),
  size_bytes BIGINT NOT NULL CHECK (size_bytes BETWEEN 1 AND 10485760),
  sha256 TEXT NOT NULL CHECK (sha256 ~ '^[0-9a-f]{64}$'),
  state TEXT NOT NULL CHECK (state IN ('pending','quarantined','failed','deleting')),
  scan_status TEXT NOT NULL DEFAULT 'pending' CHECK (scan_status IN ('pending','clean','rejected')),
  created BIGINT NOT NULL,
  updated BIGINT NOT NULL
);
CREATE INDEX IF NOT EXISTS storage_files_owner ON storage_files(owner_id,created);
