// 스킬 daily-report 가 실행하는 코드 — "오늘의 재고 보고서" 만들기
// 실행: npm run report            (오늘, 한국 시간 기준)
//       npm run report -- 2026-12-01   (날짜 지정)
//
// 5일차 강의: "LLM한테 의존하지 말고, 정해진 계산은 코드로" — 같은 데이터면 언제 돌려도 같은 보고서가 나온다.
// 숫자 계산은 전부 이 코드가 하고, Claude Code는 이 코드를 실행한 뒤 결과 파일을 사람에게 요약만 해 준다.
import path from 'node:path';
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { loadDotEnv } from '../env.js';
import { openInventory } from '../db.js';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
loadDotEnv(path.join(ROOT, '.env'));

const kstDay = (t = Date.now()) => new Date(t + 9 * 3600_000).toISOString().slice(0, 10);
const arg = process.argv[2];
if (arg && !/^\d{4}-\d{2}-\d{2}$/.test(arg)) { console.error('날짜는 2026-12-01 처럼 적어 주세요.'); process.exit(1); }
const DAY = arg || kstDay();
const r2 = n => Math.round((+n || 0) * 100) / 100;
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const KIND = { in: '입고', out: '출고', cnt: '실사' };

const inv = await openInventory(ROOT);
const { items, logs } = await inv.snapshot(40);
await inv.close();

// ---- 계산 (모두 코드로, 정해진 규칙대로) ----
const dayLogs = logs.filter(l => kstDay(l.t) === DAY);
const low = items.filter(i => i.min > 0 && i.qty < i.min).map(i => ({ ...i, need: r2(i.min - i.qty) })).sort((a, b) => b.need / b.min - a.need / a.min);
const counted = items.filter(i => i.countedOn === DAY);
const notCounted = items.filter(i => i.countedOn !== DAY);
const staleDays = i => (i.countedOn ? Math.round((Date.parse(DAY) - Date.parse(i.countedOn)) / 86400_000) : null);
const stale = items.filter(i => staleDays(i) === null || staleDays(i) >= 7);
const byItem = new Map();
for (const l of dayLogs) {
  const k = l.name + '|' + l.origin;
  const e = byItem.get(k) || { name: l.name, origin: l.origin, unit: l.unit, in: 0, out: 0, cntDiff: 0, n: 0 };
  if (l.kind === 'in') e.in = r2(e.in + l.delta); else if (l.kind === 'out') e.out = r2(e.out - l.delta); else e.cntDiff = r2(e.cntDiff + l.delta);
  e.n++; byItem.set(k, e);
}
const moves = [...byItem.values()].sort((a, b) => (b.in + b.out) - (a.in + a.out));
const cntLoss = dayLogs.filter(l => l.kind === 'cnt' && l.delta < 0);
// [추가] 재고금액 = 재고 × 입고가 (가게 재고보고서의 '입고가금액'과 같은 계산), 대분류별 합계
const val = i => Math.round(i.qty * (i.cost || 0));
const byCat = [...items.reduce((m, i) => { const e = m.get(i.cat) || { cat: i.cat, n: 0, value: 0 }; e.n++; e.value += val(i); return m.set(i.cat, e); }, new Map()).values()]
  .sort((a, b) => b.value - a.value);
const stockValue = byCat.reduce((s, c) => s + c.value, 0);
const won = n => n.toLocaleString('ko-KR') + '원';

const summary = {
  date: DAY, db: inv.label, items: items.length, lowCount: low.length,
  countedCount: counted.length, movements: dayLogs.length,
  stockValue,
  inTotal: r2(dayLogs.filter(l => l.kind === 'in').reduce((s, l) => s + l.delta, 0)),
  outTotal: r2(-dayLogs.filter(l => l.kind === 'out').reduce((s, l) => s + l.delta, 0)),
};

// ---- 보고서 쓰기: Markdown(읽기용) + HTML(인쇄·공유용) ----
const md = [
  `# 정육 재고 보고서 — ${DAY}`,
  ``,
  `- 데이터: ${summary.db} · 품목 ${summary.items}개 · 오늘 기록 ${summary.movements}건`,
  `- 오늘 실사: ${counted.length}/${items.length} 품목 완료`,
  `- 안전재고 미만: ${low.length}개`,
  ``,
  `## 1. 오늘 입고해야 할 품목 (안전재고 미만)`,
  low.length ? '| 품목 | 원산지 | 현재 | 안전재고 | 부족 |\n|---|---|---:|---:|---:|\n' + low.map(i => `| ${i.name} | ${i.origin} | ${i.qty}${i.unit} | ${i.min}${i.unit} | **${i.need}${i.unit}** |`).join('\n') : '없음 ✅',
  ``,
  `## 2. 오늘 입고·출고 (품목별 합계)`,
  moves.length ? '| 품목 | 원산지 | 입고 | 출고 | 실사 차이 | 건수 |\n|---|---|---:|---:|---:|---:|\n' + moves.map(m => `| ${m.name} | ${m.origin} | ${m.in || ''} | ${m.out || ''} | ${m.cntDiff || ''} | ${m.n} |`).join('\n') : '오늘 기록 없음',
  ``,
  `## 3. 실사에서 장부보다 적게 나온 품목`,
  cntLoss.length ? cntLoss.map(l => `- ${l.name}(${l.origin}) ${l.delta}${l.unit} → ${l.after}${l.unit}${l.memo ? ' · ' + l.memo : ''}`).join('\n') : '없음',
  ``,
  `## 4. 오늘 아직 실사 안 한 품목`,
  notCounted.length ? notCounted.map(i => i.name).join(', ') : '전 품목 실사 완료 🎉',
  ``,
  `## 5. 7일 넘게 실사하지 않은 품목`,
  stale.length ? stale.map(i => `${i.name}(${i.countedOn ? staleDays(i) + '일 전' : '기록 없음'})`).join(', ') : '없음',
  ``,
  `## 6. 재고금액 (재고 × 입고가, 대분류별)`,
  stockValue ? '| 대분류 | 품목 수 | 재고금액 |\n|---|---:|---:|\n' + byCat.map(c => `| ${c.cat} | ${c.n} | ${won(c.value)} |`).join('\n') + `\n| **합계** | **${items.length}** | **${won(stockValue)}** |` : '입고가가 입력된 품목이 없어요.',
  ``,
].join('\n');

const tr = cells => '<tr>' + cells.map(c => `<td>${c}</td>`).join('') + '</tr>';
const html = `<!DOCTYPE html><html lang="ko"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>정육 재고 보고서 ${esc(DAY)}</title><style>
body{font-family:'Noto Sans KR',system-ui,sans-serif;max-width:860px;margin:24px auto;padding:0 16px;color:#1f1714}
h1{color:#a51f28;margin-bottom:4px}h2{border-bottom:2px solid #a51f28;padding-bottom:4px;margin-top:26px;font-size:18px}
.kpi{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:10px;margin:14px 0}.kpi div{background:#f6ece9;border-radius:10px;padding:10px}
.kpi b{display:block;font-size:24px}.kpi span{font-size:13px;color:#555}
table{border-collapse:collapse;width:100%;font-size:14px}td,th{border:1px solid #ddd;padding:6px 8px}th{background:#faf3f1;text-align:left}
td:nth-child(n+3){text-align:right}.need{color:#b45309;font-weight:700}.muted{color:#777;font-size:13px}
@media(max-width:600px){.kpi{grid-template-columns:repeat(2,minmax(0,1fr))}}</style></head><body>
<h1>정육 재고 보고서</h1><div class="muted">${esc(DAY)} · ${esc(summary.db)} · 만든 시각 ${esc(new Date().toLocaleString('ko-KR', { timeZone: 'Asia/Seoul' }))}</div>
<div class="kpi"><div><b>${items.length}</b><span>전체 품목</span></div><div><b>${low.length}</b><span>안전재고 미만</span></div>
<div><b>${counted.length}/${items.length}</b><span>오늘 실사</span></div><div><b>${dayLogs.length}</b><span>오늘 기록</span></div></div>
<h2>1. 오늘 입고해야 할 품목</h2>${low.length ? `<table><tr><th>품목</th><th>원산지</th><th>현재</th><th>안전재고</th><th>부족</th></tr>${low.map(i => tr([esc(i.name), esc(i.origin), i.qty + esc(i.unit), i.min + esc(i.unit), `<span class="need">${i.need}${esc(i.unit)}</span>`])).join('')}</table>` : '<p>없음 ✅</p>'}
<h2>2. 오늘 입고·출고</h2>${moves.length ? `<table><tr><th>품목</th><th>원산지</th><th>입고</th><th>출고</th><th>실사 차이</th><th>건수</th></tr>${moves.map(m => tr([esc(m.name), esc(m.origin), m.in || '', m.out || '', m.cntDiff || '', m.n])).join('')}</table><p class="muted">합계: 입고 ${summary.inTotal} · 출고 ${summary.outTotal} (단위가 섞여 있으면 참고용)</p>` : '<p>오늘 기록 없음</p>'}
<h2>3. 실사에서 장부보다 적게 나온 품목</h2><p>${cntLoss.length ? cntLoss.map(l => `${esc(l.name)}(${esc(l.origin)}) ${l.delta}${esc(l.unit)}${l.memo ? ' · ' + esc(l.memo) : ''}`).join('<br>') : '없음'}</p>
<h2>4. 오늘 아직 실사 안 한 품목</h2><p>${notCounted.length ? notCounted.map(i => esc(i.name)).join(', ') : '전 품목 실사 완료 🎉'}</p>
<h2>5. 7일 넘게 실사하지 않은 품목</h2><p>${stale.length ? stale.map(i => `${esc(i.name)}(${i.countedOn ? staleDays(i) + '일 전' : '기록 없음'})`).join(', ') : '없음'}</p>
<h2>6. 재고금액 (재고 × 입고가)</h2>${stockValue ? `<table><tr><th>대분류</th><th>품목 수</th><th>재고금액</th></tr>${byCat.map(c => tr([esc(c.cat), c.n, won(c.value)])).join('')}<tr><th>합계</th><th style="text-align:right">${items.length}</th><th style="text-align:right">${won(stockValue)}</th></tr></table>` : '<p>입고가가 입력된 품목이 없어요.</p>'}
</body></html>`;

const dir = path.join(ROOT, 'reports'); mkdirSync(dir, { recursive: true });
const base = path.join(dir, `재고보고서_${DAY}`);
writeFileSync(base + '.md', md); writeFileSync(base + '.html', html);
console.log(JSON.stringify({ ...summary, files: [path.relative(ROOT, base + '.md'), path.relative(ROOT, base + '.html')] }, null, 2));
