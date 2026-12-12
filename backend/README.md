# RE:CORD. 백엔드

플랫폼의 FastAPI와 SQLite를 사용합니다. 데이터베이스는 기본적으로 `/workspace/data/app.db`에 생성되며 `RECORD_DB_PATH`로 변경할 수 있습니다. HTTPS를 프록시에서 종료하는 배포 환경에서는 `RECORD_SECURE_COOKIES=1`을 설정해 세션 쿠키에 `Secure`를 강제할 수 있습니다.

## 연동 규약

- `GET /api/workspace` → `{ user, books, entries, theme }`. 유효한 세션이 없으면 전용 예시 서재를 만들고 HttpOnly 쿠키를 설정합니다. 첫 호출은 중복되지 않게 처리하고, 완료된 뒤 저장 요청을 보냅니다. 같은 출처에서 쿠키와 함께 요청합니다.
- 방문자 `user`는 `isGuest: true`, `isDemo: true`, `email: ""`입니다. 예시 기록은 `isDemo: true`이며, 방문자가 추가한 기록은 `false`입니다. 예시 본문은 실제 인용문이 아닙니다. 등록된 계정은 빈 서재에서 시작하며 방문자 데이터는 자동 이전하지 않습니다.
- `POST /api/auth/signup` → `201 { user }`, `POST /api/auth/login` → `200 { user }`. 두 요청 모두 성공 시 세션을 교체합니다. `POST /api/auth/logout` → `{ ok: true }`, 세션이 무효화되고 쿠키가 지워집니다. 계정 전환 후 `workspace`를 다시 조회합니다. 회원가입 비밀번호는 8자 이상입니다. 이메일 인증과 비밀번호 재설정은 이 범위에 포함되지 않습니다.
- `POST /api/books`와 `POST /api/entries` → `201` 및 생성된 객체. `PUT /api/books/{id}`와 `PUT /api/entries/{id}` → 갱신된 객체. PUT은 전체 편집 객체를 받습니다. 삭제 → `{ ok: true }`. 다른 소유자의 ID는 `404`이며, 책을 삭제하면 연결된 기록도 함께 삭제됩니다.
- `PUT /api/preferences`는 `{ theme: "light" | "dark" | "system" }`를 받고 같은 형식으로 응답합니다.
- 기록 날짜는 KST 기준 날짜 문자열 `YYYY-MM-DD`이며 받은 날짜를 시간대 변환 없이 저장합니다. `createdAt`은 UTC 타임스탬프입니다. 기록은 대상 날짜, 생성 시각, ID의 내림차순으로 제공합니다. 페이지가 없는 기록의 `page`는 `null`, 총쪽수를 모르는 책은 `totalPages: 0`입니다.
- 유효성 검사 오류는 `422`와 `{ detail: [{ loc, msg, type }] }`, 기타 예상된 오류는 `{ detail: "메시지" }` 형태입니다.

## 검증

`python -m unittest backend.test_api`로 서버 없이 임시 데이터베이스에서 검증할 수 있습니다. 게스트 격리, 계정 전환과 재로그인, 기록 날짜와 삭제, 입력 검증 테스트를 추가했습니다. 이번 작업에서는 서버·빌드·테스트를 실행하지 않았습니다.
