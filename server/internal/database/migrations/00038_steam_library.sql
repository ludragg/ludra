-- +goose Up
CREATE TABLE steam_owned_games (
    user_id    uuid        PRIMARY KEY REFERENCES steam_links (user_id) ON DELETE CASCADE,
    status     text        NOT NULL DEFAULT 'ok',
    games      jsonb       NOT NULL DEFAULT '[]'::jsonb,
    checked_at timestamptz NOT NULL DEFAULT now()
);

DELETE FROM user_game_walls
WHERE NOT EXISTS (
    SELECT 1 FROM steam_links WHERE steam_links.user_id = user_game_walls.user_id
);

ALTER TABLE user_game_walls
    ADD CONSTRAINT user_game_walls_steam_fk
    FOREIGN KEY (user_id) REFERENCES steam_links (user_id) ON DELETE CASCADE;

-- +goose Down
ALTER TABLE user_game_walls
    DROP CONSTRAINT IF EXISTS user_game_walls_steam_fk;

DROP TABLE steam_owned_games;
