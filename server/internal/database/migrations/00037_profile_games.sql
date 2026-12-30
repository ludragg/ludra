-- +goose Up
CREATE TABLE steam_libraries (
    user_id    uuid        PRIMARY KEY REFERENCES steam_links (user_id) ON DELETE CASCADE,
    visible    boolean     NOT NULL,
    games      jsonb       NOT NULL DEFAULT '[]'::jsonb,
    checked_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE profile_games (
    user_id            uuid        NOT NULL REFERENCES steam_links (user_id) ON DELETE CASCADE,
    position           smallint    NOT NULL CHECK (position BETWEEN 0 AND 2),
    app_id             text        NOT NULL,
    name               text        NOT NULL,
    art                text        NOT NULL DEFAULT '',
    image_id           text        NOT NULL DEFAULT '',
    image              bytea,
    playtime_minutes   bigint      NOT NULL DEFAULT 0,
    achievements_done  integer     NOT NULL DEFAULT 0,
    achievements_total integer     NOT NULL DEFAULT 0,
    checked_at         timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, position),
    UNIQUE (user_id, app_id)
);

CREATE INDEX profile_games_image_idx ON profile_games (image_id);

-- +goose Down
DROP TABLE profile_games;
DROP TABLE steam_libraries;
