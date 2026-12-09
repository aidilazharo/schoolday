-- Non-cash activity points. Existing users keep their previous balance.
ALTER TABLE users ADD COLUMN welcome_points bigint NOT NULL DEFAULT 0 CHECK (welcome_points IN (0,100));
ALTER TABLE users ALTER COLUMN welcome_points SET DEFAULT 100;
CREATE TABLE tic_tac_toe_games (
 id text PRIMARY KEY,
 player_x text NOT NULL REFERENCES users(id),
 player_o text REFERENCES users(id),
 board text NOT NULL DEFAULT '---------' CHECK (board ~ '^[XO-]{9}$'),
 turn text NOT NULL DEFAULT 'X' CHECK (turn IN ('X','O')),
 result text CHECK (result IN ('X','O','draw')),
 revision integer NOT NULL DEFAULT 0 CHECK (revision BETWEEN 0 AND 9),
 created bigint NOT NULL,
 updated bigint NOT NULL,
 CHECK (player_o IS NULL OR player_o<>player_x),
 CHECK (result IS NULL OR player_o IS NOT NULL)
);
CREATE INDEX tic_tac_toe_x ON tic_tac_toe_games(player_x,updated DESC);
CREATE INDEX tic_tac_toe_o ON tic_tac_toe_games(player_o,updated DESC);
