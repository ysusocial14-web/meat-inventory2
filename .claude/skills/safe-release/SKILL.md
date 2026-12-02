---
name: safe-release
description: 정육 재고 앱을 고친 뒤 점검하고 커밋·푸시(=Render 자동 배포)까지 안전하게 마무리한다. "커밋해줘", "푸시해줘", "배포해줘", "마무리해줘"라고 할 때 사용.
---

# 안전하게 커밋·배포하기

## 절차 (순서대로, 하나라도 실패하면 멈추고 알려 준다)
1. `npm test` — 재고 계산·중복 검사·비밀 정보 점검. ❌가 하나라도 있으면 커밋하지 않는다.
2. `git status --short` — 바뀐 파일 목록을 사용자에게 보여 준다.
   - `.env`, `data/`, `reports/`, `node_modules/`가 목록에 있으면 멈춘다(.gitignore 확인).
3. 바뀐 내용을 한 줄로 요약해 커밋 메시지를 만든다. 예: `재고 탭: 실사 전 품목만 보기 추가`
4. `git add -A` → `git commit -m "메시지"`
5. 사용자가 푸시를 원하면 `git push`. 푸시하면 Render가 자동으로 새 버전을 배포한다고 알려 준다.
   - 로그인 오류면 사용자에게 `gh auth login`을 직접 하도록 안내한다(비밀번호를 대신 입력하지 않는다).
6. 배포 후 확인할 것을 알려 준다: Render Logs의 `데이터베이스: Supabase …` 줄, 화면 위쪽 '☁ 서버 DB에 저장 중'.

## 표(테이블) 구조를 바꿨다면
- `db.js`의 `migrate`에 `ALTER TABLE … ADD COLUMN IF NOT EXISTS …`를 추가해 기존 데이터가 지워지지 않게 한다.
- Supabase Table Editor에서 기존 행이 그대로인지 확인하도록 안내한다.
