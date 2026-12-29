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
from typing import Annotated, NamedTuple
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


# These fields describe listings/materials, not reading genres or subjects.
_NONBOOK = {
    '클래스24', '북토크', '작가와의만남', '강연', '강좌', '행사', '이벤트', '티켓',
    '공연', '공연티켓', '사인회', '문구', '굿즈', 'gift', '문구/gift', '음반', 'cd', 'lp', 'dvd·bd',
    '음악자료', 'dvd', 'dvd/bd', 'blu-ray', '블루레이', '영상자료', '기타녹음자료',
    '학술지', '학회지', '전자저널', '학술논문', '논문', '학위논문', '기사', '잡지',
    '잡지/학술지', '전자잡지', '정기간행물', '연속간행물', '신문', '뉴스레터',
    '연구보고서', '보고서', '비도서', '비도서자료', '웹사이트', '지도자료',
    '이미지/사진', '마이크로자료', '복합기록물', '온라인게임', 'sns',
    '음악', '기프트', '문구류', '공연/티켓','교재', '참고서', '수험서',
    '초등참고서', '중등참고서', '고등참고서', '중고등참고서', '초중고참고서',
    '중고등학습서', '초등학습서', '수능기출문제집', '수험서자격증', '컴퓨터수험서',
}
_BOOK = {
    '도서', '국내도서', '외국도서', '일반도서', '일반단행본', '단행본', '종이책',
    '전자책', '오디오북', 'ebook', 'audiobook', 'book', 'foreign', '도서세트',
    '만화', '그래픽노블',
}
_EVENT_LISTING = re.compile(
    r'^\s*[\[【]\s*클래스24\s*[\]】]|'
    r'작가와\s*책담화.{0,100}북토크\s*$|'
    r'출간\s*기념.{0,100}(?:기담회|북토크|사인회|강연)\s*'
    r'(?:\(\s*(?:기담회\s*only|기담회\s*\+\s*사인회)\s*\))?\s*$|'
    r'(?:북토크|작가와의\s*만남|사인회|강연|공연)\s*(?:티켓|참가권|입장권)\s*$',
    re.I,
)


def material_labels(*values) -> set[str]:
    return {re.sub(r'\s+', '', part).casefold()
            for value in values for part in re.split(r'[>›|]', clean_api_text(value))
            if part.strip()}


_PERIODICAL_DATE = re.compile(r'(?:19|20)\d{2}\s*년\s*(?:\d{1,2}\s*/\s*)?\d{1,2}\s*월(?:호)?')
_PERIODICAL_PACKAGE = re.compile(r'\([^()]{0,20}잡지\s*(?:[+)])')
_FOREIGN_LANGUAGE_LEVEL = re.compile(
    r'\([^()]+(?:중국어|일본어|영어|프랑스어|스페인어|독일어|러시아어)\s*\)\s*[1-9]\d?[AB]\s*$',
    re.I,
)


_YES_READING_CATEGORIES = {
    '소설', '시', '희곡', '에세이', '인문', '사회', '역사', '철학', '종교', '예술',
    '경제', '경영', '자연과학', '과학', '기술과학', '컴퓨터', '건강', '취미', '여행',
    '요리', '가정', '어린이', '청소년', '만화', '그래픽노블', '외국어', '제2외국어',
    '자기계발', '유아', '잡지', '대학교재', '전문서적',
}
_STUDY_CATEGORIES = {
    '교과서', '교재', '참고서', '수험서', '문제집', '학습서', '초등학습서', '중고등학습서',
    '중등학습서', '고등학습서', '초등참고서', '중등참고서', '고등참고서', '중고등참고서',
    '초중고참고서', '수능기출문제집', '수험서자격증', '컴퓨터수험서', '대학교재',
}
_NONBOOK |= {
    '정책보고서', '조사보고서', '성과보고서', '사업계획서', '회의록', '백서',
    '국정감사자료', '행정자료', '행정지침서', '업무매뉴얼', '교수학습과정안',
    '학습지도안', '교육과정자료', '교육자료', '초중고학습서',
}
_YES_READING_CATEGORIES -= _STUDY_CATEGORIES | {'잡지'}
_ACADEMIC_CATEGORIES = {'학술서', '학술전문서', '전문학술서', '학술단행본', '학술전문단행본',
                        '학술집', '학술논집'}
_ACADEMIC_FORM = re.compile(
    r'(?:학술\s*(?:전문\s*)?(?:단행본|서|집|논집)|전문\s*(?:학술서|단행본))\s*(?:$|[:=])'
)
def _title_key(value: str) -> str:
    return re.sub(r'[\W_]+', '', unicodedata.normalize('NFKC', clean_api_text(value)).casefold())


# Direct matches are unambiguous offer/material forms. Keep subject words such
# as "문제", "연구", "교육", "기초", and "영어" out of this set.
EXCLUDED_TITLE_KEYWORDS = (
    '체험판', '무료체험판', '샘플북', '샘플판', '미리보기', '맛보기판', '발췌본',
    '수능', '대학수학능력시험', '수험서', '수험대비', '기출', '기출문제', '기출문제집', '모의고사', '예상문제',
    '적중문제', '실전문제', '기출분석', '시험대비서', '족보', '내신대비', '내신완성',
    '문제집', '문제풀이', '참고서', '자습서', '학습교재', '학습지', '학습서',
    '연습문제', '해설집', '정답과해설', '정답및해설', '단원평가', '수행평가', '개념완성',
    '유형별문제', '어학시험대비', '교수학습과정안', '교수학습지도안', '학습지도안',
    '수업지도안', '교수학습자료', '교사용지도서', '교육과정해설', '교육과정운영계획',
    '연구보고서', '정책보고서', '조사보고서', '최종보고서', '중간보고서',
    '결과보고서', '성과보고서', '연구용역', '연구과제보고서', '실태조사보고서',
    '기술수요조사', '조사자료집', '학술논문', '학위논문', '학술대회자료집',
    '국정감사', '행정감사', '채용공고', '모집공고', '입찰공고', '업무보고서',
    '업무추진계획', '사업계획서', '사업결과보고서', '정책과제', '성과관리방안',
    '행정지침', '회의자료', '회의록', '학술지', '학회지', '월간지', '주간지',
    '계간지', '정기간행물', '연속간행물', '뉴스레터', '봉제인형', '피규어',
    '아크릴스탠드', '아크릴키링', '키링', '캐릭터굿즈', '문구세트', '북토크',
    '작가와의만남', '사인회', '강연티켓', '공연티켓', '행사티켓',
)
CONDITIONAL_TITLE_KEYWORDS = (
    '문제', '보고서', '연구', '조사', '자료', '자료집', '교육', '교재', '시험',
    '기초', '기본', '개념', '실전', '영어', '수학', '과학', '국어', '역사',
    '통계', '정책', '행정', '매뉴얼', '백서', '잡지', '신문', '예약', '재판',
)
EXCLUDED_TITLE_PATTERNS = (
    re.compile(r'(?:19|20)\d{2}(?:년)?(?:0?[1-9]|1[0-2])월(?:호)?'),
    re.compile(r'(?:19|20)\d{2}(?:년)?(?:봄|여름|가을|겨울)호'),
    re.compile(r'(?=.*(?:학술지|학회지|월간지|주간지|계간지|잡지|정기간행물|연속간행물|뉴스레터))(?:vol|no)\.?\d+', re.I),
    re.compile(r'제\d+권제\d+호'),
    re.compile(r'(?:연구과제|정책과제|실태조사|기술수요조사|현황분석|사업명).{0,24}(?:보고서|성과관리|결과|정책대안)'),
    re.compile(r'(?:예약|재판).{0,16}(?:봉제인형|피규어|아크릴스탠드|키링|굿즈)'),
)
CONDITIONAL_TITLE_PATTERNS = (
    re.compile(r'(?:수능|대학수학능력시험|자격증명|자격시험|어학시험).{0,18}(?:기출|예상문제|모의고사|시험대비|문제집)'),
    re.compile(r'(?:국어|영어|수학|과학|사회|역사).{0,14}(?:기출|모의고사|문제풀이|문제집|내신대비)'),
    re.compile(r'\d{1,4}제(?=(?:기출|실전|예상|문제|집|해설|$))'),
)
_DOCUMENT_FORM = re.compile(
    r'교수\s*[-·ㆍ–]?\s*학습\s*과정\s*안|학습\s*지도\s*안|교수\s*학습\s*지도\s*안|'
    r'^\s*[\[(]\s*\d{2,4}\s*(?:국감|국정\s*감사)\s*[\])]\s*|'
    r'(?:연구|정책|조사|성과|사업\s*추진)\s*보고서\s*(?:$|[(:：.])|'
    r'(?:국정\s*감사\s*자료|행정\s*지침서|사업\s*계획서|회의록)\s*$',
    re.I,
)


class MaterialDecision(NamedTuple):
    status: str
    reason: str


def deny(reason: str) -> MaterialDecision:
    return MaterialDecision('DENY', reason)


def unknown(reason: str) -> MaterialDecision:
    return MaterialDecision('UNKNOWN', reason)


ALLOW_BOOK = MaterialDecision('ALLOW', 'bibliographic evidence')

# Product qualifiers describe the offered item, not words in its subject.
_SAMPLE_OFFER = re.compile(r'(?:[\[(【]\s*(?:체험판|미리보기|샘플북|샘플판|sample|preview)\s*[\])】])', re.I)
_PRODUCT_FORM = re.compile(r'(?<![\w])(?:봉제\s*인형|캐릭터\s*상품|피규어|프라모델|굿즈)\s+\S', re.I)
_ISSUE_FORM = re.compile(r'(?:19|20)\d{2}\s*년\s*\d{1,2}\s*월\s*호(?:\s|$|[(:：])')
_EXAM_PREP = re.compile(r'(?:대학\s*수학\s*능력\s*(?:시험|평가)|수능|(?:자격|인증)\s*시험)\s*(?:준비|대비|수험)(?:\s|$|[):])')
_SCHOOL_TEXT_FORM = re.compile(
    r'(?<!\w)교과서(?:\s+(?:국어|영어|수학|사회|과학|역사|도덕|음악|미술|체육)(?:\s|$|[0-9]))|'
    r'(?:국어|영어|수학|사회|과학|역사|도덕)\s*교과서\s*$|'
    r'(?<!\w)수능\s*(?:국어|영어|수학|과학|사회)(?:의\s*(?:기적|비법)|\s*(?:기출|실전|대비|완성|[0-9]+))|'
    r'(?:국어|영어|수학|사회|과학)(?:생활|\s*교과)?(?:\s*\([^)]*\))?\s+(?:초[1-6]|중[1-3]|고[1-3])\s*$|'
    r'(?<!\w)수능\s*(?:비법|실전|기출|대비)(?:론|\s|$)',
    re.I,
)
_ADMIN_FORM = re.compile(
    r'(?:채용|모집|입찰)\s*공고(?:\s*문)?\s*$|'
    r'(?:수요|실태|현황)\s*조사\s*자료\s*집\s*$|'
    r'(?:정책|사업|정책과제|정책\s*과제).{0,35}(?:성과\s*관리\s*방안|결과\s*보고\s*서|사업\s*계획)\s*$|'
    r'정책\s*대안\s*도출\s*연구\s*$|'
    r'(?:업무|행정)\s*(?:지침|매뉴얼)\s*$',
    re.I,
)
_RESEARCH_REPORT_FORM = re.compile(
    r'(?:현황\s*분석|정책\s*기획).{0,45}대안\s*도출\s*연구\s*$|'
    r'(?:학술|학회)\s*(?:기록|논문|발표|자료)\s*집\s*(?:$|[:=])|'
    r'(?:학술\s*대회|학술\s*회의)\s*(?:논문|발표|자료|초록)\s*집\s*(?:$|[:=])'
)
_AGENCY_NAME = re.compile(r'(?:정부|위원회|교육청|진흥원|평가원|연구원|지원청|공단|공사|부|청|시청|군청|구청)$')
_ADMIN_PUBLICATION = re.compile(r'(?:자료집|성과\s*관리\s*방안|정책\s*대안\s*도출\s*연구|공고|사업\s*계획서|결과\s*보고서)\s*$')
_INSTITUTIONAL_FORM = re.compile(r'(?:연구|분석|방안|계획|자료집|보고서)\s*$')


def offered_form(title: str, subtitle: str = '') -> str | None:
    title = unicodedata.normalize('NFKC', f'{title} {subtitle}')
    # Catalogues may append a parallel title after " = ". Evaluate the
    # Korean bibliographic title before that separator as well.
    main_title = re.split(r'\s+=\s+', title, maxsplit=1)[0].strip()
    if _SAMPLE_OFFER.search(title):
        return 'sample offer'
    key = _title_key(title)
    if any(_title_key(word) in key for word in EXCLUDED_TITLE_KEYWORDS):
        return 'excluded title keyword'
    if any(pattern.search(key) for pattern in EXCLUDED_TITLE_PATTERNS):
        return 'excluded title pattern'
    if any(pattern.search(key) for pattern in CONDITIONAL_TITLE_PATTERNS):
        return 'conditional study title pattern'
    if (any(_title_key(word) in key for word in CONDITIONAL_TITLE_KEYWORDS)
            and (is_study_material_title(title) or _EXAM_PREP.search(title) or _SCHOOL_TEXT_FORM.search(title))):
        return 'conditional study title keyword'
    if _ISSUE_FORM.search(title):
        return 'periodical issue'
    if (_DOCUMENT_FORM.search(main_title) or _ADMIN_FORM.search(main_title)
            or _RESEARCH_REPORT_FORM.search(main_title)):
        return 'document form'
    if _EXAM_PREP.search(title) or _SCHOOL_TEXT_FORM.search(title) or is_study_material_title(title):
        return 'study material'
    return None


def yes24_material(item: dict) -> MaterialDecision:
    # YES24 documents goodsSortNm as a top-to-bottom, hyphen-joined path.
    sort_path = clean_api_text(item.get('goodsSortNm'))
    root, _, descendants = sort_path.partition('-')
    labels = material_labels(item.get('goodsType'), sort_path, root)
    nonbook_descendants = _NONBOOK - {'공연', '강연', '강좌', '음악', '논문', '보고서'}
    path_labels = material_labels(descendants.replace('-', '>'))
    category_parts = {re.sub(r'\s+', '', part).casefold() for segment in descendants.split('-')
                      for part in re.split(r'[/·,]', segment) if part.strip()}
    if category_parts & _ACADEMIC_CATEGORIES:
        return deny('academic monograph category')
    first_category = material_labels(descendants.split('-')[0])
    if first_category & {'공연', '강연', '강좌', '논문', '보고서'}:
        return deny('non-book category')
    excluded_parts = _STUDY_CATEGORIES | {'초중고참고서', '어린이학습', '사전류', '어학연수', '애니피규어',
        '피규어', '프라모델', '봉제인형', '굿즈', '문구', '캐릭터상품', '프로모델', '프라모델'}
    if {'어린이', '청소년'} & category_parts and '학습법' in category_parts:
        return deny('school study category')
    if (labels & (_NONBOOK | _STUDY_CATEGORIES) or path_labels & (nonbook_descendants | _STUDY_CATEGORIES)
            or category_parts & excluded_parts):
        return deny('excluded product category')
    segments = [re.sub(r'\s+', '', s).casefold() for s in descendants.split('-')]
    if segments and (segments[0] in {'초중고참고서', '국어와외국어'}
                     and len(segments) > 1 and
                     (segments[0] != '국어와외국어' or segments[1] in
                      {'영어', '일본어', '중국어', '프랑스어', '독일어', '사전류', '어학연수'})):
        return deny('language or school study category')
    title = clean_api_text(item.get('title'))
    if _ACADEMIC_FORM.search(unicodedata.normalize('NFKC', title)):
        return deny('academic monograph form')
    # Preserve "/" inside the documented eBook classification label.
    if reason := offered_form(title, clean_api_text(item.get('subTitle') or item.get('sub_title'))):
        return deny(reason)
    if '수험서/자격증' in labels | path_labels or is_study_material_title(title, clean_api_text(item.get('subTitle'))):
        return deny('study material')
    pages = clean_api_text(item.get('pages'))
    has_pages = pages.isdecimal() and int(pages) > 0
    if (not has_pages and re.match(r'^\s*\[예약\]', title) and
            _PRODUCT_FORM.search(title) and re.search(r'(?:재판|재입고)\s*$', title)):
        return deny('merchandise form')
    # The broad BOOK search can return event listings; do not blacklist single words.
    if _EVENT_LISTING.search(title) and not has_pages:
        return deny('event listing')
    normalized_title = unicodedata.normalize('NFKC', title)
    if _PERIODICAL_DATE.search(normalized_title) and _PERIODICAL_PACKAGE.search(normalized_title):
        return deny('periodical package')
    # The level notation alone is not evidence; require a foreign-language
    # category and a parenthesized language label as well.
    if '외국도서' in labels and '제2외국어' in path_labels and _FOREIGN_LANGUAGE_LEVEL.search(normalized_title):
        return deny('language course level')
    reading_categories = _YES_READING_CATEGORIES | {'문학', '일반사회', '일반과학', '외국소설'}
    if category_parts & reading_categories:
        return ALLOW_BOOK
    # A delivery format or ISBN alone does not identify the product.
    if (not descendants and labels & _BOOK and clean_api_text(item.get('publisher')) and
            clean_api_text(item.get('author')) and
            (has_pages or isbn_to_isbn13(item.get('isbn13') or item.get('isbn10')))):
        return ALLOW_BOOK
    return unknown('no confirmed reading category')


def yes24_is_book(item: dict, *, exclude_study: bool = False) -> bool:
    return yes24_material(item).status == 'ALLOW'


_STUDY_CONTEXT = re.compile(
    r'수능|대학\s*수학\s*능력\s*시험|모의\s*고사|학력\s*평가|'
    r'(?:초등|중등|고등)(?:학교)?\s*(?:(?:국어|영어|수학|사회|과학)\s*)?(?:[1-6]\s*학년|[1-6]\s*[-–]\s*[12](?!\d))|'
    r'[초중고]\s*[1-6]\s*학년|정보\s*처리\s*(?:산업)?\s*기사|'
    r'컴퓨터\s*활용\s*능력|한국사\s*능력\s*검정\s*시험|'
    r'공무원|산업\s*안전\s*(?:산업)?\s*기사|'
    r'(?<![a-z])(?:tokl|topik|toeic|toefl|ielts|jlpt|hsk|ncs|psat)(?![a-z])|'
    r'(?:능력|인증|자격|검정|임용|채용)\s*(?:인증\s*)?시험|'
    r'자격증|임용\s*고시|내신|중간\s*고사|기말\s*고사|단원\s*평가|'
    r'시험\s*대비|수험|(?:초등|중등|고등)(?:학교)?\s*(?:국어|영어|수학|사회|과학)',
    re.I,
)
_STUDY_FORM = re.compile(
    r'기출\s*문제(?:\s*집|\s*해설|\s*모음)?|예상\s*문제|'
    r'문제\s*집|학습\s*지|모의\s*고사|문제\s*풀이|'
    r'(?<!\d)\d{2,4}\s*제(?![0-9가-힣])|'
    r'\d+\s*회\s*분|(?:시험|수능|내신)\s*대비\s*(?:교재|기본서|실전서|요약집)'
)
_STUDY_MATERIAL_SUFFIX = re.compile(r'(?:기출|예상|실전|연습)\s*문제\s*집\s*$')


_MOCK_EXAM_FORM = re.compile(
    r'(?:실전|파이널|총결산|\d+\s*회)\s*모의\s*고사|'
    r'모의\s*고사\s*[:·\s]+\s*(?:국어|수학|영어|사회|과학)\s*[AB]\s*형',
    re.I,
)
_NLK_POLICY_REPORT = re.compile(
    r'정책\s*(?:시행|추진|집행)\s*(?:결과|성과|평가)\s*보고서\s*$'
)


def is_study_material_title(title: str, subtitle: str = '') -> bool:
    # Broad "book" classifications may include exam prep. Do not rely on
    # publisher names or a generic subject word to identify it.
    title = unicodedata.normalize('NFKC', title)
    text = f"{title} {unicodedata.normalize('NFKC', subtitle)}"
    if _STUDY_MATERIAL_SUFFIX.search(title) or _MOCK_EXAM_FORM.search(text):
        return True
    return any(context.end() <= form.start() or form.end() <= context.start()
               for context in _STUDY_CONTEXT.finditer(text)
               for form in _STUDY_FORM.finditer(text))


def nlk_material(item: dict, audiobook: bool = False) -> MaterialDecision:
    labels = material_labels(*(item.get(name) for name in (
        'type_name', 'typeName', 'media_name', 'mediaName', 'menu_name', 'menuName', 'category',
    )))
    if labels & (_NONBOOK | _STUDY_CATEGORIES):
        return deny('excluded material type')
    academic_labels = material_labels(*(item.get(name) for name in (
        'type_name', 'typeName', 'category', 'kdcName1s', 'kdc_name',
    )))
    if academic_labels & _ACADEMIC_CATEGORIES:
        return deny('academic monograph category')
    title = clean_api_text(item.get('title_info') or item.get('titleInfo') or item.get('title'))
    if _ACADEMIC_FORM.search(unicodedata.normalize('NFKC', title)):
        return deny('academic monograph form')
    if reason := offered_form(title, clean_api_text(item.get('sub_title') or item.get('subTitle'))):
        return deny(reason)
    if _NLK_POLICY_REPORT.search(title):
        return deny('policy report')
    kind = material_labels(item.get('type_name'), item.get('typeName'))
    if not kind & (_BOOK | {'일반도서', '일반단행본'}):
        return unknown('missing book type')
    media = material_labels(item.get('media_name'), item.get('mediaName'))
    publisher = clean_api_text(item.get('pub_info') or item.get('pubInfo') or item.get('publisher'))
    if _AGENCY_NAME.search(publisher) and _ADMIN_PUBLICATION.search(title):
        return deny('institutional document')
    if kind & {'오디오북', 'audiobook', '전자책', 'ebook', '단행본', '일반도서', '일반단행본'}:
        return ALLOW_BOOK
    if _AGENCY_NAME.search(publisher) and _INSTITUTIONAL_FORM.search(title):
        return unknown('ambiguous institutional publication')
    if media & {'전자책', '오디오북'}:
        return ALLOW_BOOK
    # Online records with a generic "book" type can include administrative
    # documents. Require corroborating bibliographic metadata, not ISBN alone.
    isbn = normalize_isbn13(item.get('isbn') or item.get('ISBN'))
    year = clean_api_text(item.get('pub_year_info') or item.get('pubYearInfo') or item.get('pub_year'))
    classification = clean_api_text(item.get('classNo') or item.get('class_no') or
                                    item.get('kdcName1s') or item.get('kdc_name'))
    supported_media = not media or bool(media & {'인쇄자료(책자형)', '컴퓨터파일', '멀티미디어'})
    if supported_media and classification and ((isbn and (publisher or year)) or (publisher and year)):
        return ALLOW_BOOK
    return unknown('insufficient bibliographic evidence')


def nlk_is_book(item: dict, audiobook: bool) -> bool:
    return nlk_material(item, audiobook).status == 'ALLOW'


class ProviderPage(list):
    """Results and continuation from the raw page, before material filtering."""
    def __init__(self, results=(), *, has_more=False):
        super().__init__(results)
        self.has_more = has_more


def upstream_has_more(total, raw_count: int, page: int, page_size: int) -> bool:
    value = clean_api_text(total)
    return page * page_size < int(value) if value.isdecimal() else raw_count >= page_size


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
        'recordId': clean_api_text(item.get('itemId')),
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


class Yes24SearchHit(dict):
    """Keep documented subtitle and all series names for matching, not for serialization."""
    def __init__(self, item: dict):
        super().__init__(yes24_item(item))
        self.extra_titles = (item.get('subTitle'), *(
            series.get('seriesName') for series in (item.get('series') or [])
        ))


def normalize_search_text(value) -> str:
    text = unicodedata.normalize('NFKC', clean_api_text(value)).casefold()
    # Ignore typography and spacing, but keep meaningful symbols in titles such as C++/C#.
    return ''.join(character for character in text if character.isalnum() or character in '+#')


def matches_book_search(book: dict, query: str, search_type: str) -> bool:
    if search_type == 'author':
        # Match each credited author independently; do not cross name boundaries or
        # search the translator, publisher, or other display fields.
        values = clean_api_text(book.get('author')).split(',')
    else:
        values = (book.get('title'), book.get('series'), *getattr(book, 'extra_titles', ()))
    return any(query in normalize_search_text(value) for value in values)


def yes24_books(query: str, page: int = 1, page_size: int = 10) -> list[dict]:
    key = os.getenv('YES24_API_KEY', '').strip()
    if not key: return ProviderPage()
    results = []
    has_more = False
    errors = []
    completed = 0
    exact_isbn = bool(valid_isbn(query))
    # The documented endpoint accepts one category per request.
    for category in ('BOOK', 'FOREIGN', 'EBOOK'):
        url = 'https://apis.yes24.com/v1/goods/itemList?' + urlencode({
            'query': query, 'category': category, 'sort': 'RELATION', 'page': page,
            'pageSize': page_size, 'detail': 'Y',
        })
        try:
            response = request_json(url, {'X-Api-Key': key})
        except HTTPError as error:
            if error.code == 404:
                completed += 1
            else:
                errors.append(error)
                if error.code in (401, 403, 429): break
            continue
        except (OSError, ValueError) as error:
            errors.append(error)
            break
        if not response.get('success'):
            continue
        completed += 1
        data = response.get('data') or {}
        items = data.get('items') or []
        has_more |= upstream_has_more(data.get('totalCount'), len(items), page, page_size)
        for item in items:
            title = clean_api_text(item.get('title'))
            if not title or not yes24_is_book(item, exclude_study=not exact_isbn):
                continue
            results.append(Yes24SearchHit(item))
    if errors and not completed:
        raise errors[0]
    return ProviderPage(results, has_more=has_more)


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
               if yes24_is_book(item)
               and (candidate_isbn := isbn_to_isbn13(item.get('isbn13') or item.get('isbn10')))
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
    if not key or (page - 1) * page_size >= 500:
        return ProviderPage()
    books = nlk_material_page(key, query, search_type, page, page_size)
    # ISBN stays on the existing exact match path. An audiobook-only exact match
    # may be looked up once when the book category did not return the edition.
    if search_type == 'isbn' and any(book['isbn'] == isbn_to_isbn13(query) for book in books):
        return books
    try:
        audio = nlk_material_page(key, query, search_type, page, page_size, audiobook=True)
    except (OSError, ValueError, ElementTree.ParseError):
        if not books:
            raise
        return books
    return ProviderPage([*books, *audio], has_more=books.has_more or audio.has_more)


def nlk_material_page(key: str, query: str, search_type: str, page: int, page_size: int,
                      *, audiobook: bool = False) -> ProviderPage:
    common = {'key': key, 'apiType': 'json', 'pageNum': page, 'pageSize': page_size,
              'category': '멀티미디어' if audiobook else '도서', 'sort': 'ititle'}
    if audiobook:
        common['lnbTypeName'] = '오디오북'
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
        total = payload.get('total') if isinstance(payload, dict) else None
    except json.JSONDecodeError:
        root=ElementTree.fromstring(raw)
        total = next((node.text for node in root.iter() if node.tag.split('}')[-1] == 'total'), None)
        records=[{child.tag.split('}')[-1]:''.join(child.itertext()) for child in row}
                 for row in root.iter() if any(child.tag.split('}')[-1] in ('title_info','titleInfo') for child in row)]
    results=[]
    for item in records:
        if not nlk_is_book(item, audiobook): continue
        pick=lambda *names: next((item[name] for name in names if item.get(name)), '')
        title=clean_api_text(pick('title_info','titleInfo','title'))
        if not title: continue
        if search_type != 'isbn' and (is_study_material_title(title) or _NLK_POLICY_REPORT.search(title)):
            continue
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
    return ProviderPage(results, has_more=page * page_size < 500 and
                        upstream_has_more(total, len(records), page, page_size))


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
    normalized_query = normalize_search_text(query)
    if not any(character.isalnum() for character in normalized_query):
        return {'provider':None,'fallback':True,'results':[],'page':page,'has_more':False,
                'message':'제목이나 저자명을 입력해 주세요.'}
    yes_results = []
    nl_results = []
    if os.getenv('YES24_API_KEY', '').strip():
        try:
            yes_results = yes24_books(search_query, page, page_size)
        except (OSError, ValueError):
            errors.append('YES24 검색에 실패했어요.')
    if os.getenv('NLK_OPENAPI_KEY', '').strip():
        try:
            nl_results = nl_books(search_query, search_type) if page == 1 and page_size == 10 else nl_books(search_query, search_type, page, page_size)
        except (OSError, ValueError, ElementTree.ParseError):
            errors.append('국립중앙도서관 보조 검색에도 실패했어요.')

    # Use raw upstream pagination so a filtered/deduplicated page cannot hide later books.
    has_more = any(getattr(rows, 'has_more', len(rows) >= page_size)
                   for rows in (yes_results, nl_results))
    yes_results = [book for book in yes_results if matches_book_search(book, normalized_query, search_type)]
    relevant_nlk = [book for book in nl_results if matches_book_search(book, normalized_query, search_type)]
    by_isbn = {}
    for book in yes_results:
        if isbn13 := isbn_to_isbn13(book.get('isbn', '')):
            by_isbn.setdefault(isbn13, book)
    for nlk in nl_results:
        if (match := by_isbn.get(isbn_to_isbn13(nlk.get('isbn', '')))) is not None:
            merge_dimensions(match, nlk)

    seen = set()
    results = []
    for book in [*yes_results, *relevant_nlk]:
        if isbn13 := isbn_to_isbn13(book.get('isbn', '')):
            identity = ('isbn', isbn13)
        elif book.get('recordId') and book.get('source'):
            identity = ('provider-record', book['source'], book['recordId'])
        else:
            identity = None  # Do not merge unidentified editions.
        if identity is None or identity not in seen:
            results.append(book)
            if identity is not None:
                seen.add(identity)

    if search_type == 'title':
        results.sort(key=lambda book: normalize_search_text(book.get('title')) != normalized_query)
    else:
        results.sort(key=lambda book: all(normalize_search_text(name) != normalized_query
                                          for name in clean_api_text(book.get('author')).split(',')))
    if results or has_more:
        return {'provider':'yes24' if yes_results else 'national-library' if relevant_nlk else None,
                'fallback': not bool(yes_results), 'results':results, 'page':page,
                'has_more':has_more, 'message':'' if results else '이 페이지에 일치하는 도서가 없어요. 더 보기로 다음 결과를 확인할 수 있어요.'}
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
