-- Only a coarse adult-age flag, not a verified identity or stored NRIC.
ALTER TABLE users ADD COLUMN nric_adult_confirmed boolean NOT NULL DEFAULT false;
ALTER TABLE challenges ADD COLUMN nric_adult_confirmed boolean NOT NULL DEFAULT false;
