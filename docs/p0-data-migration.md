# P0 데이터 모델과 Phase 2 이전 설계

## 저장 위치와 책임

Firebase Authentication은 이메일·Google 로그인과 UID를 담당합니다. FastAPI는 기존 google-auth ID Token 검증, YES24·국립중앙도서관 연동 및 검색 필터링을 유지합니다. Phase 3 이후 로그인 사용자의 개인 데이터는 Firebase 웹 SDK와 Firestore에 저장하며 SQLite는 공용 도서 메타데이터와 재구축 가능한 검색·판형 캐시에 사용합니다. 현재 개인 데이터와 게스트 서재는 SQLite에 있습니다.

책 문서에는 캐시 없이 서재를 표시할 수 있는 사용자 입력과 허용된 표시용 메타데이터를 저장합니다. 외부 API에서 가져온 제목·저자·판형·이미지 URL 등의 영구 복제와 보관 조건은 공급원별 이용 약관 확인 후 확정합니다. 허용이 확인되기 전에는 외부 메타데이터의 대량 이전을 보류합니다.

## Firestore 경로

| 경로 (기준 `users/{uid}`) | 내용 |
| --- | --- |
| 사용자 문서 | 이름 `name`, 테마 `theme` (light/dark/system). UID는 경로, 이메일은 Auth에서 읽습니다. |
| `books/{bookId}` | 개인 도서·독서 상태·이미지 URL·ISBN·판형과 출처 |
| `books/{bookId}/comments/{id}` | 도서 코멘트 |
| `books/{bookId}/sentences/{id}` | 문장, 페이지, 문장에 연결된 생각 문자열, 분류·즐겨찾기, 원본 기록 날짜 |
| `books/{bookId}/thoughts/{id}` | 독립 감상과 원본 기록 날짜 |
| `books/{bookId}/imageCrops/{id}` | 이미지마다 한 문서. `kind`(cover/spine), 원본 `url`, 정규화 좌표 `x,y,width,height` |
| `words/{id}` | 단어·뜻·예문·페이지. `bookId`로 도서 연결 |
| `readingTracker/{id}` | 독서 활동과 기존 세션. `bookId`와 `date`로 연결 |

## 필드 대응 및 타입

| SQLite / 현재 API | Firestore |
| --- | --- |
| `users.id`, Firebase UID | 검증된 UID로 경로를 구성합니다. 숫자 사용자 ID와 UID 대응표는 이전 도구의 보호된 로그에만 보관합니다. 세션·비밀번호 해시는 이전하지 않습니다. |
| `books.id`, 각 기록 ID | 이전 문서 ID는 원본 테이블 내부의 숫자를 문자열로 바꾼 `legacy-<id>`. 숫자 원본은 `legacyId`, 기존 entries와 이어지는 기록은 `legacyEntryId`에도 보존합니다. 신규 문서는 Firestore 자동 ID, 참조는 문자열 `bookId`를 사용합니다. ISBN과 문서 ID는 독립입니다. |
| `title,author,publisher,translator,publication_date,category,genre,series,language,format` | 그대로 문자열로 저장하며 `publicationDate`만 camelCase로 바꿉니다. |
| `description,book_info,url,playlist_url` | `description,bookInfo,url,playlistUrl` 문자열 |
| `total_pages,current_page,year,rating,status,finished,collect,favorite,start_date,end_date` | `totalPages` 정수(미상은 0), `currentPage,year,rating` 정수 또는 null, `status`는 planned/reading/finished, 플래그는 bool, 독서일은 `startDate,endDate` 문자열 |
| `cover_url,side_cover_url,custom_cover_url,custom_side_cover_url` | `coverUrl,sideCoverUrl,customCoverUrl,customSideCoverUrl` 문자열. 사용자 값이 없으면 null 또는 생략 |
| `cover_crops,side_cover_crops` | `imageCrops` 하위 컬렉션. ID는 kind와 정확한 URL의 SHA-256을 조합해 결정합니다. URL 변경은 별도 문서이며 동일 URL의 좌표 수정은 같은 문서에 저장합니다. 클라이언트가 해시와 중복 방지를 담당합니다. |
| `isbn,cover_width_mm,cover_height_mm,thickness_mm,dimension_sources` | `isbn` ISBN-13 문자열 또는 null, `coverWidthMm,coverHeightMm,thicknessMm` 정수 또는 null, `dimensionSources`는 판형 항목별 제한된 출처 맵 |
| `color,design` | 표시 색과 기존 디자인 번호를 보존합니다. 가상 책등의 결정적 선택은 이전 도서에서 기존 숫자 ID, 신규 도서에서 자동 ID의 안정 해시를 사용합니다. 선반 기울기는 책장 진입 시의 시드와 목록에서 계산되므로 저장하지 않습니다. |
| `comments/sentences/thoughts/words` | `content`, 또는 `text,page,thoughts,category,favorite`, 또는 `word,meaning,page,sentence` 등 현재 API 이름을 유지합니다. 하위 기록의 도서 식별자는 경로에만 둡니다. |
| `reading_tracker`, `entries.kind=session` | `bookId,date,title,page,notes,place,weather,music,mood`. 음악은 현재 단일 문자열입니다. 향후 시작·종료 시각 및 소요 시간은 데이터 모델과 규칙을 함께 확장합니다. |
| `created_at,updated_at`, 기존 기록의 `date` | 생성·수정 시각은 Firestore Timestamp. 날짜는 사용자의 달력 날짜 `YYYY-MM-DD`로 유지해 UTC 변환으로 날짜가 이동하지 않게 합니다. 기존 시각의 시간대 해석을 이전 전 확인하며 수정 시각이 없으면 생성 시각을 사용합니다. |

도서의 제목·저자·상태·전체 페이지·디자인·색상·완독/소장/즐겨찾기 및 타임스탬프는 필수입니다. 나머지는 선택입니다. nullable 숫자/ISBN/사용자 URL에서 null은 명시적 미입력, 필드 생략은 값 미제공이며 읽기 어댑터는 현 UI에 동일한 기본값을 전달합니다. 텍스트 미입력은 대체로 빈 문자열입니다. 기존 출판일은 연도만 저장된 경우도 있어 원본을 보존합니다. 새 클라이언트 쓰기는 serverTimestamp를 사용하고 기존 Timestamp·이전 ID는 신뢰할 수 있는 이전 작업만 입력합니다. ISBN 체크디짓·달력 유효일 및 페이지 간 상호 제약은 기존 검증을 어댑터에 재사용합니다. 규칙은 기본 형태와 값 범위를 검사합니다.

## 삭제와 조회

도서 삭제는 먼저 `deletedAt`을 기록해 목록에서 숨깁니다. 규칙이 새 자식 쓰기를 차단합니다. Firestore는 부모 삭제 시 하위 문서를 자동 삭제하지 않으므로 이후 신뢰할 수 있는 작업이 도서 자식, 연결된 words와 readingTracker를 찾아 재시도 가능하게 제거한 뒤 부모를 삭제합니다. 사용자 본인의 이전 기록은 정리까지 규칙상 직접 읽을 수 있으므로 앱 조회에서는 삭제된 도서의 기록을 숨깁니다. 계정 삭제 역시 신뢰할 수 있는 절차를 따릅니다.

| 화면 | 조회 |
| --- | --- |
| Library | 사용자 books 문서를 안정 정렬하고 커서로 분할합니다. 책장 배치에 필요한 책 문서만 가져오며 크롭은 페이지 내 필요한 도서에 한해 읽고 UID별로 캐시합니다. |
| Book Detail | 선택 도서 1개와 필요한 하위 컬렉션 탭만 읽습니다. words와 readingTracker는 `bookId`로 필터링하고 커서로 나눕니다. |
| Calendar | 사용자 readingTracker의 `date` 범위만 읽습니다. Quote와 Thought는 독서 활동을 중복 집계하지 않습니다. |
| Statistics | 기간·상태에 필요한 범위 조회 또는 count 집계를 우선합니다. 저장형 요약은 읽기 비용이 확인된 뒤 검토합니다. |

기본은 일회성 조회와 변경된 문서만 갱신하는 방식입니다. 실시간성이 필요한 화면을 확인한 뒤 해당 화면 범위에서만 리스너를 시작하고 화면 이탈·로그아웃·UID 변경 시 해제합니다. 캐시는 UID와 쿼리 기준으로 분리하며 계정 전환 시 이전 캐시와 진행 중인 응답을 폐기합니다. 정렬에는 문서 ID를 마지막 기준으로 붙입니다. 후보 복합 인덱스는 `readingTracker(bookId, date DESC)`, `words(bookId, createdAt DESC)`, 상태 필터를 사용하는 Library의 `books(status, createdAt DESC)`입니다. 실제 쿼리에서 요구하는 것만 Emulator 및 테스트 프로젝트에서 확인 후 배포합니다. 검색하지 않는 긴 설명·기록 본문은 인덱스 제외 후보이며 예상 읽기 수와 문서 크기를 측정해 무료 사용량을 관리합니다.

## 규칙과 마이그레이션

규칙은 인증된 소유자의 명시적 경로에만 권한을 부여합니다. 필수·허용 키, 타입과 범위, 생성 시각, 이전 ID와 기록 참조·크롭 식별자의 변경을 검사합니다. 미지의 경로와 사용자 목록 접근은 차단합니다. 현재 규칙은 날짜와 ISBN의 형식을 검사하며 ISBN 체크디짓, 실제 달력 날짜, URL의 완전한 파싱, 크롭 문서 ID의 해시 일치까지 보장하지 않습니다.

1. SQLite의 일관된 스냅샷을 백업하고 복원 절차를 먼저 확인합니다. 검증된 계정 연결에서만 UID를 매핑하고 이메일 일치만으로 소유권을 부여하지 않습니다.
2. dry run으로 누락·타입·한도·날짜 및 참조를 검사합니다. 잘못된 기존 ISBN은 원본 스냅샷과 오류 목록에 남기고 매핑을 검토합니다. ISBN 없는 책은 그대로 이전 가능합니다. 기존 URL·크롭·판형·출처를 유지합니다.
3. 구조화 테이블의 `legacy_entry_id`가 있으면 같은 entries 행을 두 번 옮기지 않습니다. 연결이 없는 quote/thought/session만 결정적 ID로 해당 컬렉션에 이전합니다. 책 단위 thought를 임의로 문장에 연결하지 않습니다. 원본 날짜와 demo 여부는 검증용 매핑 로그에 보관하며 demo는 기본 이전에서 제외합니다.
4. 추후 승인된 신뢰 작업에서 작은 배치와 체크포인트를 사용합니다. 같은 대상 ID는 재시도 시 건너뛰고 내용이 다르면 충돌을 기록합니다. 사용자 편집을 덮어쓰지 않습니다. 실패 시 SQLite 원본을 서비스 기준으로 유지하고 해당 이전 실행에서 생성된 문서만 추적해 정리할 수 있게 합니다.
5. UID별·종류별 건수, 참조, 날짜, 주요 값과 샘플 화면을 비교하고 복구·재실행을 검증한 뒤 전환을 승인합니다.

게스트 선택지는 SQLite에 보존(이전 위험 최소, 계정으로 이어지지 않음) 또는 사용자 확인 후 명시적 복사(연속성 확보, 소유권 확인과 중복 처리 필요)입니다. 자동 병합은 설계에서 제외합니다. 공급원 저장 권한과 게스트 정책, 승인된 이전 도구 및 롤백 책임은 결정이 필요합니다.

## 검증 및 Phase 3 사전 조건

Phase 2-B에서 Firebase CLI 15.39.0과 Temurin 21.0.13.1로 로컬 Firestore 기동·종료, 기존 규칙 로드, 비인증 읽기 차단, UI HTTP 200을 확인했습니다. 실행 설정은 `firebase.emulator.json`에 있으며, UI 실행 명령과 주소는 [README](../README.md#firestore-emulator와-보안-규칙-테스트)에 있습니다.

Phase 2-C는 `npm run test:firestore`로 실행합니다. Node 26.13.1, Firebase SDK 13.5.0 및 `@firebase/rules-unit-testing@6.0.0`을 사용합니다. 테스트는 `demo-re-cord`와 `127.0.0.1:8080`만 허용하고, 테스트 데이터 준비만 규칙을 우회합니다. 소유자·타 UID·비인증 컨텍스트로 문서/목록 접근, 필수·허용 필드, 타입과 값의 범위, 불변 ID/참조, 하위 기록, 날짜 조회와 집계를 검사했습니다. 규칙 테스트 38개가 통과했고 Emulator가 정상 종료되었습니다.

첫 실행에서 도서 삭제 표시와 하위 기록 생성을 같은 일괄 쓰기에 넣으면 커밋이 허용됐습니다. 상위 도서가 기존에 존재해야 한다는 조건을 유지하면서 `getAfter()`로 일괄 쓰기 이후의 삭제 상태도 확인하도록 보완했습니다. 재실행에서 해당 쓰기가 차단됐습니다. ISBN 체크디짓과 실제 달력 날짜 검증은 앱 범위이며, 규칙에서 Format은 제한된 길이의 문자열로 검사합니다.

Phase 3 전에 실제 페이지 쿼리 기준의 복합 인덱스, 사용자별 캐시와 계정 전환, 삭제 후 정리 절차를 테스트 프로젝트에서 검증합니다. Emulator 쿼리 성공은 운영 인덱스 검증을 대신하지 않습니다. 운영 규칙 배포, 실제 브라우저 인증 흐름, 데이터 이전은 이번 검증 범위 밖입니다. 공급원 데이터 저장 권한과 게스트 이전 정책도 별도로 정해야 합니다.
