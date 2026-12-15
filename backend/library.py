import html
import json
import os
import re
import sqlite3
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from typing import Annotated
from fastapi import APIRouter, HTTPException, Path, Query
if __package__:
    from .accounts import DB, User, user_json
    from .schemas import BookInput, EntryInput, RecordInput, ThemeInput
else:
    from accounts import DB, User, user_json
    from schemas import BookInput, EntryInput, RecordInput, ThemeInput
router = APIRouter()
RowId = Annotated[int, Path(gt=0, le=2**63 - 1)]


def clean_api_text(value) -> str:
    if value is None: return ''
    return html.unescape(re.sub(r'<[^>]+>', '', str(value))).strip()


def yes24_image_url(value) -> str:
    url = clean_api_text(value)
    return re.sub(r'/(?:S|M|L|XL)$', '/XL', url, flags=re.IGNORECASE)


def request_json(url: str, headers: dict | None = None) -> dict:
    request = Request(url, headers={'Accept': 'application/json', 'User-Agent': 'RE-CORD/1.0', **(headers or {})})
    with urlopen(request, timeout=8) as response:
        return json.loads(response.read().decode('utf-8-sig'))


def yes24_item(item: dict) -> dict:
    """Normalize one YES24 result; dimensions are the physical book dimensions in mm."""
    isbn = clean_api_text(item.get('isbn13') or item.get('isbn10'))
    intro = (item.get('contentDetail') or {}).get('bookIntroduction') or ''
    series = item.get('series') or []
    source_rating = item.get('starScore')
    rating = min(5, max(0, round(float(source_rating) / 2))) if source_rating is not None else None
    return {
        'source': 'YES24', 'title': clean_api_text(item.get('title')),
        'author': clean_api_text(item.get('author')), 'publisher': clean_api_text(item.get('publisher')),
        'isbn': isbn, 'publicationDate': clean_api_text(item.get('publishDate')),
        'totalPages': item.get('pages') or None, 'rating': rating,
        'format': clean_api_text(item.get('itemFormat')), 'series': clean_api_text(series[0].get('seriesName')) if series else '',
        'description': clean_api_text(intro), 'coverUrl': yes24_image_url(item.get('cover')),
        'sideCoverUrl': clean_api_text(item.get('sideCover')),
        'coverWidthMm': item.get('width'), 'coverHeightMm': item.get('length'), 'thicknessMm': item.get('height'),
        'url': clean_api_text(item.get('link')),
    }


def yes24_books(query: str) -> list[dict]:
    key = os.getenv('YES24_API_KEY', '').strip()
    if not key: return []
    url = 'https://apis.yes24.com/v1/goods/itemList?' + urlencode({
        'query': query, 'category': 'BOOK', 'sort': 'RELATION', 'page': 1, 'pageSize': 10, 'detail': 'Y',
    })
    response = request_json(url, {'X-Api-Key': key})
    if not response.get('success'): return []
    items = response.get('data', {}).get('items', [])
    return [book for book in (yes24_item(item) for item in items) if book['title']]


def yes24_book_by_isbn(isbn: str) -> dict | None:
    key = os.getenv('YES24_API_KEY', '').strip()
    if not key or not re.fullmatch(r'\d{13}', isbn):
        return None
    url = 'https://apis.yes24.com/v1/goods/itemDetail?' + urlencode({
        'searchType': 'ISBN13', 'query': isbn, 'detail': 'Y',
    })
    response = request_json(url, {'X-Api-Key': key})
    if not response.get('success'):
        return None
    data = response.get('data', {})
    item = data.get('item') or data.get('items', [{}])[0]
    result = yes24_item(item) if item else None
    return result if result and result['isbn'] == isbn else None


def nested_nl_records(value) -> list[dict]:
    records=[]
    if isinstance(value, list):
        for child in value: records.extend(nested_nl_records(child))
    elif isinstance(value, dict):
        if any(k in value for k in ('title_info','titleInfo','title')):
            records.append(value)
        else:
            for child in value.values(): records.extend(nested_nl_records(child))
    return records


def nl_books(query: str) -> list[dict]:
    key = os.getenv('NLK_OPENAPI_KEY', '').strip()
    if not key: return []
    params = urlencode({'key': key, 'apiType': 'json', 'srchTarget': 'title', 'kwd': query,
                        'pageNum': 1, 'pageSize': 10, 'category': '도서', 'sort': 'ititle'})
    request = Request('https://www.nl.go.kr/NL/search/openApi/search.do?' + params,
                      headers={'Accept': 'application/json', 'User-Agent': 'RE-CORD/1.0'})
    with urlopen(request, timeout=8) as response:
        raw=response.read().decode('utf-8-sig')
    try:
        payload=json.loads(raw)
        records=nested_nl_records(payload)
    except json.JSONDecodeError:
        root=ElementTree.fromstring(raw)
        records=[{child.tag.split('}')[-1]:''.join(child.itertext()) for child in row}
                 for row in root.iter() if any(child.tag.split('}')[-1] in ('title_info','titleInfo') for child in row)]
    results=[]
    for item in records:
        pick=lambda *names: next((item[name] for name in names if item.get(name)), '')
        title=clean_api_text(pick('title_info','titleInfo','title'))
        if not title: continue
        year=clean_api_text(pick('pub_year_info','pubYearInfo','pub_year'))
        isbn=clean_api_text(pick('isbn','ISBN'))
        results.append({'source':'국립중앙도서관','title':title,
            'author':clean_api_text(pick('author_info','authorInfo','author')),
            'publisher':clean_api_text(pick('pub_info','pubInfo','publisher')),
            'publicationDate':year[:10], 'isbn':re.sub(r'[^0-9Xx]','',isbn),
            'totalPages':None, 'rating':None, 'format':'', 'series':'', 'description':'',
            'coverUrl':clean_api_text(pick('cover','cover_url','coverUrl','image_url')),
            'sideCoverUrl':clean_api_text(pick('sideCover','side_cover','sideCoverUrl','side_cover_url')),
            'coverWidthMm':None, 'coverHeightMm':None, 'thicknessMm':None,
            'url':clean_api_text(pick('detail_link','detailLink','org_link','orgLink'))})
    return results


@router.get('/books/search')
def search_books(q: str = Query(min_length=2, max_length=100)):
    query=q.strip()
    if len(query)<2: raise HTTPException(422,'책 제목을 두 글자 이상 입력해 주세요.')
    errors=[]
    if os.getenv('YES24_API_KEY','').strip():
        try:
            results=yes24_books(query)
            if results: return {'provider':'yes24','fallback':False,'results':results}
        except (HTTPError,URLError,TimeoutError,ValueError) as exc:
            errors.append(f'YES24 검색 오류: {exc}')
    if os.getenv('NLK_OPENAPI_KEY','').strip():
        try:
            results=nl_books(query)
            if results: return {'provider':'national-library','fallback':True,'results':results}
        except (HTTPError,URLError,TimeoutError,ValueError,ElementTree.ParseError) as exc:
            errors.append(f'국립중앙도서관 검색 오류: {exc}')
    if not os.getenv('NLK_OPENAPI_KEY','').strip() and not os.getenv('YES24_API_KEY','').strip():
        return {'provider':None,'fallback':False,'results':[],'message':'검색 API 키를 .env에 입력하면 사용할 수 있어요.'}
    return {'provider':None,'fallback':False,'results':[],'message':'검색 결과를 불러오지 못했어요. '+(' · '.join(errors) if errors else '다른 제목으로 다시 검색해 주세요.')}


@router.get('/books/isbn/{isbn}')
def lookup_book_by_isbn(isbn: str):
    normalized = re.sub(r'[\s-]', '', isbn).upper()
    if not re.fullmatch(r'\d{13}', normalized):
        raise HTTPException(422, '13자리 ISBN을 입력해 주세요.')
    if not os.getenv('YES24_API_KEY', '').strip():
        raise HTTPException(503, 'YES24 API 키를 설정해 주세요.')
    try:
        result = yes24_book_by_isbn(normalized)
    except (HTTPError, URLError, TimeoutError, ValueError) as exc:
        raise HTTPException(502, 'YES24 ISBN 상세 조회에 실패했습니다.') from exc
    if not result:
        raise HTTPException(404, '해당 ISBN의 YES24 도서 정보를 찾지 못했습니다.')
    return result
def book_json(row: sqlite3.Row) -> dict:
    result = {
        'id': row['id'], 'title': row['title'], 'author': row['author'], 'publisher': row['publisher'],
        'category': row['category'],
        'genre': row['genre'], 'status': row['status'], 'totalPages': row['total_pages'],
        'description': row['description'], 'color': row['color'], 'design': row['design'],
        'createdAt': row['created_at'],
        'translator': row['translator'], 'publicationDate': row['publication_date'], 'series': row['series'],
        'language': row['language'], 'bookInfo': row['book_info'], 'format': row['format'], 'year': row['year'],
        'currentPage': row['current_page'], 'startDate': row['start_date'], 'endDate': row['end_date'],
        'rating': row['rating'], 'finished': bool(row['finished']), 'collect': bool(row['collect']),
        'favorite': bool(row['favorite']), 'url': row['url'], 'playlistUrl': row['playlist_url'],
        'coverUrl': row['cover_url'],
        'sideCoverUrl': row['side_cover_url'],
        'coverWidthMm': row['cover_width_mm'], 'coverHeightMm': row['cover_height_mm'],
        'thicknessMm': row['thickness_mm'],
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
        comments = conn.execute('SELECT * FROM comments WHERE owner_id = ?', (owner,)).fetchall()
        sentences = conn.execute('SELECT * FROM sentences WHERE owner_id = ? ORDER BY created_at DESC, id DESC', (owner,)).fetchall()
        thoughts = conn.execute('SELECT * FROM thoughts WHERE owner_id = ? ORDER BY created_at DESC, id DESC', (owner,)).fetchall()
        words = conn.execute('SELECT * FROM words WHERE owner_id = ? ORDER BY created_at DESC, id DESC', (owner,)).fetchall()
        trackers = conn.execute('SELECT * FROM reading_tracker WHERE owner_id = ? ORDER BY date DESC, created_at DESC, id DESC', (owner,)).fetchall()
    return {
        'user': user_json(current),
        'books': [book_json(r) for r in books],
        'entries': [entry_json(r) for r in entries],
        'comments': [{'id':r['id'],'bookId':r['book_id'],'content':r['content'],'createdAt':r['created_at'],'updatedAt':r['updated_at']} for r in comments],
        'sentences': [{'id':r['id'],'bookId':r['book_id'],'page':r['page'],'text':r['text'],'thoughts':r['thoughts'],'category':r['category'],'favorite':bool(r['favorite']),'legacyEntryId':r['legacy_entry_id'],'createdAt':r['created_at'],'updatedAt':r['updated_at']} for r in sentences],
        'thoughts': [{'id':r['id'],'bookId':r['book_id'],'content':r['content'],'legacyEntryId':r['legacy_entry_id'],'createdAt':r['created_at'],'updatedAt':r['updated_at']} for r in thoughts],
        'words': [{'id':r['id'],'bookId':r['book_id'],'word':r['word'],'meaning':r['meaning'],'page':r['page'],'sentence':r['sentence'],'createdAt':r['created_at'],'updatedAt':r['updated_at']} for r in words],
        'readingTracker': [{'id':r['id'],'bookId':r['book_id'],'date':r['date'],'title':r['title'],'page':r['page'],'notes':r['notes'],'place':r['place'],'weather':r['weather'],'music':r['music'],'mood':r['mood'],'legacyEntryId':r['legacy_entry_id'],'createdAt':r['created_at'],'updatedAt':r['updated_at']} for r in trackers],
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
    return (data.title, data.author, data.publisher, data.category, data.genre, data.status,
            data.totalPages, data.description, data.color, data.design, data.isbn, data.translator,
            data.publicationDate, data.series, data.language, data.bookInfo, data.format, data.year,
            data.currentPage, data.startDate, data.endDate, data.rating, int(data.finished), int(data.collect),
            int(data.favorite), data.url, data.playlistUrl, data.coverUrl, data.sideCoverUrl,
            data.coverWidthMm, data.coverHeightMm, data.thicknessMm)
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
            (owner_id, title, author, publisher, category, genre, status, total_pages, description, color, design, isbn,
             translator, publication_date, series, language, book_info, format, year, current_page, start_date, end_date,
             rating, finished, collect, favorite, url, playlist_url, cover_url, side_cover_url,
             cover_width_mm, cover_height_mm, thickness_mm)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)''',
            (owner, *book_values(data)))
        return book_json(owned_book(conn, owner, cursor.lastrowid))
@router.put('/books/{id}')
def update_book(id: RowId, data: BookInput, conn: DB, user: User):
    owner = user['id']
    with conn:
        conn.execute('BEGIN IMMEDIATE')
        owned_book(conn, owner, id)
        maximum = conn.execute('SELECT max(page) FROM entries WHERE owner_id = ? AND book_id = ?', (owner, id)).fetchone()[0]
        check_page(maximum, data.totalPages)
        check_page(data.currentPage, data.totalPages)
        conn.execute('''UPDATE books SET title = ?, author = ?, publisher = ?, category = ?, genre = ?, status = ?,
            total_pages = ?, description = ?, color = ?, design = ?, isbn = ?, translator = ?, publication_date = ?,
            series = ?, language = ?, book_info = ?, format = ?, year = ?, current_page = ?, start_date = ?, end_date = ?,
            rating = ?, finished = ?, collect = ?, favorite = ?, url = ?, playlist_url = ?, cover_url = ?, side_cover_url = ?,
            cover_width_mm = ?, cover_height_mm = ?, thickness_mm = ? WHERE owner_id = ? AND id = ?''',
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
        if data.kind == 'session' and data.page is not None:
            conn.execute('UPDATE books SET current_page = ? WHERE owner_id = ? AND id = ?', (data.page, owner, data.bookId))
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
        if data.kind == 'session' and data.page is not None:
            conn.execute('UPDATE books SET current_page = ? WHERE owner_id = ? AND id = ?', (data.page, owner, data.bookId))
        return entry_json(owned_entry(conn, owner, id))
@router.delete('/entries/{id}')
def delete_entry(id: RowId, conn: DB, user: User):
    with conn:
        result = conn.execute('DELETE FROM entries WHERE owner_id = ? AND id = ?', (user['id'], id))
        if not result.rowcount:
            raise HTTPException(404, '기록을 찾을 수 없습니다.')
    return {'ok': True}


RECORDS = {
    'comment': ('comments', ('content',)),
    'sentence': ('sentences', ('page', 'text', 'thoughts', 'category', 'favorite')),
    'thought': ('thoughts', ('content',)),
    'word': ('words', ('word', 'meaning', 'page', 'sentence')),
    'tracker': ('reading_tracker', ('date', 'title', 'page', 'notes', 'place', 'weather', 'music', 'mood')),
}


def record_json(kind: str, row: sqlite3.Row) -> dict:
    fields = {
        'comment': ('content',),
        'sentence': ('page', 'text', 'thoughts', 'category', 'favorite'),
        'thought': ('content',),
        'word': ('word', 'meaning', 'page', 'sentence'),
        'tracker': ('date', 'title', 'page', 'notes', 'place', 'weather', 'music', 'mood'),
    }[kind]
    result = {'id': row['id'], 'bookId': row['book_id'], **{f: row[f] for f in fields},
              'createdAt': row['created_at'], 'updatedAt': row['updated_at']}
    if kind == 'sentence': result['favorite'] = bool(result['favorite'])
    return result


def record_values(kind: str, data: RecordInput) -> tuple:
    fields = RECORDS[kind][1]
    return tuple(int(getattr(data, f)) if f == 'favorite' else getattr(data, f) for f in fields)


@router.post('/books/{book_id}/records/{kind}', status_code=201)
def create_record(book_id: RowId, kind: str, data: RecordInput, conn: DB, user: User):
    if kind not in RECORDS: raise HTTPException(404, '기록 유형을 찾을 수 없습니다.')
    owner = user['id']; book = owned_book(conn, owner, book_id)
    if data.bookId != book_id: raise HTTPException(422, '책 정보가 일치하지 않습니다.')
    if data.page is not None: check_page(data.page, book['total_pages'])
    table, fields = RECORDS[kind]; values = record_values(kind, data)
    required = {'comment': 0, 'sentence': 1, 'thought': 0, 'word': 0, 'tracker': -1}[kind]
    if required >= 0 and not values[required]: raise HTTPException(422, '내용을 입력해 주세요.')
    with conn:
        if kind == 'comment':
            conn.execute("INSERT INTO comments(owner_id,book_id,content) VALUES(?,?,?) ON CONFLICT(book_id) DO UPDATE SET content=excluded.content, updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now')", (owner, book_id, *values))
            row = conn.execute('SELECT * FROM comments WHERE owner_id=? AND book_id=?', (owner, book_id)).fetchone()
        else:
            cols = ','.join(('owner_id','book_id',*fields)); marks = ','.join('?' for _ in range(len(fields)+2))
            cur = conn.execute(f'INSERT INTO {table}({cols}) VALUES({marks})', (owner, book_id, *values))
            row = conn.execute(f'SELECT * FROM {table} WHERE owner_id=? AND id=?', (owner,cur.lastrowid)).fetchone()
        if kind == 'tracker' and data.page is not None:
            conn.execute('UPDATE books SET current_page=? WHERE owner_id=? AND id=?',(data.page,owner,book_id))
    return record_json(kind, row)


@router.put('/records/{kind}/{record_id}')
def update_record(kind: str, record_id: RowId, data: RecordInput, conn: DB, user: User):
    if kind not in RECORDS: raise HTTPException(404, '기록 유형을 찾을 수 없습니다.')
    owner=user['id']; book=owned_book(conn,owner,data.bookId)
    if data.page is not None: check_page(data.page,book['total_pages'])
    table,fields=RECORDS[kind]; values=record_values(kind,data)
    required={'comment':0,'sentence':1,'thought':0,'word':0,'tracker':-1}[kind]
    if required >= 0 and not values[required]: raise HTTPException(422,'내용을 입력해 주세요.')
    with conn:
        if conn.execute(f'SELECT 1 FROM {table} WHERE owner_id=? AND id=?',(owner,record_id)).fetchone() is None:
            raise HTTPException(404,'기록을 찾을 수 없습니다.')
        setters=','.join(f'{f}=?' for f in fields)
        conn.execute(f"UPDATE {table} SET book_id=?,{setters},updated_at=strftime('%Y-%m-%dT%H:%M:%fZ','now') WHERE owner_id=? AND id=?",(data.bookId,*values,owner,record_id))
        if kind == 'tracker' and data.page is not None:
            conn.execute('UPDATE books SET current_page=? WHERE owner_id=? AND id=?',(data.page,owner,data.bookId))
        row=conn.execute(f'SELECT * FROM {table} WHERE owner_id=? AND id=?',(owner,record_id)).fetchone()
    return record_json(kind,row)


@router.delete('/records/{kind}/{record_id}')
def delete_record(kind: str, record_id: RowId, conn: DB, user: User):
    if kind not in RECORDS: raise HTTPException(404, '기록 유형을 찾을 수 없습니다.')
    table=RECORDS[kind][0]
    with conn:
        result=conn.execute(f'DELETE FROM {table} WHERE owner_id=? AND id=?',(user['id'],record_id))
        if not result.rowcount: raise HTTPException(404,'기록을 찾을 수 없습니다.')
    return {'ok':True}


@router.put('/preferences')
def update_preferences(data: ThemeInput, conn: DB, user: User):
    with conn:
        conn.execute('UPDATE users SET theme = ? WHERE id = ?', (data.theme, user['id']))
    return {'theme': data.theme}
