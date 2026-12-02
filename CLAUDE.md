# 정육 재고조사 앱 — Claude Code 작업 안내

동네 정육점의 재고(입고·출고·실사)를 관리하는 웹 앱. 사장님과 직원이 노트북·휴대폰으로 같이 쓴다.
Node.js 서버(`server.js`) + 화면(`public/`) + 데이터베이스(`db.js`). 배포는 GitHub → Render, DB는 Supabase.

## 구조
- `server.js` 웹페이지 제공, 재고 API(`/api/inventory`, `/api/move`, `/api/items`), OpenAI·Resend 대신 호출
- `report.js` 가게 "재고보고서" 엑셀(.xlsx) 읽기·쓰기 (`/api/import-report` 미리보기→반영, `/api/export-report`)
- `db.js` 표 만들기와 모든 SQL. `DATABASE_URL` 있으면 Supabase(PostgreSQL), 없으면 `data/inventory.db`(SQLite)
- `public/app.js` 화면. 서버가 있으면 DB 모드, 파일로 열면 브라우저 저장(오프라인 모드)
- `scripts/` 스킬이 실행하는 코드 (보고서, 자체 점검)

## 꼭 지킬 것
- API 키·DB 비밀번호는 `.env`(내 컴퓨터) 또는 Render 환경변수에만. 코드·커밋·화면·로그에 쓰지 않는다.
- 재고 숫자 계산은 서버(`db.js`의 `move`)가 트랜잭션 안에서 한다. 화면이 보낸 재고 숫자를 믿지 않는다.
- SQL은 `db.js`에만, 값은 항상 `?` 자리표시로 넘긴다(문자열로 이어 붙이지 않기).
- 정해진 계산·집계는 코드로 만들고 실행한다. 숫자를 짐작해서 쓰지 않는다.
- 품목은 품명+원산지+규격(이력번호)으로 구분한다. 재고금액 = 재고 × 입고가(원 단위 반올림), 합계는 `report.js`의 `totals`로만.
- 가게 재고보고서 엑셀(.xlsx)은 영업 정보 → 저장소에 넣지 않는다(.gitignore). 시험은 코드로 만든 가짜 엑셀로.
- 사용자가 보는 글은 한국어, 쉬운 말로.
- 고친 뒤에는 `npm test`가 통과해야 커밋한다.

## 스킬 (필요할 때 해당 SKILL.md를 읽는다)
- `daily-report` — "오늘 재고 보고서 만들어줘", 마감 정리, 발주 목록
- `safe-release` — "커밋하고 푸시해줘", "배포해줘", 수정 마무리

## 자주 쓰는 명령
`npm install` (처음) · `npm start` (서버) · `npm test` (자체 점검) · `npm run report` (오늘 보고서) · `npm run check` (.env 확인)
