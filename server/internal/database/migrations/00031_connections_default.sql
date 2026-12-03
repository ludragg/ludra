-- +goose Up
ALTER TABLE users ALTER COLUMN connections_visibility SET DEFAULT 'friends';

-- +goose Down
ALTER TABLE users ALTER COLUMN connections_visibility SET DEFAULT 'public';
