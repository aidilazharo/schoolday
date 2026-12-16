-- Seed only the reserved synthetic review identity; never overwrite an existing user.
-- Fixed-code authentication is disabled by default. Enable only in a separate review
-- environment with synthetic data and no access to real student records.
INSERT INTO users (id,name,email,nric_digest,created,nric_adult_confirmed,primary_institution_id,welcome_points)
VALUES ('d38a90b1-12a4-4e88-9a20-000000000001','SCHOOLDAY DEMO','demo@schoolday.my',
  encode(sha256(convert_to('schoolday-apple-review-demo-v1','UTF8')),'hex'),
  (extract(epoch from clock_timestamp())*1000)::bigint,false,NULL,100)
ON CONFLICT (email) DO NOTHING;
