// 정육 재고조사 — HTML·CSS·JavaScript만으로 만든 정적 웹 앱
// 데이터는 브라우저의 localStorage에 저장됩니다(서버 없음).

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const r2 = n => Math.round((+n || 0) * 100) / 100;
const fmt = n => r2(n).toLocaleString('ko-KR', { maximumFractionDigits: 2 });
const pad = n => String(n).padStart(2, '0');
const dayKey = (d = new Date()) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
const hm = t => { const d = new Date(t); return `${pad(d.getHours())}:${pad(d.getMinutes())}`; };
const KIND = { in: '입고', out: '출고', cnt: '실사' };
const KEY = 'meat-inventory-v1';

/* ---------- 저장소 ---------- */
const SAMPLE = [
  ['삼겹살', '원육', '국내산', 'kg', 10, 18.5, '8801000000011'],
  ['목살', '원육', '국내산', 'kg', 8, 12.2, '8801000000028'],
  ['한우 등심', '원육', '국내산', 'kg', 5, 3.4, '8801000000035'],
  ['한우 국거리', '원육', '국내산', 'kg', 3, 6.0, ''],
  ['소 갈비', '원육', '수입산', 'kg', 6, 9.8, '8801000000042'],
  ['차돌박이', '원육', '수입산', 'kg', 4, 2.6, ''],
  ['닭다리살', '원육', '국내산', 'kg', 5, 7.5, ''],
  ['양념 불고기', '양념육', '수입산', '팩', 12, 20, '8801000000059'],
  ['양념 돼지갈비', '양념육', '국내산', '팩', 10, 7, ''],
  ['고추장 주물럭', '양념육', '국내산', '팩', 6, 9, ''],
];
function sampleState() {
  const now = Date.now();
  return {
    items: SAMPLE.map((s, i) => ({ id: 'it' + (i + 1), name: s[0], cat: s[1], origin: s[2], unit: s[3], min: s[4], qty: s[5],
      barcodes: s[6] ? [s[6]] : [], order: i + 1, updatedAt: null, countedOn: null })),
    logs: [], seq: SAMPLE.length + 1, createdAt: now,
  };
}
let state;
try { state = JSON.parse(localStorage.getItem(KEY)) || sampleState(); } catch (e) { state = sampleState(); }
function persist() {
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { toast('저장 공간에 쓰지 못했어요. 브라우저 설정을 확인해 주세요'); }
}

/* ---------- 화면 공통 ---------- */
const toast = m => { const t = $('toast'); t.textContent = m; t.classList.add('on'); clearTimeout(toast.h); toast.h = setTimeout(() => t.classList.remove('on'), 2200); };
const today = new Date();
$('today').textContent = `${today.getMonth() + 1}월 ${today.getDate()}일 ${'일월화수목금토'[today.getDay()]}요일`;

document.querySelectorAll('nav.tabs button').forEach(b => b.onclick = () => {
  document.querySelectorAll('nav.tabs button').forEach(x => x.setAttribute('aria-selected', x === b));
  document.querySelectorAll('.view').forEach(v => v.hidden = v.id !== 'v-' + b.dataset.v);
  window.scrollTo(0, 0);
});

let fCat = '전체', fOrg = '전체', fState = '전체', q = '';
function chips(el, opts, get, set) {
  el.innerHTML = opts.map(o => `<button class="chip" aria-pressed="${o === get()}">${o}</button>`).join('');
  el.querySelectorAll('button').forEach(b => b.onclick = () => { set(b.textContent); chips(el, opts, get, set); renderStock(); });
}
chips($('fCat'), ['전체', '원육', '양념육'], () => fCat, v => fCat = v);
chips($('fOrg'), ['전체', '국내산', '수입산'], () => fOrg, v => fOrg = v);
chips($('fState'), ['전체', '실사 전', '실사 완료', '안전재고 미만'], () => fState, v => fState = v);

const sorted = () => [...state.items].sort((a, b) =>
  (a.cat === b.cat ? 0 : a.cat === '원육' ? -1 : 1) || (a.order - b.order) || a.name.localeCompare(b.name, 'ko'));
const isLow = it => (+it.min || 0) > 0 && (+it.qty || 0) < (+it.min || 0);
const countedToday = it => it.countedOn === dayKey();

/* ---------- 렌더링 ---------- */
function renderStats() {
  const n = state.items.length, c = state.items.filter(countedToday).length;
  $('sItems').textContent = n;
  $('sLow').textContent = state.items.filter(isLow).length;
  $('sCount').textContent = `${c}/${n}`;
  $('pBar').style.width = n ? (c / n * 100) + '%' : '0';
}

function renderStock() {
  const list = sorted().filter(it =>
    (fCat === '전체' || it.cat === fCat) &&
    (fOrg === '전체' || it.origin === fOrg) &&
    (fState === '전체' || (fState === '실사 전' && !countedToday(it)) || (fState === '실사 완료' && countedToday(it)) || (fState === '안전재고 미만' && isLow(it))) &&
    (!q || it.name.includes(q) || (it.barcodes || []).some(b => b.includes(q))));
  if (!state.items.length) { $('stockList').innerHTML = `<div class="empty">아직 품목이 없어요.<br>품목 관리 탭에서 추가해 주세요.</div>`; return; }
  if (!list.length) { $('stockList').innerHTML = `<div class="empty">조건에 맞는 품목이 없어요.</div>`; return; }
  const groups = ['원육', '양념육'].map(c => [c, list.filter(i => i.cat === c)]).filter(g => g[1].length);
  $('stockList').innerHTML = groups.map(([c, arr]) => `<h2>${c} · ${arr.length}</h2><div class="list">${arr.map(it => `
    <button class="item ${it.origin === '수입산' ? 'imp' : ''} ${isLow(it) ? 'low' : ''}" data-id="${it.id}">
      <span class="band"></span>
      <span><span class="nm"><span class="tag">${esc(it.origin)}</span>${esc(it.name)}${countedToday(it) ? '<span class="done">✓ 실사</span>' : ''}</span>
        <span class="meta" style="display:block">${it.updatedAt ? '최근 ' + (dayKey(new Date(it.updatedAt)) === dayKey() ? hm(it.updatedAt) : dayKey(new Date(it.updatedAt))) : '아직 기록 없음'}${(+it.min || 0) > 0 ? ` · 안전재고 ${fmt(it.min)}${esc(it.unit)}` : ''}</span>
        ${isLow(it) ? '<span class="lowtxt">안전재고 미만</span>' : ''}</span>
      <span class="qty"><span class="num">${fmt(it.qty)}</span><small>${esc(it.unit)}</small></span>
    </button>`).join('')}</div>`).join('');
  $('stockList').querySelectorAll('.item').forEach(b => b.onclick = () => openMove(b.dataset.id));
}

function renderItems() {
  if (!state.items.length) { $('itemList').innerHTML = `<div class="empty">등록된 품목이 없어요.</div>`; return; }
  $('itemList').innerHTML = sorted().map(it => `
    <button class="item ${it.origin === '수입산' ? 'imp' : ''}" data-id="${it.id}">
      <span class="band"></span>
      <span><span class="nm"><span class="tag">${esc(it.origin)}</span>${esc(it.name)}</span>
      <span class="meta" style="display:block">${esc(it.cat)} · 단위 ${esc(it.unit)} · 안전재고 ${(+it.min || 0) > 0 ? fmt(it.min) : '없음'}${(it.barcodes || []).length ? ' · 바코드 ' + it.barcodes.length + '개' : ''}</span></span>
      <span class="meta">수정</span>
    </button>`).join('');
  $('itemList').querySelectorAll('.item').forEach(b => b.onclick = () => openItem(b.dataset.id));
}

let viewDate = dayKey(), logQ = '';
$('logDate').value = viewDate; $('logDate').max = dayKey();
$('logDate').onchange = e => { if (e.target.value) { viewDate = e.target.value; renderLog(); } };
$('logQ').oninput = e => { logQ = e.target.value.trim(); renderLog(); };
const dayLogs = () => state.logs.filter(l => dayKey(new Date(l.t)) === viewDate);

function renderLog() {
  const all = dayLogs();
  const cnt = k => all.filter(l => l.kind === k).length;
  $('logSum').innerHTML = all.length ? `<span>실사 <b>${cnt('cnt')}</b>건</span><span>입고 <b>${cnt('in')}</b>건</span><span>출고 <b>${cnt('out')}</b>건</span>` : '';
  const arr = [...all].sort((a, b) => b.t - a.t).filter(e => !logQ || [e.name, e.trace, e.memo, e.origin].some(v => String(v || '').includes(logQ)));
  if (!arr.length) { $('logList').innerHTML = `<div class="empty">${viewDate} ${logQ ? '검색 결과가' : '기록이'} 없어요.</div>`; return; }
  $('logList').innerHTML = arr.map(e => {
    const val = e.kind === 'cnt' ? `= ${fmt(e.after)}` : `${e.kind === 'in' ? '+' : '−'}${fmt(Math.abs(e.delta))}`;
    return `<div class="log"><time>${hm(e.t)}</time>
      <span><span class="tag ${e.origin === '수입산' ? 'imp' : ''}">${esc(e.origin)}</span><b>${esc(e.name)}</b> ${KIND[e.kind]}</span>
      <span class="d ${e.kind}">${val}<small style="font-size:13px"> ${esc(e.unit)}</small></span>
      <span class="sub">처리 후 ${fmt(e.after)}${esc(e.unit)}${e.kind === 'cnt' ? ` (차이 ${e.delta >= 0 ? '+' : ''}${fmt(e.delta)})` : ''}${e.memo ? ' · ' + esc(e.memo) : ''}${e.trace ? `<br><span class="trace">이력번호 ${esc(e.trace)}</span>` : ''}</span></div>`;
  }).join('');
}
let renderAll = () => { renderStats(); renderStock(); renderItems(); renderLog(); };

/* ---------- 검색 / 바코드 ---------- */
$('q').oninput = e => { q = e.target.value.trim(); renderStock(); };
$('q').onkeydown = e => {
  if (e.key !== 'Enter' || e.isComposing) return;
  const v = $('q').value.trim();
  const hit = state.items.find(i => (i.barcodes || []).includes(v));
  if (hit) { $('q').value = ''; q = ''; renderStock(); openMove(hit.id); }
  else if (/^\d{8,}$/.test(v)) toast('등록되지 않은 바코드예요. 품목 관리에서 연결해 주세요');
};

/* ---------- 입고·출고·실사 시트 ---------- */
let mv = { id: null, kind: 'cnt' };
const curItem = () => state.items.find(i => i.id === mv.id);
function openMove(id) {
  mv = { id, kind: 'cnt' }; const it = curItem(); if (!it) return;
  $('mvTitle').textContent = it.name;
  $('mvMeta').textContent = `${it.origin} · ${it.cat} · 장부상 현재 ${fmt(it.qty)}${it.unit}`;
  $('mvQty').value = ''; $('mvMemo').value = ''; $('mvTrace').value = ''; $('mvErr').textContent = '';
  setKind('cnt'); $('ovMove').hidden = false; setTimeout(() => $('mvQty').focus(), 50);
}
function setKind(k) {
  mv.kind = k;
  $('mvSeg').querySelectorAll('button').forEach(b => b.setAttribute('aria-pressed', b.dataset.k === k));
  $('mvLbl').textContent = k === 'in' ? '입고 수량' : k === 'out' ? '출고 수량' : '실제로 센 현재 수량';
  const qs = k === 'cnt' ? [] : [0.5, 1, 5, 10];
  $('mvQuick').innerHTML = qs.map(v => `<button data-v="${v}">+${v}</button>`).join('');
  $('mvQuick').querySelectorAll('button').forEach(b => b.onclick = () => { $('mvQty').value = r2((+$('mvQty').value || 0) + (+b.dataset.v)); preview(); });
  preview();
}
const calc = (cur, k, v) => k === 'in' ? r2(cur + v) : k === 'out' ? r2(cur - v) : r2(v);
function preview() {
  const it = curItem(); if (!it) return;
  const raw = $('mvQty').value, v = +raw;
  if (raw === '' || !(v >= 0)) { $('mvPrev').textContent = ''; return; }
  const after = calc(+it.qty || 0, mv.kind, v), diff = r2(after - (+it.qty || 0));
  $('mvPrev').innerHTML = `저장 후 재고 <b>${fmt(after)}</b> ${esc(it.unit)}` +
    (mv.kind === 'cnt' ? ` · 장부와 차이 <b style="color:${diff < 0 ? 'var(--red)' : diff > 0 ? 'var(--ok)' : 'inherit'}">${diff > 0 ? '+' : ''}${fmt(diff)}</b>` : '');
}
$('mvSeg').querySelectorAll('button').forEach(b => b.onclick = () => setKind(b.dataset.k));
$('mvQty').oninput = preview;
$('mvQty').onkeydown = e => { if (e.key === 'Enter') $('mvSave').click(); };
$('mvCancel').onclick = () => $('ovMove').hidden = true;
$('ovMove').onclick = e => { if (e.target.id === 'ovMove') $('ovMove').hidden = true; };
$('mvSave').onclick = () => {
  const it = curItem(), raw = $('mvQty').value, v = r2(raw);
  if (raw === '' || !(v >= 0) || (mv.kind !== 'cnt' && v === 0)) { $('mvErr').textContent = '수량을 입력해 주세요.'; return; }
  const cur = +it.qty || 0, after = calc(cur, mv.kind, v);
  if (after < 0) { $('mvErr').textContent = `현재 재고(${fmt(cur)})보다 많이 출고할 수 없어요.`; return; }
  const t = Date.now();
  it.qty = after; it.updatedAt = t;
  if (mv.kind === 'cnt') it.countedOn = dayKey();
  state.logs.push({ t, item: it.id, name: it.name, origin: it.origin, unit: it.unit, kind: mv.kind, delta: r2(after - cur), after,
    memo: $('mvMemo').value.trim().slice(0, 80), trace: $('mvTrace').value.replace(/\s/g, '').slice(0, 30) });
  persist(); $('ovMove').hidden = true; renderAll();
  toast(`${it.name} ${KIND[mv.kind]} 저장 · 현재 ${fmt(after)}${it.unit}`);
  const s = state.items, c = s.filter(countedToday).length;
  if (mv.kind === 'cnt' && c === s.length) setTimeout(() => toast('🎉 오늘 전 품목 실사 완료!'), 2300);
};

/* ---------- 품목 추가·수정 ---------- */
let editId = null;
function openItem(id) {
  editId = id || null; const it = id ? state.items.find(i => i.id === id) : null;
  $('itTitle').textContent = it ? '품목 수정' : '품목 추가';
  $('itName').value = it ? it.name : ''; $('itCat').value = it ? it.cat : '원육'; $('itOrg').value = it ? it.origin : '국내산';
  $('itUnit').value = it ? it.unit : 'kg'; $('itMin').value = it ? (+it.min || 0) : 0;
  $('itCode').value = it ? (it.barcodes || []).join(', ') : '';
  $('itDel').hidden = !it; $('itDel').textContent = '삭제'; $('itDel').dataset.arm = ''; $('itErr').textContent = '';
  $('ovItem').hidden = false; setTimeout(() => $('itName').focus(), 50);
}
$('addItem').onclick = () => openItem(null);
$('itCancel').onclick = () => $('ovItem').hidden = true;
$('ovItem').onclick = e => { if (e.target.id === 'ovItem') $('ovItem').hidden = true; };
$('itSave').onclick = () => {
  const name = $('itName').value.trim().slice(0, 30);
  if (!name) { $('itErr').textContent = '품목 이름을 입력해 주세요.'; return; }
  const codes = [...new Set($('itCode').value.split(/[,\s]+/).map(s => s.trim()).filter(Boolean))];
  const data = { name, cat: $('itCat').value, origin: $('itOrg').value, unit: $('itUnit').value, min: Math.max(0, r2($('itMin').value)), barcodes: codes };
  const dup = codes.find(c => state.items.some(i => i.id !== editId && (i.barcodes || []).includes(c)));
  if (dup) { $('itErr').textContent = `바코드 ${dup}는 다른 품목에 이미 연결돼 있어요.`; return; }
  if (state.items.some(i => i.id !== editId && i.name === name && i.origin === data.origin)) { $('itErr').textContent = '같은 이름·원산지 품목이 이미 있어요.'; return; }
  if (editId) Object.assign(state.items.find(i => i.id === editId), data);
  else state.items.push({ id: 'it' + (state.seq++), ...data, qty: 0, order: state.items.reduce((m, i) => Math.max(m, i.order), 0) + 1, updatedAt: null, countedOn: null });
  persist(); $('ovItem').hidden = true; renderAll(); toast('품목을 저장했어요');
};
$('itDel').onclick = () => {
  const b = $('itDel');
  if (!b.dataset.arm) { b.dataset.arm = '1'; b.textContent = '한 번 더 누르면 삭제'; return; }
  state.items = state.items.filter(i => i.id !== editId);
  persist(); $('ovItem').hidden = true; renderAll(); toast('품목을 삭제했어요 (기록은 남아요)');
};
$('resetAll').onclick = function () {
  if (!this.dataset.arm) { this.dataset.arm = '1'; this.textContent = '한 번 더 누르면 모든 데이터가 지워져요'; return; }
  state = sampleState(); persist(); renderAll(); this.dataset.arm = ''; this.textContent = '샘플 데이터로 초기화'; toast('샘플 데이터로 초기화했어요');
};

/* ---------- CSV 내려받기 ---------- */
const csv = rows => '﻿' + rows.map(r => r.map(c => { const s = String(c ?? ''); return /[",\n]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s; }).join(',')).join('\r\n');
function download(filename, text) {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type: 'text/csv;charset=utf-8' }));
  a.download = filename; document.body.appendChild(a); a.click();
  setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
}
$('dlStock').onclick = () => download(`재고현황_${dayKey()}.csv`, csv([['구분', '품목', '원산지', '단위', '현재고', '안전재고', '오늘실사', '바코드'],
  ...sorted().map(i => [i.cat, i.name, i.origin, i.unit, r2(i.qty), r2(i.min), countedToday(i) ? 'O' : '', (i.barcodes || []).join(' ')])]));
$('dlLog').onclick = () => download(`재고기록_${viewDate}.csv`, csv([['시간', '품목', '원산지', '구분', '변동', '처리후재고', '단위', '이력번호', '메모'],
  ...dayLogs().sort((a, b) => a.t - b.t).map(e => [hm(e.t), e.name, e.origin, KIND[e.kind], r2(e.delta), r2(e.after), e.unit, e.trace ? '\t' + e.trace : '', e.memo])]));

/* ---------- 시작 ---------- */
document.addEventListener('keydown', e => { if (e.key === 'Escape') { $('ovMove').hidden = true; $('ovItem').hidden = true; } });
renderAll();
