-- MCP bridge stores only manually shared, minimal snapshots (24h).
CREATE TABLE IF NOT EXISTS snapshots (owner TEXT PRIMARY KEY, payload TEXT NOT NULL, expires INTEGER NOT NULL, proposal TEXT);
CREATE TABLE IF NOT EXISTS clients (id TEXT PRIMARY KEY, redirects TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS auth_codes (hash TEXT PRIMARY KEY, owner TEXT NOT NULL, client TEXT NOT NULL, redirect TEXT NOT NULL, challenge TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE TABLE IF NOT EXISTS tokens (hash TEXT PRIMARY KEY, owner TEXT NOT NULL, client TEXT NOT NULL, expires INTEGER NOT NULL);
CREATE INDEX IF NOT EXISTS tokens_owner ON tokens(owner);
CREATE INDEX IF NOT EXISTS auth_codes_owner ON auth_codes(owner);
CREATE INDEX IF NOT EXISTS snapshots_exp ON snapshots(expires);
CREATE INDEX IF NOT EXISTS clients_exp ON clients(expires);
CREATE INDEX IF NOT EXISTS codes_exp ON auth_codes(expires);
CREATE INDEX IF NOT EXISTS tokens_exp ON tokens(expires);
