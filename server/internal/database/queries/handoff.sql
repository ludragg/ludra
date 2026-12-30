-- name: SaveCallHandoff :exec
INSERT INTO call_handoff (data) VALUES (sqlc.arg(data))
ON CONFLICT (id) DO UPDATE SET data = excluded.data, saved_at = now();

-- name: TakeCallHandoff :one
DELETE FROM call_handoff RETURNING data, saved_at;
