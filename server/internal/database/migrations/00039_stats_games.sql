-- +goose Up
ALTER TABLE user_game_walls
    ADD COLUMN hidden_stats_games text[] NOT NULL DEFAULT ARRAY[]::text[];

-- +goose Down
ALTER TABLE user_game_walls
    DROP COLUMN hidden_stats_games;
