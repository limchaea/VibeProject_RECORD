import html
import json
import os
import re
import sqlite3
import time
import unicodedata
from functools import lru_cache
from urllib.error import HTTPError, URLError
from urllib.parse import urlencode
from urllib.request import Request, urlopen
from xml.etree import ElementTree
from typing import Annotated
from datetime import datetime, timezone
from datetime import date
from urllib.parse import urlsplit
from fastapi import APIRouter, HTTPException, Path, Query
if __package__:
    from .accounts import DB, User, user_json
    from .book_dimensions import FIELDS, dimensions, nlk_dimensions
    from .isbn import normalize_isbn13, valid_isbn, isbn10_to_isbn13, isbn_to_isbn13
    from .schemas import BookInput, CoverColorCache, EntryInput, RecordInput, ThemeInput
else:
    from accounts import DB, User, user_json
    from book_dimensions import FIELDS, dimensions, nlk_dimensions
    from isbn import normalize_isbn13, valid_isbn, isbn10_to_isbn13, isbn_to_isbn13
    from schemas import BookInput, CoverColorCache, EntryInput, RecordInput, ThemeInput
router = APIRouter()
RowId = Annotated[int, Path(gt=0, le=2**63 - 1)]


def clean_api_text(value) -> str:
    if value is None: return ''
    return html.unescape(re.sub(r'<[^>]+>', '', str(value))).strip()


def publication_date(value) -> str:
    text = clean_api_text(value)
    if re.fullmatch(r'\d{4}', text):
        return text
    match = re.fullmatch(r'(\d{4})(?:[-.]?(\d{2})[-.]?(\d{2})|년\s*(\d{1,2})월\s*(\d{1,2})일)', text)
    if not match: return ''
    year, month, day, korean_month, korean_day = match.groups()
    try:
        return date(int(year), int(month or korean_month), int(day or korean_day)).isoformat()
    except ValueError:
        return ''


def product_url(value, isbn: str) -> str:
    url = clean_api_text(value)
    if re.search(r'\s', url): return ''
    try:
        parsed = urlsplit(url)
        if parsed.scheme != 'https' or parsed.username or parsed.password or parsed.port: return ''
        host = (parsed.hostname or '').lower()
        patterns = {'yes24.com': r'/product/goods/\d+/?', 'aladin.co.kr': r'/shop/wproduct\.aspx',
                    'kyobobook.co.kr': r'/detail/[^/]+/?'}
        for domain, pattern in patterns.items():
            if (host == domain or host.endswith('.' + domain)) and re.fullmatch(pattern, parsed.path, re.I):
                if domain == 'aladin.co.kr' and not re.search(r'(?:^|&)ItemId=\d+', parsed.query, re.I): return ''
                return url
    except ValueError:
        pass
    return ''


def book_classification(*values) -> tuple[str, str]:
    categories = {'소설': '소설', 'fiction': '소설', 'novel': '소설', '에세이': '에세이', 'essay': '에세이',
                  '논픽션': '논픽션', 'non-fiction': '논픽션', 'nonfiction': '논픽션',
                  '시집': '시', '시': '시', 'poetry': '시', '희곡': '희곡', 'drama': '희곡',
                  '만화': '만화', 'comics': '만화'}
    genres = {'로맨스': '로맨스', 'romance': '로맨스', '공포': '공포', 'horror': '공포',
              '미스터리': '미스터리', 'mystery': '미스터리', '스릴러': '스릴러', 'thriller': '스릴러',
              '판타지': '판타지', 'fantasy': '판타지', 'sf': 'SF', 'science fiction': 'SF',
              '추리': '추리', 'detective fiction': '추리', '성장': '성장', 'coming-of-age': '성장',
              '모험': '모험', 'adventure': '모험', '드라마': '드라마', '역사': '역사', 'history': '역사',
              '철학': '철학', 'philosophy': '철학', '심리': '심리', 'psychology': '심리',
              '과학': '과학', 'science': '과학', '인문': '인문', 'humanities': '인문',
              '사회': '사회', '사회과학': '사회', 'economics': '경제', '경제': '경제',
              '자기계발': '자기계발', 'self-help': '자기계발', '역사소설': '역사', 'historical fiction': '역사'}
    category = genre = ''
    for value in values:
        if not isinstance(value, (str, list)): continue
        for token in re.split(r'[>›/|;,]', ','.join(map(str, value)) if isinstance(value, list) else value):
            token = token.strip().casefold()
            if not token: continue
            broad = categories.get(token, '')
            combined = re.fullmatch(r'(.+?)\s+(논픽션|non-fiction|nonfiction)', token)
            if combined and combined.group(1) in genres:
                broad = '논픽션'
                if not genre: genre = genres[combined.group(1)]
            if token in ('한국소설', '영미소설', '일본소설', '중국소설', '프랑스소설', '독일소설') or (
                token.endswith('소설') and token[:-2] in genres
            ) or token in ('역사소설', 'historical fiction', 'science fiction'):
                broad = '소설'
            if not category and broad:
                category = broad
            if not genre and not broad: genre = genres.get(token, '')
            if not genre and token.endswith('소설'): genre = genres.get(token[:-2], '')
    if genre == category: genre = ''
    return category, genre


def contributor_names(value) -> tuple[str, str]:
    authors, translators = [], []
    text = re.sub(r',\s*(?=(?:translated|illustrated|illustrations)\s+by\b)', ';', clean_api_text(value), flags=re.I)
    for group in re.split(r'\s*[/;；]\s*', text):
        for part in group.split(','):
            part = part.strip()
            if not part or re.search(r'illustrat(?:ions?|or|ed)\b|감수|그림|삽화|일러스트|supervis(?:ed|or|ion)\b', part, re.I): continue
            translated = bool(re.search(r'^translated\s+by\s+|\s*(?:역|옮김|번역)\s*$', part, re.I))
            target = translators if translated else authors
            if translated:
                part = re.sub(r'^translated\s+by\s+|\s*(?:역|옮김|번역)\s*$', '', part, flags=re.I).strip()
            else:
                part = re.sub(r'^by\s+|\s*(?:지음|저|글)\s*$', '', part, flags=re.I).strip()
            if part and part not in target: target.append(part)
    return ', '.join(authors), ', '.join(translators)


def yes24_image_url(value) -> str:
    url = clean_api_text(value)
    return re.sub(r'/(?:S|M|L|XL)$', '/XL', url, flags=re.IGNORECASE)


def request_json(url: str, headers: dict | None = None) -> dict:
    request = Request(url, headers={'Accept': 'application/json', 'User-Agent': 'RE-CORD/1.0', **(headers or {})})
    with urlopen(request, timeout=8) as response:
        return json.loads(response.read().decode('utf-8-sig'))


def yes24_item(item: dict) -> dict:
    """Normalize one YES24 result; dimensions are the physical book dimensions in mm."""
    isbn = isbn_to_isbn13(item.get('isbn13') or item.get('isbn10'))
    intro = (item.get('contentDetail') or {}).get('bookIntroduction') or ''
    series = item.get('series') or []
    source_rating = item.get('starScore')
    rating = min(5, max(0, round(float(source_rating) / 2))) if source_rating is not None else None
    author, translator = contributor_names(item.get('author'))
    category, genre = book_classification(*(item.get(key) for key in ('categoryPath', 'categoryName', 'categories', 'category', 'genreName', 'genre', 'subject', 'keywords')))
    return {
        'source': 'YES24', 'title': clean_api_text(item.get('title')),
        'author': author, 'translator': translator, 'category': category, 'genre': genre,
        'publisher': clean_api_text(item.get('publisher')),
        'isbn': isbn, 'publicationDate': publication_date(item.get('publishDate')),
        'totalPages': item.get('pages') or None, 'rating': rating,
        'format': clean_api_text(item.get('itemFormat')), 'series': clean_api_text(series[0].get('seriesName')) if series else '',
        'description': clean_api_text(intro), 'coverUrl': yes24_image_url(item.get('cover')),
        'sideCoverUrl': clean_api_text(item.get('sideCover')),
        **dimensions((item.get('width'), item.get('length'), item.get('height')) if isbn else (None, None, None), 'yes24'),
        'url': product_url(item.get('link'), isbn) if isbn else '',
    }


def yes24_books(query: str, page: int = 1, page_size: int = 10) -> list[dict]:
    key = os.getenv('YES24_API_KEY', '').strip()
    if not key: return []
    url = 'https://apis.yes24.com/v1/goods/itemList?' + urlencode({
        'query': query, 'category': 'BOOK', 'sort': 'RELATION', 'page': page, 'pageSize': page_size, 'detail': 'Y',
    })
    response = request_json(url, {'X-Api-Key': key})
    if not response.get('success'): return []
    items = response.get('data', {}).get('items', [])
    return [book for book in (yes24_item(item) for item in items) if book['title']]









def yes24_book_by_isbn(isbn: str) -> dict | None:
    key = os.getenv('YES24_API_KEY', '').strip()
    normalized_isbn = normalize_isbn13(isbn)
    if not key or not normalized_isbn:
        return None
    url = 'https://apis.yes24.com/v1/goods/itemDetail?' + urlencode({
        'searchType': 'ISBN13', 'query': normalized_isbn, 'detail': 'Y',
    })
    response = request_json(url, {'X-Api-Key': key})
    if not response.get('success'):
        return None
    data = response.get('data', {})
    candidates = ([data['item']] if data.get('item') else []) + data.get('items', [])
    matches = [yes24_item(item) for item in candidates
               if (candidate_isbn := isbn_to_isbn13(item.get('isbn13') or item.get('isbn10')))
               and candidate_isbn == normalized_isbn]
    return matches[0] if len(matches) == 1 else None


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


def nl_books(query: str, search_type: str = 'title', page: int = 1, page_size: int = 10) -> list[dict]:
    key = os.getenv('NLK_OPENAPI_KEY', '').strip()
    if not key: return []
    common = {'key': key, 'apiType': 'json', 'pageNum': page, 'pageSize': page_size,
              'category': '도서', 'sort': 'ititle'}
    if search_type == 'isbn':
        params = urlencode({**common, 'detailSearch': 'true', 'isbnOp': 'isbn', 'isbnCode': query})
    else:
        target = 'author' if search_type == 'author' else 'title'
        params = urlencode({**common, 'srchTarget': target, 'kwd': query})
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
        author, translator = contributor_names(pick('author_info','authorInfo','author'))
        category, genre = book_classification(*(item.get(key) for key in ('category', 'categoryName', 'genre', 'genreName', 'subject', 'subject_info', 'kdc_name')))
        isbn_value=clean_api_text(pick('isbn','ISBN'))
        isbn13 = next((isbn_to_isbn13(candidate) for candidate in re.findall(r'[0-9Xx-]{10,17}', isbn_value)
                       if isbn_to_isbn13(candidate)), '')
        if not isbn13:
            isbn13 = normalize_isbn13(isbn_value)
        results.append({'source':'국립중앙도서관','title':title,
            'recordId':clean_api_text(pick('control_no', 'controlNo', 'record_id', 'recordId')),
            'author':author, 'translator':translator, 'category':category, 'genre':genre,
            'publisher':clean_api_text(pick('pub_info','pubInfo','publisher')),
            'publicationDate':publication_date(year), 'isbn':isbn13,
            'totalPages':None, 'rating':None, 'format':'', 'series':'', 'description':'',
            'coverUrl':clean_api_text(pick('cover','cover_url','coverUrl','image_url')),
            'sideCoverUrl':clean_api_text(pick('sideCover','side_cover','sideCoverUrl','side_cover_url')),
            **nlk_dimensions(pick('BOOK_SIZE', 'book_size', 'bookSize', 'bookSizeInfo', 'size') if isbn13 else None),
            'url':''})
    return results


def merge_dimensions(target: dict, supplement: dict) -> None:
    sources = target.setdefault('dimensionSources', {})
    for field in FIELDS:
        source = (supplement.get('dimensionSources') or {}).get(field)
        priority = {'user': 3, 'yes24': 2, 'national-library': 1, 'legacy': 0}
        if supplement.get(field) is not None and (target.get(field) is None or
                priority.get(source, -1) > priority.get(sources.get(field), 0)):
            target[field] = supplement[field]
            if source:
                sources[field] = source


def add_yes24_spine_images(books: list[dict], query: str) -> list[dict]:
    """Keep NLK metadata and attach YES24 images only on an exact ISBN13 match."""
    if not books or not os.getenv('YES24_API_KEY', '').strip():
        return books
    fetched_at = datetime.now(timezone.utc).isoformat()
    for book in books:
        isbn = normalize_isbn13(book.get('isbn'))
        book['metadataSource'] = 'national-library'
        book['metadataFetchedAt'] = fetched_at
        book['imageSource'] = None
        book['imageFetchedAt'] = None
        book['isbnMatched'] = False
        if isbn:
            try:
                match = yes24_book_by_isbn(isbn)
            except (HTTPError, URLError, TimeoutError, OSError, ValueError):
                continue
            if match and normalize_isbn13(match.get('isbn')) == isbn:
                book['isbnMatched'] = True
                book['imageSource'] = 'yes24'
                book['imageFetchedAt'] = datetime.now(timezone.utc).isoformat()
                book['coverUrl'] = match.get('coverUrl') or book.get('coverUrl', '')
                book['sideCoverUrl'] = match.get('sideCoverUrl') or ''
                merge_dimensions(book, match)
    return books


@router.get('/books/search')
def search_books(q: str = Query(min_length=2, max_length=100), search_type: str = Query(default='title', pattern='^(title|author|isbn)$'), page: int = 1, page_size: int = 10):
    query=q.strip()
    if len(query)<2: raise HTTPException(422,'검색어를 두 글자 이상 입력해 주세요.')
    isbn = valid_isbn(query)
    # Preserve legacy calls without search_type by inferring valid ISBNs.
    if search_type == 'title' and isbn:
        search_type = 'isbn'
    search_query = (isbn10_to_isbn13(isbn) if len(isbn) == 10 else isbn) if search_type == 'isbn' and isbn else query
    if search_type == 'isbn' and not isbn:
        return {'provider':None,'fallback':False,'results':[],'message':'ISBN 형식 또는 체크디짓을 확인해 주세요.'}
    if search_type == 'author' and len(search_query) < 2:
        raise HTTPException(422,'저자명을 입력해 주세요.')
    if page < 1 or page_size < 1 or page_size > 100:
        raise HTTPException(422, '페이지는 1 이상, 페이지 크기는 1~100으로 지정해 주세요.')
    errors=[]
    if search_type == 'isbn':
        nl_results = []
        try:
            if os.getenv('NLK_OPENAPI_KEY', '').strip():
                nl_results = nl_books(search_query, 'isbn') if page == 1 and page_size == 10 else nl_books(search_query, 'isbn', page, page_size)
                for book in nl_results:
                    book['isbn'] = isbn_to_isbn13(book.get('isbn', ''))
                nl_results = [book for book in nl_results if book.get('isbn') == search_query]
        except (HTTPError, URLError, OSError, ValueError, ElementTree.ParseError):
            errors.append('국립중앙도서관 ISBN 검색에 실패했어요.')
        if nl_results:
            return {'provider': 'national-library', 'fallback': False,
                    'results': add_yes24_spine_images(nl_results, search_query), 'page': page,
                    'has_more': len(nl_results) == page_size, 'message': ''}
        try:
            yes_results = yes24_books(search_query, page, page_size) if os.getenv('YES24_API_KEY', '').strip() else []
            yes_results = [book for book in yes_results if isbn_to_isbn13(book.get('isbn', '')) == search_query]
            if yes_results:
                return {'provider': 'yes24', 'fallback': True, 'results': yes_results, 'page': page,
                        'has_more': False, 'message': ''}
        except (HTTPError, URLError, OSError, ValueError, ElementTree.ParseError):
            errors.append('YES24 ISBN 검색에 실패했어요.')
        return {'provider': 'national-library' if not errors else None, 'fallback': True,
                'results': [], 'page': page, 'has_more': False,
                'message': '검색 결과가 없어요.' if not errors else 'ISBN 검색을 불러오지 못했어요.'}
    yes_results = []
    if search_type != 'isbn' and os.getenv('YES24_API_KEY', '').strip():
        try:
            yes_results = yes24_books(search_query, page, page_size)
        except (HTTPError, URLError, OSError, ValueError, ElementTree.ParseError):
            errors.append('YES24 검색에 실패했어요.')
    if os.getenv('NLK_OPENAPI_KEY','').strip():
        try:
            nl_results = nl_books(search_query, search_type) if page == 1 and page_size == 10 else nl_books(search_query, search_type, page, page_size)
            if search_type == 'isbn':
                for book in nl_results: book['isbn'] = isbn_to_isbn13(book.get('isbn', ''))
                nl_results = [book for book in nl_results if book.get('isbn') == search_query]
            results = yes_results + nl_results
            # Supplement only the exact edition, keeping YES24's available dimensions.
            by_isbn = {isbn_to_isbn13(b.get('isbn', '')): b for b in yes_results
                       if isbn_to_isbn13(b.get('isbn', ''))}
            for nlk in nl_results:
                if (match := by_isbn.get(isbn_to_isbn13(nlk.get('isbn', '')))) is not None:
                    merge_dimensions(match, nlk)
            seen = set()
            deduped = []
            for book in results:
                isbn13 = isbn_to_isbn13(book.get('isbn', ''))
                if isbn13:
                    identity = ('isbn', isbn13)
                elif book.get('recordId') and book.get('source') == '국립중앙도서관':
                    identity = ('nlk-record', book['recordId'])
                else:
                    # Without an ISBN there is no reliable edition identity.
                    identity = ('unidentified', len(deduped))
                if identity not in seen:
                    seen.add(identity)
                    deduped.append(book)
            norm = lambda value: re.sub(r'\s+', '', clean_api_text(value)).casefold()
            if search_type == 'title':
                deduped.sort(key=lambda b: norm(b.get('title')) != norm(query))
            elif search_type == 'author':
                deduped.sort(key=lambda b: norm(b.get('author')) != norm(query))
            # If YES24 already filled this page, keep its relevance-ranked page. Otherwise
            # append NLK supplements; ISBN-distinct editions remain separate results.
            if deduped:
                return {'provider':'yes24' if yes_results else 'national-library',
                        'fallback': not bool(yes_results), 'results':deduped,
                        'page':page, 'has_more':len(yes_results) >= page_size or len(nl_results) >= page_size,
                        'message':''}
        except (HTTPError,URLError,OSError,ValueError,ElementTree.ParseError):
            errors.append('국립중앙도서관 보조 검색에도 실패했어요.')
    if yes_results:
        norm = lambda value: re.sub(r'\s+', '', clean_api_text(value)).casefold()
        if search_type == 'title': yes_results.sort(key=lambda b: norm(b.get('title')) != norm(query))
        if search_type == 'author': yes_results.sort(key=lambda b: norm(b.get('author')) != norm(query))
        return {'provider':'yes24','fallback':False,'results':yes_results,'page':page,
                'has_more':len(yes_results) >= page_size,'message':''}
    return {'provider':None,'fallback':True,'results':[],'page':page,'has_more':False,
            'message':'검색 결과가 없어요. 직접 도서 정보를 입력해 등록할 수 있어요.' if not errors else '검색 서비스를 불러오지 못했어요.'}


@router.get('/books/isbn/{isbn}')
def lookup_book_by_isbn(isbn: str):
    normalized = re.sub(r'[\s-]', '', isbn).upper()
    normalized = normalize_isbn13(normalized)
    if not normalized:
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
    complete = row['total_pages'] > 0 and (row['current_page'] or 0) >= row['total_pages']
    result = {
        'id': row['id'], 'title': row['title'], 'author': row['author'], 'publisher': row['publisher'],
        'category': row['category'],
        'genre': row['genre'], 'status': 'finished' if complete else row['status'], 'totalPages': row['total_pages'],
        'description': row['description'], 'color': row['color'], 'design': row['design'],
        'createdAt': row['created_at'],
        'translator': row['translator'], 'publicationDate': row['publication_date'], 'series': row['series'],
        'language': row['language'], 'bookInfo': row['book_info'], 'format': row['format'], 'year': row['year'],
        'currentPage': row['current_page'], 'startDate': row['start_date'], 'endDate': row['end_date'],
        'rating': row['rating'], 'finished': bool(complete or row['finished']), 'collect': bool(row['collect']),
        'favorite': bool(row['favorite']), 'url': row['url'], 'playlistUrl': row['playlist_url'],
        'coverUrl': row['cover_url'],
        'sideCoverUrl': row['side_cover_url'],
        'customCoverUrl': row['custom_cover_url'],
        'customSideCoverUrl': row['custom_side_cover_url'],
        'coverCrops': json.loads(row['cover_crops']),
        'sideCoverCrops': json.loads(row['side_cover_crops']),
        'coverWidthMm': row['cover_width_mm'], 'coverHeightMm': row['cover_height_mm'],
        'thicknessMm': row['thickness_mm'],
        'dimensionSources': dimension_sources(row),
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
    complete = data.totalPages > 0 and data.currentPage is not None and data.currentPage >= data.totalPages
    return (data.title, data.author, data.publisher, data.category, data.genre, 'finished' if complete else data.status,
            data.totalPages, data.description, data.color, data.design, data.isbn, data.translator,
            data.publicationDate, data.series, data.language, data.bookInfo, data.format, data.year,
            data.currentPage, data.startDate, data.endDate, data.rating, int(complete or data.finished), int(data.collect),
            int(data.favorite), data.url, data.playlistUrl, data.coverUrl, data.sideCoverUrl,
            data.coverWidthMm, data.coverHeightMm, data.thicknessMm, data.customCoverUrl, data.customSideCoverUrl)


def update_book_progress(conn, owner, book_id, page):
    conn.execute("""UPDATE books SET current_page = ?,
        status = CASE WHEN total_pages > 0 AND ? >= total_pages THEN 'finished' ELSE status END,
        finished = CASE WHEN total_pages > 0 AND ? >= total_pages THEN 1 ELSE finished END
        WHERE owner_id = ? AND id = ?""", (page, page, page, owner, book_id))

DIMENSION_COLUMNS = dict(zip(FIELDS, ('cover_width_mm', 'cover_height_mm', 'thickness_mm')))


def validate_edition_dimensions(conn: sqlite3.Connection, owner: int, data: BookInput, previous=None):
    for field, source in (data.dimensionSources or {}).items():
        if not source.startswith('edition:'):
            continue
        isbn = normalize_isbn13(source.removeprefix('edition:'))
        if not isbn or not isbn_to_isbn13(data.isbn or '') or isbn == isbn_to_isbn13(data.isbn or ''):
            raise HTTPException(422, '서로 다른 유효 ISBN의 판본을 선택해 주세요.')
        column = DIMENSION_COLUMNS[field]
        value = getattr(data, field)
        if previous and dimension_sources(previous).get(field) == source and previous[column] == value:
            continue
        if previous and previous[column] is not None:
            raise HTTPException(422, '기존 규격은 다른 판본의 값으로 덮어쓸 수 없습니다.')
        candidates = conn.execute('SELECT * FROM books WHERE owner_id = ? AND isbn IS NOT NULL', (owner,)).fetchall()
        if not any(isbn_to_isbn13(row['isbn']) == isbn and row[column] == value and value is not None and
                   dimension_sources(row).get(field) in ('user', 'yes24', 'national-library') for row in candidates):
            raise HTTPException(422, '확인할 수 없는 판본 규격입니다.')


def dimension_sources(row: sqlite3.Row) -> dict:
    stored = json.loads(row['dimension_sources'])
    return {field: stored.get(field, 'legacy') for field, column in DIMENSION_COLUMNS.items() if row[column] is not None}


def save_dimension_sources(conn: sqlite3.Connection, owner: int, book_id: int, data: BookInput) -> None:
    row = owned_book(conn, owner, book_id)
    sources = dimension_sources(row) if data.dimensionSources is None else {
        field: data.dimensionSources.get(field, 'legacy')
        for field, column in DIMENSION_COLUMNS.items() if row[column] is not None}
    conn.execute('UPDATE books SET dimension_sources = ? WHERE owner_id = ? AND id = ?',
                 (json.dumps(sources), owner, book_id))


@lru_cache(maxsize=256)
def lookup_public_dimensions(isbn: str, bucket: int, use_yes: bool, use_nlk: bool) -> dict:
    result = {}
    if use_yes:
        try:
            match = yes24_book_by_isbn(isbn)
            if match and isbn_to_isbn13(match.get('isbn', '')) == isbn:
                merge_dimensions(result, match)
        except (HTTPError, URLError, OSError, ValueError, ElementTree.ParseError):
            pass
    if use_nlk and any(result.get(field) is None for field in FIELDS):
        try:
            for match in nl_books(isbn, 'isbn'):
                if isbn_to_isbn13(match.get('isbn', '')) == isbn:
                    merge_dimensions(result, match)
                    break
        except (HTTPError, URLError, OSError, ValueError, ElementTree.ParseError):
            pass
    return result


@router.get('/books/dimensions/isbn/{isbn}')
def lookup_owned_dimensions(isbn: str, conn: DB, user: User):
    normalized = isbn_to_isbn13(isbn)
    if not normalized:
        raise HTTPException(422, 'ISBN 체크디짓을 확인해 주세요.')
    known = {}
    for row in conn.execute('SELECT * FROM books WHERE owner_id = ? AND isbn IS NOT NULL', (user['id'],)):
        if isbn_to_isbn13(row['isbn']) != normalized:
            continue
        sources = dimension_sources(row)
        reusable = {'dimensionSources': {k: v for k, v in sources.items()
                                          if v in ('user', 'yes24', 'national-library', 'legacy')}}
        reusable.update({field: row[column] for field, column in DIMENSION_COLUMNS.items()
                         if field in reusable['dimensionSources']})
        merge_dimensions(known, reusable)
    if any(known.get(field) is None or known.get('dimensionSources', {}).get(field) == 'legacy' for field in FIELDS):
        public = lookup_public_dimensions(normalized, int(time.time() // 900),
            bool(os.getenv('YES24_API_KEY', '').strip()), bool(os.getenv('NLK_OPENAPI_KEY', '').strip()))
        merge_dimensions(known, public)
    return {**{field: known.get(field) for field in FIELDS},
            'dimensionSources': known.get('dimensionSources', {})}


@router.post('/books/dimensions/backfill')
def backfill_dimensions(conn: DB, user: User, after: int = 0):
    if after < 0:
        raise HTTPException(422, '잘못된 조회 위치입니다.')
    owner = user['id']
    rows = conn.execute('''SELECT * FROM books WHERE owner_id = ? AND id > ? AND isbn IS NOT NULL
        AND (cover_width_mm IS NULL OR cover_height_mm IS NULL OR thickness_mm IS NULL)
        ORDER BY id LIMIT 26''', (owner, after)).fetchall()
    batch = rows[:25]
    cache = {}
    public = {}
    for saved in conn.execute('SELECT * FROM books WHERE owner_id = ? AND isbn IS NOT NULL', (owner,)):
        isbn = isbn_to_isbn13(saved['isbn'])
        if not isbn:
            continue
        sources = dimension_sources(saved)
        reusable = {'dimensionSources': {k: v for k, v in sources.items() if v in ('yes24', 'national-library')}}
        reusable.update({field: saved[column] for field, column in DIMENSION_COLUMNS.items() if field in reusable['dimensionSources']})
        merge_dimensions(public.setdefault(isbn, {}), reusable)
    updated = 0
    for row in batch:
        isbn = isbn_to_isbn13(row['isbn'])
        if not isbn:
            continue
        if isbn not in cache:
            known = public.get(isbn, {}).copy()
            if any(known.get(field) is None for field in FIELDS):
                fetched = lookup_public_dimensions(isbn, int(time.time() // 900),
                    bool(os.getenv('YES24_API_KEY', '').strip()), bool(os.getenv('NLK_OPENAPI_KEY', '').strip()))
                # Do not mutate the cached response's source map.
                known['dimensionSources'] = dict(known.get('dimensionSources', {}))
                merge_dimensions(known, fetched)
            cache[isbn] = known
        found = cache[isbn]
        with conn:
            conn.execute('BEGIN IMMEDIATE')
            current = owned_book(conn, owner, row['id'])
            if isbn_to_isbn13(current['isbn']) != isbn:
                continue
            sources = dimension_sources(current)
            changes = {field: found[field] for field, column in DIMENSION_COLUMNS.items()
                       if current[column] is None and found.get(field) is not None}
            if not changes:
                continue
            for field, value in changes.items():
                sources[field] = found.get('dimensionSources', {}).get(field, 'legacy')
                conn.execute(f'UPDATE books SET {DIMENSION_COLUMNS[field]} = ? WHERE owner_id = ? AND id = ?',
                             (value, owner, row['id']))
            conn.execute('UPDATE books SET dimension_sources = ? WHERE owner_id = ? AND id = ?',
                         (json.dumps(sources), owner, row['id']))
            updated += 1
    return {'updated': updated, 'next': batch[-1]['id'] if len(rows) > 25 else None}

def save_image_crops(conn: sqlite3.Connection, owner: int, book_id: int, data: BookInput) -> None:
    row = owned_book(conn, owner, book_id)
    for column, crops, urls in (
        ('cover_crops', data.coverCrops, (row['cover_url'], row['custom_cover_url'])),
        ('side_cover_crops', data.sideCoverCrops, (row['side_cover_url'], row['custom_side_cover_url'])),
    ):
        current = json.loads(row[column]) if crops is None else {url: crop.model_dump() for url, crop in crops.items()}
        current = {url: crop for url, crop in current.items() if url and url in urls}
        conn.execute(f'UPDATE books SET {column} = ? WHERE owner_id = ? AND id = ?',
                     (json.dumps(current), owner, book_id))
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
        validate_edition_dimensions(conn, owner, data)
        cursor = conn.execute('''INSERT INTO books
            (owner_id, title, author, publisher, category, genre, status, total_pages, description, color, design, isbn,
             translator, publication_date, series, language, book_info, format, year, current_page, start_date, end_date,
             rating, finished, collect, favorite, url, playlist_url, cover_url, side_cover_url,
             cover_width_mm, cover_height_mm, thickness_mm, custom_cover_url, custom_side_cover_url)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, COALESCE(?, ''), COALESCE(?, ''))''',
            (owner, *book_values(data)))
        save_image_crops(conn, owner, cursor.lastrowid, data)
        save_dimension_sources(conn, owner, cursor.lastrowid, data)
        return book_json(owned_book(conn, owner, cursor.lastrowid))
DEFAULT_COVER_COLOR = '#3E4A87'


def cover_identity(row):
    url = row['custom_cover_url'] or row['cover_url']
    return url, json.loads(row['cover_crops']).get(url)


@router.patch('/books/{id}/cover-color')
def cache_cover_color(id: RowId, data: CoverColorCache, conn: DB, user: User):
    owner = user['id']
    with conn:
        conn.execute('BEGIN IMMEDIATE')
        row = owned_book(conn, owner, id)
        crop = data.crop.model_dump() if data.crop else None
        if cover_identity(row) != (data.url, crop):
            raise HTTPException(409, '표지 이미지가 변경되었습니다.')
        if row['color'].upper() == DEFAULT_COVER_COLOR:
            conn.execute('UPDATE books SET color = ? WHERE owner_id = ? AND id = ?', (data.color, owner, id))
        return {'color': owned_book(conn, owner, id)['color']}


@router.put('/books/{id}')
def update_book(id: RowId, data: BookInput, conn: DB, user: User):
    owner = user['id']
    with conn:
        conn.execute('BEGIN IMMEDIATE')
        previous = owned_book(conn, owner, id)
        validate_edition_dimensions(conn, owner, data, previous)
        maximum = conn.execute('SELECT max(page) FROM entries WHERE owner_id = ? AND book_id = ?', (owner, id)).fetchone()[0]
        check_page(maximum, data.totalPages)
        check_page(data.currentPage, data.totalPages)
        conn.execute('''UPDATE books SET title = ?, author = ?, publisher = ?, category = ?, genre = ?, status = ?,
            total_pages = ?, description = ?, color = ?, design = ?, isbn = ?, translator = ?, publication_date = ?,
            series = ?, language = ?, book_info = ?, format = ?, year = ?, current_page = ?, start_date = ?, end_date = ?,
            rating = ?, finished = ?, collect = ?, favorite = ?, url = ?, playlist_url = ?, cover_url = ?, side_cover_url = ?,
            cover_width_mm = ?, cover_height_mm = ?, thickness_mm = ?,
            custom_cover_url = COALESCE(?, custom_cover_url), custom_side_cover_url = COALESCE(?, custom_side_cover_url)
            WHERE owner_id = ? AND id = ?''',
            (*book_values(data), owner, id))
        save_image_crops(conn, owner, id, data)
        current = owned_book(conn, owner, id)
        if cover_identity(previous) != cover_identity(current):
            conn.execute('UPDATE books SET color = ? WHERE owner_id = ? AND id = ?', (DEFAULT_COVER_COLOR, owner, id))
        elif 'color' not in data.model_fields_set:
            conn.execute('UPDATE books SET color = ? WHERE owner_id = ? AND id = ?', (previous['color'], owner, id))
        save_dimension_sources(conn, owner, id, data)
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
            update_book_progress(conn, owner, data.bookId, data.page)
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
            update_book_progress(conn, owner, data.bookId, data.page)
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
            update_book_progress(conn, owner, book_id, data.page)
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
            update_book_progress(conn, owner, data.bookId, data.page)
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
