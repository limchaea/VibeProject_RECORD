import sqlite3
import json
from datetime import datetime, timedelta, timezone
from pathlib import Path

KST = timezone(timedelta(hours=9))
API_BOOKS = json.loads(Path(__file__).with_name('yes24_demo_metadata.json').read_text(encoding='utf-8'))

# Representative Korean editions; the shelf designs are originals, not cover images.
BOOKS = (
    ('데미안', '헤르만 헤세', '민음사', '소설', 'reading', 239, '#3E4A87', '자신만의 세계를 찾아가는 싱클레어의 성장 이야기.'),
    ('물고기는 존재하지 않는다', '룰루 밀러', '곰출판', '논픽션', 'reading', 300, '#ECE5D5', '분류와 질서에 대한 집착을 따라가며 삶을 돌아보는 이야기.'),
    ('아주 작은 습관의 힘', '제임스 클리어', '비즈니스북스', '자기계발', 'planned', 360, '#668788', '작은 변화를 반복해 나만의 습관을 만드는 방법.'),
    ('모순', '양귀자', '쓰다', '소설', 'finished', 307, '#222C47', '서로 다른 선택을 한 엄마와 이모를 바라보는 안진진의 이야기.'),
    ('사피엔스', '유발 노아 하라리', '김영사', '인문', 'planned', 636, '#A3AE92', '인류가 공유하는 이야기와 제도가 만들어진 과정을 살핀다.'),
    ('자기만의 방', '버지니아 울프', '민음사', '에세이', 'reading', 208, '#C57B6B', '글을 쓰기 위해 필요한 공간과 독립을 생각하는 에세이.'),
    ('여행의 이유', '김영하', '문학동네', '에세이', 'finished', 216, '#70839E', '여행의 기억을 통해 떠남과 돌아옴의 의미를 되짚는다.'),
    ('아몬드', '손원평', '다즐링', '소설', 'finished', 252, '#D9C687', '감정을 느끼고 표현하는 방식이 다른 두 소년의 성장 이야기.'),
    ('이처럼 사소한 것들', '클레어 키건', '다산책방', '소설', 'reading', 132, '#3E6556', '작은 마을의 겨울, 한 사람이 외면하지 않기로 결심한다.'),
    ('달과 6펜스', '서머싯 몸', '민음사', '소설', 'planned', 328, '#E8E1CF', '익숙한 생활을 버리고 그림을 그리기로 한 한 남자의 이야기.'),
    ('소년이 온다', '한강', '창비', '소설', 'finished', 216, '#233C59', '1980년 5월 광주와 그 이후를 여러 사람의 시선으로 돌아본다.'),
    ('책과 우연들', '김초엽', '열림원', '에세이', 'planned', 288, '#B4A9CA', '읽고 쓰는 삶에 들어온 책과 우연에 관한 이야기.'),
)

# All text here is fictional reader commentary, not text from the books.
NOTES = (
    (0, 0, 'session', 84, '인물의 선택보다, 선택하기 전에 머뭇거리는 순간에 자꾸 눈이 갔다.', '창가 자리', '흐림', '잔잔한 피아노', '차분함'),
    (1, 2, 'thought', None, '분류에서 벗어나는 대상을 보면 먼저 당황하지만, 그 틈으로 새 질문이 들어올 수도 있을 것 같다.', '거실', '비', '', '호기심'),
    (5, 5, 'thought', None, '글을 쓸 수 있는 방을 떠올리다가, 방보다 먼저 방해받지 않는 한 시간이 필요하다는 생각을 했다.', '도서관', '맑음', '', '고요함'),
)


def seed_demo(conn: sqlite3.Connection, user_id: int) -> None:
    book_ids = []
    for design, book in enumerate(BOOKS):
        metadata = API_BOOKS.get(book[0], {})
        publication_date = metadata.get('publicationDate', '')
        cursor = conn.execute('''INSERT INTO books
            (owner_id, design, title, author, publisher, genre, status, total_pages, color, description,
             isbn, publication_date, series, format, year, rating, url, cover_url, side_cover_url,
             cover_width_mm, cover_height_mm, thickness_mm)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)''',
            (user_id, design, metadata.get('title') or book[0], metadata.get('author') or book[1],
             metadata.get('publisher') or book[2], book[3], book[4], metadata.get('totalPages') or book[5],
             book[6], metadata.get('description') or book[7], metadata.get('isbn') or None,
             publication_date, metadata.get('series', ''), metadata.get('format', ''),
             None,
             metadata.get('rating'), metadata.get('url', ''), metadata.get('coverUrl', ''),
             metadata.get('sideCoverUrl', ''), metadata.get('coverWidthMm'),
             metadata.get('coverHeightMm'), metadata.get('thicknessMm')))
        book_ids.append(cursor.lastrowid)

    today = datetime.now(KST).date()
    for book_index, age, kind, page, text, place, weather, music, mood in NOTES:
        day = (today - timedelta(days=age)).isoformat()
        conn.execute('''INSERT INTO entries
            (owner_id, book_id, kind, date, text, page, place, weather, music, mood, is_demo)
            VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, 1)''',
            (user_id, book_ids[book_index], kind, day, text, page, place, weather, music, mood))
