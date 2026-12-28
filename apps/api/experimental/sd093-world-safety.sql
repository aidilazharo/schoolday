-- Opt-in disposable SD-093 lab only. Never run from the production migration service.
-- Empty by design. Only a trusted school verifier may provision seats.
-- The eligibility deadline must be no later than the student's 18th birthday.
CREATE TABLE world_seats (
 room uuid NOT NULL, seat smallint NOT NULL CHECK (seat IN (0,1)),
 institution_id text NOT NULL REFERENCES institutions(id),
 student uuid NOT NULL REFERENCES institution_enrollments(id) ON DELETE CASCADE,
 teacher uuid NOT NULL REFERENCES institution_enrollments(id) ON DELETE CASCADE,
 guardian uuid NOT NULL REFERENCES institution_guardianships(id) ON DELETE CASCADE,
 minor_until bigint NOT NULL, school_until bigint NOT NULL,
 suspended boolean NOT NULL DEFAULT true,
 consent_until bigint NOT NULL DEFAULT 0,
 PRIMARY KEY(room,seat), UNIQUE(room,student)
);
CREATE TABLE world_events (
 seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
 room uuid NOT NULL, student uuid NOT NULL, actor uuid NOT NULL,
 target uuid, recorded_at bigint NOT NULL,
 action text NOT NULL CHECK(action IN ('grant','revoke','pause','resume','block','report')),
 reason text CHECK(reason IN ('safety','harassment','spam')),
 CHECK ((action='report')=(reason IS NOT NULL)),
 CHECK ((action IN ('report','block'))=(target IS NOT NULL))
);
CREATE INDEX world_events_pair ON world_events(student,target) WHERE action='block';

CREATE TABLE world_reviews (
 report bigint PRIMARY KEY REFERENCES world_events(seq),
 reviewer uuid NOT NULL,
 decision text NOT NULL CHECK (decision IN ('upheld','dismissed')),
 recorded_at bigint NOT NULL
);
CREATE INDEX world_events_open ON world_events(room,seq) WHERE action='report';
