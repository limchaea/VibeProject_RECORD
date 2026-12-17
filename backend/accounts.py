import hashlib
import hmac
import os
import re
import secrets
import sqlite3
import time
from collections import OrderedDict
from threading import Lock
from typing import Annotated
from fastapi import APIRouter, Depends, HTTPException, Request, Response
if __package__:
    from .firebase_auth import verify_bearer
    from .demo import seed_demo
    from .schemas import LoginInput, SignupInput
    from .storage import db_connection
else:
    from firebase_auth import verify_bearer
    from demo import seed_demo
    from schemas import LoginInput, SignupInput
    from storage import db_connection
router = APIRouter()
DB = Annotated[sqlite3.Connection, Depends(db_connection)]
COOKIE = 'record_session'
SESSION_TTL = 30 * 24 * 60 * 60
PASSWORD_ROUNDS = 600_000
TOKEN_PATTERN = re.compile(r'[A-Za-z0-9_-]{43}')
DUMMY_SALT = bytes(16)
# Throttle credential attempts before doing password hashing. This MVP limit is per process.
AUTH_WINDOW = 60
AUTH_LIMITS = {'client': 60, 'account': 8}
_auth_attempts: OrderedDict[tuple, tuple[float, int]] = OrderedDict()
_auth_lock = Lock()
def limit_auth(request: Request, email: str) -> None:
    now = time.monotonic()
    ip = request.client.host if request.client else 'unknown'
    keys = (('client', ip), ('account', ip, email))
    with _auth_lock:
        while _auth_attempts:
            first = next(iter(_auth_attempts))
            if now - _auth_attempts[first][0] < AUTH_WINDOW:
                break
            _auth_attempts.popitem(last=False)
        for key in keys:
            if key in _auth_attempts and _auth_attempts[key][1] >= AUTH_LIMITS[key[0]]:
                raise HTTPException(429, '잠시 후 다시 시도해 주세요.', headers={'Retry-After': str(AUTH_WINDOW)})
        for key in keys:
            started, count = _auth_attempts.get(key, (now, 0))
            _auth_attempts[key] = (started, count + 1)
        while len(_auth_attempts) > 10_000:
            _auth_attempts.popitem(last=False)
def password_digest(password: str, salt: bytes) -> bytes:
    return hashlib.pbkdf2_hmac('sha256', password.encode('utf-8'), salt, PASSWORD_ROUNDS)
def hash_password(password: str) -> str:
    salt = secrets.token_bytes(16)
    return f'{salt.hex()}:{password_digest(password, salt).hex()}'
def verify_password(password: str, stored: str | None) -> bool:
    if stored is None:
        password_digest(password, DUMMY_SALT)
        return False
    salt, digest = stored.split(':', 1)
    return hmac.compare_digest(password_digest(password, bytes.fromhex(salt)), bytes.fromhex(digest))
def token_hash(token: str) -> str:
    return hashlib.sha256(token.encode('ascii')).hexdigest()
def read_token_hash(request: Request) -> str | None:
    token = request.cookies.get(COOKIE, '')
    return token_hash(token) if TOKEN_PATTERN.fullmatch(token) else None
def issue_session(conn: sqlite3.Connection, user_id: int) -> str:
    token = secrets.token_urlsafe(32)
    conn.execute('INSERT INTO sessions (token_hash, user_id, expires_at) VALUES (?, ?, ?)',
                 (token_hash(token), user_id, int(time.time()) + SESSION_TTL))
    return token
def cookie_options(request: Request) -> dict:
    return {
        'path': '/', 'httponly': True, 'samesite': 'lax',
        'secure': request.url.scheme == 'https' or os.getenv('RECORD_SECURE_COOKIES') == '1',
    }
def attach_session(response: Response, request: Request, token: str) -> None:
    response.set_cookie(COOKIE, token, max_age=SESSION_TTL, **cookie_options(request))
def revoke_session(conn: sqlite3.Connection, request: Request) -> None:
    digest = read_token_hash(request)
    if digest:
        conn.execute('DELETE FROM sessions WHERE token_hash = ?', (digest,))
def lookup_user(conn: sqlite3.Connection, request: Request) -> sqlite3.Row | None:
    claims = verify_bearer(request)
    if claims is not None:
        user = conn.execute('SELECT * FROM users WHERE firebase_uid = ? AND is_guest = 0',
                            (claims['uid'],)).fetchone()
        if user is None:
            raise HTTPException(401, '서재 계정을 먼저 연결해 주세요.')
        return user
    return lookup_cookie_user(conn, request)


def lookup_cookie_user(conn: sqlite3.Connection, request: Request) -> sqlite3.Row | None:
    digest = read_token_hash(request)
    if not digest:
        return None
    return conn.execute('''SELECT u.* FROM sessions s JOIN users u ON u.id = s.user_id
        WHERE s.token_hash = ? AND s.expires_at > ?''', (digest, int(time.time()))).fetchone()
def user_json(user: sqlite3.Row) -> dict:
    guest = bool(user['is_guest'])
    result = {'id': user['id'], 'name': user['name'], 'email': user['firebase_email'] or user['email'] or '',
              'isGuest': guest, 'isDemo': guest}
    if user['firebase_uid']:
        result['firebaseUid'] = user['firebase_uid']
    return result


def require_user(request: Request, conn: DB) -> sqlite3.Row:
    user = lookup_user(conn, request)
    if user is None:
        raise HTTPException(401, '먼저 내 서재를 열거나 로그인해 주세요.')
    return user
User = Annotated[sqlite3.Row, Depends(require_user)]
def create_guest(conn: sqlite3.Connection, request: Request, response: Response) -> sqlite3.Row:
    with conn:
        cursor = conn.execute('INSERT INTO users (name, is_guest) VALUES (?, 1)', ('게스트',))
        user_id = cursor.lastrowid
        seed_demo(conn, user_id)
        token = issue_session(conn, user_id)
        user = conn.execute('SELECT * FROM users WHERE id = ?', (user_id,)).fetchone()
    attach_session(response, request, token)
    return user
@router.post('/auth/signup', status_code=201)
def signup(data: SignupInput, request: Request, response: Response, conn: DB):
    limit_auth(request, data.email)
    name = data.name or data.email.split('@', 1)[0][:80]
    stored = hash_password(data.password)
    with conn:
        cursor = conn.execute('''INSERT INTO users (name, email, password_hash, is_guest)
            VALUES (?, ?, ?, 0) ON CONFLICT(email) DO NOTHING''', (name, data.email, stored))
        if not cursor.rowcount:
            raise HTTPException(409, '이미 가입한 이메일입니다.')
        user = conn.execute('SELECT * FROM users WHERE id = ?', (cursor.lastrowid,)).fetchone()
        revoke_session(conn, request)
        token = issue_session(conn, user['id'])
    attach_session(response, request, token)
    return {'user': user_json(user)}
@router.post('/auth/login')
def login(data: LoginInput, request: Request, response: Response, conn: DB):
    limit_auth(request, data.email)
    user = conn.execute('SELECT * FROM users WHERE email = ? AND is_guest = 0 AND firebase_uid IS NULL',
                        (data.email,)).fetchone()
    if not verify_password(data.password, user['password_hash'] if user else None):
        raise HTTPException(401, '이메일 또는 비밀번호를 다시 확인해 주세요.')
    with conn:
        revoke_session(conn, request)
        token = issue_session(conn, user['id'])
    attach_session(response, request, token)
    return {'user': user_json(user)}
@router.post('/auth/logout')
def logout(request: Request, response: Response, conn: DB):
    with conn:
        revoke_session(conn, request)
    response.delete_cookie(COOKIE, **cookie_options(request))
    return {'ok': True}


@router.post('/auth/firebase/session')
def firebase_session(request: Request, response: Response, conn: DB):
    claims = verify_bearer(request)
    if claims is None:
        raise HTTPException(401, 'Firebase 로그인이 필요해요.')
    uid = claims['uid']
    email = claims.get('email') if isinstance(claims.get('email'), str) else ''
    name = claims.get('name') if isinstance(claims.get('name'), str) else ''
    with conn:
        conn.execute('BEGIN IMMEDIATE')
        user = conn.execute('SELECT * FROM users WHERE firebase_uid = ?', (uid,)).fetchone()
        if user is None:
            # Legacy users require non-null credentials. These internal placeholders cannot
            # authenticate through the legacy login endpoint or link by email.
            internal_email = 'firebase-' + secrets.token_hex(24) + '@identity.invalid'
            placeholder = secrets.token_hex(16) + ':' + secrets.token_hex(32)
            cursor = conn.execute('''INSERT INTO users
                (name, email, password_hash, is_guest, firebase_uid, firebase_email)
                VALUES (?, ?, ?, 0, ?, ?)''',
                ((name or email or 'Reader')[:80], internal_email, placeholder, uid, email))
            user = conn.execute('SELECT * FROM users WHERE id = ?', (cursor.lastrowid,)).fetchone()
        # Retain this browser's guest session for returning to its separate library.
        # A previous signed-in legacy account must not reappear after Firebase logout.
        previous = lookup_cookie_user(conn, request)
        if previous is not None and not previous['is_guest']:
            revoke_session(conn, request)
            response.delete_cookie(COOKIE, **cookie_options(request))
    return {'user': user_json(user)}
