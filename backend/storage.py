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
    category TEXT NOT NULL DEFAULT '',
    genre TEXT NOT NULL DEFAULT '',
    status TEXT NOT NULL CHECK (status IN ('reading', 'finished', 'planned')),
    total_pages INTEGER NOT NULL CHECK (total_pages >= 0),
    description TEXT NOT NULL DEFAULT '',
    color TEXT NOT NULL,
    design INTEGER NOT NULL CHECK (design BETWEEN 0 AND 11),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    isbn TEXT,
    translator TEXT NOT NULL DEFAULT '',
    publication_date TEXT NOT NULL DEFAULT '',
    series TEXT NOT NULL DEFAULT '',
    language TEXT NOT NULL DEFAULT '',
    book_info TEXT NOT NULL DEFAULT '',
    format TEXT NOT NULL DEFAULT '',
    year INTEGER,
    current_page INTEGER CHECK (current_page IS NULL OR current_page > 0),
    start_date TEXT NOT NULL DEFAULT '',
    end_date TEXT NOT NULL DEFAULT '',
    rating INTEGER CHECK (rating IS NULL OR rating BETWEEN 0 AND 5),
    finished INTEGER NOT NULL DEFAULT 0 CHECK (finished IN (0,1)),
    collect INTEGER NOT NULL DEFAULT 0 CHECK (collect IN (0,1)),
    favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0,1)),
    url TEXT NOT NULL DEFAULT '',
    playlist_url TEXT NOT NULL DEFAULT '',
    cover_url TEXT NOT NULL DEFAULT '',
    side_cover_url TEXT NOT NULL DEFAULT '',
    custom_cover_url TEXT NOT NULL DEFAULT '',
    custom_side_cover_url TEXT NOT NULL DEFAULT '',
    cover_crops TEXT NOT NULL DEFAULT '{}',
    side_cover_crops TEXT NOT NULL DEFAULT '{}',
    cover_width_mm INTEGER,
    cover_height_mm INTEGER,
    thickness_mm INTEGER,
    dimension_sources TEXT NOT NULL DEFAULT '{}',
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
CREATE TABLE IF NOT EXISTS comments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL UNIQUE,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id, book_id) REFERENCES books(owner_id, id) ON DELETE CASCADE
);
CREATE TABLE IF NOT EXISTS sentences (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL,
    page INTEGER CHECK (page > 0),
    text TEXT NOT NULL,
    thoughts TEXT NOT NULL DEFAULT '',
    category TEXT NOT NULL DEFAULT 'highlight' CHECK (category IN ('highlight', 'favorite')),
    favorite INTEGER NOT NULL DEFAULT 0 CHECK (favorite IN (0, 1)),
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    legacy_entry_id INTEGER UNIQUE,
    FOREIGN KEY (owner_id, book_id) REFERENCES books(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS sentences_book ON sentences(owner_id, book_id, created_at DESC);
CREATE TABLE IF NOT EXISTS thoughts (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL,
    content TEXT NOT NULL,
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    legacy_entry_id INTEGER UNIQUE,
    FOREIGN KEY (owner_id, book_id) REFERENCES books(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS thoughts_book ON thoughts(owner_id, book_id, created_at DESC);
CREATE TABLE IF NOT EXISTS words (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL,
    word TEXT NOT NULL,
    meaning TEXT NOT NULL DEFAULT '',
    page INTEGER CHECK (page > 0),
    sentence TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    FOREIGN KEY (owner_id, book_id) REFERENCES books(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS words_book ON words(owner_id, book_id, created_at DESC);
CREATE TABLE IF NOT EXISTS reading_tracker (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    owner_id INTEGER NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    book_id INTEGER NOT NULL,
    date TEXT NOT NULL,
    title TEXT NOT NULL DEFAULT '',
    page INTEGER CHECK (page > 0),
    notes TEXT NOT NULL DEFAULT '',
    place TEXT NOT NULL DEFAULT '',
    weather TEXT NOT NULL DEFAULT '',
    music TEXT NOT NULL DEFAULT '',
    mood TEXT NOT NULL DEFAULT '',
    created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
    legacy_entry_id INTEGER UNIQUE,
    FOREIGN KEY (owner_id, book_id) REFERENCES books(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS reading_tracker_date ON reading_tracker(owner_id, date DESC, created_at DESC);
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
        # Add template metadata columns to databases created by earlier app versions.
        book_columns = {row['name'] for row in conn.execute('PRAGMA table_info(books)')}
        additions = {
            'category': "TEXT NOT NULL DEFAULT ''",
            'translator': "TEXT NOT NULL DEFAULT ''", 'publication_date': "TEXT NOT NULL DEFAULT ''",
            'series': "TEXT NOT NULL DEFAULT ''", 'language': "TEXT NOT NULL DEFAULT ''",
            'book_info': "TEXT NOT NULL DEFAULT ''", 'format': "TEXT NOT NULL DEFAULT ''",
            'year': 'INTEGER', 'current_page': 'INTEGER', 'start_date': "TEXT NOT NULL DEFAULT ''",
            'end_date': "TEXT NOT NULL DEFAULT ''", 'rating': 'INTEGER', 'finished': 'INTEGER NOT NULL DEFAULT 0',
            'collect': 'INTEGER NOT NULL DEFAULT 0', 'favorite': 'INTEGER NOT NULL DEFAULT 0',
            'url': "TEXT NOT NULL DEFAULT ''", 'playlist_url': "TEXT NOT NULL DEFAULT ''", 'cover_url': "TEXT NOT NULL DEFAULT ''",
            'side_cover_url': "TEXT NOT NULL DEFAULT ''",
            'custom_cover_url': "TEXT NOT NULL DEFAULT ''", 'custom_side_cover_url': "TEXT NOT NULL DEFAULT ''",
            'cover_crops': "TEXT NOT NULL DEFAULT '{}'", 'side_cover_crops': "TEXT NOT NULL DEFAULT '{}'",
            'cover_width_mm': 'INTEGER', 'cover_height_mm': 'INTEGER', 'thickness_mm': 'INTEGER',
            'dimension_sources': "TEXT NOT NULL DEFAULT '{}'",
        }
        for column, definition in additions.items():
            if column not in book_columns:
                conn.execute(f'ALTER TABLE books ADD COLUMN {column} {definition}')
        user_columns = {row['name'] for row in conn.execute('PRAGMA table_info(users)')}
        if 'firebase_uid' not in user_columns:
            conn.execute('ALTER TABLE users ADD COLUMN firebase_uid TEXT')
        if 'firebase_email' not in user_columns:
            conn.execute('ALTER TABLE users ADD COLUMN firebase_email TEXT')
        conn.execute('CREATE UNIQUE INDEX IF NOT EXISTS users_firebase_uid ON users(firebase_uid) WHERE firebase_uid IS NOT NULL')
        # Keep the original entries table intact while creating editable structured copies.
        conn.execute('''INSERT OR IGNORE INTO sentences
            (owner_id, book_id, page, text, created_at, updated_at, legacy_entry_id)
            SELECT owner_id, book_id, page, text, created_at, created_at, id
            FROM entries WHERE kind = 'quote' ''')
        conn.execute('''INSERT OR IGNORE INTO thoughts
            (owner_id, book_id, content, created_at, updated_at, legacy_entry_id)
            SELECT owner_id, book_id, text, created_at, created_at, id
            FROM entries WHERE kind = 'thought' ''')
        conn.execute('''INSERT OR IGNORE INTO reading_tracker
            (owner_id, book_id, date, title, page, notes, place, weather, music, mood,
             created_at, updated_at, legacy_entry_id)
            SELECT e.owner_id, e.book_id, e.date, b.title, e.page, e.text, e.place, e.weather,
                e.music, e.mood, e.created_at, e.created_at, e.id
            FROM entries e JOIN books b ON b.owner_id = e.owner_id AND b.id = e.book_id
            WHERE e.kind = 'session' ''')
        conn.execute('''UPDATE books SET current_page = (
            SELECT max(e.page) FROM entries e WHERE e.owner_id = books.owner_id AND e.book_id = books.id AND e.kind = 'session'
        ) WHERE current_page IS NULL''')
        conn.execute("UPDATE books SET finished = 1 WHERE status = 'finished' AND finished = 0")
