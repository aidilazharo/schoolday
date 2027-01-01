-- SD-074: Rename only the six approved institution prefixes. Preserve all IDs, roles, memberships, and message history.
WITH desired AS (
 SELECT id, CASE
    WHEN kind='school' AND btrim(name) ~* '^SEKOLAH[[:space:]]+MENENGAH[[:space:]]+SAINS([[:space:]]+|$)' THEN rtrim(regexp_replace(regexp_replace(btrim(name),'^SEKOLAH[[:space:]]+MENENGAH[[:space:]]+SAINS([[:space:]]+|$)','SMS ','i'),'[[:space:]]+',' ','g'))
    WHEN kind='school' AND btrim(name) ~* '^SEKOLAH[[:space:]]+AGAMA([[:space:]]+|$)' THEN rtrim(regexp_replace(regexp_replace(btrim(name),'^SEKOLAH[[:space:]]+AGAMA([[:space:]]+|$)','SA ','i'),'[[:space:]]+',' ','g'))
    WHEN kind='school' AND btrim(name) ~* '^SEKOLAH[[:space:]]+MENENGAH[[:space:]]+RENDAH[[:space:]]+AGAMA([[:space:]]+|$)' THEN rtrim(regexp_replace(regexp_replace(btrim(name),'^SEKOLAH[[:space:]]+MENENGAH[[:space:]]+RENDAH[[:space:]]+AGAMA([[:space:]]+|$)','SMRA ','i'),'[[:space:]]+',' ','g'))
    WHEN kind='school' AND btrim(name) ~* '^SEKOLAH[[:space:]]+RENDAH[[:space:]]+AGAMA[[:space:]]+BERSEPADU([[:space:]]+|$)' THEN rtrim(regexp_replace(regexp_replace(btrim(name),'^SEKOLAH[[:space:]]+RENDAH[[:space:]]+AGAMA[[:space:]]+BERSEPADU([[:space:]]+|$)','SRAB ','i'),'[[:space:]]+',' ','g'))
    WHEN kind='school' AND btrim(name) ~* '^SEKOLAH[[:space:]]+RENDAH[[:space:]]+AGAMA([[:space:]]+|$)' THEN rtrim(regexp_replace(regexp_replace(btrim(name),'^SEKOLAH[[:space:]]+RENDAH[[:space:]]+AGAMA([[:space:]]+|$)','SRA ','i'),'[[:space:]]+',' ','g'))
    WHEN kind IN ('school','college') AND btrim(name) ~* '^KOLEJ[[:space:]]+VOKASIONAL([[:space:]]+|$)' THEN rtrim(regexp_replace(regexp_replace(btrim(name),'^KOLEJ[[:space:]]+VOKASIONAL([[:space:]]+|$)','KV ','i'),'[[:space:]]+',' ','g'))
    ELSE name END AS new_name
 FROM institutions
)
UPDATE institutions i SET name=d.new_name FROM desired d
WHERE i.id=d.id AND i.name IS DISTINCT FROM d.new_name;

-- Repair existing materialized community room names, including those whose
-- institution was already normalized. Do not rename classes or other subgroups.
UPDATE institution_rooms r SET name=left(i.name,120)
FROM institutions i WHERE r.institution_id=i.id AND r.community_group
  AND ((i.kind='school' AND btrim(r.name) ~* '^(SEKOLAH[[:space:]]+MENENGAH[[:space:]]+SAINS|SEKOLAH[[:space:]]+AGAMA|SEKOLAH[[:space:]]+MENENGAH[[:space:]]+RENDAH[[:space:]]+AGAMA|SEKOLAH[[:space:]]+RENDAH[[:space:]]+AGAMA[[:space:]]+BERSEPADU|SEKOLAH[[:space:]]+RENDAH[[:space:]]+AGAMA|KOLEJ[[:space:]]+VOKASIONAL)([[:space:]]+|$)')
    OR (i.kind='college' AND btrim(r.name) ~* '^KOLEJ[[:space:]]+VOKASIONAL([[:space:]]+|$)'))
  AND r.name IS DISTINCT FROM left(i.name,120);
