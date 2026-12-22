-- +goose Up
ALTER TABLE users DROP CONSTRAINT users_bio_check;
ALTER TABLE users ADD CONSTRAINT users_bio_check CHECK (char_length(bio) <= 300);

-- +goose Down
UPDATE users SET bio = left(bio, 100) WHERE char_length(bio) > 100;
ALTER TABLE users DROP CONSTRAINT users_bio_check;
ALTER TABLE users ADD CONSTRAINT users_bio_check CHECK (char_length(bio) <= 100);
