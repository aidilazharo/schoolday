-- Optional non-live schema. No production migration or grants.
CREATE TABLE device_links (
  challenge text PRIMARY KEY,
  browser text NOT NULL,
  management_id text NOT NULL UNIQUE,
  account text NOT NULL,
  expires bigint NOT NULL,
  linked_session text UNIQUE REFERENCES sessions(digest) ON DELETE CASCADE,
  approver text REFERENCES sessions(digest) ON DELETE CASCADE
);
CREATE INDEX device_links_expiry ON device_links(expires);
CREATE INDEX device_links_approver ON device_links(approver);
