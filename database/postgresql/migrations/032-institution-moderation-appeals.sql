-- An original decision is preserved when it is appealed. No grants are implicit.
CREATE TABLE institution_moderation_appeals (
  report_id uuid PRIMARY KEY REFERENCES institution_moderator_decisions(report_id) ON DELETE RESTRICT,
  reason text NOT NULL CHECK (reason IN ('incorrect_disposition','safety_context','other')),
  created bigint NOT NULL CHECK (created>=0)
);
CREATE INDEX institution_moderation_appeals_created ON institution_moderation_appeals(created,report_id);
CREATE TABLE institution_appeal_decisions (
  report_id uuid PRIMARY KEY REFERENCES institution_moderation_appeals(report_id) ON DELETE RESTRICT,
  reviewer_id text NOT NULL REFERENCES users(id) ON DELETE RESTRICT,
  outcome text NOT NULL CHECK (outcome IN ('upheld','dismissed')),
  created bigint NOT NULL CHECK (created>=0)
);
