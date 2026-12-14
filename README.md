# RE:CORD.

**A Personal Reading Archive**

RE:CORD.는 책을 읽으며 마주한 문장과 생각, 독서 당시의 분위기를 기록하고 시간이 지나 쌓인 독서 경험을 개인적인 아카이브로 돌아보는 독서 기록 서비스입니다. 읽은 책의 권수뿐 아니라 감정과 생각, 그 순간의 맥락까지 함께 보관합니다.

## 주요 기능

- 책장과 도서 목록을 오가며 읽는 중·완독·읽고 싶은 책을 관리합니다.
- 독서 기록, 인상 깊은 문장, 장소·날씨·음악을 저장합니다.
- 홈, 도서관, 기록, 아카이브, 표지 캘린더, 통계 화면에서 독서 데이터를 살펴봅니다.
- 라이트·다크·시스템 테마와 계정별 테마 설정을 지원합니다.
- 회전하는 바이닐 아트워크와 에디토리얼 메뉴를 반응형 화면에 적용했습니다.

## 기술 구성

- 프런트엔드: React 18, TypeScript, Vite
- 백엔드: FastAPI, SQLite

## 시작하기

### 프런트엔드

```bash
npm install
npm run dev
```

### 백엔드

```bash
python -m pip install -r requirements.txt
python -m uvicorn backend.main:app --reload
```

Vite 개발 서버는 `/api/` 요청을 `http://127.0.0.1:8000`으로 전달합니다. SQLite 데이터베이스는 기본적으로 프로젝트의 `data/app.db`에 생성되며, `RECORD_DB_PATH` 환경 변수로 경로를 바꿀 수 있습니다. API 동작과 데이터 규약은 [백엔드 안내](backend/README.md)를 참고하세요.

## 환경 변수

`.env.example`을 `.env`로 복사한 뒤 필요한 API 키를 입력하세요. 백엔드는 프로젝트 루트의 `.env`를 읽습니다. `.env`는 Git에 올리지 마세요. 책 제목 검색은 국립중앙도서관 API를 먼저 사용하고, 검색 결과가 없거나 API 응답에 실패하면 YES24 API를 대체 검색에 사용합니다. 키가 입력되기 전에도 검색 UI는 표시되며, 키가 없으면 설정 안내를 반환합니다. Firebase 웹 앱 설정 입력란도 마련되어 있습니다. Firebase 프로젝트 인증·데이터 호출은 아직 연결되지 않았습니다. Firebase 웹 설정은 클라이언트에 공개되는 프로젝트 설정값이므로 서비스 계정 비밀 키는 입력하지 마세요.

Firebase P0 데이터 이전의 현행 필드 대응과 미결정 사항은 [P0 데이터 이전 안내](docs/p0-data-migration.md)를 참고하세요. Firestore 보안 규칙 초안은 `firestore.rules`에 있습니다. 실제 Firebase 프로젝트에 게시하기 전 Emulator 또는 Rules Playground로 검증해야 합니다.
