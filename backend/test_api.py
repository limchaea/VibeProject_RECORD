"""In-process API tests: python -m unittest backend.test_api (no server required)."""
import asyncio
from contextlib import closing
from datetime import datetime
from http.cookies import SimpleCookie
import json
from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase
from unittest.mock import patch
from . import storage
from .accounts import COOKIE, _auth_attempts
from .demo import API_BOOKS, BOOKS, KST
from .main import app
class Browser:
    def __init__(self):
        self.token = ''
    async def call(self, method, path, payload=None, *, origin=None, scheme='http', authorization=None):
        body = b'' if payload is None else json.dumps(payload).encode()
        headers = [(b'host', b'app.test')]
        if authorization:
            headers.append((b'authorization', authorization.encode()))
        if payload is not None:
            headers.append((b'content-type', b'application/json'))
        if self.token:
            headers.append((b'cookie', f'{COOKIE}={self.token}'.encode()))
        if origin:
            headers.append((b'origin', origin.encode()))
        scope = {
            'type': 'http', 'asgi': {'version': '3.0', 'spec_version': '2.4'},
            'http_version': '1.1', 'method': method, 'scheme': scheme,
            'path': '/api/' + path, 'query_string': b'', 'headers': headers,
            'client': ('127.0.0.1', 1234), 'server': ('app.test', 443 if scheme == 'https' else 80),
        }
        sent = []
        received = False
        async def receive():
            nonlocal received
            if not received:
                received = True
                return {'type': 'http.request', 'body': body, 'more_body': False}
            await asyncio.Event().wait()
        async def send(message):
            sent.append(message)
        await asyncio.wait_for(app(scope, receive, send), timeout=10)
        response = dict(sent[0]['headers'])
        if b'set-cookie' in response:
            self.token = SimpleCookie(response[b'set-cookie'].decode())[COOKIE].value
        content = b''.join(item.get('body', b'') for item in sent[1:])
        return sent[0]['status'], json.loads(content), response
class ReadingArchiveTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = self.enterContext(TemporaryDirectory())
        self.enterContext(patch.object(storage, 'DB_PATH', str(Path(tmp) / 'test.db')))
        _auth_attempts.clear()
        await self.enterAsyncContext(app.router.lifespan_context(app))
        self.reader = Browser()
    async def get_workspace(self, browser=None):
        status, payload, headers = await (browser or self.reader).call('GET', 'workspace')
        self.assertEqual(status, 200, payload)
        self.assertEqual(headers[b'cache-control'], b'private, no-store')
        return payload

    async def test_full_reading_progress_marks_book_done(self):
        await self.get_workspace()
        status, book, _ = await self.reader.call('POST', 'books', {
            'title': 'Progress test', 'author': 'Reader', 'totalPages': 100, 'currentPage': 99})
        self.assertEqual(status, 201)
        self.assertFalse(book['finished'])
        status, _, _ = await self.reader.call('POST', 'entries', {
            'bookId': book['id'], 'kind': 'session', 'date': '2026-01-01', 'page': 100})
        self.assertEqual(status, 201)
        saved = next(b for b in (await self.get_workspace())['books'] if b['id'] == book['id'])
        self.assertEqual(saved['status'], 'finished')
        self.assertTrue(saved['finished'])
        status, updated, _ = await self.reader.call('PUT', f"books/{book['id']}", {
            'title': 'Progress test', 'author': 'Reader', 'totalPages': 100, 'currentPage': 100,
            'status': 'reading', 'finished': False})
        self.assertEqual(status, 200)
        self.assertEqual(updated['status'], 'finished')
        self.assertTrue(updated['finished'])
    async def test_custom_book_images_are_independent_and_owned(self):
        await self.get_workspace()
        base = {'title': 'Image test', 'author': 'Test', 'coverUrl': 'https://example.org/original.jpg',
                'sideCoverUrl': 'https://example.org/spine.jpg'}
        status, book, _ = await self.reader.call('POST', 'books', {
            **base, 'customCoverUrl': ' https://example.org/custom.jpg ',
            'customSideCoverUrl': 'https://example.org/custom-spine.jpg'})
        self.assertEqual(status, 201, book)
        self.assertEqual(book['customCoverUrl'], 'https://example.org/custom.jpg')
        path = f"books/{book['id']}"
        status, updated, _ = await self.reader.call('PUT', path, {**base, 'customCoverUrl': ''})
        self.assertEqual(status, 200, updated)
        self.assertEqual(updated['coverUrl'], base['coverUrl'])
        self.assertEqual(updated['customCoverUrl'], '')
        self.assertEqual(updated['customSideCoverUrl'], 'https://example.org/custom-spine.jpg')
        self.assertEqual((await self.reader.call('PUT', path, {**base, 'customCoverUrl': 'file:///tmp/image'}))[0], 422)
        other = Browser()
        await self.get_workspace(other)
        self.assertEqual((await other.call('PUT', path, base))[0], 404)
        saved = next(b for b in (await self.get_workspace())['books'] if b['id'] == book['id'])
        self.assertEqual(saved['customSideCoverUrl'], updated['customSideCoverUrl'])

    async def test_cover_color_cache_tracks_cover_only_and_is_owned(self):
        await self.get_workspace()
        url = 'https://example.org/cover.jpg'
        crop = {'x': .1, 'y': .1, 'width': .8, 'height': .8}
        base = {'title': 'Color test', 'author': 'Test', 'coverUrl': url, 'coverCrops': {url: crop}}
        status, book, _ = await self.reader.call('POST', 'books', base)
        self.assertEqual(status, 201)
        path = f"books/{book['id']}"
        payload = {'url': url, 'crop': crop, 'color': '#abcdef'}
        self.assertEqual((await self.reader.call('PATCH', path + '/cover-color', payload))[0], 200)
        other = Browser()
        await self.get_workspace(other)
        self.assertEqual((await other.call('PATCH', path + '/cover-color', payload))[0], 404)
        status, updated, _ = await self.reader.call('PUT', path, {**base, 'status': 'reading'})
        self.assertEqual(status, 200)
        self.assertEqual(updated['color'], '#abcdef')
        status, updated, _ = await self.reader.call('PUT', path, {**base, 'coverCrops': {}})
        self.assertEqual(status, 200)
        self.assertEqual(updated['color'], '#3E4A87')
        self.assertEqual((await self.reader.call('PATCH', path + '/cover-color', payload))[0], 409)

    async def test_custom_image_migration_preserves_originals(self):
        await self.get_workspace()
        status, book, _ = await self.reader.call('POST', 'books', {
            'title': 'Migration test', 'author': 'Test', 'coverUrl': 'https://example.org/old.jpg'})
        self.assertEqual(status, 201)
        with closing(storage.get_db()) as conn, conn:
            conn.execute('ALTER TABLE books DROP COLUMN custom_cover_url')
            conn.execute('ALTER TABLE books DROP COLUMN custom_side_cover_url')
        storage.init_db()
        storage.init_db()
        saved = next(b for b in (await self.get_workspace())['books'] if b['id'] == book['id'])
        self.assertEqual(saved['coverUrl'], 'https://example.org/old.jpg')
        self.assertEqual(saved['customCoverUrl'], '')
        self.assertEqual(saved['customSideCoverUrl'], '')

    async def test_image_crops_are_url_bound_and_owned(self):
        await self.get_workspace()
        cover, spine, custom = 'https://example.org/c.jpg', 'https://example.org/s.jpg', 'https://example.org/custom.jpg'
        crop = {'x': .1, 'y': .05, 'width': .4, 'height': .9}
        base = {'title': 'Crop test', 'author': 'Test', 'coverUrl': cover, 'sideCoverUrl': spine,
                'customCoverUrl': custom, 'coverCrops': {cover: crop, custom: crop}, 'sideCoverCrops': {spine: crop}}
        status, book, _ = await self.reader.call('POST', 'books', base)
        self.assertEqual(status, 201, book)
        path = f"books/{book['id']}"
        saved = next(b for b in (await self.get_workspace())['books'] if b['id'] == book['id'])
        self.assertEqual(saved['coverCrops'], base['coverCrops'])
        self.assertEqual(saved['sideCoverCrops'], base['sideCoverCrops'])
        status, restored, _ = await self.reader.call('PUT', path, {**base, 'customCoverUrl': ''})
        self.assertEqual(status, 200)
        self.assertEqual(restored['coverCrops'], {cover: crop})
        self.assertEqual(restored['sideCoverCrops'], {spine: crop})
        self.assertEqual((await self.reader.call('PUT', path, {**base, 'coverCrops': {cover: {**crop, 'width': 1}}}))[0], 422)
        other = Browser()
        await self.get_workspace(other)
        self.assertEqual((await other.call('PUT', path, base))[0], 404)

    async def test_crop_migration_preserves_book(self):
        await self.get_workspace()
        status, book, _ = await self.reader.call('POST', 'books', {
            'title': 'Crop migration', 'author': 'Test', 'sideCoverUrl': 'https://example.org/s.jpg'})
        self.assertEqual(status, 201)
        with closing(storage.get_db()) as conn, conn:
            conn.execute('ALTER TABLE books DROP COLUMN cover_crops')
            conn.execute('ALTER TABLE books DROP COLUMN side_cover_crops')
        storage.init_db()
        storage.init_db()
        saved = next(b for b in (await self.get_workspace())['books'] if b['id'] == book['id'])
        self.assertEqual(saved['sideCoverUrl'], book['sideCoverUrl'])
        self.assertEqual(saved['coverCrops'], {})
        self.assertEqual(saved['sideCoverCrops'], {})

    async def test_manual_isbn_dimensions_reuse_only_owned_records(self):
        await self.get_workspace()
        status, book, _ = await self.reader.call('POST', 'books', {
            'title': 'Manual edition', 'author': 'Reader', 'isbn': '0306406152',
            'coverHeightMm': 225, 'dimensionSources': {'coverHeightMm': 'user'},
        })
        self.assertEqual(status, 201)
        self.assertEqual(book['isbn'], '9780306406157')
        public = {'coverWidthMm': 150, 'coverHeightMm': 210, 'thicknessMm': 20,
                  'dimensionSources': dict.fromkeys(('coverWidthMm', 'coverHeightMm', 'thicknessMm'), 'yes24')}
        with patch('backend.library.lookup_public_dimensions', return_value=public):
            status, found, _ = await self.reader.call('GET', 'books/dimensions/isbn/0306406152')
            self.assertEqual(status, 200)
            self.assertEqual(found['coverHeightMm'], 225)
            self.assertEqual(found['coverWidthMm'], 150)
            self.assertEqual(found['dimensionSources']['coverHeightMm'], 'user')
        other = Browser()
        await self.get_workspace(other)
        with patch('backend.library.lookup_public_dimensions', return_value={}):
            status, found, _ = await other.call('GET', 'books/dimensions/isbn/9780306406157')
            self.assertEqual(status, 200)
            self.assertIsNone(found['coverHeightMm'])
        status, _, _ = await self.reader.call('GET', 'books/dimensions/isbn/9780306406158')
        self.assertEqual(status, 422)
        status, _, _ = await self.reader.call('POST', 'books', {
            'title': 'Invalid', 'author': 'Reader', 'isbn': '9780306406158',
        })
        self.assertEqual(status, 422)

    async def test_dimension_backfill_preserves_user_values_and_ownership(self):
        await self.get_workspace()
        payload = {'title': 'Dimensions', 'author': 'Test', 'isbn': '9780306406157',
                   'coverHeightMm': 225, 'dimensionSources': {'coverHeightMm': 'user'},
                   'coverUrl': 'https://example.org/cover.jpg'}
        status, book, _ = await self.reader.call('POST', 'books', payload)
        self.assertEqual(status, 201)
        found = {'coverWidthMm': 150, 'coverHeightMm': 210, 'thicknessMm': 20,
                 'dimensionSources': dict.fromkeys(('coverWidthMm', 'coverHeightMm', 'thicknessMm'), 'yes24')}
        with patch('backend.library.lookup_public_dimensions', return_value=found):
            status, result, _ = await self.reader.call('POST', 'books/dimensions/backfill')
        self.assertEqual(status, 200)
        self.assertEqual(result['updated'], 1)
        saved = next(b for b in (await self.get_workspace())['books'] if b['id'] == book['id'])
        self.assertEqual(saved['coverHeightMm'], 225)
        self.assertEqual(saved['dimensionSources']['coverHeightMm'], 'user')
        self.assertEqual(saved['thicknessMm'], 20)
        self.assertEqual(saved['coverUrl'], payload['coverUrl'])
        self.assertEqual((await self.reader.call('POST', 'books/dimensions/backfill'))[1]['updated'], 0)
        other = Browser()
        await self.get_workspace(other)
        self.assertEqual((await other.call('POST', 'books/dimensions/backfill'))[1]['updated'], 0)

    async def test_confirmed_edition_dimensions_preserve_existing_values(self):
        await self.get_workspace()
        base = {'title': 'Edition test', 'author': 'Test'}
        status, source, _ = await self.reader.call('POST', 'books', {**base, 'isbn': '9780306406157',
            'coverWidthMm': 150, 'dimensionSources': {'coverWidthMm': 'user'}})
        self.assertEqual(status, 201)
        status, target, _ = await self.reader.call('POST', 'books', {**base, 'isbn': '9788937460449'})
        self.assertEqual(status, 201)
        path = f"books/{target['id']}"
        update = {**base, 'isbn': '9788937460449', 'coverWidthMm': 150,
                  'dimensionSources': {'coverWidthMm': 'edition:9780306406157'}}
        status, saved, _ = await self.reader.call('PUT', path, update)
        self.assertEqual(status, 200, saved)
        self.assertEqual(saved['dimensionSources']['coverWidthMm'], 'edition:9780306406157')
        self.assertEqual((await self.reader.call('PUT', path, {**update, 'coverWidthMm': 151}))[0], 422)
        other = Browser()
        await self.get_workspace(other)
        self.assertEqual((await other.call('POST', 'books', update))[0], 422)
        self.assertEqual((await self.reader.call('PUT', path, update))[0], 200)
    async def test_isbn_remains_internal_book_metadata(self):
        await self.get_workspace()
        status, created, _ = await self.reader.call('POST', 'books', {
            'title': 'ISBN 유지 테스트', 'author': '테스트 저자', 'isbn': '9780306406157',
        })
        self.assertEqual(status, 201, created)
        self.assertEqual(created['isbn'], '9780306406157')
        workspace = await self.get_workspace()
        saved = next(book for book in workspace['books'] if book['id'] == created['id'])
        self.assertEqual(saved['isbn'], '9780306406157')

    async def test_new_book_with_isbn_and_dimensions(self):
        await self.get_workspace()
        status, created, _ = await self.reader.call('POST', 'books', {
            'title': '규격 등록 테스트', 'author': '테스트 저자', 'isbn': '9791190090759',
            'coverWidthMm': 148, 'coverHeightMm': 210, 'thicknessMm': 18,
            'dimensionSources': {field: 'yes24' for field in
                                 ('coverWidthMm', 'coverHeightMm', 'thicknessMm')},
        })
        self.assertEqual(status, 201, created)
        self.assertEqual(created['isbn'], '9791190090759')
        self.assertEqual(created['thicknessMm'], 18)
    async def test_guest_demo_shelf_is_personal_and_persistent(self):
        start_day = datetime.now(KST).date().isoformat()
        status, demo, headers = await self.reader.call('GET', 'workspace', scheme='https')
        self.assertEqual(status, 200)
        for attr in (b'HttpOnly', b'SameSite=lax', b'Secure'):
            self.assertIn(attr, headers[b'set-cookie'])
        self.assertTrue(demo['user']['isGuest'] and demo['user']['isDemo'])
        expected_titles = [API_BOOKS.get(book[0], {}).get('title') or book[0] for book in BOOKS]
        self.assertEqual([b['title'] for b in demo['books']], expected_titles)
        self.assertEqual([b['design'] for b in demo['books']], list(range(12)))
        self.assertEqual(len(demo['entries']), 3)
        self.assertTrue(all(e['isDemo'] and e['kind'] != 'quote' for e in demo['entries']))
        self.assertIn(demo['entries'][0]['date'], {start_day, datetime.now(KST).date().isoformat()})
        status, book, _ = await self.reader.call('POST', 'books', {'title': '내 책', 'author': '기록자'})
        self.assertEqual(status, 201)
        self.assertIn(book['id'], [b['id'] for b in (await self.get_workspace())['books']])
        stranger = Browser()
        other_demo = await self.get_workspace(stranger)
        self.assertNotEqual(demo['user']['id'], other_demo['user']['id'])
        self.assertEqual(len(other_demo['books']), 12)
        self.assertEqual((await stranger.call('DELETE', f'books/{book["id"]}'))[0], 404)
        self.assertEqual((await stranger.call('DELETE', f'entries/{demo["entries"][0]["id"]}'))[0], 404)
        foreign = {'bookId': book['id'], 'kind': 'thought', 'text': '메모', 'date': start_day}
        self.assertEqual((await stranger.call('POST', 'entries', foreign))[0], 404)
    async def test_signup_blank_logout_revoke_and_login_restore(self):
        await self.get_workspace()
        guest_token = self.reader.token
        auth = {'email': ' Reader@Example.com ', 'password': 'my-private-password', 'name': ' 독자 '}
        status, result, _ = await self.reader.call('POST', 'auth/signup', auth)
        self.assertEqual(status, 201, result)
        self.assertNotEqual(guest_token, self.reader.token)
        self.assertEqual(result['user']['name'], '독자')
        self.assertEqual(result['user']['email'], 'reader@example.com')
        self.assertEqual(set(result['user']), {'id', 'name', 'email', 'isGuest', 'isDemo'})
        shelf = await self.get_workspace()
        self.assertFalse(shelf['user']['isGuest'])
        self.assertEqual((shelf['books'], shelf['entries']), ([], []))
        self.assertEqual((await self.reader.call('PUT', 'preferences', {'theme': 'dark'}))[0], 200)
        self.assertEqual((await self.reader.call('POST', 'books', {'title': '개인 책', 'author': '독자'}))[0], 201)
        user_token = self.reader.token
        self.assertEqual((await self.reader.call('POST', 'auth/logout'))[0], 200)
        self.assertEqual(self.reader.token, '')
        expired = Browser()
        expired.token = user_token
        self.assertEqual((await expired.call('PUT', 'preferences', {'theme': 'light'}))[0], 401)
        status, result, _ = await self.reader.call('POST', 'auth/login', auth)
        self.assertEqual(status, 200, result)
        self.assertNotEqual(self.reader.token, user_token)
        restored = await self.get_workspace()
        self.assertEqual(restored['theme'], 'dark')
        self.assertEqual(restored['books'][0]['title'], '개인 책')
        self.assertEqual((await self.reader.call('POST', 'auth/signup', auth))[0], 409)
    async def test_record_validation_sorting_update_and_cascade(self):
        await self.get_workspace()
        status, book, _ = await self.reader.call('POST', 'books', dict(title='새 책', author='저자', totalPages=100))
        self.assertEqual(status, 201)
        session = dict(bookId=book['id'], kind='session', date='2000-02-29', page=42)
        thought = dict(bookId=book['id'], kind='thought', date='2000-03-01', text='나의 생각')
        self.assertEqual((await self.reader.call('POST', 'entries', {**session, 'date': '2001-02-29'}))[0], 422)
        self.assertEqual((await self.reader.call('POST', 'entries', {**session, 'page': 101}))[0], 422)
        self.assertEqual((await self.reader.call('POST', 'entries', {**thought, 'text': '  '}))[0], 422)
        status, older, _ = await self.reader.call('POST', 'entries', session)
        self.assertEqual(status, 201, older)
        status, newer, _ = await self.reader.call('POST', 'entries', thought)
        self.assertEqual(status, 201, newer)
        self.assertFalse(newer['isDemo'])
        self.assertIsNone(newer['page'])
        journal = [e for e in (await self.get_workspace())['entries'] if e['bookId'] == book['id']]
        self.assertEqual([e['id'] for e in journal], [newer['id'], older['id']])
        status, revised, _ = await self.reader.call('PUT', f'entries/{newer["id"]}', {**thought, 'text': '고친 생각'})
        self.assertEqual(status, 200)
        self.assertEqual(revised['createdAt'], newer['createdAt'])
        self.assertEqual(revised['text'], '고친 생각')
        self.assertEqual((await self.reader.call('DELETE', f'entries/{newer["id"]}'))[0], 200)
        self.assertEqual((await self.reader.call('DELETE', f'books/{book["id"]}'))[0], 200)
        self.assertFalse(any(e['bookId'] == book['id'] for e in (await self.get_workspace())['entries']))
    async def test_cross_origin_writes_and_private_validation_errors(self):
        await self.get_workspace()
        status, _, _ = await self.reader.call('PUT', 'preferences', {'theme': 'dark'}, origin='https://other.test')
        self.assertEqual(status, 403)
        status, error, _ = await self.reader.call('POST', 'auth/signup', {'email': 'reader@example.com', 'password': 'secret'})
        self.assertEqual(status, 422)
        self.assertNotIn('secret', json.dumps(error))
        self.assertTrue(all('input' not in entry for entry in error['detail']))
