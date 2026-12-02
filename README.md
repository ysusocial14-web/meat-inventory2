# 정육 재고조사 앱 — 5일차 과제 (데이터베이스 + Claude Code 에이전트 설정 + 재고보고서 엑셀 반영)

4일차까지 재고는 **각자의 브라우저(localStorage)**에만 저장돼서, 노트북에서 입력한 재고가 휴대폰에 보이지 않았습니다.
5일차에는 재고와 입출고 기록을 **서버의 데이터베이스**에 저장합니다. 이제 어느 기기에서 열어도 같은 재고가 보입니다.

| 어디서 실행? | 데이터베이스 | 설정 |
|---|---|---|
| 내 컴퓨터 (연습) | SQLite 파일 `data/inventory.db` (강의 실습 4~6) | 아무것도 안 해도 됨 |
| 내 컴퓨터 + Supabase | Supabase PostgreSQL (강의 실습 7·8) | `.env`에 `DATABASE_URL` |
| Render 배포 | **Supabase 필수** (Render 무료 서버는 재배포 때 파일이 지워짐) | Render 환경변수에 `DATABASE_URL` |
| Vercel 배포 | **Supabase 필수** (Vercel 서버는 파일을 오래 저장 못 함) | Vercel 환경변수에 `DATABASE_URL` (Transaction pooler 주소) |

## 5일차에 바뀐 것
| 문제 (4일차) | 고친 방법 |
|---|---|
| 노트북에서 입력한 재고가 휴대폰에 안 보임 | 재고를 서버 DB(`items`, `movements` 표)에 저장, 화면은 서버에서 불러옴 |
| 두 사람이 동시에 입고·출고하면 한쪽이 사라질 수 있음 (강의 실습 2) | 서버가 **트랜잭션** 안에서 DB의 '지금' 재고로 계산 (`SELECT … FOR UPDATE`) |
| 화면이 보낸 재고 숫자를 그대로 믿음 | 입고·출고·실사 계산, 중복 품목·바코드 검사를 서버가 함 |
| 브라우저 기록을 지우면 재고가 사라짐 | DB에 저장 → 브라우저와 상관없음 |
| 예전 데이터는 어떻게? | 품목 관리 탭의 **"이 기기에 있던 예전 재고를 서버로 옮기기"** |
| AI 추천·메일이 화면이 보낸 목록 기준 | DB에 있는 재고 기준으로 |

## [추가 업데이트 5.1] 가게 재고보고서 엑셀 반영
가게 프로그램에서 뽑은 **재고보고서 엑셀**(예: `재고보고서 2026.09.30`, 89개 품목)을 앱에 그대로 넣을 수 있습니다.

| 기능 | 어디서 | 설명 |
|---|---|---|
| 엑셀 불러오기 | 품목 관리 탭 → 📄 재고보고서 엑셀 반영 | 파일을 고르면 **먼저 미리보기**(새 품목·수량 바뀜·보고서에 없음, 엑셀 총계와 일치하는지) → '반영하기'를 눌러야 실제 반영 |
| 엑셀 내려받기 | 기록 탭 → 재고보고서 엑셀로 내려받기 | 지금 앱 재고를 가게 보고서와 **같은 8칸 모양**(등록일자·대분류명·품명·규격·입고가·재고·입고가금액·비고 + 총계)으로 |
| 규격·이력번호 | 품목 카드, 검색 | 같은 품명이라도 이력번호가 다르면 다른 품목. 검색창에 이력번호 입력 후 Enter → 그 품목 입력 창 + 이력번호 자동 입력 |
| 입고가·재고금액 | 상단 '재고금액', 대분류별 합계 | 재고 × 입고가. 엑셀의 '입고가금액'과 같은 계산 |
| 대분류 | 원육(돼지_냉동) · 양념육(소) · 포장육 … | 보고서 대분류 그대로. 필터는 원육 / 양념육 / 포장·기타 |
| 보고서 6번 | `npm run report` | 대분류별 재고금액 표 추가 |

- 엑셀에는 원산지·단위 칸이 없어서 **짐작**합니다: 품명·규격의 '국내산/국산/미국/호주…' 글자 → 없으면 이력번호 모양(L…·0…·1… 국내, 8…·9… 수입) → 그래도 모르면 '미표기'. 단위는 대분류가 원육이면 kg, 나머지는 개. 품목 관리에서 고칠 수 있습니다.
- 반영하면 바뀐 수량은 기록 탭에 **'실사 · 재고보고서 2026.09.30 반영'**으로 남아서, 언제 무엇이 바뀌었는지 추적됩니다.
- **최신 보고서만** 올리세요. 예전 보고서를 올리면 그 뒤에 앱에서 입력한 출고가 보고서 수량으로 되돌아갑니다(미리보기에 '수량 바뀜'으로 미리 보여 줌).
- 실제 엑셀 파일(입고가 = 영업 비밀)은 `.gitignore`의 `*.xlsx`로 GitHub에 올라가지 않습니다. `npm test`는 코드로 만든 가짜 엑셀로 시험합니다.
- 예전(5.0) 데이터베이스는 서버를 켤 때 자동으로 칸이 추가됩니다(재고·기록 그대로).

## Vercel에 배포할 때 (예: meat-inventory2.vercel.app)
Vercel은 프로젝트 맨 위의 `server.js`(시작할 때 `server.listen()`을 부르는 파일)를 알아서 서버로 실행하고, `public/` 폴더는 웹페이지로 바로 보여 줍니다. 따로 설정 파일은 필요 없어요.

| 꼭 할 것 | 이유 |
|---|---|
| Vercel → Settings → Environment Variables에 **`DATABASE_URL`**(Supabase) | Vercel 서버는 파일을 오래 저장하지 못해요. 없으면 '임시 SQLite'로 켜지지만 곧 지워져요(화면 외부 정보 탭에 빨간 경고) |
| Supabase에서 복사할 주소는 **Connect → Transaction pooler**(포트 6543) | Vercel처럼 잠깐 켜졌다 꺼지는 서버에는 pooler 주소가 맞고, Direct connection은 연결이 안 될 수 있어요 |
| `ACCESS_CODE`, (선택) `OPENAI_API_KEY`·`RESEND_API_KEY`·`MAIL_TO` | 4일차와 같음 |
| 환경변수를 바꾼 뒤 **Redeploy** | 환경변수는 다음 배포부터 적용돼요 |

GitHub에 푸시하면 Vercel이 `npm install`(pg, exceljs)부터 알아서 다시 해요. 엑셀 업로드는 Vercel 요청 크기 제한(4.5MB)보다 작아야 해요(보통 재고보고서는 20KB 정도).

## Claude Code가 이 프로젝트를 더 잘 다루게 (5일차 강의: CLAUDE.md·스킬)
| 파일 | 역할 |
|---|---|
| `CLAUDE.md` | 세션이 열릴 때마다 Claude Code가 **무조건 먼저 읽는** 짧은 안내(구조·꼭 지킬 것·스킬 목록). 길게 쓰지 않는다 |
| `.claude/skills/daily-report/SKILL.md` | "오늘 재고 보고서 만들어줘" → `npm run report` 실행 후 결과만 요약 |
| `.claude/skills/safe-release/SKILL.md` | "커밋하고 푸시해줘" → `npm test` → 비밀 파일 확인 → 커밋·푸시 |
| `scripts/daily-report.mjs` | 보고서 숫자를 **코드로** 계산 (LLM이 짐작하지 않음, 같은 데이터면 같은 결과) |
| `scripts/selftest.mjs` | 재고 계산·중복 검사·비밀 정보 자동 점검 (`npm test`) |

CLAUDE.md에는 스킬 **이름과 언제 쓰는지만** 적고, 자세한 절차는 각 SKILL.md에 나눠 두었다(필요할 때만 읽어서 컨텍스트를 아낌).

## 폴더 구성
```
meat-inventory/
├─ report.js      ← [5.1] 재고보고서 엑셀 읽기·쓰기 (exceljs)
├─ db.js          ← [새로] 데이터베이스 담당 (표 만들기, 입고·출고 트랜잭션, Supabase/SQLite 자동 선택)
├─ server.js      ← /api/inventory, /api/move, /api/items … 재고 API 추가
├─ public/app.js  ← 서버 DB에서 읽고 쓰기 (서버 없이 파일로 열면 예전처럼 브라우저 저장)
├─ package.json   ← pg(Supabase 연결), exceljs(엑셀) 패키지 → npm install 필요
├─ .env.example   ← DATABASE_URL 칸 추가
└─ .gitignore     ← data/ (연습용 DB 파일)도 GitHub에 안 올림
```

## 실행
```
npm install      # 처음 한 번 (pg 패키지 설치)
npm run check    # .env 확인 — DATABASE_URL은 비밀번호를 ****로 가려서 보여줌
npm test         # 자체 점검 (임시 DB로 시험, 실제 재고는 안 건드림)
npm start        # http://localhost:3000 — 첫 줄에 '데이터베이스: …'가 나옴
npm run report   # 오늘의 재고 보고서 → reports/ 폴더
```
SQLite를 쓰려면 Node.js 22.13 이상이 필요합니다(`node -v`).

## 데이터베이스 표
```sql
items     (id, name, cat, origin, unit, min_qty, qty, barcodes, sort_order, updated_at, counted_on,
           spec, cost, reg_date, note)   -- 품목과 현재고 (5.1: 규격·입고가·등록일자·비고, 고유키 = 품명+원산지+규격)
movements (id, t, item_id, name, origin, unit, kind, delta, after_qty, memo, trace)                -- 입고·출고·실사 기록
```
처음 켤 때 표가 없으면 자동으로 만들고 샘플 품목 10개를 넣습니다. Supabase의 Table Editor에서 바로 볼 수 있어요.

## Claude Code에 보낸 요청 순서
1. `4일차 재고조사 앱의 재고를 서버 데이터베이스에 저장하게 바꿔줘. DATABASE_URL이 있으면 Supabase(PostgreSQL), 없으면 SQLite 파일을 쓰게 해줘.`
2. `두 기기에서 동시에 입고·출고해도 숫자가 틀리지 않게 트랜잭션으로 처리하고, 계산은 서버가 DB 값으로 하게 해줘.`
3. `서버 없이 index.html만 열면 예전처럼 브라우저에 저장하고, 브라우저에 있던 예전 데이터를 서버로 옮기는 버튼을 만들어줘.`
4. `DATABASE_URL은 비밀번호가 들어 있으니 화면·로그에 그대로 나오지 않게 하고, .gitignore에 연습용 DB 파일도 추가해줘.`
5. `이 프로젝트용 CLAUDE.md를 짧게 만들고, 재고 보고서와 안전한 배포를 스킬로 만들어줘. 숫자 계산은 스크립트로 하게 해줘.`
6. `Render 환경변수에 DATABASE_URL을 넣는 방법까지 README에 정리하고 커밋하고 푸시해줘.`
7. `가게 재고보고서 엑셀(재고보고서 2026.09.30.xlsx)을 앱에 반영할 수 있게 해줘. 먼저 미리보기를 보여 주고 확인하면 반영, 엑셀 총계와 맞는지 검산해줘.`
8. `규격(이력번호)·입고가·재고금액을 화면에 보여 주고, 앱 재고를 같은 모양의 엑셀로 내려받게 해줘. 실제 엑셀은 GitHub에 안 올라가게 해줘.`
