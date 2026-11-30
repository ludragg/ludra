-- +goose Up
ALTER TABLE users
    ADD COLUMN bio       text   NOT NULL DEFAULT '' CHECK (char_length(bio) <= 100),
    ADD COLUMN banner    text   NOT NULL DEFAULT '',
    ADD COLUMN animation text   NOT NULL DEFAULT '',
    ADD COLUMN badges    text[] NOT NULL DEFAULT '{}'
        CHECK (badges <@ ARRAY['founder', 'contributor', 'pioneer']::text[]);

CREATE TABLE profile_images (
    user_id    uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    kind       text        NOT NULL CHECK (kind IN ('photo', 'banner')),
    image      bytea       NOT NULL,
    updated_at timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, kind)
);

-- +goose Down
DROP TABLE profile_images;
ALTER TABLE users
    DROP COLUMN bio,
    DROP COLUMN banner,
    DROP COLUMN animation,
    DROP COLUMN badges;
