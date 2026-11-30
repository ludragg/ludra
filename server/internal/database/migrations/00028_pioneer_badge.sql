-- +goose Up
ALTER TABLE users DROP CONSTRAINT users_badges_check;
UPDATE users SET badges = array_replace(badges, 'owner', 'pioneer');
ALTER TABLE users
    ADD CONSTRAINT users_badges_check
        CHECK (badges <@ ARRAY['pioneer', 'developer', 'bug_hunter', 'alpha']::text[]);
ALTER TABLE github_links ADD COLUMN pioneer boolean NOT NULL DEFAULT false;

-- +goose Down
ALTER TABLE github_links DROP COLUMN pioneer;
ALTER TABLE users DROP CONSTRAINT users_badges_check;
UPDATE users SET badges = array_replace(badges, 'pioneer', 'owner');
ALTER TABLE users
    ADD CONSTRAINT users_badges_check
        CHECK (badges <@ ARRAY['owner', 'developer', 'bug_hunter', 'alpha']::text[]);
