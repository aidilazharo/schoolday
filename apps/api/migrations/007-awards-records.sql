-- Private, user-managed achievements and career records; no official certification.
CREATE TABLE award_records (
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('credentials','portfolio','career')),
 title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
 organization text NOT NULL DEFAULT '' CHECK (char_length(organization)<=160),
 details text NOT NULL DEFAULT '' CHECK (char_length(details)<=2000),
 status text NOT NULL CHECK (status IN ('recorded','planned','in_progress','completed','applied','interview','offer','closed')),
 created bigint NOT NULL,
 updated bigint NOT NULL
);
CREATE INDEX award_records_owner ON award_records(user_id,kind,updated DESC);
