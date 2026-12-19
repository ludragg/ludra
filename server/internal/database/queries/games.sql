-- name: GetUserGameWall :one
SELECT
    user_id,
    favorite_game_id,
    favorite_game_name,
    favorite_note,
    favorite_tags,
    liked_games,
    hidden_stats_games
FROM user_game_walls
WHERE user_id = $1;

-- name: SaveUserGameWall :exec
INSERT INTO user_game_walls (
    user_id,
    favorite_game_id,
    favorite_game_name,
    favorite_note,
    favorite_tags,
    liked_games,
    hidden_stats_games,
    updated_at
) VALUES (
    sqlc.arg(user_id),
    sqlc.arg(favorite_game_id),
    sqlc.arg(favorite_game_name),
    sqlc.arg(favorite_note),
    sqlc.arg(favorite_tags),
    sqlc.arg(liked_games),
    sqlc.arg(hidden_stats_games),
    now()
)
ON CONFLICT (user_id) DO UPDATE SET
    favorite_game_id = EXCLUDED.favorite_game_id,
    favorite_game_name = EXCLUDED.favorite_game_name,
    favorite_note = EXCLUDED.favorite_note,
    favorite_tags = EXCLUDED.favorite_tags,
    liked_games = EXCLUDED.liked_games,
    hidden_stats_games = EXCLUDED.hidden_stats_games,
    updated_at = now();

-- name: DeleteUserGameWall :exec
DELETE FROM user_game_walls
WHERE user_id = $1;

-- name: GetSteamOwnedGames :one
SELECT
    l.user_id,
    l.steam_id,
    o.status,
    o.games,
    o.checked_at
FROM steam_links l
LEFT JOIN steam_owned_games o ON o.user_id = l.user_id
WHERE l.user_id = $1;

-- name: SaveSteamOwnedGames :exec
INSERT INTO steam_owned_games (
    user_id,
    status,
    games,
    checked_at
) VALUES (
    sqlc.arg(user_id),
    sqlc.arg(status),
    sqlc.arg(games),
    sqlc.arg(checked_at)
)
ON CONFLICT (user_id) DO UPDATE SET
    status = EXCLUDED.status,
    games = EXCLUDED.games,
    checked_at = EXCLUDED.checked_at;
