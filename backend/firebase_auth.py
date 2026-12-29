"""Verify Firebase ID tokens using Google's public signing certificates."""
import os
import re
import time
from threading import Lock

from fastapi import HTTPException, Request
from google.auth import exceptions
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token

_certificates = {}
_certificate_lock = Lock()


def certificate_request(url, method='GET', **kwargs):
    # Google publishes cache headers for its public signing certificates.
    with _certificate_lock:
        cached = _certificates.get(url)
        if method == 'GET' and cached and time.monotonic() < cached[0]:
            return cached[1]
    response = GoogleRequest()(url, method=method, **{**kwargs, 'timeout': 10})
    headers = getattr(response, 'headers', {})
    control = headers.get('cache-control', headers.get('Cache-Control', '')).lower()
    age = re.search(r'(?:^|,)\s*max-age=(\d+)', control)
    if method == 'GET' and response.status == 200 and age and 'no-store' not in control and 'no-cache' not in control:
        try:
            remaining = min(int(age.group(1)), 86400) - max(0, int(headers.get('age', headers.get('Age', 0))))
        except (TypeError, ValueError):
            remaining = 0
        if remaining > 0:
            with _certificate_lock:
                _certificates[url] = (time.monotonic() + remaining, response)
    return response


def firebase_project_id() -> str:
    server = os.getenv('FIREBASE_PROJECT_ID', '').strip()
    client = os.getenv('VITE_FIREBASE_PROJECT_ID', '').strip()
    if server and client and server != client:
        raise HTTPException(503, 'Firebase 인증 설정을 확인해 주세요.')
    project = server or client
    if not project:
        raise HTTPException(503, 'Firebase 인증 설정을 확인해 주세요.')
    return project


def verify_bearer(request: Request) -> dict | None:
    header = request.headers.get('authorization')
    if header is None:
        return None
    parts = header.split()
    if len(parts) != 2 or parts[0].lower() != 'bearer':
        raise HTTPException(401, '로그인 정보를 다시 확인해 주세요.')
    project = firebase_project_id()
    try:
        claims = id_token.verify_firebase_token(
            parts[1], certificate_request, audience=project
        )
    except exceptions.TransportError:
        raise HTTPException(503, '인증 서비스를 연결하지 못했어요.') from None
    except (ValueError, TypeError, KeyError, exceptions.GoogleAuthError):
        raise HTTPException(401, '로그인이 만료됐어요. 다시 로그인해 주세요.') from None

    # Bind identity to this project even if the verification library changes.
    uid = claims.get('sub')
    issued, expires = claims.get('iat'), claims.get('exp')
    now = time.time()
    if (claims.get('aud') != project
            or claims.get('iss') != f'https://securetoken.google.com/{project}'
            or not isinstance(uid, str) or not uid or len(uid) > 128
            or type(issued) not in (int, float) or type(expires) not in (int, float)
            or not issued <= now < expires):
        raise HTTPException(401, '로그인 정보를 다시 확인해 주세요.')
    return {**claims, 'uid': uid}
