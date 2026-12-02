// 스킬 safe-release 가 실행하는 코드 — 커밋·배포 전에 "재고 계산이 맞는지" 자동 점검
// 실행: npm test
// 실제 재고에는 손대지 않는다: 임시 SQLite 파일을 새로 만들어 시험하고 지운다.
import path from 'node:path';
import os from 'node:os';
import { mkdtempSync, rmSync, readFileSync, existsSync } from 'node:fs';
import { execSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const tmp = mkdtempSync(path.join(os.tmpdir(), 'inv-test-'));
delete process.env.DATABASE_URL;                       // 시험은 항상 임시 SQLite로
process.env.SQLITE_FILE = path.join(tmp, 'test.db');
const { openInventory } = await import('../db.js');

let pass = 0, fail = 0;
const ok = (name, cond, detail = '') => { if (cond) { pass++; console.log('  ✅ ' + name); } else { fail++; console.log('  ❌ ' + name + (detail ? ' — ' + detail : '')); } };
const rejects = async (p, status) => { try { await p; return false; } catch (e) { return e.status === status; } };

console.log('\n[1] 데이터베이스 계산 점검');
const inv = await openInventory(tmp);
let s = await inv.snapshot();
ok('처음 켜면 샘플 품목 10개', s.items.length === 10, String(s.items.length));
const pork = s.items.find(i => i.name === '삼겹살');
await Promise.all(Array.from({ length: 30 }, () => inv.move({ itemId: pork.id, kind: 'in', qty: 1 })));
s = await inv.snapshot();
ok('동시에 입고 30번 → 30kg 모두 반영 (강의 실습 2의 문제 없음)', s.items.find(i => i.id === pork.id).qty === 48.5);
ok('재고보다 많이 출고하면 거절', await rejects(inv.move({ itemId: pork.id, kind: 'out', qty: 999 }), 409));
ok('수량 0 입고는 거절', await rejects(inv.move({ itemId: pork.id, kind: 'in', qty: 0 }), 400));
const r = await inv.move({ itemId: pork.id, kind: 'cnt', qty: 40, day: '2026-12-01' });
ok('실사 → 차이 -8.5kg 기록, 실사일 저장', r.after === 40 && r.item.countedOn === '2026-12-01');
ok('같은 이름·원산지 품목 중복 거절', await rejects(inv.addItem({ name: '삼겹살', origin: '국내산' }), 409));
ok('다른 품목의 바코드 중복 거절', await rejects(inv.addItem({ name: '새 품목', origin: '국내산', barcodes: ['8801000000011'] }), 409));
s = await inv.snapshot();
const chain = s.logs.filter(l => l.item === pork.id);
ok('기록이 끊기지 않음 (이전 재고 + 변동 = 이후 재고)', chain.every((l, i) => i === 0 || Math.abs(chain[i - 1].after + l.delta - l.after) < 1e-9));

console.log('\n[2] 재고보고서 엑셀 점검 (시험용 엑셀을 코드로 만들어서)');
const { parseReport, buildReport, guessOrigin } = await import('../report.js');
const { default: ExcelJS } = await import('exceljs');
const wb = new ExcelJS.Workbook(), ws = wb.addWorksheet('원본');
ws.addRow(['재고보고서 ', '2026.09.30', '[본사]']); ws.addRow([]);
ws.addRow(['등록일자', '대분류명', '품    명', '규    격', '입고가', '재고', '입고가금액', '비고']);
ws.addRow(['26.09.22', '원육(돼지_F)', '목살(시험)-국내산(F)', 'L12609176590001', 17700, 20.4, 361080, '']);
ws.addRow(['26.09.28', '원육(돼지_F)', '목살(시험)-국내산(F)', 'L126091865902001', 17400, 21.3, 370620, '']);   // 같은 품명, 다른 이력번호
ws.addRow(['26.09.15', '원육(소_수입)', '백립(시험)', '803000320047', 8500, 465.88, 3959980, '']);
ws.addRow(['26.08.06', '양념육(돼지)', '왕목(시험)', '미국,스페인', 31000, 152, 4712000, '']);
ws.addRow(['총계(4)', '', '', '', null, 659.58, 9403680, '']);
const fixture = Buffer.from(await wb.xlsx.writeBuffer());
const p = await parseReport(fixture);
ok('엑셀 읽기: 날짜 2026-09-30, 4줄, 총계 줄 인식', p.reportDate === '2026-09-30' && p.rows.length === 4 && p.total?.count === 4);
ok('원산지 짐작 (글자 국내산 / 이력번호 803… = 수입 / 미국 = 수입)', p.rows.map(r => r.origin).join() === '국내산,국내산,수입산,수입산' && guessOrigin('뼈해장국', '') === '미표기');
const pre = await inv.importReport(p);
ok('미리보기는 DB를 바꾸지 않음', pre.counts.add === 4 && (await inv.snapshot()).items.length === 10);
const ap = await inv.importReport(p, { apply: true, removeMissing: true });
ok('반영 후 합계 = 엑셀 총계 (659.58 · 9,403,680원)', ap.db.qty === 659.58 && ap.db.amount === 9403680 && ap.db.count === 4);
ok('같은 품명이라도 이력번호가 다르면 다른 품목', (await inv.snapshot()).items.filter(i => i.name === '목살(시험)-국내산(F)').length === 2);
ok('같은 엑셀을 또 올리면 바뀌는 것 없음', (await inv.importReport(p)).counts.same === 4);
const back = await parseReport(await buildReport((await inv.snapshot()).items, '2026-12-02'));
ok('내보낸 엑셀을 다시 읽어도 합계 같음', back.total.qty === 659.58 && back.total.amount === 9403680 && back.rows.length === 4);
await inv.close();

console.log('\n[3] 비밀 정보 점검');
const ignored = f => { try { execSync(`git check-ignore -q "${f}"`, { cwd: ROOT, stdio: 'ignore' }); return true; } catch { return false; } };
const inGit = existsSync(path.join(ROOT, '.git'));
if (inGit) {
  ok('.env 는 Git이 무시함', ignored('.env'));
  ok('data/ (연습용 DB 파일)도 Git이 무시함', ignored('data/inventory.db'));
  ok('가게 재고보고서 엑셀(.xlsx)도 Git이 무시함', ignored('재고보고서_20260930.xlsx'));
  const tracked = execSync('git ls-files', { cwd: ROOT }).toString().split('\n');
  ok('Git에 .env 파일이 올라가 있지 않음', !tracked.some(f => /(^|\/)\.env(\.|$)/.test(f) && !f.endsWith('.env.example')));
} else console.log('  (Git 폴더가 아니라서 건너뜀)');
const code = ['server.js', 'db.js', 'report.js', 'public/app.js', 'public/server-api.js', 'public/api.js'].map(f => readFileSync(path.join(ROOT, f), 'utf8')).join('\n');
ok('코드에 API 키·DB 비밀번호 모양의 문자열이 없음', !/sk-(proj-)?[A-Za-z0-9_-]{20,}|re_[A-Za-z0-9]{20,}|postgres(ql)?:\/\/[^\s'"`]*:[^\s'"`@\[]{6,}@/.test(code));

rmSync(tmp, { recursive: true, force: true });
console.log(`\n결과: 통과 ${pass} · 실패 ${fail}\n`);
process.exit(fail ? 1 : 0);
