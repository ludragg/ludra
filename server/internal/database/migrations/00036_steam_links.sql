-- +goose Up
CREATE TABLE steam_links (
    user_id      uuid        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    steam_id     text        NOT NULL UNIQUE CHECK (steam_id ~ '^[0-9]{17}$'),
    persona_name text        NOT NULL DEFAULT '',
    profile_url  text        NOT NULL DEFAULT '',
    linked_at    timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE steam_links;
