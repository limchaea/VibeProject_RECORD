from pathlib import Path
from tempfile import TemporaryDirectory
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import patch

from fastapi import HTTPException
from starlette.requests import Request

from . import storage
from .accounts import _auth_attempts
from .main import app
from .test_api import Browser
from .firebase_auth import verify_bearer


class FirebaseTokenTests(TestCase):
    def request(self, header):
        return Request({'type': 'http', 'headers': [(b'authorization', header.encode())]})

    @patch('backend.firebase_auth.firebase_app', return_value=object())
    @patch('firebase_admin.auth.verify_id_token', return_value={'uid': 'verified'})
    def test_verifies_token_and_revocation(self, verify, app):
        self.assertEqual(verify_bearer(self.request('Bearer token'))['uid'], 'verified')
        self.assertTrue(verify.call_args.kwargs['check_revoked'])

    @patch('backend.firebase_auth.firebase_app', return_value=object())
    @patch('firebase_admin.auth.verify_id_token', side_effect=ValueError('invalid'))
    def test_invalid_token_is_rejected(self, verify, app):
        with self.assertRaises(HTTPException) as error:
            verify_bearer(self.request('Bearer invalid'))
        self.assertEqual(error.exception.status_code, 401)


class FirebaseBridgeTests(IsolatedAsyncioTestCase):
    async def asyncSetUp(self):
        tmp = self.enterContext(TemporaryDirectory())
        self.enterContext(patch.object(storage, 'DB_PATH', str(Path(tmp) / 'test.db')))
        _auth_attempts.clear()
        await self.enterAsyncContext(app.router.lifespan_context(app))

    async def test_verified_users_are_separate_and_guest_is_not_migrated(self):
        browser = Browser()
        _, guest, _ = await browser.call('GET', 'workspace')
        def verified(request):
            header = request.headers.get('authorization')
            return {'uid': header.split()[-1], 'email': 'reader@example.org'} if header else None
        with patch('backend.accounts.verify_bearer', side_effect=verified):
            status, account, _ = await browser.call('POST', 'auth/firebase/session', authorization='Bearer one')
            self.assertEqual(status, 200)
            self.assertNotEqual(account['user']['id'], guest['user']['id'])
            self.assertEqual(account['user']['firebaseUid'], 'one')
            _, first, _ = await browser.call('GET', 'workspace', authorization='Bearer one')
            self.assertEqual(first['books'], [])
            _, book, _ = await browser.call('POST', 'books', {'title': 'Private', 'author': 'Reader'}, authorization='Bearer one')
            _, second, _ = await browser.call('POST', 'auth/firebase/session', authorization='Bearer two')
            self.assertNotEqual(second['user']['id'], account['user']['id'])
            _, workspace, _ = await browser.call('GET', 'workspace', authorization='Bearer two')
            self.assertEqual(workspace['books'], [])
            status, _, _ = await browser.call('DELETE', f"books/{book['id']}", authorization='Bearer two')
            self.assertEqual(status, 404)
            _, again, _ = await browser.call('POST', 'auth/firebase/session', authorization='Bearer one')
            self.assertEqual(again['user']['id'], account['user']['id'])
            _, restored_guest, _ = await browser.call('GET', 'workspace')
            self.assertEqual(restored_guest['user']['id'], guest['user']['id'])

    async def test_invalid_bearer_never_falls_back_to_guest(self):
        browser = Browser()
        await browser.call('GET', 'workspace')
        with patch('backend.accounts.verify_bearer', side_effect=HTTPException(401, 'invalid')):
            status, _, _ = await browser.call('GET', 'workspace', authorization='Bearer invalid')
            self.assertEqual(status, 401)

    async def test_unmapped_identity_cannot_read_workspace(self):
        browser = Browser()
        with patch('backend.accounts.verify_bearer', return_value={'uid': 'unmapped'}):
            status, _, _ = await browser.call('GET', 'workspace', authorization='Bearer token')
            self.assertEqual(status, 401)

    async def test_missing_token_cannot_create_firebase_account(self):
        status, _, _ = await Browser().call('POST', 'auth/firebase/session')
        self.assertEqual(status, 401)
