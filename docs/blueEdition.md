# RE:CORD. — 블루그레이 에디션과 다섯 화면

## Task
첫 화면의 책장 배치와 기존 기록 저장 방식을 유지하면서 레코드, 전체 팔레트, 테마 토글을 참고 이미지의 인상에 맞춘다. 추가 요청에 따라 다섯 개의 주요 메뉴를 실제 화면으로 연결한다.

## Prompt
- 짙은 청록빛 레코드와 차가운 회색 배경의 에디토리얼 디자인.
- 파스텔 구름과 밤하늘의 별이 바뀌는 토글. 테마 저장·시스템 연동 유지.
- 누락된 Home, Records, Statistics와 관련 달력 화면 구현.

## AI Output
- 별도로 그린 레코드 아트워크, 낮·밤 토글, 책등 인쇄 무늬.
- Library, Home, Records, Archive, Statistics가 같은 책과 기록 데이터를 읽는 다섯 화면.
- 독서 기록 범위에 맞춘 전체·책별 달력과 월·연 결산.

## Review & Decision
- 참고 이미지 파일 자체는 복사하지 않았다. 새로운 아트워크로 색·반사·동심원의 인상을 구현했다.
- 축소 시 간섭무늬가 생기는 반복 그라데이션 대신 개별 원형 홈을 사용했다.
- 기존 Library 진입 화면과 책장/목록 전환, 사용자별 테마 저장 로직 및 데이터베이스는 유지했다.
- 통계에서 ‘독서한 날’은 세션이 있는 고유 날짜로 정의했다. 문장과 생각은 별도로 집계하고 진행률은 최근 페이지 기록으로만 계산했다.
- 추가 요청에 따른 화면 확장으로, 외부 도서 API·Firebase·PWA까지 구현됐다는 의미는 아니다.

## Implementation
- 화면 연결: `src/App.tsx`, `src/types.ts`, `src/components/Sidebar.tsx`, `Icon.tsx`.
- 시각 디자인: `public/artwork/midnightVinyl.svg`, `src/index.css`, `src/library.css`, `src/shelf.css`, `src/components/ThemeControl.tsx`, `themeControl.css`, `Library.tsx`, `BookShelf.tsx`.
- 홈·기록: `src/components/Home.tsx`, `Records.tsx`, `src/readingPages.css`.
- 통계·달력: `src/components/Archive.tsx`, `Statistics.tsx`, `ReadingCalendar.tsx`, `src/statistics.css`.
- 책 상세·기록 연결: `src/components/WorkspaceDialog.tsx`, `src/dialogs/LibraryPanels.tsx`.

## Result
- 타입 검사와 배포 빌드 통과. 백엔드 회귀 테스트 네 건 통과(임시 데이터베이스 사용).
- 미리보기에서 라이트/다크 양방향 전환, Home의 읽는 책 전환, Records 이동, Archive 달력 월 이동, Statistics 연별 전환, 책 상세 달력 열기와 닫기를 관찰했다.
- 위 동작을 확인한 미리보기에 콘솔 및 네트워크 오류 보고가 없었다.
- 운영 Firebase나 외부 도서 API는 이번 작업에서 연동·검증하지 않았다. 모바일 실기기와 운영 환경에서의 검증은 별도다.
