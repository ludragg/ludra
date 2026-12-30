-- +goose Up
ALTER TABLE users DROP CONSTRAINT users_badges_check;
ALTER TABLE users
    ADD CONSTRAINT users_badges_check
        CHECK (badges <@ ARRAY['pioneer', 'developer', 'bug_hunter', 'stargazer', 'alpha']::text[]);
ALTER TABLE github_links ADD COLUMN stargazer boolean NOT NULL DEFAULT false;
UPDATE github_links SET checked_at = 'epoch';

-- +goose Down
ALTER TABLE github_links DROP COLUMN stargazer;
ALTER TABLE users DROP CONSTRAINT users_badges_check;
UPDATE users SET badges = array_remove(badges, 'stargazer');
ALTER TABLE users
    ADD CONSTRAINT users_badges_check
        CHECK (badges <@ ARRAY['pioneer', 'developer', 'bug_hunter', 'alpha']::text[]);
