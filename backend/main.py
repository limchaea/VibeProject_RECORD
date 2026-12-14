from contextlib import asynccontextmanager
from pathlib import Path
from urllib.parse import urlsplit

from dotenv import load_dotenv
from fastapi import FastAPI, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.responses import JSONResponse

load_dotenv(Path(__file__).resolve().parent.parent / '.env')

if __package__:
    from .accounts import DB, create_guest, lookup_user, router as accounts_router
    from .library import router as library_router, workspace_json
    from .storage import init_db
else:
    from accounts import DB, create_guest, lookup_user, router as accounts_router
    from library import router as library_router, workspace_json
    from storage import init_db


@asynccontextmanager
async def lifespan(_: FastAPI):
    init_db()
    yield


app = FastAPI(title='RE:CORD. API', lifespan=lifespan)
app.include_router(accounts_router, prefix='/api')
app.include_router(library_router, prefix='/api')


def cross_origin_write(request: Request) -> bool:
    if request.method in ('GET', 'HEAD', 'OPTIONS'):
        return False
    fetch_site = request.headers.get('sec-fetch-site')
    if fetch_site == 'same-origin':
        return False
    if fetch_site in ('cross-site', 'same-site'):
        return True
    origin = request.headers.get('origin')
    if not origin:
        return False  # For non-browser API clients.
    try:
        parsed = urlsplit(origin)
        host = request.headers.get('host', '').lower()
        return parsed.scheme not in ('https', 'http') or not host or parsed.netloc.lower() != host
    except ValueError:
        return True


@app.middleware('http')
async def protect_private_responses(request: Request, call_next):
    if not request.url.path.startswith('/api/'):
        return await call_next(request)
    if cross_origin_write(request):
        response = JSONResponse(status_code=403, content={'detail': '같은 사이트에서 요청해 주세요.'})
    else:
        response = await call_next(request)
    response.headers['Cache-Control'] = 'private, no-store'
    return response


@app.exception_handler(RequestValidationError)
async def validation_error(_: Request, exc: RequestValidationError):
    # Default Pydantic errors may echo the submitted password or private note.
    details = [{key: err[key] for key in ('loc', 'msg', 'type')} for err in exc.errors()]
    return JSONResponse(status_code=422, content={'detail': details})


@app.get('/api/health')
def health():
    return {'ok': True}


@app.get('/api/workspace')
def get_workspace(request: Request, response: Response, conn: DB):
    user = lookup_user(conn, request)
    if user is None:
        user = create_guest(conn, request, response)
    return workspace_json(conn, user)
