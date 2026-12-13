-- Explicit, adult-only connections. No address-book import or public directory.
CREATE TABLE connect_preferences (
 user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 discoverable boolean NOT NULL DEFAULT false
);
CREATE TABLE connect_contacts (
 id text PRIMARY KEY,
 requester_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 recipient_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 status text NOT NULL CHECK(status IN ('pending','accepted','declined','revoked','blocked')),
 created bigint NOT NULL,
 CHECK(requester_id<>recipient_id)
);
CREATE UNIQUE INDEX connect_contact_pair ON connect_contacts(LEAST(requester_id,recipient_id),GREATEST(requester_id,recipient_id));
CREATE INDEX connect_contacts_requester ON connect_contacts(requester_id,created);
CREATE INDEX connect_contacts_recipient ON connect_contacts(recipient_id,created);
CREATE TABLE connect_meetings (
 id text PRIMARY KEY,
 contact_id text NOT NULL REFERENCES connect_contacts(id) ON DELETE CASCADE,
 organizer_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 title text NOT NULL CHECK(char_length(title) BETWEEN 1 AND 100),
 starts bigint NOT NULL,
 duration integer NOT NULL CHECK(duration BETWEEN 15 AND 180),
 url text NOT NULL CHECK(char_length(url)<=512),
 status text NOT NULL CHECK(status IN ('pending','accepted','declined','cancelled')),
 created bigint NOT NULL
);
CREATE INDEX connect_meetings_contact ON connect_meetings(contact_id,starts);
