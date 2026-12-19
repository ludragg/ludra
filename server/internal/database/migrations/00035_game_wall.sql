-- +goose Up
CREATE TABLE user_game_walls (
    user_id            uuid        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    favorite_game_id   text        NOT NULL DEFAULT '',
    favorite_game_name text        NOT NULL DEFAULT '',
    favorite_note      text        NOT NULL DEFAULT '',
    favorite_tags      text[]      NOT NULL DEFAULT ARRAY[]::text[],
    liked_games        jsonb       NOT NULL DEFAULT '[]'::jsonb,
    updated_at         timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE user_game_walls;
