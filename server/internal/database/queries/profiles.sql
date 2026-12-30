-- name: GetProfile :one
SELECT
    u.id, u.username, u.avatar, u.bio, u.banner, u.animation,
    (u.badges
        || CASE WHEN g.pioneer THEN ARRAY['pioneer'] ELSE ARRAY[]::text[] END
        || CASE WHEN g.developer THEN ARRAY['developer'] ELSE ARRAY[]::text[] END
        || CASE WHEN g.bug_hunter THEN ARRAY['bug_hunter'] ELSE ARRAY[]::text[] END
        || CASE WHEN g.stargazer THEN ARRAY['stargazer'] ELSE ARRAY[]::text[] END
    )::text[] AS badges,
    u.connections_visibility,
    coalesce(g.login, '')::text AS github_login
FROM users u
LEFT JOIN github_links g ON g.user_id = u.id
WHERE u.id = $1 AND u.email_verified_at IS NOT NULL;

-- name: SetBio :exec
UPDATE users SET bio = $2
WHERE id = $1;

-- name: SetBanner :exec
UPDATE users SET banner = $2
WHERE id = $1;

-- name: SetAnimatedAvatar :exec
UPDATE users SET avatar = sqlc.arg(version), animation = sqlc.arg(version)
WHERE id = sqlc.arg(id);

-- name: SaveProfileImage :exec
INSERT INTO profile_images (user_id, kind, image)
VALUES ($1, $2, $3)
ON CONFLICT (user_id, kind) DO UPDATE SET
    image = EXCLUDED.image,
    updated_at = now();

-- name: GetProfileImage :one
SELECT image FROM profile_images
WHERE user_id = $1 AND kind = $2;

-- name: DeleteProfileImage :exec
DELETE FROM profile_images
WHERE user_id = $1 AND kind = $2;
