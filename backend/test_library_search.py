import json
import os
from io import BytesIO
from unittest import TestCase
from unittest.mock import patch
from urllib.parse import parse_qs, urlparse

from . import library
from .book_dimensions import dimension_mm, nlk_dimensions


class NLKSearchTests(TestCase):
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
        return {'result': [{'title_info': 'Example book', 'author_info': 'Writer',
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
        open_url.return_value = self.request({'result': []})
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
            {'source': 'YES24', 'title': 'A Similar Title', 'author': 'Author', 'publisher': 'P', 'isbn': '9780306406157'},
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
    @patch('backend.library.nl_books', return_value=[{'source': '국립중앙도서관', 'title': 'NLK only', 'isbn': '9780306406157'}])
    @patch('backend.library.yes24_books', return_value=[])
    def test_nlk_fallback_when_yes24_has_no_results(self, _yes, nl_search):
        result = library.search_books('Rare title', 'title')
        self.assertEqual(result['provider'], 'national-library')
        self.assertTrue(result['fallback'])
        self.assertEqual(result['results'][0]['title'], 'NLK only')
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
    @patch('backend.library.nl_books', return_value=[{'title': 'Library', 'isbn': '9780306406157'}])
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
