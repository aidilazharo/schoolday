-- Generic notification inbox and session-bound opt-in push subscriptions.
CREATE TABLE notification_devices (
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 session_digest text NOT NULL REFERENCES sessions(digest) ON DELETE CASCADE,
 platform text NOT NULL CHECK(platform IN ('web','android','ios')),
 subscription text NOT NULL CHECK(octet_length(subscription)<=8192),
 updated bigint NOT NULL
);
CREATE INDEX notification_devices_owner ON notification_devices(user_id,session_digest);
CREATE TABLE notifications (
 id text PRIMARY KEY,
 user_id text NOT NULL REFERENCES users(id) ON DELETE CASCADE,
 kind text NOT NULL CHECK(kind IN ('private','group','test')),
 source_id text NOT NULL,
 created bigint NOT NULL,
 read_at bigint,
 UNIQUE(user_id,kind,source_id)
);
CREATE INDEX notifications_owner ON notifications(user_id,created DESC);
CREATE TABLE notification_deliveries (
 id text PRIMARY KEY,
 notification_id text NOT NULL REFERENCES notifications(id) ON DELETE CASCADE,
 device_id text NOT NULL REFERENCES notification_devices(id) ON DELETE CASCADE,
 attempts integer NOT NULL DEFAULT 0,
 next_attempt bigint NOT NULL,
 UNIQUE(notification_id,device_id)
);
CREATE INDEX notification_deliveries_due ON notification_deliveries(next_attempt);
