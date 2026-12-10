-- Explicit opt-in for member-visible rankings and public profile cards.
CREATE TABLE leaderboard_members (
 user_id text PRIMARY KEY REFERENCES users(id) ON DELETE CASCADE,
 enabled boolean NOT NULL DEFAULT false,
 updated bigint NOT NULL
);
