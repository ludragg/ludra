-- +goose Up
CREATE TABLE github_links (
    user_id    uuid        PRIMARY KEY REFERENCES users (id) ON DELETE CASCADE,
    github_id  bigint      NOT NULL UNIQUE,
    login      text        NOT NULL,
    developer  boolean     NOT NULL DEFAULT false,
    bug_hunter boolean     NOT NULL DEFAULT false,
    checked_at timestamptz NOT NULL,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX github_links_checked_at_idx ON github_links (checked_at);

-- +goose Down
DROP TABLE github_links;
