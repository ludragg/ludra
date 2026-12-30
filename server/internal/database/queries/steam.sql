-- name: GetSteamLink :one
SELECT * FROM steam_links
WHERE user_id = $1;

-- name: SaveSteamLink :exec
INSERT INTO steam_links (user_id, steam_id, persona_name, profile_url)
VALUES ($1, $2, $3, $4)
ON CONFLICT (user_id) DO UPDATE SET
    steam_id = EXCLUDED.steam_id,
    persona_name = EXCLUDED.persona_name,
    profile_url = EXCLUDED.profile_url,
    linked_at = now();

-- name: DeleteSteamLink :exec
DELETE FROM steam_links
WHERE user_id = $1;
