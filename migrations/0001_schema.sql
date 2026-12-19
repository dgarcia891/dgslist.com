CREATE TABLE IF NOT EXISTS suppliers (id TEXT PRIMARY KEY, name TEXT NOT NULL, base_url TEXT NOT NULL, active INTEGER NOT NULL DEFAULT 1);
CREATE TABLE IF NOT EXISTS products (
  id INTEGER PRIMARY KEY AUTOINCREMENT, slug TEXT UNIQUE NOT NULL, title TEXT NOT NULL, brand TEXT, category TEXT NOT NULL,
  supplier_id TEXT NOT NULL, handle TEXT NOT NULL, cost_cents INTEGER NOT NULL, price_cents INTEGER NOT NULL,
  status TEXT NOT NULL DEFAULT 'live', blurb TEXT, description TEXT, why TEXT, auto INTEGER NOT NULL DEFAULT 0,
  created_at TEXT NOT NULL DEFAULT (datetime('now')), checked_at TEXT, UNIQUE (supplier_id, handle));
CREATE TABLE IF NOT EXISTS searches (id INTEGER PRIMARY KEY AUTOINCREMENT, q TEXT NOT NULL, results INTEGER NOT NULL, sourced INTEGER NOT NULL DEFAULT 0, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE INDEX IF NOT EXISTS searches_q ON searches (q, created_at);
CREATE TABLE IF NOT EXISTS requests (id INTEGER PRIMARY KEY AUTOINCREMENT, q TEXT NOT NULL, email TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'open', created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS waitlist (id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, email TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'waiting', created_at TEXT NOT NULL DEFAULT (datetime('now')), UNIQUE (product_id, email));
CREATE TABLE IF NOT EXISTS subscribers (email TEXT PRIMARY KEY, created_at TEXT NOT NULL DEFAULT (datetime('now')));
CREATE TABLE IF NOT EXISTS orders (
  id INTEGER PRIMARY KEY AUTOINCREMENT, product_id INTEGER NOT NULL, title TEXT NOT NULL, email TEXT NOT NULL, name TEXT,
  price_cents INTEGER NOT NULL, cost_cents INTEGER NOT NULL, shipping_cents INTEGER NOT NULL DEFAULT 0, source_url TEXT,
  status TEXT NOT NULL, stripe_session TEXT, created_at TEXT NOT NULL DEFAULT (datetime('now')));
