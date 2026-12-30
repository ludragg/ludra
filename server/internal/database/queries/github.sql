-- name: GetGitHubLink :one
SELECT * FROM github_links
WHERE user_id = $1;

-- name: SaveGitHubLink :exec
INSERT INTO github_links (user_id, github_id, login, developer, bug_hunter, pioneer, stargazer, checked_at)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
ON CONFLICT (user_id) DO UPDATE SET
    github_id = EXCLUDED.github_id,
    login = EXCLUDED.login,
    developer = EXCLUDED.developer,
    bug_hunter = EXCLUDED.bug_hunter,
    pioneer = EXCLUDED.pioneer,
    stargazer = EXCLUDED.stargazer,
    checked_at = EXCLUDED.checked_at;

-- name: UpdateGitHubLink :execrows
UPDATE github_links SET login = $3, developer = $4, bug_hunter = $5, pioneer = $6, stargazer = $7, checked_at = now()
WHERE user_id = $1 AND github_id = $2;

-- name: PostponeGitHubCheck :exec
UPDATE github_links SET checked_at = $2
WHERE user_id = $1;

-- name: ListStaleGitHubLinks :many
SELECT * FROM github_links
WHERE checked_at < $1
ORDER BY checked_at
LIMIT $2;

-- name: DeleteGitHubLink :exec
DELETE FROM github_links
WHERE user_id = $1;
