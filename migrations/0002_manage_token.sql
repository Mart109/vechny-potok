ALTER TABLE services ADD COLUMN manage_token TEXT;

CREATE UNIQUE INDEX IF NOT EXISTS idx_services_manage_token
  ON services(manage_token);

-- выдаём токены уже существующим заявкам
UPDATE services
SET manage_token = lower(hex(randomblob(24)))
WHERE manage_token IS NULL;