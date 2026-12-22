-- +goose Up
CREATE TABLE gif_sends (
    user_id uuid NOT NULL REFERENCES users (id) ON DELETE CASCADE,
    sent_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX gif_sends_user_sent_idx ON gif_sends (user_id, sent_at);

INSERT INTO gif_sends (user_id, sent_at)
SELECT m.sender_id, i.created_at
FROM images i
JOIN messages m ON m.id = i.message_id
WHERE i.role = 'photo' AND i.created_at > now() - interval '24 hours';

CREATE INDEX messages_sender_id_idx ON messages (sender_id);
CREATE INDEX messages_target_id_idx ON messages (target_id) WHERE target_id IS NOT NULL;
CREATE INDEX messages_ongoing_calls_idx ON messages (id) WHERE call_outcome = 'ongoing';
CREATE INDEX friendships_friend_id_idx ON friendships (friend_id);
CREATE INDEX blocks_blocked_id_idx ON blocks (blocked_id);
CREATE INDEX images_conversation_id_idx ON images (conversation_id);
CREATE INDEX sessions_expires_at_idx ON sessions (expires_at);

-- +goose Down
DROP INDEX sessions_expires_at_idx;
DROP INDEX images_conversation_id_idx;
DROP INDEX blocks_blocked_id_idx;
DROP INDEX friendships_friend_id_idx;
DROP INDEX messages_ongoing_calls_idx;
DROP INDEX messages_target_id_idx;
DROP INDEX messages_sender_id_idx;
DROP TABLE gif_sends;
