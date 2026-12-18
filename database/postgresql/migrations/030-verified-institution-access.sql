-- Operator-provisioned identity decisions. Neither registration, family links,
-- primary institution nor self-joined community rooms backfill these records.
CREATE TABLE institution_enrollments (
  id uuid PRIMARY KEY,
  institution_id text NOT NULL REFERENCES institutions(id),
  user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  role text NOT NULL CHECK (role IN ('student','parent','teacher')),
  age_band text NOT NULL CHECK (age_band IN ('minor','adult','unknown')),
  verified_at bigint NOT NULL CHECK (verified_at > 0),
  revoked_at bigint CHECK (revoked_at >= verified_at),
  UNIQUE (institution_id,id,role)
);
CREATE UNIQUE INDEX institution_enrollments_active_role
  ON institution_enrollments(institution_id,user_id,role) WHERE revoked_at IS NULL;
CREATE INDEX institution_enrollments_active_actor
  ON institution_enrollments(user_id,institution_id) WHERE revoked_at IS NULL;

CREATE TABLE institution_guardianships (
  id uuid PRIMARY KEY,
  institution_id text NOT NULL REFERENCES institutions(id),
  guardian_enrollment_id uuid NOT NULL,
  student_enrollment_id uuid NOT NULL,
  guardian_role text NOT NULL DEFAULT 'parent' CHECK (guardian_role='parent'),
  student_role text NOT NULL DEFAULT 'student' CHECK (student_role='student'),
  verified_at bigint NOT NULL CHECK (verified_at > 0),
  expires_at bigint NOT NULL CHECK (expires_at > verified_at),
  revoked_at bigint CHECK (revoked_at >= verified_at),
  CONSTRAINT institution_guardianships_guardian_enrollment_fk FOREIGN KEY (institution_id,guardian_enrollment_id,guardian_role)
    REFERENCES institution_enrollments(institution_id,id,role) ON DELETE CASCADE,
  CONSTRAINT institution_guardianships_student_enrollment_fk FOREIGN KEY (institution_id,student_enrollment_id,student_role)
    REFERENCES institution_enrollments(institution_id,id,role) ON DELETE CASCADE,
  CHECK (guardian_enrollment_id <> student_enrollment_id)
);
CREATE INDEX institution_guardianships_guardian ON institution_guardianships(guardian_enrollment_id);
CREATE INDEX institution_guardianships_student ON institution_guardianships(student_enrollment_id);

-- Immutable purpose-specific decisions, attached to a single verified relationship.
CREATE TABLE institution_guardian_decisions (
  seq bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  guardianship_id uuid NOT NULL REFERENCES institution_guardianships(id) ON DELETE CASCADE,
  policy_version integer NOT NULL CHECK (policy_version > 0),
  decision text NOT NULL CHECK (decision IN ('grant','revoke')),
  recorded_at bigint NOT NULL CHECK (recorded_at > 0)
);
CREATE INDEX institution_guardian_decisions_latest
  ON institution_guardian_decisions(guardianship_id,policy_version,seq DESC);
