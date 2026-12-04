-- +goose Up
ALTER TABLE users ADD COLUMN activity_visibility text
    CHECK (activity_visibility IN ('public', 'friends', 'private'));

-- +goose Down
ALTER TABLE users DROP COLUMN activity_visibility;
