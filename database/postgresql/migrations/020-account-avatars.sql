CREATE TABLE account_avatars(user_id text PRIMARY KEY REFERENCES users(id),file_id text NOT NULL UNIQUE REFERENCES storage_files(id),updated bigint NOT NULL);
