import json
import os
from io import BytesIO
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from . import library
from .book_dimensions import dimension_mm, nlk_dimensions


class NLKSearchTests(TestCase):
    def test_nlk_parallel_title_and_academic_record_collection(self):
        base = {'typeName': '도서', 'mediaName': '인쇄자료(책자형)', 'menuName': '오프라인자료',
                'pubInfo': '나래출판사', 'pubYearInfo': '2009', 'classNo': '515.1'}
        titles = [
            '09년 <span class="searching_txt">과학기술정책기획</span> 현황 분석 및 대안 도출 연구 = A study on the analysis of major s&t issues and deduction of policy direction',
            '0(zero)으로부터의 궤적 : 퍼포먼스 로직 치과학술기록집 : Performance logic',
        ]
        for title in titles:
            self.assertEqual(library.nlk_material({**base, 'titleInfo': title, 'isbn': '9788987566894'}).status,
                             'DENY')
        for title in ('과학 연구의 역사', '치과학의 역사', '학술 연구의 방법'):
            self.assertEqual(library.nlk_material({**base, 'titleInfo': title}).status, 'ALLOW')

    def test_real_response_shapes_do_not_bypass_material_policy(self):
        yes = [
            {'title': '매일 10분 기초 영어 + 상식의 기적 (체험판)', 'goodsType': 'eBook',
             'goodsSortNm': 'eBook-국어와외국어-영어'},
            {'title': '뉘앙스 덕분에 영어 공부가 쉬워졌습니다 (체험판)', 'goodsType': 'eBook',
             'goodsSortNm': 'eBook-국어와외국어-영어'},
            {'title': '면접자의 영어 (개정판)', 'goodsType': 'eBook',
             'goodsSortNm': 'eBook-국어와외국어-사전류', 'isbn13': '9791171010943'},
            {'title': '개념연결 중학수학사전 (체험판)', 'goodsType': 'eBook',
             'goodsSortNm': 'eBook-어린이/청소년-청소년-학습법', 'isbn13': '9791186712238'},
            {'title': '漫科學 만과학 2024년 10월호', 'goodsType': '외서',
             'goodsSortNm': '외국도서-제2외국어-중국어'},
            {'title': '[예약] 초코푸니 봉제인형 어떤 과학의 초전자포 T 사텐 루이코 재판',
             'goodsType': '외서', 'goodsSortNm': '외국도서-일본도서-만화/애니피규어/프라모델',
             'isbn13': '4580590188501'},
        ]
        for item in yes:
            self.assertEqual(library.yes24_material(item).status, 'DENY', item['title'])
        nlk = [
            '(0.1%의 비밀,) 아두이노 기초편 : 대학 수학 능력 평가 준비',
            "'06~'07 해양과학기술 기술수요조사 자료집",
            '06년도 과학기술부 주요정책과제의 성과관리방안',
            "('08년) 과학기술기획 현황분석 및 정책대안 도출연구",
            '00학교 과학실험보조 인턴교사 채용 공고',
        ]
        for title in nlk:
            item = {'titleInfo': title, 'typeName': '도서', 'typeCode': 'B1',
                    'mediaName': '인쇄자료(책자형)', 'menuName': '오프라인자료',
                    'isbn': '9780306406157', 'pubInfo': '출판사', 'pubYearInfo': '2008', 'classNo': '530'}
            self.assertEqual(library.nlk_material(item).status, 'DENY', title)
        for title in ('007 제임스 본드의 과학', '0~1세 아기 교육 : 머리 좋은 아이로 키우는 구보타 할머니의 뇌과학 육아 비법'):
            self.assertEqual(library.nlk_material({**item, 'titleInfo': title}).status, 'ALLOW')
        for title in ('수학이 필요한 순간', '기초 영어 회화', '연구자의 하루', '문제가 있는 사람들'):
            self.assertEqual(library.nlk_material({**item, 'titleInfo': title}).status, 'ALLOW')
        self.assertEqual(library.yes24_material({'title': '알 수 없는 상품', 'goodsType': 'eBook'}).status, 'UNKNOWN')
        self.assertEqual(library.yes24_material({'title': '예약 소설 특별판', 'goodsSortNm': '국내도서-소설'}).status, 'ALLOW')
        for title in ('용선생 교과서 과학 1', '0.1%만이 아는 수능영어의 기적', '과학생활(개정판) 중2'):
            self.assertEqual(library.yes24_material({'title': title, 'goodsSortNm': '국내도서-과학'}).status, 'DENY')
        self.assertEqual(library.yes24_material({
            'title': '국어 교과서가 선택한 중학교 소설 읽기 세트', 'goodsSortNm': '국내도서-소설'
        }).status, 'ALLOW')

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key', 'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.urlopen')
    @patch('backend.library.request_json')
    def test_material_filter_applies_on_each_provider_and_page(self, yes_request, nl_request):
        def yes_response(url, headers):
            params = parse_qs(urlparse(url).query)
            rows = [] if params['category'] != ['BOOK'] else [
                {'title': '과학 교과서', 'goodsType': '도서', 'goodsSortNm': '국내도서-과학'},
                {'title': '과학 소설 ' + params['page'][0], 'goodsSortNm': '국내도서-소설'}]
            return {'success': True, 'data': {'items': rows, 'totalCount': 30}}
        def nl_response(request, **kwargs):
            params = parse_qs(urlparse(request.full_url).query)
            rows = [] if params['category'] == ['멀티미디어'] else [
                {'titleInfo': '과학기술기획 현황분석 및 정책대안 도출연구', 'typeName': '도서',
                 'mediaName': '인쇄자료(책자형)', 'isbn': '9780306406157', 'classNo': '530',
                 'pubInfo': '출판사', 'pubYearInfo': '2008'},
                {'titleInfo': '과학의 역사', 'typeName': '도서', 'mediaName': '인쇄자료(책자형)',
                 'classNo': '530', 'pubInfo': '출판사', 'pubYearInfo': '2008'}]
            return self.request({'result': rows, 'total': '30'})
        yes_request.side_effect = yes_response
        nl_request.side_effect = nl_response
        for page in (1, 2):
            result = library.search_books('과학', 'title', page=page)
            self.assertTrue(result['has_more'])
            self.assertEqual([b['title'] for b in result['results']], [f'과학 소설 {page}', '과학의 역사'])

    def test_material_allowlist_requires_evidence_and_prioritizes_exclusions(self):
        base = {'typeName': '도서', 'mediaName': '인쇄자료(책자형)',
                'classNo': '410', 'pubInfo': '출판사', 'pubYearInfo': '2024',
                'isbn': '9780306406157'}
        for title in ('수학의 역사', '수학 소설 리커버'):
            self.assertTrue(library.nlk_is_book({**base, 'titleInfo': title}, False))
        for title in ('수학 전문 단행본', '의학 학술 전문 단행본', '학술집', '학술논집'):
            self.assertFalse(library.nlk_is_book({**base, 'titleInfo': title}, False))
            self.assertFalse(library.yes24_is_book({'title': title, 'goodsSortNm': '국내도서-과학'}))
        self.assertFalse(library.yes24_is_book({'title': '수학', 'goodsSortNm': '국내도서-학술단행본'}))
        for title in ('[04-01]초등학교 무용 교수-학습과정안. 4(특별활동 및 특기적성)',
                      '[04-01]초등학교 무용 교수-학습과정안 개발연구',
                      '(06국감)어린이 안전교육 우수학교 지정요건 등',
                      '수학 교육 연구보고서', '수능 기출문제집'):
            self.assertFalse(library.nlk_is_book({**base, 'titleInfo': title}, False))
        self.assertFalse(library.nlk_is_book({'typeName': '도서', 'isbn': base['isbn']}, False))
        self.assertFalse(library.nlk_is_book({'isbn': base['isbn'], 'pubInfo': '출판사'}, False))
        for category in ('초등학습서', '중고등학습서', '수험서/자격증', '연구보고서'):
            self.assertFalse(library.yes24_is_book({
                'title': '수학', 'goodsType': '도서', 'goodsSortNm': '국내도서-' + category,
                'isbn13': base['isbn']}))
        self.assertTrue(library.yes24_is_book({
            'title': '수학의 역사', 'goodsSortNm': '국내도서-자연과학-수학'}))
        self.assertFalse(library.yes24_is_book({'title': '수학', 'isbn13': base['isbn']}))

    def test_physical_dimensions_and_sources(self):
        yes = library.yes24_item({'isbn13': '9780306406157', 'width': 145, 'length': 210, 'height': 22})
        self.assertEqual((yes['coverWidthMm'], yes['coverHeightMm'], yes['thicknessMm']), (145, 210, 22))
        self.assertEqual(yes['dimensionSources']['thicknessMm'], 'yes24')
        self.assertIsNone(dimension_mm(-1, 300))
        self.assertIsNone(dimension_mm('unknown', 300))
        self.assertEqual(nlk_dimensions('14.5 x 21 cm')['coverHeightMm'], 210)
        self.assertEqual(nlk_dimensions('23 cm')['coverHeightMm'], 230)
        self.assertIsNone(nlk_dimensions('unknown')['coverHeightMm'])
        target = nlk_dimensions('23 cm')
        library.merge_dimensions(target, yes)
        self.assertEqual(target['coverHeightMm'], 210)
        self.assertEqual(target['dimensionSources']['coverHeightMm'], 'yes24')
        target['dimensionSources']['coverHeightMm'] = 'user'
        library.merge_dimensions(target, nlk_dimensions('24 cm'))
        self.assertEqual(target['coverHeightMm'], 210)

    def test_contributor_excludes_reviewers_and_keeps_multiple_roles(self):
        self.assertEqual(library.contributor_names('A 저; B 저; C 감수; D 역; E 옮김; F 삽화'),
                         ('A, B', 'D, E'))
        self.assertEqual(library.contributor_names('유발 하라리, 이태수 감수; 조현욱 역'),
                         ('유발 하라리', '조현욱'))

    def test_nonfiction_and_subject_classification(self):
        self.assertEqual(library.book_classification('', 'Non-fiction'), ('논픽션', ''))
        self.assertEqual(library.book_classification('역사 논픽션'), ('논픽션', '역사'))
        self.assertEqual(library.book_classification('국내도서', '양장'), ('', ''))

    def test_broad_genre_is_category(self):
        self.assertEqual(library.book_classification('', '소설'), ('소설', ''))
        self.assertEqual(library.yes24_item({'genre': '소설'})['category'], '소설')
        self.assertEqual(library.yes24_item({'genre': '소설'})['genre'], '')
        for raw, expected in [('한국소설', ('소설', '')), ('영미소설', ('소설', '')),
                              ('공포소설', ('소설', '공포')), ('로맨스소설', ('소설', '로맨스')),
                              ('에세이', ('에세이', ''))]:
            self.assertEqual(library.book_classification('', raw), expected)

    def test_contributor_roles_dates_and_classification(self):
        self.assertEqual(library.contributor_names('헤르만 헤세 저/전영애 역'), ('헤르만 헤세', '전영애'))
        self.assertEqual(library.contributor_names('by J.K. Rowling;illustrations by Mary GrandPré'), ('J.K. Rowling', ''))
        self.assertEqual(library.contributor_names('A 저; B 저; C 역; D 역'), ('A, B', 'C, D'))
        for value in ('20001220', '2000-12-20', '2000.12.20', '2000년 12월 20일'):
            self.assertEqual(library.publication_date(value), '2000-12-20')
        self.assertEqual(library.publication_date('2000'), '2000')
        self.assertEqual(library.publication_date('20000230'), '')
        self.assertEqual(library.book_classification('국내도서 > 한국소설 > 공포'), ('소설', '공포'))
        self.assertEqual(library.book_classification('영미소설', '세계문학전집'), ('소설', ''))
        self.assertEqual(library.book_classification('전자책', '국내도서'), ('', ''))

    def test_product_url_only_accepts_detail_pages(self):
        self.assertEqual(library.product_url(' https://www.yes24.com/product/goods/123 ', '9780306406157'), 'https://www.yes24.com/product/goods/123')
        for url in ('/product/goods/123', 'https://www.yes24.com/', 'https://www.yes24.com/search?q=book', 'https://www.nl.go.kr/book/123'):
            self.assertEqual(library.product_url(url, '9780306406157'), '')

    def nl_response(self, isbn='9780306406157'):
        return {'result': [{'title_info': 'Example book', 'type_name': '단행본', 'author_info': 'Writer',
                            'pub_info': 'Press', 'isbn': isbn}]}

    def request(self, payload):
        body = json.dumps(payload).encode()
        class Response(BytesIO):
            def __enter__(self): return self
            def __exit__(self, *args): self.close()
        return Response(body)

    @patch.dict(os.environ, {'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.urlopen')
    def test_title_author_isbn_params_and_result_isbn13(self, open_url):
        open_url.side_effect = lambda *args, **kwargs: self.request(self.nl_response('0-306-40615-2 978-0-306-40615-7'))
        for kind, term, expected in [
            ('title', 'Example book', {'srchTarget': ['title']}),
            ('author', 'Writer', {'srchTarget': ['author']}),
            ('isbn', '9780306406157', {'detailSearch': ['true'], 'isbnOp': ['isbn'], 'isbnCode': ['9780306406157']}),
        ]:
            books = library.nl_books(term, kind)
            params = parse_qs(urlparse(open_url.call_args.args[0].full_url).query)
            for key, value in expected.items(): self.assertEqual(params[key], value)
            self.assertEqual(books[0]['isbn'], '9780306406157')

    @patch.dict(os.environ, {'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.urlopen')
    def test_empty_and_error(self, open_url):
        open_url.side_effect = lambda *args, **kwargs: self.request({'result': []})
        self.assertEqual(library.nl_books('none'), [])
        open_url.side_effect = OSError('offline')
        with self.assertRaises(OSError): library.nl_books('book')

    def test_isbn_validation_and_conversion(self):
        self.assertEqual(library.valid_isbn('978-0-306-40615-7'), '9780306406157')
        self.assertEqual(library.valid_isbn('0-306-40615-2'), '0306406152')
        self.assertEqual(library.isbn10_to_isbn13('0306406152'), '9780306406157')
        self.assertEqual(library.isbn10_to_isbn13('0306406153'), '')
        self.assertEqual(library.valid_isbn('9780306406158'), '')
        self.assertEqual(library.valid_isbn('not an isbn'), '')
        self.assertEqual(library.isbn_to_isbn13('0-306-40615-2'), '9780306406157')

    @patch.dict(os.environ, {'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.add_yes24_spine_images', side_effect=lambda books, query: books)
    @patch('backend.library.nl_books')
    def test_isbn_search_discards_nlk_records_with_wrong_or_invalid_isbn(self, nl_search, _images):
        nl_search.return_value = [
            {'title': 'Exact', 'isbn': '9780306406157'},
            {'title': 'Wrong', 'isbn': '9780306406164'},
            {'title': 'Invalid zero ISBN', 'isbn': '0000000000000'},
        ]
        response = library.search_books('0-306-40615-2', 'isbn')
        self.assertEqual(response['results'], [{'title': 'Exact', 'isbn': '9780306406157'}])
        nl_search.assert_called_once_with('9780306406157', 'isbn')

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key'})
    @patch('backend.library.request_json')
    def test_yes24_does_not_match_invalid_empty_normalized_isbns(self, request_json):
        request_json.return_value = {'success': True, 'data': {'items': [
            {'isbn13': '0000000000000', 'title': 'Wrong zero ISBN'}]}}
        self.assertIsNone(library.yes24_book_by_isbn('0000000000000'))
        request_json.assert_not_called()

    @patch.dict(os.environ, {'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.add_yes24_spine_images', side_effect=lambda books, query: books)
    @patch('backend.library.nl_books')
    def test_isbn10_response_is_normalized_before_exact_filter(self, nl_search, _images):
        nl_search.return_value = [{'title': 'Exact ISBN10 record', 'isbn': '0-306-40615-2'}]
        response = library.search_books('0306406152', 'isbn')
        self.assertEqual(response['results'][0]['isbn'], '9780306406157')
        nl_search.assert_called_once_with('9780306406157', 'isbn')

    @patch.dict(os.environ, {'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.add_yes24_spine_images', side_effect=lambda books, query: books)
    @patch('backend.library.nl_books', return_value=[])
    @patch('backend.library.yes24_books', return_value=[])
    def test_isbn_search_reports_no_match_when_nlk_returns_no_exact_isbn(self, _yes_search, _nl_search, _images):
        response = library.search_books('9780000000002', 'isbn')
        self.assertEqual(response['results'], [])
        self.assertEqual(response['message'], '검색 결과가 없어요.')

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key'})
    @patch('backend.library.yes24_book_by_isbn')
    def test_yes24_only_exact_isbn_and_preserves_nlk_fields(self, lookup):
        book = {'title': 'NLK title', 'author': 'NLK author', 'isbn': '9780306406157',
                'coverUrl': '', 'sideCoverUrl': ''}
        lookup.return_value = {'isbn': '9780306406157', 'title': 'Different store title',
                               'coverUrl': 'front', 'sideCoverUrl': ''}
        library.add_yes24_spine_images([book], 'ignored query')
        self.assertEqual(book['title'], 'NLK title')
        self.assertEqual(book['coverUrl'], 'front')
        self.assertEqual(book['sideCoverUrl'], '')
        self.assertTrue(book['isbnMatched'])
        lookup.return_value = {'isbn': '9780306406164', 'coverUrl': 'wrong', 'sideCoverUrl': 'wrong spine'}
        book['coverUrl'] = ''
        library.add_yes24_spine_images([book], 'ignored query')
        self.assertEqual(book['coverUrl'], '')
        self.assertFalse(book['isbnMatched'])

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key'})
    @patch('backend.library.yes24_book_by_isbn', side_effect=OSError('offline'))
    def test_yes24_error_keeps_nlk_result_and_skips_missing_isbn(self, lookup):
        books = [{'title': 'NLK', 'isbn': '9780306406157', 'coverUrl': 'nlk-front', 'sideCoverUrl': ''},
                 {'title': 'No ISBN', 'isbn': '', 'coverUrl': '', 'sideCoverUrl': ''}]
        library.add_yes24_spine_images(books, 'query')
        self.assertEqual(books[0]['title'], 'NLK')
        self.assertEqual(books[0]['coverUrl'], 'nlk-front')
        self.assertEqual(lookup.call_count, 1)

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key', 'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.nl_books')
    @patch('backend.library.yes24_books')
    def test_title_search_prioritizes_exact_yes24_and_keeps_other_editions(self, yes_search, nl_search):
        yes_search.return_value = [
            {'source': 'YES24', 'title': 'Exact Title - revised edition', 'author': 'Author', 'publisher': 'P', 'isbn': '9780306406157'},
            {'source': 'YES24', 'title': 'Exact Title', 'author': 'Author', 'publisher': 'P', 'isbn': '9780306406164'},
        ]
        nl_search.return_value = [
            {'source': '국립중앙도서관', 'title': 'Exact Title', 'author': 'Author', 'publisher': 'P', 'isbn': '9780306406157'},
            {'source': '국립중앙도서관', 'title': 'Exact Title', 'author': 'Author', 'publisher': 'P', 'isbn': '9780306406171'},
        ]
        result = library.search_books('Exact Title', 'title')
        self.assertEqual(result['results'][0]['title'], 'Exact Title')
        self.assertEqual([book['isbn'] for book in result['results']],
                         ['9780306406164', '9780306406171', '9780306406157'])
        yes_search.assert_called_once_with('Exact Title', 1, 10)

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key', 'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.nl_books', return_value=[{'source': '국립중앙도서관', 'title': 'Rare title (NLK only)', 'isbn': '9780306406157'}])
    @patch('backend.library.yes24_books', return_value=[])
    def test_nlk_fallback_when_yes24_has_no_results(self, _yes, nl_search):
        result = library.search_books('Rare title', 'title')
        self.assertEqual(result['provider'], 'national-library')
        self.assertTrue(result['fallback'])
        self.assertEqual(result['results'][0]['title'], 'Rare title (NLK only)')
        nl_search.assert_called_once_with('Rare title', 'title')

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key'})
    @patch('backend.library.request_json')
    def test_yes24_pagination_parameters(self, request_json):
        request_json.return_value = {'success': True, 'data': {'items': []}}
        library.yes24_books('query', 3, 25)
        params = parse_qs(urlparse(request_json.call_args.args[0]).query)
        self.assertEqual(params['page'], ['3'])
        self.assertEqual(params['pageSize'], ['25'])

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key', 'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.nl_books', return_value=[{'title': 'Library', 'author': 'Coauthor, Writer', 'isbn': '9780306406157'}])
    @patch('backend.library.yes24_books', side_effect=OSError('offline'))
    def test_author_search_keeps_nlk_when_yes24_fails(self, yes_search, nl_search):
        result = library.search_books('Writer', 'author')
        self.assertEqual(result['results'][0]['title'], 'Library')
        yes_search.assert_called_once_with('Writer', 1, 10)
        nl_search.assert_called_once_with('Writer', 'author')

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key', 'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.nl_books', side_effect=OSError('offline'))
    @patch('backend.library.yes24_books', return_value=[{'title': 'Store', 'isbn': '9780306406157'}])
    def test_nlk_error_keeps_yes24(self, _yes, _nl):
        self.assertEqual(library.search_books('Store', 'title')['results'][0]['title'], 'Store')

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key', 'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.nl_books', return_value=[])
    @patch('backend.library.yes24_books', return_value=[{'title': 'Wrong', 'isbn': '9780306406164'}])
    def test_isbn_does_not_match_other_edition(self, _yes, _nl):
        self.assertEqual(library.search_books('0306406152', 'isbn')['results'], [])

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key', 'NLK_OPENAPI_KEY': ''})
    @patch('backend.library.request_json')
    def test_yes24_event_variants_do_not_hide_books_or_exact_title(self, request_json):
        book = {'title': '인비인', 'goodsType': '국내도서', 'author': '성해나',
                'isbn13': '9780306406157', 'publisher': 'Press', 'pages': 296,
                'cover': 'front', 'sideCover': 'spine', 'width': 130, 'length': 200, 'height': 15}
        signed = {'title': '인비인 사인본 리커버 한정판', 'goodsSortNm': '국내도서-소설/시/희곡',
                  'author': '성해나', 'isbn13': '9780306406164'}
        events = [
            {'title': '작가와 책담화 『인비인』 성해나 작가 북토크', 'goodsSortNm': '클래스24-북토크'},
            {'title': '성해나 『인비인』 출간 기념 가면 기담회 (기담회 ONLY)', 'goodsType': '국내도서'},
            {'title': '성해나 『인비인』 출간 기념 가면 기담회 (기담회+사인회)',
             'goodsType': '국내도서', 'isbn13': '9780306406157'},
            {'title': 'A', 'goodsSortNm': '국내도서-문구/GIFT', 'isbn13': '9780306406157'},
        ]
        data = {
            'BOOK': [*events, signed, book],
            'FOREIGN': [{'title': 'English original boxed set', 'subTitle': '인비인', 'author': '성해나', 'goodsType': '외국도서', 'goodsSortNm': '외국도서-소설', 'itemId': 17}],
            'EBOOK': [{'title': '인비인 전자책', 'author': '성해나', 'goodsType': 'eBook', 'goodsSortNm': 'eBook-문학-소설', 'itemId': 18},
                      {'title': '인비인 오디오북', 'author': '성해나', 'goodsType': '오디오북', 'goodsSortNm': '오디오북-소설', 'itemId': 19}],
        }
        def response(url, headers):
            category = parse_qs(urlparse(url).query)['category'][0]
            return {'success': True, 'data': {'items': data[category]}}
        request_json.side_effect = response
        for term, mode in [('인비인', 'title'), ('성해나', 'author')]:
            with self.subTest(mode=mode):
                result = library.search_books(term, mode)['results']
                self.assertEqual({b['title'] for b in result}, {book['title'], signed['title'],
                    'English original boxed set', '인비인 전자책', '인비인 오디오북'})
                found = next(b for b in result if b['title'] == '인비인')
                self.assertEqual((found['sideCoverUrl'], found['coverHeightMm'], found['source']),
                                 ('spine', 200, 'YES24'))
                if mode == 'title':
                    self.assertEqual(result[0]['title'], '인비인')
        self.assertEqual(request_json.call_count, 6)

    def test_topic_words_are_not_material_types(self):
        self.assertFalse(library.yes24_is_book({'title': '북토크와 사인회 기획 교재',
                                              'goodsSortNm': '국내도서-공연'}))
        self.assertFalse(library.nlk_is_book({'title_info': '학술 논문 작성법', 'type_name': '단행본'}, False))
        self.assertTrue(library.nlk_is_book({'type_name': '전자책', 'media_name': '컴퓨터파일'}, False))
        self.assertFalse(library.nlk_is_book({'type_name': '컴퓨터파일'}, False))
        self.assertFalse(library.yes24_is_book({'title': '상품', 'isbn13': '9780306406157'}))

    def test_title_exclusion_keyword_lists_and_normalized_patterns(self):
        denied = (
            '영어 기출 문제', '수학 모의 고사', '대학 수학 능력 시험 대비',
            '2026년 03월호 과학 월간지', 'Vol. 12 학회지', '제3권 제2호 학술지',
            '2024 봄호 뉴스레터', '조사 자료집', '최종 보고서', '행정 지침',
        )
        allowed = ('문제가 있는 사람들', '연구와 삶', '기초 수학 교양',
                   '영어의 역사', '예약 판매 소설', '수학이 필요한 순간', 'Vol. 3 소설집')
        for title in denied:
            self.assertIsNotNone(library.offered_form(title), title)
        for title in allowed:
            self.assertIsNone(library.offered_form(title), title)
        self.assertEqual(library.offered_form('영어 회화', 'TOEIC 예상 문제집'), 'excluded title keyword')
        self.assertIsNotNone(library.offered_form('학술지 Vol. 3'))

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key', 'NLK_OPENAPI_KEY': ''})
    @patch('backend.library.request_json')
    def test_yes24_general_book_metadata_does_not_let_exam_prep_into_search(self, request_json):
        titles = [
            '국어 교과서가 선택한 중학교 소설 읽기 세트',
            '2022 ToKL 국어능력인증시험 5회 만에 끝내는 모의고사',
            '해커스공무원 신민숙 쉬운국어 논리 강화 200제',
            '중등 국어 기출 문제 해설',
            '국어의 역사: 공무원이 쓴 이야기',
            '국어 수업을 바꾼 100개의 질문',
        ]
        items = [{'title': title, 'itemId': i + 1, 'goodsType': '도서', 'goodsSortNm': '국내도서-인문',
                  **({'isbn13': '9780306406157'} if i == 1 else {})}
                 for i, title in enumerate(titles)]
        items.append({'title': '국어 한 권 완성', 'subTitle': '공무원 시험 실전 300제',
                      'itemId': 9, 'goodsType': '도서'})
        items.append({'title': '국어 한 걸음 더', 'itemId': 10, 'goodsType': '전자책',
                      'goodsSortNm': 'eBook-수험서/자격증-공무원'})

        def respond(url, headers):
            params = parse_qs(urlparse(url).query)
            if params['category'] != ['BOOK']:
                return {'success': True, 'data': {'items': [], 'totalCount': 0}}
            rows = items if params['query'] == ['국어'] else items[1:2]
            return {'success': True, 'data': {'items': rows, 'totalCount': 15}}

        request_json.side_effect = respond
        result = library.search_books('국어', 'title')
        self.assertEqual([b['title'] for b in result['results']], [titles[0], *titles[4:]])
        self.assertTrue(result['has_more'])
        exact = library.search_books('9780306406157', 'isbn')
        self.assertEqual(exact['results'], [])

    def test_shared_study_pattern_looks_at_format_and_context(self):
        for title in ('한국어능력시험 예상문제', '공무원 영어 독해 300제',
                      'JLPT N2 실전 200제', '기말고사 대비 수학 문제집', '국어 기출문제집'):
            self.assertTrue(library.is_study_material_title(title), title)
        for title in ('공무원의 일기', '모의고사와 문학 교육의 역사',
                      '국어 교과서가 선택한 중학교 소설 읽기 세트', '중등 수학의 철학'):
            self.assertFalse(library.is_study_material_title(title), title)

    def test_yes24_broad_foreign_category_does_not_hide_magazine_or_textbook_signals(self):
        foreign = {'goodsType': '외서', 'goodsSortNm': '외국도서-제2외국어-중국어'}
        self.assertFalse(library.yes24_is_book({
            **foreign, 'title': 'GQ 중국어판 2026년 11월호 : 커버 (잡지+카드 3장)',
        }))
        self.assertFalse(library.yes24_is_book({
            **foreign, 'title': 'Monkey King Chinese 미후왕한어(손오공 중국어) 2A', 'pages': '41',
        }))
        for item in (
            {**foreign, 'title': '중국어로 읽는 서유기 2A'},
            {**foreign, 'title': '잡지의 역사 2026년판'},
            {'goodsType': '도서', 'goodsSortNm': '국내도서-소설', 'title': '국어 교과서가 선택한 중학교 소설 읽기 세트'},
        ):
            self.assertTrue(library.yes24_is_book(item), item['title'])

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key'})
    @patch('backend.library.request_json')
    def test_exact_isbn_detail_does_not_select_an_event_with_same_isbn(self, request_json):
        request_json.return_value = {'success': True, 'data': {'items': [
            {'isbn13': '9780306406157', 'title': 'Event', 'goodsType': '티켓'},
            {'isbn10': '0306406152', 'title': 'Book', 'goodsType': '국내도서', 'goodsSortNm': '국내도서-소설', 'sideCover': 'spine'},
            {'isbn13': '9780306406164', 'title': 'Other edition', 'goodsType': '국내도서'},
        ]}}
        self.assertEqual(library.yes24_book_by_isbn('9780306406157')['sideCoverUrl'], 'spine')
        request_json.assert_called_once()

    @patch.dict(os.environ, {'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.urlopen')
    def test_nlk_uses_documented_audio_scope_and_filters_structured_material_types(self, open_url):
        def respond(request, **kwargs):
            params = parse_qs(urlparse(request.full_url).query)
            self.assertEqual(params['srchTarget'], ['author'])
            if params['category'] == ['도서']:
                return self.request({'total': '15', 'result': [
                    {'title_info': '연구보고서 작성법', 'type_name': '일반도서', 'control_no': 'a'},
                    {'title_info': '전공 서적', 'type_name': '단행본', 'isbn': '9780306406157'},
                    *({'title_info': '제외 ' + kind, 'type_name': kind, 'isbn': '9780306406157'}
                      for kind in ('학위논문', '학술지', '학회지', '잡지/학술지', '신문', '연구보고서', 'DVD')),
                ]})
            self.assertEqual(params['category'], ['멀티미디어'])
            self.assertEqual(params['lnbTypeName'], ['오디오북'])
            return BytesIOResponse(b'<result><total>2</total><row><title_info>Audio</title_info>'
                                   b'<type_name>audiobook</type_name></row>'
                                   b'<row><title_info>Film</title_info><type_name>DVD</type_name></row></result>')
        class BytesIOResponse(BytesIO):
            def __enter__(self): return self
            def __exit__(self, *args): self.close()
        open_url.side_effect = respond
        result = library.nl_books('Writer', 'author')
        self.assertEqual([b['title'] for b in result], ['전공 서적', 'Audio'])
        self.assertTrue(result.has_more)
        self.assertEqual(open_url.call_count, 2)

    @patch.dict(os.environ, {'YES24_API_KEY': '', 'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.urlopen')
    def test_nlk_workbooks_are_filtered_by_title_and_author_but_not_exact_isbn(self, open_url):
        isbn = '9780306406157'
        workbooks = [
            '2027학년도 수능 기출문제집',
            '초등 수학 3-1 학습지',
            '초등학교 3학년 수학 문제집',
            '정보처리기사 기출 문제 해설',
            "(08') 실전 모의고사 국어",
            '0순위 파이널 모의고사 : 국어 B형 : 6회 모의고사 : EBS연계 총결산 모의고사',
            "('09~'10) 국어 발전과 보전에 관한 정책시행 결과 보고서",
        ]
        ordinary = ['학습하는 뇌', '전공 수학 개론', '국어를 읽는 시간']
        records = [
            {'titleInfo': title, 'authorInfo': '김작가', 'typeName': '도서',
             'mediaName': '인쇄자료(책자형)', 'classNo': '800', 'pubInfo': '출판사', 'pubYearInfo': '2024', 'controlNo': str(i)}
            for i, title in enumerate([*workbooks, *ordinary])
        ]
        records[0]['isbn'] = isbn
        records.append({'titleInfo': '수능 연구', 'authorInfo': '김작가', 'typeName': '학위논문'})

        def respond(request, **kwargs):
            params = parse_qs(urlparse(request.full_url).query)
            if params['category'] == ['멀티미디어']:
                return self.request({'total': '0', 'result': []})
            if params.get('isbnCode'):
                return self.request({'total': '1', 'result': records[:1]})
            return self.request({'total': '15', 'result': records})

        open_url.side_effect = respond
        title_result = library.search_books('수능', 'title')
        self.assertEqual([b['title'] for b in title_result['results']], [])
        korean_result = library.search_books('국어', 'title')
        self.assertEqual([b['title'] for b in korean_result['results']], [ordinary[-1]])
        self.assertTrue(title_result['has_more'])
        author_result = library.search_books('김작가', 'author')
        self.assertEqual([b['title'] for b in author_result['results']], ordinary)
        isbn_result = library.search_books(isbn, 'isbn')
        self.assertEqual(isbn_result['results'], [])
        self.assertEqual(open_url.call_count, 8)

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key', 'NLK_OPENAPI_KEY': ''})
    @patch('backend.library.request_json')
    def test_empty_filtered_page_keeps_more_and_next_page_deduplicates(self, request_json):
        def response(url, headers):
            params = parse_qs(urlparse(url).query)
            if params['category'] == ['EBOOK']:
                return {'success': True, 'data': {'items': [], 'totalCount': 0}}
            if params['page'] == ['1']:
                return {'success': True, 'data': {
                    'items': [{'title': 'Event', 'goodsType': '티켓'}], 'totalCount': 2}}
            return {'success': True, 'data': {'items': [{'title': 'Book', 'goodsType': '도서', 'goodsSortNm': '국내도서-소설',
                                                       'itemId': 42}], 'totalCount': 2}}
        request_json.side_effect = response
        first = library.search_books('Book', 'title', 1, 1)
        self.assertEqual(first['results'], [])
        self.assertTrue(first['has_more'])
        second = library.search_books('Book', 'title', 2, 1)
        self.assertEqual([b['title'] for b in second['results']], ['Book'])
        self.assertFalse(second['has_more'])
        self.assertEqual(request_json.call_count, 6)


    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key', 'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.nl_books')
    @patch('backend.library.request_json')
    def test_title_search_requires_title_subtitle_or_series(self, request_json, nlk):
        books = [
            {'title': 'ESM PLUS 정복하기-제5권 정산 및 구매고객관리', 'publisher': '인비컴'},
            {'title': 'ESM PLUS 정복하기-제4권 판매관리 비법', 'publisher': '인비인'},
            {'title': '인비컴 안내', 'author': '인비인'},
            {'title': '이야기 모음', 'contentDetail': {'bookIntroduction': '인비인'}},
            {'title': '인비인 사인본 리커버'},
            {'title': '특별 기담', 'subTitle': '새로 읽는 인비인'},
            {'title': '단편선', 'series': [{'seriesName': '다른 시리즈'}, {'seriesName': '인비인 컬렉션'}]},
            {'title': '『인비인』'},
        ]
        def response(url, headers):
            category = parse_qs(urlparse(url).query)['category'][0]
            items = [dict(item, goodsType='국내도서', goodsSortNm='국내도서-소설') for item in books] if category == 'BOOK' else []
            return {'success': True, 'data': {'items': items, 'totalCount': len(items)}}
        request_json.side_effect = response
        nlk.return_value = [
            {'title': '해설', 'publisher': '인비인', 'source': '국립중앙도서관'},
            {'title': '인비인 읽기', 'source': '국립중앙도서관'},
        ]
        result = library.search_books('인 비-인', 'title')
        self.assertEqual([b['title'] for b in result['results']],
                         ['『인비인』', '인비인 사인본 리커버', '특별 기담', '단편선', '인비인 읽기'])
        self.assertNotIn('extra_titles', json.loads(json.dumps(result))['results'][2])
        self.assertEqual(request_json.call_count, 3)
        nlk.assert_called_once_with('인 비-인', 'title')

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key', 'NLK_OPENAPI_KEY': 'mock-key'})
    @patch('backend.library.nl_books')
    @patch('backend.library.yes24_books')
    def test_author_search_filters_non_author_matches_and_keeps_coauthors(self, yes, nlk):
        yes.return_value = [
            {'title': 'J.K. Rowling', 'author': 'Other'},
            {'title': 'A book', 'publisher': 'J. K. Rowling'},
            {'title': 'Another book', 'translator': 'J. K. Rowling'},
            {'title': 'Joint novel', 'author': 'Someone, J. K. Rowling'},
        ]
        nlk.return_value = [
            {'title': 'Not a match', 'author': 'J.K., Rowling'},
            {'title': 'Novel two', 'author': 'J.K. Rowling, Coauthor'},
        ]
        result = library.search_books('ｊｋ ROWLING', 'author')
        self.assertEqual([b['title'] for b in result['results']], ['Joint novel', 'Novel two'])

    @patch.dict(os.environ, {'YES24_API_KEY': 'mock-key', 'NLK_OPENAPI_KEY': ''})
    @patch('backend.library.yes24_books')
    def test_irrelevant_page_keeps_next_page_without_extra_fetches(self, yes):
        yes.side_effect = [
            library.ProviderPage([{'title': 'Unrelated', 'publisher': 'Book'}], has_more=True),
            library.ProviderPage([{'title': 'Book', 'isbn': '9780306406157', 'goodsSortNm': '국내도서-소설'},
                                  {'title': 'Book duplicate', 'isbn': '9780306406157', 'goodsSortNm': '국내도서-소설'}]),
        ]
        first = library.search_books('Book', 'title')
        second = library.search_books('Book', 'title', page=2)
        self.assertEqual(first['results'], [])
        self.assertTrue(first['has_more'])
        self.assertEqual([book['title'] for book in second['results']], ['Book'])
        self.assertFalse(second['has_more'])
        self.assertEqual([call.args for call in yes.call_args_list], [('Book', 1, 10), ('Book', 2, 10)])
