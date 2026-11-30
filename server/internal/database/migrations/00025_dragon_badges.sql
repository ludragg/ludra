-- +goose Up
ALTER TABLE users DROP CONSTRAINT users_badges_check;
UPDATE users SET badges = array_replace(array_replace(array_replace(badges, 'founder', 'owner'), 'contributor', 'developer'), 'pioneer', 'alpha');
UPDATE users SET badges = array_append(badges, 'alpha') WHERE NOT 'alpha' = ANY (badges);
ALTER TABLE users
    ALTER COLUMN badges SET DEFAULT '{alpha}',
    ADD CONSTRAINT users_badges_check
        CHECK (badges <@ ARRAY['owner', 'developer', 'bug_hunter', 'alpha']::text[]);

-- +goose Down
ALTER TABLE users DROP CONSTRAINT users_badges_check;
UPDATE users SET badges = array_remove(
    array_replace(array_replace(array_replace(badges, 'owner', 'founder'), 'developer', 'contributor'), 'alpha', 'pioneer'),
    'bug_hunter');
ALTER TABLE users
    ALTER COLUMN badges SET DEFAULT '{}',
    ADD CONSTRAINT users_badges_check
        CHECK (badges <@ ARRAY['founder', 'contributor', 'pioneer']::text[]);
