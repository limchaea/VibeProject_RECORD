# RE:CORD.

**A Personal Reading Archive**

RE:CORD.는 책을 읽으며 마주한 문장과 생각, 독서 당시의 분위기를 기록하고 시간이 지나 쌓인 독서 경험을 개인적인 아카이브로 돌아보는 독서 기록 서비스입니다. 읽은 책의 권수뿐 아니라 감정과 생각, 그 순간의 맥락까지 함께 보관합니다.

## 주요 기능

- 책장과 도서 목록을 오가며 읽는 중·완독·읽고 싶은 책을 관리합니다.
- 독서 기록, 인상 깊은 문장, 장소·날씨·음악을 저장합니다.
- 홈, 도서관, 기록, 아카이브, 통계 화면에서 독서 데이터를 살펴봅니다.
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
