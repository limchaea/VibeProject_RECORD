from pathlib import Path
from tempfile import TemporaryDirectory
import json
import time
from unittest import IsolatedAsyncioTestCase, TestCase
from unittest.mock import patch

from fastapi import HTTPException
from cryptography.hazmat.primitives import serialization
from cryptography.hazmat.primitives.asymmetric import rsa
from google.auth import crypt, jwt, exceptions
from starlette.requests import Request

from . import storage
from .accounts import _auth_attempts
from .main import app
from .test_api import Browser
from .firebase_auth import certificate_request, verify_bearer


class FirebaseTokenTests(TestCase):
    @classmethod
    def setUpClass(cls):
        key = rsa.generate_private_key(public_exponent=65537, key_size=2048)
        private = key.private_bytes(serialization.Encoding.PEM, serialization.PrivateFormat.PKCS8,
                                    serialization.NoEncryption())
        public = key.public_key().public_bytes(serialization.Encoding.PEM,
                                               serialization.PublicFormat.SubjectPublicKeyInfo)
        cls.signer = crypt.RSASigner.from_string(private, key_id='test-key')
        cls.certs = json.dumps({'test-key': public.decode()}).encode()

    def setUp(self):
        self.enterContext(patch.dict('backend.firebase_auth._certificates', {}, clear=True))
        self.enterContext(patch.dict('os.environ', {
            'FIREBASE_PROJECT_ID': 'test-project', 'VITE_FIREBASE_PROJECT_ID': 'test-project'
        }))
        response = type('Response', (), {'status': 200, 'data': self.certs})()
        self.enterContext(patch('backend.firebase_auth.GoogleRequest',
                                return_value=lambda *args, **kwargs: response))

    def request(self, header):
        return Request({'type': 'http', 'headers': [(b'authorization', header.encode())]})

    def token(self, **overrides):
        now = int(time.time())
        claims = {'aud': 'test-project', 'iss': 'https://securetoken.google.com/test-project',
                  'sub': 'verified', 'iat': now - 10, 'exp': now + 600}
        return jwt.encode(self.signer, {**claims, **overrides}).decode()

    def test_signed_token_uses_subject(self):
        self.assertEqual(verify_bearer(self.request('Bearer ' + self.token(uid='untrusted')))['uid'], 'verified')

    def test_invalid_claims_rejected(self):
        now = int(time.time())
        for claims in ({'aud': 'other'}, {'iss': 'https://securetoken.google.com/other'},
                       {'sub': ''}, {'sub': 'x' * 129}, {'exp': now - 1}, {'iat': now + 600}):
            with self.subTest(claims=claims), self.assertRaises(HTTPException) as error:
                verify_bearer(self.request('Bearer ' + self.token(**claims)))
            self.assertEqual(error.exception.status_code, 401)

    def test_invalid_signature_and_header_rejected(self):
        token = self.token()
        for header in ('Bearer invalid', 'Basic token', 'Bearer ' + token[:-8] + 'AAAAAAAA'):
            with self.subTest(header=header[:6]), self.assertRaises(HTTPException) as error:
                verify_bearer(self.request(header))
            self.assertEqual(error.exception.status_code, 401)

    def test_transport_and_project_configuration_fail_closed(self):
        with patch('backend.firebase_auth.id_token.verify_firebase_token',
                   side_effect=exceptions.TransportError()), self.assertRaises(HTTPException) as error:
            verify_bearer(self.request('Bearer token'))
        self.assertEqual(error.exception.status_code, 503)
        with patch.dict('os.environ', {'VITE_FIREBASE_PROJECT_ID': 'other'}), self.assertRaises(HTTPException) as error:
            verify_bearer(self.request('Bearer token'))
        self.assertEqual(error.exception.status_code, 503)

    def test_public_certificates_respect_cache_headers(self):
        response = type('Response', (), {
            'status': 200, 'data': self.certs, 'headers': {'cache-control': 'public, max-age=60'}
        })()
        with patch('backend.firebase_auth.GoogleRequest') as transport:
            transport.return_value.return_value = response
            certificate_request('https://example.invalid/certs')
            certificate_request('https://example.invalid/certs')
            self.assertEqual(transport.return_value.call_count, 1)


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
