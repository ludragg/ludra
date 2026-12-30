-- +goose Up
CREATE TABLE call_handoff (
    id       boolean     PRIMARY KEY DEFAULT true CHECK (id),
    data     bytea       NOT NULL,
    saved_at timestamptz NOT NULL DEFAULT now()
);

-- +goose Down
DROP TABLE call_handoff;
