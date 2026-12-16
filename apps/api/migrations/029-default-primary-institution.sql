-- One-time profile backfill. Retain existing institution selections.
-- This sets profile preferences only; it does not grant room membership or roles.
UPDATE users
SET primary_institution_id = 'my-um'
WHERE primary_institution_id IS NULL
   OR btrim(primary_institution_id) = '';
