import os
import sqlite3
from contextlib import closing

PROJECT_DATA_DIR = os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), 'data')
DB_PATH = os.getenv('RECORD_DB_PATH', os.path.join(PROJECT_DATA_DIR, 'app.db'))

SCHEMA = '''
CREATE TABLE IF NOT EXISTS users (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    email TEXT UNIQUE,
    password_hash TEXT,
    is_guest INTEGER NOT NULL CHECK (is_guest IN (0, 1)),
    theme TEXT NOT NULL DEFAULT 'system' CHECK (theme IN ('light', 'dark', 'system')),
    CHECK ((is_guest = 1 AND email IS NULL AND password_hash IS NULL)
        OR (is_guest = 0 AND email IS NOT NULL AND password_hash IS NOT NULL))
);
CREATE TABLE IF NOT EXISTS sessions (
    token_hash TEXT PRIMARY KEY,
    user_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at INTEGER NOT NULL
);
CREATE INDEX IF NOT EXISTS sessions_expiry ON sessions(expires_at);
CREATE INDEX IF NOT EXISTS sessions_user ON sessions(user_id);
CREATE TABLE IF NOT EXISTS books (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    title TEXT NOT NULL,
    author TEXT NOT NULL,
    publisher TEXT NOT NULL DEFAULT '',
    genre TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('reading', 'finished', 'planned')),
    total_pages INTEGER NOT NULL CHECK (total_pages >= 0),
    description TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL,
    design INTEGER NOT NULL CHECK (design BETWEEN 0 AND 11),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    isbn TEXT,
    UNIQUE (owner_id, id)
);
CREATE TABLE IF NOT EXISTS entries (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL,
    kind TEXT NOT NULL CHECK (kind IN ('session', 'quote', 'thought')),
    date TEXT NOT NULL,
    text TEXT NOT NULL DEFAULT '',
    page INTEGER CHECK (page > 0),
    place TEXT NOT NULL DEFAULT '',
    weather TEXT NOT NULL DEFAULT '',
    music TEXT NOT NULL DEFAULT '',
    mood TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    is_demo INTEGER NOT NULL DEFAULT 0 CHECK (is_demo IN (0, 1)),
    CHECK (length(trim(text)) > 0 OR (kind = 'session' AND page IS NOT NULL)),
    FOREIGN KEY (owner_id, book_id) REFERENCES books(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS entries_book ON entries(owner_id, book_id, page);
CREATE INDEX IF NOT EXISTS entries_archive ON entries(owner_id, date DESC, created_at DESC, id DESC);
'''


def get_db() -> sqlite3.Connection:
    conn = sqlite3.connect(DB_PATH, timeout=5, check_same_thread=False)
    conn.row_factory = sqlite3.Row
    conn.execute('PRAGMA foreign_keys = ON')
    return conn


def db_connection():
    with closing(get_db()) as conn:
        yield conn


def init_db() -> None:
    os.makedirs(os.path.dirname(os.path.abspath(DB_PATH)), exist_ok=True)
    with closing(get_db()) as conn:
        conn.executescript(SCHEMA)
