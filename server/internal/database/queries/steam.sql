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

-- name: UpdateSteamLinkProfile :execrows
UPDATE steam_links
SET persona_name = $3, profile_url = $4
WHERE user_id = $1 AND steam_id = $2;

-- name: DeleteSteamLink :exec
DELETE FROM steam_links
WHERE user_id = $1;

-- name: GetSteamLinkWithStats :one
SELECT
    l.user_id,
    l.steam_id,
    l.persona_name,
    l.profile_url,
    l.linked_at,
    s.status AS stats_status,
    s.failed AS stats_failed,
    s.kills,
    s.deaths,
    s.headshots,
    s.matches_played,
    s.matches_won,
    s.playtime_seconds,
    s.damage,
    s.rounds_played,
    s.rounds_won,
    s.shots_fired,
    s.shots_hit,
    s.mvps,
    s.weapons,
    s.maps,
    s.stats_updated_at,
    s.checked_at AS stats_checked_at
FROM steam_links l
LEFT JOIN steam_cs2_stats s ON s.user_id = l.user_id
WHERE l.user_id = $1;

-- name: SaveSteamCS2Stats :exec
INSERT INTO steam_cs2_stats (
    user_id,
    status,
    failed,
    kills,
    deaths,
    headshots,
    matches_played,
    matches_won,
    playtime_seconds,
    damage,
    rounds_played,
    rounds_won,
    shots_fired,
    shots_hit,
    mvps,
    weapons,
    maps,
    stats_updated_at,
    checked_at
)
VALUES ($1, $2, false, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $15, $16, $17, $18)
ON CONFLICT (user_id) DO UPDATE SET
    status = EXCLUDED.status,
    failed = false,
    kills = EXCLUDED.kills,
    deaths = EXCLUDED.deaths,
    headshots = EXCLUDED.headshots,
    matches_played = EXCLUDED.matches_played,
    matches_won = EXCLUDED.matches_won,
    playtime_seconds = EXCLUDED.playtime_seconds,
    damage = EXCLUDED.damage,
    rounds_played = EXCLUDED.rounds_played,
    rounds_won = EXCLUDED.rounds_won,
    shots_fired = EXCLUDED.shots_fired,
    shots_hit = EXCLUDED.shots_hit,
    mvps = EXCLUDED.mvps,
    weapons = EXCLUDED.weapons,
    maps = EXCLUDED.maps,
    stats_updated_at = EXCLUDED.stats_updated_at,
    checked_at = EXCLUDED.checked_at;

-- name: MarkSteamCS2StatsFailed :exec
INSERT INTO steam_cs2_stats (user_id, status, failed, checked_at)
VALUES ($1, 'unavailable', true, $2)
ON CONFLICT (user_id) DO UPDATE SET
    failed = true,
    checked_at = EXCLUDED.checked_at;
