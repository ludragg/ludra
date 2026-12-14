-- +goose Up
UPDATE messages AS reply
SET reply_excerpt = target.file_name
FROM messages AS target
WHERE reply.reply_to = target.id
  AND reply.reply_kind = 'file'
  AND target.file_name IS NOT NULL;

-- +goose Down
SELECT 1;
