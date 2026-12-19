-- +goose Up
CREATE TABLE steam_links (
    user_id      uuid        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    steam_id     text        NOT NULL UNIQUE CHECK (steam_id ~ '^[0-9]{17}$'),
    persona_name text        NOT NULL DEFAULT '',
    profile_url  text        NOT NULL DEFAULT '',
    linked_at    timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE steam_cs2_stats (
    user_id          uuid        PRIMARY KEY REFERENCES steam_links (user_id) ON DELETE CASCADE,
    status           text        NOT NULL DEFAULT 'pending',
    failed           boolean     NOT NULL DEFAULT false,
    kills            bigint,
    deaths           bigint,
    headshots        bigint,
    matches_played   bigint,
    matches_won      bigint,
    playtime_seconds bigint,
    damage           bigint,
    rounds_played    bigint,
    rounds_won       bigint,
    shots_fired      bigint,
    shots_hit        bigint,
    mvps             bigint,
    weapons          jsonb       NOT NULL DEFAULT '[]'::jsonb,
    maps             jsonb       NOT NULL DEFAULT '[]'::jsonb,
    stats_updated_at timestamptz,
    checked_at       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX steam_cs2_stats_checked_at_idx ON steam_cs2_stats (checked_at);

-- +goose Down
DROP TABLE steam_cs2_stats;
DROP TABLE steam_links;
