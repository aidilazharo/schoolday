-- Consent-based adult links and private support requests.
CREATE TABLE family_links (
 id text PRIMARY KEY,
 requester_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 target_email text NOT NULL CHECK (char_length(target_email) BETWEEN 3 AND 254),
 recipient_id text REFERENCES users(id) ON DELETE CASCADE,
 status text NOT NULL CHECK (status IN ('pending','accepted','declined','revoked')),
 expires bigint NOT NULL,
 created bigint NOT NULL,
 updated bigint NOT NULL,
 UNIQUE(requester_id,target_email),
 CHECK (requester_id IS DISTINCT FROM recipient_id),
 CHECK (status <> 'accepted' OR recipient_id IS NOT NULL)
);
CREATE INDEX family_links_target ON family_links(target_email,status,expires);
CREATE TABLE support_requests (
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 category text NOT NULL CHECK (category IN ('technical','safety','account','privacy','feedback')),
 subject text NOT NULL CHECK (char_length(btrim(subject)) BETWEEN 1 AND 160),
 details text NOT NULL CHECK (char_length(btrim(details)) BETWEEN 1 AND 2000),
 status text NOT NULL DEFAULT 'submitted' CHECK (status IN ('submitted','in_review','closed')),
 created bigint NOT NULL
);
CREATE INDEX support_requests_owner ON support_requests(user_id,created DESC);
