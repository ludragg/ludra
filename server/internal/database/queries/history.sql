-- name: CountMusicPlay :exec
INSERT INTO music_plays (user_id, video_id, title, author, duration_seconds, live)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (user_id, video_id) DO UPDATE SET
    title = EXCLUDED.title,
    author = EXCLUDED.author,
    duration_seconds = EXCLUDED.duration_seconds,
    live = EXCLUDED.live,
    plays = music_plays.plays + 1,
    played_at = now();

-- name: ListTopMusic :many
SELECT
    video_id,
    max(title)::text AS title,
    max(author)::text AS author,
    max(duration_seconds)::integer AS duration_seconds,
    bool_or(live)::boolean AS live
FROM music_plays
GROUP BY video_id
ORDER BY sum(plays) DESC, max(played_at) DESC, video_id
LIMIT $1;

-- name: ListUserTopMusic :many
SELECT video_id, title, author, duration_seconds, live
FROM music_plays
WHERE user_id = $1
ORDER BY plays DESC, played_at DESC, video_id
LIMIT $2;

-- name: SaveVideoHistory :exec
INSERT INTO video_history (user_id, video_id, title, author, duration_seconds, live)
VALUES ($1, $2, $3, $4, $5, $6)
ON CONFLICT (user_id, video_id) DO UPDATE SET
    title = EXCLUDED.title,
    author = EXCLUDED.author,
    duration_seconds = EXCLUDED.duration_seconds,
    live = EXCLUDED.live,
    added_at = now();

-- name: PruneVideoHistory :exec
DELETE FROM video_history
WHERE video_history.user_id = $1
  AND video_history.video_id NOT IN (
    SELECT kept.video_id FROM video_history AS kept
    WHERE kept.user_id = $1
    ORDER BY kept.added_at DESC
    LIMIT $2
  );

-- name: ListVideoHistory :many
SELECT video_id, title, author, duration_seconds, live
FROM video_history
WHERE user_id = $1
ORDER BY added_at DESC, video_id
LIMIT $2;
