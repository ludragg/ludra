-- +goose Up
ALTER TABLE users ADD COLUMN away boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE users DROP COLUMN away;
