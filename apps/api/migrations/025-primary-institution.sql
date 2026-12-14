-- Optional, explicitly selected directory institution; never infer membership or identity.
ALTER TABLE users ADD COLUMN primary_institution_id text;
ALTER TABLE challenges ADD COLUMN primary_institution_id text;
