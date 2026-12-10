-- Private learning planner. Records are learner-managed, not official institutional data.
CREATE TABLE learning_records (
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK (kind IN ('courses','resources','tasks','research')),
 title text NOT NULL CHECK (char_length(btrim(title)) BETWEEN 1 AND 160),
 subject text NOT NULL DEFAULT '' CHECK (char_length(subject)<=160),
 notes text NOT NULL DEFAULT '' CHECK (char_length(notes)<=4000),
 link text NOT NULL DEFAULT '' CHECK (char_length(link)<=2048),
 due_date text NOT NULL DEFAULT '' CHECK (due_date='' OR due_date ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'),
 status text NOT NULL,
 created bigint NOT NULL,
 updated bigint NOT NULL,
 CHECK ((kind='courses' AND status IN ('planned','studying','completed')) OR
 (kind='resources' AND status IN ('saved','reviewed')) OR
 (kind='tasks' AND status IN ('pending','in_progress','completed')) OR
 (kind='research' AND status IN ('idea','researching','completed')))
);
CREATE INDEX learning_records_owner ON learning_records(user_id,kind,updated DESC);
