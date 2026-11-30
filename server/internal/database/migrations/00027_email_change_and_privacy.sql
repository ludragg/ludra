-- +goose Up
ALTER TABLE users ADD COLUMN connections_visibility text NOT NULL DEFAULT 'public'
    CHECK (connections_visibility IN ('public', 'friends', 'private'));

ALTER TABLE verification_codes ADD COLUMN target text NOT NULL DEFAULT '';
ALTER TABLE verification_codes DROP CONSTRAINT verification_codes_purpose_check;
ALTER TABLE verification_codes ADD CONSTRAINT verification_codes_purpose_check
    CHECK (purpose IN ('verify_email', 'reset_password', 'two_factor', 'change_email'));

-- +goose Down
DELETE FROM verification_codes WHERE purpose = 'change_email';
ALTER TABLE verification_codes DROP CONSTRAINT verification_codes_purpose_check;
ALTER TABLE verification_codes ADD CONSTRAINT verification_codes_purpose_check
    CHECK (purpose IN ('verify_email', 'reset_password', 'two_factor'));
ALTER TABLE verification_codes DROP COLUMN target;

ALTER TABLE users DROP COLUMN connections_visibility;
