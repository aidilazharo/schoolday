-- Preserve privacy of all historical polls; only newly created named polls disclose votes.
ALTER TABLE room_polls ADD COLUMN anonymous boolean NOT NULL DEFAULT true;
ALTER TABLE room_polls ADD COLUMN correct_choice integer;
ALTER TABLE room_polls ADD COLUMN explanation text;
ALTER TABLE room_polls ADD CONSTRAINT room_quiz_definition CHECK (
 (correct_choice IS NULL AND explanation IS NULL) OR
 (correct_choice IS NOT NULL AND correct_choice >= 0 AND correct_choice < jsonb_array_length(options)
 AND NOT multiple AND anonymous AND char_length(COALESCE(explanation,'')) <= 1000)
);
