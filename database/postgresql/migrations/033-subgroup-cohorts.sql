CREATE TABLE subgroup_templates (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 institution_id text NOT NULL REFERENCES institutions(id),
 kind text NOT NULL,
 purpose text NOT NULL CHECK (purpose=lower(btrim(purpose))),
 UNIQUE(institution_id,kind,purpose),
 UNIQUE(institution_id,id)
);
CREATE TABLE subgroup_sessions (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 institution_id text NOT NULL REFERENCES institutions(id),
 label text NOT NULL CHECK (char_length(label)<=40),
 UNIQUE(institution_id,label),
 UNIQUE(institution_id,id)
);
ALTER TABLE institution_rooms ADD UNIQUE(institution_id,id);
CREATE TABLE subgroup_cohorts (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 institution_id text NOT NULL,
 template_id uuid NOT NULL,
 session_id uuid NOT NULL,
 room_id text NOT NULL UNIQUE,
 FOREIGN KEY(institution_id,room_id) REFERENCES institution_rooms(institution_id,id),
 FOREIGN KEY(institution_id,template_id) REFERENCES subgroup_templates(institution_id,id),
 FOREIGN KEY(institution_id,session_id) REFERENCES subgroup_sessions(institution_id,id)
);
CREATE TABLE subgroup_events (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 room_id text NOT NULL REFERENCES subgroup_cohorts(room_id),
 actor_id text NOT NULL REFERENCES users(id),
 target_id text REFERENCES users(id),
 action text NOT NULL CHECK(action IN ('create','join','invite','remove','close')),
 created timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX subgroup_events_room ON subgroup_events(room_id,created);

-- Preserve every historical room, including inactive rooms with reused names.
CREATE TEMP TABLE prior_subgroups ON COMMIT DROP AS
 SELECT r.id,r.institution_id,r.kind,lower(btrim(r.name)) AS purpose,COALESCE(d.session,'') AS label
 FROM institution_rooms r LEFT JOIN subgroup_details d ON d.room_id=r.id
 WHERE NOT r.community_group AND r.id LIKE 'subgroup-%';
INSERT INTO subgroup_templates(institution_id,kind,purpose)
 SELECT DISTINCT institution_id,kind,purpose FROM prior_subgroups;
INSERT INTO subgroup_sessions(institution_id,label)
 SELECT DISTINCT institution_id,label FROM prior_subgroups;
INSERT INTO subgroup_cohorts(institution_id,room_id,template_id,session_id)
 SELECT p.institution_id,p.id,t.id,s.id FROM prior_subgroups p
 JOIN subgroup_templates t USING(institution_id,kind,purpose)
 JOIN subgroup_sessions s ON s.institution_id=p.institution_id AND s.label=p.label;
