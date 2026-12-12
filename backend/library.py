import sqlite3
from typing import Annotated
from fastapi import APIRouter, HTTPException, Path
if __package__:
    from .accounts import DB, User, user_json
    from .schemas import BookInput, EntryInput, ThemeInput
else:
    from accounts import DB, User, user_json
    from schemas import BookInput, EntryInput, ThemeInput
router = APIRouter()
RowId = Annotated[int, Path(gt=0, le=2**63 - 1)]
def book_json(row: sqlite3.Row) -> dict:
    result = {
        'id': row['id'], 'title': row['title'], 'author': row['author'], 'publisher': row['publisher'],
        'genre': row['genre'], 'status': row['status'], 'totalPages': row['total_pages'],
        'description': row['description'], 'color': row['color'], 'design': row['design'],
        'createdAt': row['created_at'],
    }
    if row['isbn'] is not None:
        result['isbn'] = row['isbn']
    return result
def entry_json(row: sqlite3.Row) -> dict:
    return {
        'id': row['id'], 'bookId': row['book_id'], 'kind': row['kind'], 'date': row['date'],
        'text': row['text'], 'page': row['page'], 'place': row['place'], 'weather': row['weather'],
        'music': row['music'], 'mood': row['mood'], 'createdAt': row['created_at'],
        'isDemo': bool(row['is_demo']),
    }
def workspace_json(conn: sqlite3.Connection, user: sqlite3.Row) -> dict:
    owner = user['id']
    # Use one read snapshot so the shelf and journal agree during concurrent edits.
    with conn:
        conn.execute('BEGIN')
        current = conn.execute('SELECT * FROM users WHERE id = ?', (owner,)).fetchone()
        books = conn.execute('SELECT * FROM books WHERE owner_id = ? ORDER BY id', (owner,)).fetchall()
        entries = conn.execute('''SELECT * FROM entries WHERE owner_id = ?
            ORDER BY date DESC, created_at DESC, id DESC''', (owner,)).fetchall()
    return {
        'user': user_json(current),
        'books': [book_json(r) for r in books],
        'entries': [entry_json(r) for r in entries],
        'theme': current['theme'],
    }
def owned_book(conn: sqlite3.Connection, owner: int, book_id: int) -> sqlite3.Row:
    book = conn.execute('SELECT * FROM books WHERE owner_id = ? AND id = ?', (owner, book_id)).fetchone()
    if book is None:
        raise HTTPException(404, '책을 찾을 수 없습니다.')
    return book
def owned_entry(conn: sqlite3.Connection, owner: int, entry_id: int) -> sqlite3.Row:
    entry = conn.execute('SELECT * FROM entries WHERE owner_id = ? AND id = ?', (owner, entry_id)).fetchone()
    if entry is None:
        raise HTTPException(404, '기록을 찾을 수 없습니다.')
    return entry
def book_values(data: BookInput) -> tuple:
    return (data.title, data.author, data.publisher, data.genre, data.status,
            data.totalPages, data.description, data.color, data.design, data.isbn)
def entry_values(data: EntryInput) -> tuple:
    return (data.bookId, data.kind, data.date, data.text, data.page, data.place,
            data.weather, data.music, data.mood)
def check_page(page: int | None, total_pages: int) -> None:
    if total_pages and page is not None and page > total_pages:
        raise HTTPException(422, '기록 페이지는 책의 전체 페이지를 넘을 수 없습니다.')
@router.post('/books', status_code=201)
def create_book(data: BookInput, conn: DB, user: User):
    owner = user['id']
    with conn:
        cursor = conn.execute('''INSERT INTO books
            (owner_id, title, author, publisher, genre, status, total_pages, description, color, design, isbn)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)''', (owner, *book_values(data)))
        return book_json(owned_book(conn, owner, cursor.lastrowid))
@router.put('/books/{id}')
def update_book(id: RowId, data: BookInput, conn: DB, user: User):
    owner = user['id']
    with conn:
        conn.execute('BEGIN IMMEDIATE')
        owned_book(conn, owner, id)
        maximum = conn.execute('SELECT max(page) FROM entries WHERE owner_id = ? AND book_id = ?', (owner, id)).fetchone()[0]
        check_page(maximum, data.totalPages)
        conn.execute('''UPDATE books SET title = ?, author = ?, publisher = ?, genre = ?, status = ?,
            total_pages = ?, description = ?, color = ?, design = ?, isbn = ? WHERE owner_id = ? AND id = ?''',
            (*book_values(data), owner, id))
        return book_json(owned_book(conn, owner, id))
@router.delete('/books/{id}')
def delete_book(id: RowId, conn: DB, user: User):
    with conn:
        result = conn.execute('DELETE FROM books WHERE owner_id = ? AND id = ?', (user['id'], id))
        if not result.rowcount:
            raise HTTPException(404, '책을 찾을 수 없습니다.')
    return {'ok': True}
@router.post('/entries', status_code=201)
def create_entry(data: EntryInput, conn: DB, user: User):
    owner = user['id']
    with conn:
        conn.execute('BEGIN IMMEDIATE')
        book = owned_book(conn, owner, data.bookId)
        check_page(data.page, book['total_pages'])
        cursor = conn.execute('''INSERT INTO entries
            (owner_id, book_id, kind, date, text, page, place, weather, music, mood)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)''', (owner, *entry_values(data)))
        return entry_json(owned_entry(conn, owner, cursor.lastrowid))
@router.put('/entries/{id}')
def update_entry(id: RowId, data: EntryInput, conn: DB, user: User):
    owner = user['id']
    with conn:
        conn.execute('BEGIN IMMEDIATE')
        owned_entry(conn, owner, id)
        book = owned_book(conn, owner, data.bookId)
        check_page(data.page, book['total_pages'])
        conn.execute('''UPDATE entries SET book_id = ?, kind = ?, date = ?, text = ?, page = ?,
            place = ?, weather = ?, music = ?, mood = ? WHERE owner_id = ? AND id = ?''',
            (*entry_values(data), owner, id))
        return entry_json(owned_entry(conn, owner, id))
@router.delete('/entries/{id}')
def delete_entry(id: RowId, conn: DB, user: User):
    with conn:
        result = conn.execute('DELETE FROM entries WHERE owner_id = ? AND id = ?', (user['id'], id))
        if not result.rowcount:
            raise HTTPException(404, '기록을 찾을 수 없습니다.')
    return {'ok': True}
@router.put('/preferences')
def update_preferences(data: ThemeInput, conn: DB, user: User):
    with conn:
        conn.execute('UPDATE users SET theme = ? WHERE id = ?', (data.theme, user['id']))
    return {'theme': data.theme}
