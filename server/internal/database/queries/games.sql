-- name: GetSteamLibrary :one
SELECT * FROM steam_libraries
WHERE user_id = $1;

-- name: SaveSteamLibrary :exec
INSERT INTO steam_libraries (user_id, visible, games, checked_at)
VALUES ($1, $2, $3, $4)
ON CONFLICT (user_id) DO UPDATE SET
    visible = EXCLUDED.visible,
    games = EXCLUDED.games,
    checked_at = EXCLUDED.checked_at;

-- name: ListProfileGames :many
SELECT user_id, position, app_id, name, art, image_id,
    playtime_minutes, achievements_done, achievements_total, checked_at
FROM profile_games
WHERE user_id = $1
ORDER BY position;

-- name: GetProfileGameData :one
SELECT image FROM profile_games
WHERE user_id = $1 AND app_id = $2;

-- name: GetGameImage :one
SELECT image FROM profile_games
WHERE image_id = $1 AND image_id <> '';

-- name: DeleteProfileGames :exec
DELETE FROM profile_games
WHERE user_id = $1;

-- name: AddProfileGame :exec
INSERT INTO profile_games (
    user_id, position, app_id, name, art, image_id, image,
    playtime_minutes, achievements_done, achievements_total, checked_at
)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11);

-- name: UpdateProfileGameStats :exec
UPDATE profile_games
SET playtime_minutes = $3, achievements_done = $4, achievements_total = $5, checked_at = $6
WHERE user_id = $1 AND app_id = $2;
