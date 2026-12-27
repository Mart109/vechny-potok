PRAGMA foreign_keys=OFF;

DROP TABLE IF EXISTS clicks;

CREATE TABLE services_new (
  id            TEXT PRIMARY KEY,
  site          TEXT NOT NULL,
  category      TEXT NOT NULL,
  landing_url   TEXT NOT NULL,
  pay_url       TEXT NOT NULL,
  commission    INTEGER NOT NULL CHECK(commission BETWEEN 5 AND 50),
  email         TEXT NOT NULL,
  password_hash TEXT NOT NULL DEFAULT '',
  password_salt TEXT NOT NULL DEFAULT '',
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK(status IN ('pending','approved','hidden','rejected')),
  manage_token  TEXT NOT NULL UNIQUE,
  reject_reason TEXT,
  clicks        INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  approved_at   TEXT
);

INSERT INTO services_new (
  id, site, category, landing_url, pay_url, commission, email,
  status, manage_token, reject_reason, clicks, created_at, approved_at
)
SELECT
  id, site, category, landing_url, pay_url, commission, email,
  CASE WHEN status = 'verified' THEN 'pending' ELSE status END,
  COALESCE(manage_token, lower(hex(randomblob(24)))),
  reject_reason, clicks, created_at, approved_at
FROM services;

DROP TABLE services;
ALTER TABLE services_new RENAME TO services;

CREATE INDEX IF NOT EXISTS idx_services_status ON services(status);
CREATE INDEX IF NOT EXISTS idx_services_commission ON services(commission DESC);
CREATE INDEX IF NOT EXISTS idx_services_email ON services(email);
CREATE UNIQUE INDEX IF NOT EXISTS idx_services_manage_token ON services(manage_token);

CREATE TABLE IF NOT EXISTS clicks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id  TEXT NOT NULL,
  ip          TEXT,
  user_agent  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_clicks_service ON clicks(service_id);

PRAGMA foreign_keys=ON;