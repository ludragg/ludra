-- +goose Up
CREATE TABLE music_plays (
    user_id          uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    video_id         text        NOT NULL,
    title            text        NOT NULL,
    author           text        NOT NULL,
    duration_seconds integer     NOT NULL DEFAULT 0,
    live             boolean     NOT NULL DEFAULT false,
    plays            integer     NOT NULL DEFAULT 1,
    played_at        timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, video_id)
);

CREATE TABLE video_history (
    user_id          uuid        NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    video_id         text        NOT NULL,
    title            text        NOT NULL,
    author           text        NOT NULL,
    duration_seconds integer     NOT NULL DEFAULT 0,
    live             boolean     NOT NULL DEFAULT false,
    added_at         timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (user_id, video_id)
);

-- +goose Down
DROP TABLE video_history;
DROP TABLE music_plays;
