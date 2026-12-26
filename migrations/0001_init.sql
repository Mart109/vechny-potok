CREATE TABLE IF NOT EXISTS services (
  id            TEXT PRIMARY KEY,
  site          TEXT NOT NULL,
  category      TEXT NOT NULL,
  landing_url   TEXT NOT NULL,
  pay_url       TEXT NOT NULL,
  commission    INTEGER NOT NULL CHECK(commission BETWEEN 5 AND 50),
  email         TEXT NOT NULL,
  status        TEXT NOT NULL DEFAULT 'pending'
                CHECK(status IN ('pending','verified','approved','rejected')),
  verify_token  TEXT,
  reject_reason TEXT,
  clicks        INTEGER NOT NULL DEFAULT 0,
  created_at    TEXT NOT NULL DEFAULT (datetime('now')),
  verified_at   TEXT,
  approved_at   TEXT
);

CREATE INDEX IF NOT EXISTS idx_services_status ON services(status);
CREATE INDEX IF NOT EXISTS idx_services_commission ON services(commission DESC);
CREATE INDEX IF NOT EXISTS idx_services_email ON services(email);

CREATE TABLE IF NOT EXISTS clicks (
  id          INTEGER PRIMARY KEY AUTOINCREMENT,
  service_id  TEXT NOT NULL,
  ip          TEXT,
  user_agent  TEXT,
  created_at  TEXT NOT NULL DEFAULT (datetime('now')),
  FOREIGN KEY (service_id) REFERENCES services(id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS idx_clicks_service ON clicks(service_id);

CREATE TABLE IF NOT EXISTS sessions (
  token      TEXT PRIMARY KEY,
  expires_at TEXT NOT NULL,
  created_at TEXT NOT NULL DEFAULT (datetime('now'))
);

CREATE INDEX IF NOT EXISTS idx_sessions_expires ON sessions(expires_at);