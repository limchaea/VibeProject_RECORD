"""Firebase ID token verification. No client-provided UID is trusted."""
import os
from functools import lru_cache

from fastapi import HTTPException, Request


@lru_cache(maxsize=1)
def firebase_app():
    import firebase_admin

    project = os.getenv('FIREBASE_PROJECT_ID') or os.getenv('VITE_FIREBASE_PROJECT_ID')
    if not project:
        raise RuntimeError('Firebase project ID is not configured')
    if os.getenv('FIREBASE_AUTH_EMULATOR_HOST') and os.getenv('RECORD_ALLOW_AUTH_EMULATOR') != '1':
        raise RuntimeError('Auth emulator is not enabled for this environment')
    return firebase_admin.initialize_app(options={'projectId': project})


def verify_bearer(request: Request) -> dict | None:
    header = request.headers.get('authorization')
    if header is None:
        return None
    parts = header.split()
    if len(parts) != 2 or parts[0].lower() != 'bearer':
        raise HTTPException(401, '로그인 정보를 다시 확인해 주세요.')
    try:
        from firebase_admin import auth
        app = firebase_app()
    except (ImportError, RuntimeError, ValueError):
        raise HTTPException(503, 'Firebase 인증 설정을 확인해 주세요.') from None
    try:
        claims = auth.verify_id_token(parts[1], app=app, check_revoked=True)
    except (ValueError, auth.InvalidIdTokenError, auth.ExpiredIdTokenError,
            auth.RevokedIdTokenError, auth.UserDisabledError):
        raise HTTPException(401, '로그인이 만료됐어요. 다시 로그인해 주세요.') from None
    except Exception:
        # Credential and certificate transport failures must fail closed.
        raise HTTPException(503, '인증 서비스를 연결하지 못했어요.') from None
    if not isinstance(claims.get('uid'), str) or not claims['uid']:
        raise HTTPException(401, '로그인 정보를 다시 확인해 주세요.')
    return claims
