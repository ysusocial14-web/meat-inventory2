// 정육 재고조사 앱 — 재고보고서 엑셀(.xlsx) 읽기·쓰기 (5일차 추가 과제)
//
// 가게에서 쓰는 프로그램이 뽑아 주는 "재고보고서" 엑셀을 그대로 앱에 넣고(불러오기),
// 앱의 재고를 같은 모양의 엑셀로 다시 뽑는다(내보내기).
//
// 엑셀 모양 (예: 재고보고서 2026.09.30)
//   1행: 재고보고서 | 2026.09.30 | [본사] | …
//   3행: 등록일자 | 대분류명 | 품명 | 규격 | 입고가 | 재고 | 입고가금액 | 비고   ← 제목 줄 (몇 번째 줄이든 찾아냄)
//   4행~: 품목들
//   마지막: 총계(89) | | | | | 9,103.02 | 121,067,999 |
//
// 5일차 강의: "정해진 계산은 LLM이 아니라 코드로" — 엑셀을 읽고 합계를 맞춰 보는 일은 모두 이 코드가 한다.
import ExcelJS from 'exceljs';

const r2 = n => Math.round((+n || 0) * 100) / 100;
const tidy = (s, n) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);

// 엑셀 칸의 값을 글자/숫자로 (수식·서식 있는 글자·날짜 칸도 처리)
function cellValue(v) {
  if (v == null) return '';
  if (v instanceof Date) return v;
  if (typeof v === 'object') {
    if ('result' in v) return cellValue(v.result);            // 수식 칸 → 계산 결과
    if (Array.isArray(v.richText)) return v.richText.map(t => t.text).join('');
    if ('text' in v) return String(v.text);                    // 하이퍼링크 칸
    if ('error' in v) return '';
    return '';
  }
  return v;
}
const toNum = v => {
  v = cellValue(v);
  if (typeof v === 'number') return v;
  const s = String(v).replace(/[,\s원₩]/g, '');
  return s === '' || isNaN(+s) ? NaN : +s;
};
// '26.09.30' · '2026.09.30' · '2026-09-30' · 엑셀 날짜 → '2026-09-30'
export function toDay(v) {
  v = cellValue(v);
  if (v instanceof Date && !isNaN(v)) return new Date(v.getTime() + 9 * 3600_000).toISOString().slice(0, 10);
  const m = String(v).trim().match(/^(\d{2}|\d{4})[.\-/](\d{1,2})[.\-/](\d{1,2})/);
  if (!m) return '';
  const y = m[1].length === 2 ? 2000 + +m[1] : +m[1], mo = +m[2], d = +m[3];
  if (mo < 1 || mo > 12 || d < 1 || d > 31) return '';
  return `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

// 품명·규격 글자로 원산지 짐작 (보고서에는 원산지 칸이 따로 없어서)
const DOMESTIC = /국내|국산|한우|한돈/;
const IMPORTED = /미국|호주|칠레|스페인|네덜란드|네델란드|오스트리아|캐나다|멕시코|브라질|덴마크|뉴질랜드|독일|프랑스|헝가리|벨기에|아일랜드|수입|US|USA/i;
export function guessOrigin(...texts) {
  const t = texts.join(' ');
  const dom = DOMESTIC.test(t), imp = IMPORTED.test(t);
  if (dom && !imp) return '국내산';
  if (imp && !dom) return '수입산';
  if (dom && imp) return /국내|국산|한우|한돈/.test(texts[0] || '') ? '국내산' : '수입산'; // 품명 쪽을 믿음
  if (/^국\)/.test(texts[0] || '')) return '국내산';                                   // 예: 국)돈목살
  // 글자로 모르면 규격 칸의 이력번호 모양으로 짐작: 국내산은 L…·0…·1…, 수입산은 8…(소)·9…(돼지)로 시작하는 12자리
  const lot = String(texts[1] || '').trim();
  if (/^[89]\d{11}$/.test(lot)) return '수입산';
  if (/^(L\d{12,15}|[01]\d{11})$/.test(lot)) return '국내산';
  return '미표기';
}
// 대분류가 '원육…'이면 무게(kg)로 세고, 나머지(양념육·포장육 등)는 개수로 센다
export const guessUnit = cat => (/^원육/.test(cat) ? 'kg' : '개');
// 규격 칸이 이력번호처럼 생겼는지 (예: L12609176590001, 002191858529)
export const isLot = s => /^(L?\d{10,16}|\d{12,13}외?)$/.test(String(s || '').trim());

const HEAD = {
  regDate: ['등록일자', '등록일', '입고일자'], cat: ['대분류명', '대분류', '분류'], name: ['품명', '품목', '품목명', '상품명'],
  spec: ['규격', '이력번호'], cost: ['입고가', '단가', '매입가'], qty: ['재고', '재고량', '현재고', '수량'],
  amount: ['입고가금액', '금액', '재고금액'], note: ['비고', '메모'],
};

/**
 * 재고보고서 엑셀 읽기
 * @returns {{ reportDate, rows:[{regDate,cat,name,spec,cost,qty,amount,note,origin,unit,line}], total:{qty,amount,count}|null, warnings:string[], sheet }}
 */
export async function parseReport(buf) {
  const wb = new ExcelJS.Workbook();
  try { await wb.xlsx.load(buf); } catch { throw Object.assign(new Error('엑셀(.xlsx) 파일을 읽지 못했어요. 예전 .xls 파일이면 엑셀에서 "다른 이름으로 저장 → .xlsx"로 바꿔 주세요.'), { status: 400 }); }
  for (const ws of wb.worksheets) {
    // 1) 제목 줄 찾기 (위쪽 20줄 안에서 '품명'과 '재고'가 같이 있는 줄)
    let headRow = 0, col = {};
    for (let r = 1; r <= Math.min(20, ws.rowCount); r++) {
      const found = {};
      ws.getRow(r).eachCell({ includeEmpty: false }, (c, i) => {
        const t = String(cellValue(c.value)).replace(/\s/g, '');
        for (const [k, names] of Object.entries(HEAD)) if (!(k in found) && names.includes(t)) found[k] = i;
      });
      if (found.name && found.qty) { headRow = r; col = found; break; }
    }
    if (!headRow) continue;

    // 2) 보고서 날짜 (제목 줄 위쪽에서 날짜처럼 생긴 칸)
    let reportDate = '';
    for (let r = 1; r < headRow && !reportDate; r++) ws.getRow(r).eachCell(c => { if (!reportDate) reportDate = toDay(c.value); });

    // 3) 품목 줄 읽기
    const rows = [], warnings = []; let total = null;
    const get = (row, k) => (col[k] ? row.getCell(col[k]).value : '');
    for (let r = headRow + 1; r <= ws.rowCount && rows.length < 3000; r++) {
      const row = ws.getRow(r);
      const first = tidy(cellValue(row.getCell(1).value), 40);
      const name = tidy(cellValue(get(row, 'name')), 40);
      if (/^(총계|합계)/.test(first) || (!name && /총계|합계/.test(row.values.join('')))) {
        const m = first.match(/\((\d+)\)/);
        total = { qty: r2(toNum(get(row, 'qty'))), amount: Math.round(toNum(get(row, 'amount')) || 0), count: m ? +m[1] : null };
        continue;
      }
      if (!name) continue;
      const qty = toNum(get(row, 'qty')), cost = col.cost ? toNum(get(row, 'cost')) : 0;
      if (!Number.isFinite(qty)) { warnings.push(`${r}행 ${name}: 재고 칸이 숫자가 아니라서 건너뛰었어요.`); continue; }
      if (qty < 0) { warnings.push(`${r}행 ${name}: 재고가 마이너스(${qty})라서 건너뛰었어요.`); continue; }
      const cat = tidy(cellValue(get(row, 'cat')), 20) || '기타';
      const spec = tidy(cellValue(get(row, 'spec')), 40);
      const amountRaw = col.amount ? toNum(get(row, 'amount')) : NaN;
      const amount = Number.isFinite(amountRaw) ? Math.round(amountRaw) : Math.round(qty * (cost || 0));
      if (Number.isFinite(cost) && Number.isFinite(amountRaw) && Math.abs(Math.round(qty * cost) - amountRaw) > 1)
        warnings.push(`${r}행 ${name}: 입고가×재고(${Math.round(qty * cost).toLocaleString()})와 금액(${amountRaw.toLocaleString()})이 달라요.`);
      rows.push({ line: r, regDate: toDay(get(row, 'regDate')), cat, name, spec, cost: Number.isFinite(cost) ? Math.max(0, Math.round(cost)) : 0,
        qty: r2(qty), amount, note: tidy(cellValue(get(row, 'note')), 80), origin: guessOrigin(name, spec), unit: guessUnit(cat) });
    }
    // 같은 품명+규격이 두 번 나오면 수량을 합친다
    const seen = new Map();
    for (const x of rows) {
      const k = x.name + '|' + x.spec, prev = seen.get(k);
      if (prev) { prev.qty = r2(prev.qty + x.qty); prev.amount += x.amount; warnings.push(`${x.line}행 ${x.name}: 위(${prev.line}행)와 품명·규격이 같아서 수량을 합쳤어요.`); }
      else seen.set(k, x);
    }
    return { reportDate, rows: [...seen.values()], total, warnings, sheet: ws.name };
  }
  throw Object.assign(new Error('엑셀에서 "품명"과 "재고" 제목 칸을 찾지 못했어요. 재고보고서 엑셀이 맞는지 확인해 주세요.'), { status: 400 });
}

// 합계 계산 (화면·보고서·검산 모두 이 함수 하나로)
export function totals(rows) {
  return { count: rows.length, qty: r2(rows.reduce((s, x) => s + (+x.qty || 0), 0)), amount: rows.reduce((s, x) => s + Math.round((+x.qty || 0) * (+x.cost || 0)), 0) };
}

/** 앱 재고 → 재고보고서 엑셀 (가게 보고서와 같은 8칸 모양) */
export async function buildReport(items, day) {
  const wb = new ExcelJS.Workbook();
  wb.creator = '정육 재고조사 앱';
  const ws = wb.addWorksheet('재고보고서', { views: [{ state: 'frozen', ySplit: 3 }] });
  ws.columns = [{ width: 11 }, { width: 16 }, { width: 30 }, { width: 19 }, { width: 11 }, { width: 11 }, { width: 14 }, { width: 26 }];
  ws.addRow(['재고보고서', day.replace(/-/g, '.'), '[정육 재고조사 앱]', '대분류+품명+규격순']).font = { bold: true };
  ws.addRow([]);
  const head = ws.addRow(['등록일자', '대분류명', '품    명', '규    격', '입고가', '재고', '입고가금액', '비고']);
  head.font = { bold: true }; head.alignment = { horizontal: 'center' };
  head.eachCell(c => { c.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FFF1E4DF' } }; c.border = { bottom: { style: 'thin' } }; });
  const list = [...items].sort((a, b) => String(a.cat).localeCompare(String(b.cat), 'ko') || a.name.localeCompare(b.name, 'ko') || String(a.spec || '').localeCompare(String(b.spec || ''), 'ko'));
  for (const i of list) {
    const d = i.regDate ? i.regDate.slice(2).replace(/-/g, '.') : '';
    const row = ws.addRow([d, i.cat, i.name, i.spec || '', +i.cost || 0, r2(i.qty), Math.round((+i.qty || 0) * (+i.cost || 0)), i.note || '']);
    [1, 2, 3, 4, 8].forEach(c => { row.getCell(c).numFmt = '@'; });
  }
  const t = totals(list);
  const tr = ws.addRow([`총계(${t.count})`, '', '', '', null, t.qty, t.amount, '']);
  tr.font = { bold: true }; tr.eachCell(c => { c.border = { top: { style: 'thin' } }; });
  ws.getColumn(5).numFmt = '#,##0'; ws.getColumn(6).numFmt = '#,##0.##'; ws.getColumn(7).numFmt = '#,##0';
  return Buffer.from(await wb.xlsx.writeBuffer());
}
