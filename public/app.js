// 정육 재고조사 — 화면(브라우저) 쪽 코드
// 1~4일차: 데이터는 이 브라우저의 localStorage에만 저장됐다.
// 5일차: 서버가 켜져 있으면 재고를 서버의 데이터베이스(DB)에 저장한다 → 노트북·휴대폰 어디서 열어도 같은 재고.
//        서버 없이 index.html 파일만 열었을 때는 예전처럼 이 브라우저에 저장(오프라인 모드).

const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const r2 = n => Math.round((+n || 0) * 100) / 100;
const fmt = n => r2(n).toLocaleString('ko-KR', { maximumFractionDigits: 2 });
const won = n => Math.round(+n || 0).toLocaleString('ko-KR') + '원';
const wonShort = n => { n = Math.round(+n || 0); return n >= 1e8 ? (Math.round(n / 1e6) / 100) + '억' : n >= 1e4 ? Math.round(n / 1e4).toLocaleString('ko-KR') + '만' : n.toLocaleString('ko-KR'); };
const value = it => Math.round((+it.qty || 0) * (+it.cost || 0));        // 재고금액 = 재고 × 입고가 (엑셀 '입고가금액'과 같은 계산)
const isLot = s => /^(L?\d{10,16}|\d{12,13}외?)$/.test(String(s || '').trim()); // 규격 칸이 이력번호인지
// 대분류(예: 원육(돼지_냉동), 양념육(소), 포장육)를 화면 필터용 큰 묶음으로
const group = cat => /^원육/.test(cat || '') ? '원육' : /양념육/.test(cat || '') ? '양념육' : '포장·기타';
const GROUPS = ['원육', '양념육', '포장·기타'];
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
let REMOTE = false; // true = 서버 DB에 저장 중, false = 이 브라우저에만 저장(오프라인 모드)
function persist() {
  if (REMOTE) return; // DB 모드에서는 서버가 저장한다
  try { localStorage.setItem(KEY, JSON.stringify(state)); }
  catch (e) { toast('저장 공간에 쓰지 못했어요. 브라우저 설정을 확인해 주세요'); }
}

/* ---------- [5일차] 서버 DB와 주고받기 ---------- */
const accessCode = () => { try { return sessionStorage.getItem('meat-inventory-access-code') || ''; } catch { return ''; } };
async function db(path, method = 'GET', body) {
  const r = await fetch(path, { method, headers: { 'Content-Type': 'application/json', 'X-Access-Code': accessCode() },
    body: body === undefined ? undefined : JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) { const e = new Error(data.error || `서버 오류 (${r.status})`); e.status = r.status; throw e; }
  return data;
}
function setBadge(remote, why) {
  const b = $('syncBadge'); if (!b) return;
  b.className = 'sync ' + (remote ? 'db' : 'local');
  b.textContent = remote ? '☁ 서버 DB에 저장 중' : '📱 이 기기에만 저장';
  b.title = why || '';
  $('storeNote').innerHTML = remote
    ? '데이터는 <b>서버의 데이터베이스</b>에 저장돼요. 노트북·휴대폰 어디서 열어도 같은 재고가 보이고, 다른 기기에서 바꾼 내용은 20초마다(또는 이 화면으로 돌아올 때) 새로 불러와요.'
    : '데이터는 <b>이 브라우저</b>에만 저장돼요(오프라인 모드). ' + esc(why || '') + ' 다른 기기로 옮기려면 CSV로 내려받으세요.';
  let old = null; try { old = JSON.parse(localStorage.getItem(KEY)); } catch {}
  $('importRow').hidden = !(remote && old && Array.isArray(old.items) && old.items.length);
}
let loading = false;
async function reloadInventory(quiet) {
  if (loading || location.protocol === 'file:') { if (location.protocol === 'file:') setBadge(false, '서버 없이 파일로 열었어요.'); return; }
  loading = true;
  try {
    const d = await db('/api/inventory');
    const wasRemote = REMOTE; REMOTE = true;
    state = { items: d.items, logs: d.logs, seq: 0, createdAt: d.serverTime };
    setBadge(true); renderAll();
    if (!wasRemote && !quiet) toast('서버 데이터베이스에서 재고를 불러왔어요');
  } catch (e) {
    if (!REMOTE) setBadge(false, e.status === 401 ? '접속 코드를 넣으면 서버 재고가 보여요(외부 정보 탭).' : e.status ? e.message : '서버에 연결하지 못했어요.');
    else if (!quiet) toast('서버에서 새로 불러오지 못했어요: ' + e.message);
  } finally { loading = false; }
}
window.reloadInventory = reloadInventory;
const busy = () => !$('ovMove').hidden || !$('ovItem').hidden;
setInterval(() => { if (REMOTE && !busy() && document.visibilityState === 'visible') reloadInventory(true); }, 20000);
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'visible' && !busy()) reloadInventory(true); });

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
chips($('fCat'), ['전체', ...GROUPS], () => fCat, v => fCat = v);
chips($('fOrg'), ['전체', '국내산', '수입산', '미표기'], () => fOrg, v => fOrg = v);
chips($('fState'), ['전체', '실사 전', '실사 완료', '안전재고 미만'], () => fState, v => fState = v);

const sorted = () => [...state.items].sort((a, b) =>
  (GROUPS.indexOf(group(a.cat)) - GROUPS.indexOf(group(b.cat))) || String(a.cat).localeCompare(String(b.cat), 'ko') ||
  (a.order - b.order) || a.name.localeCompare(b.name, 'ko'));
const tagCls = o => o === '수입산' ? 'imp' : o === '미표기' ? 'unk' : '';
const isLow = it => (+it.min || 0) > 0 && (+it.qty || 0) < (+it.min || 0);
const countedToday = it => it.countedOn === dayKey();

/* ---------- 렌더링 ---------- */
function renderStats() {
  const n = state.items.length, c = state.items.filter(countedToday).length;
  $('sItems').textContent = n;
  $('sLow').textContent = state.items.filter(isLow).length;
  $('sCount').textContent = `${c}/${n}`;
  $('pBar').style.width = n ? (c / n * 100) + '%' : '0';
  const total = state.items.reduce((s, i) => s + value(i), 0);
  $('sValue').textContent = wonShort(total); $('sValue').title = won(total);
}

function renderStock() {
  const list = sorted().filter(it =>
    (fOrg === '전체' || it.origin === fOrg) &&
    (fState === '전체' || (fState === '실사 전' && !countedToday(it)) || (fState === '실사 완료' && countedToday(it)) || (fState === '안전재고 미만' && isLow(it))) &&
    (fCat === '전체' || group(it.cat) === fCat) &&
    (!q || [it.name, it.spec, it.note, it.cat].some(v => String(v || '').includes(q)) || (it.barcodes || []).some(b => b.includes(q))));
  if (!state.items.length) { $('stockList').innerHTML = `<div class="empty">아직 품목이 없어요.<br>품목 관리 탭에서 추가해 주세요.</div>`; return; }
  if (!list.length) { $('stockList').innerHTML = `<div class="empty">조건에 맞는 품목이 없어요.</div>`; return; }
  const cats = [...new Set(list.map(i => i.cat))];
  const groups = cats.map(c => [c, list.filter(i => i.cat === c)]);
  $('stockList').innerHTML = groups.map(([c, arr]) => `<h2>${esc(c)} · ${arr.length}<span class="gsum">${arr.some(i => i.cost) ? won(arr.reduce((s, i) => s + value(i), 0)) : ''}</span></h2><div class="list">${arr.map(it => `
    <button class="item ${tagCls(it.origin)} ${isLow(it) ? 'low' : ''}" data-id="${it.id}">
      <span class="band"></span>
      <span><span class="nm"><span class="tag">${esc(it.origin)}</span>${esc(it.name)}${countedToday(it) ? '<span class="done">✓ 실사</span>' : ''}</span>
        ${it.spec ? `<span class="spec">${isLot(it.spec) ? '이력 ' : '규격 '}${esc(it.spec)}</span>` : ''}
        ${+it.cost ? `<span class="meta" style="display:block">입고가 ${won(it.cost)} · 재고금액 <b>${won(value(it))}</b></span>` : ''}
        <span class="meta" style="display:block">${it.updatedAt ? '최근 ' + (dayKey(new Date(it.updatedAt)) === dayKey() ? hm(it.updatedAt) : dayKey(new Date(it.updatedAt))) : '아직 기록 없음'}${it.countedOn && !countedToday(it) ? ` · 실사 ${it.countedOn}` : ''}${(+it.min || 0) > 0 ? ` · 안전재고 ${fmt(it.min)}${esc(it.unit)}` : ''}</span>
        ${isLow(it) ? '<span class="lowtxt">안전재고 미만</span>' : ''}</span>
      <span class="qty"><span class="num">${fmt(it.qty)}</span><small>${esc(it.unit)}</small></span>
    </button>`).join('')}</div>`).join('');
  $('stockList').querySelectorAll('.item').forEach(b => b.onclick = () => openMove(b.dataset.id));
}

function renderItems() {
  if (!state.items.length) { $('itemList').innerHTML = `<div class="empty">등록된 품목이 없어요.</div>`; return; }
  $('itemList').innerHTML = sorted().map(it => `
    <button class="item ${tagCls(it.origin)}" data-id="${it.id}">
      <span class="band"></span>
      <span><span class="nm"><span class="tag">${esc(it.origin)}</span>${esc(it.name)}</span>
      ${it.spec ? `<span class="spec">${isLot(it.spec) ? '이력 ' : '규격 '}${esc(it.spec)}</span>` : ''}
      <span class="meta" style="display:block">${esc(it.cat)} · 단위 ${esc(it.unit)}${+it.cost ? ' · 입고가 ' + won(it.cost) : ''} · 안전재고 ${(+it.min || 0) > 0 ? fmt(it.min) : '없음'}${(it.barcodes || []).length ? ' · 바코드 ' + it.barcodes.length + '개' : ''}${it.note ? ' · ' + esc(it.note) : ''}</span></span>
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
      <span><span class="tag ${tagCls(e.origin)}">${esc(e.origin)}</span><b>${esc(e.name)}</b> ${KIND[e.kind]}</span>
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
  const hit = state.items.find(i => (i.barcodes || []).includes(v)) || (v.length >= 10 ? state.items.find(i => i.spec === v) : null); // 바코드 또는 이력번호
  if (hit) { $('q').value = ''; q = ''; renderStock(); openMove(hit.id); }
  else if (/^\d{8,}$/.test(v)) toast('등록되지 않은 바코드예요. 품목 관리에서 연결해 주세요');
};

/* ---------- 입고·출고·실사 시트 ---------- */
let mv = { id: null, kind: 'cnt' };
const curItem = () => state.items.find(i => i.id === mv.id);
function openMove(id) {
  mv = { id, kind: 'cnt' }; const it = curItem(); if (!it) return;
  $('mvTitle').textContent = it.name;
  $('mvMeta').textContent = `${it.origin} · ${it.cat}${it.spec ? ' · ' + it.spec : ''} · 장부상 현재 ${fmt(it.qty)}${it.unit}`;
  $('mvQty').value = ''; $('mvMemo').value = ''; $('mvTrace').value = isLot(it.spec) ? it.spec.replace(/외$/, '') : ''; $('mvErr').textContent = '';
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
$('mvSave').onclick = async () => {
  const it = curItem(), raw = $('mvQty').value, v = r2(raw);
  if (raw === '' || !(v >= 0) || (mv.kind !== 'cnt' && v === 0)) { $('mvErr').textContent = '수량을 입력해 주세요.'; return; }
  if (REMOTE) { // [5일차] 계산은 서버가 DB의 '지금' 재고로 한다 (다른 기기가 먼저 바꿨어도 안전)
    $('mvSave').disabled = true;
    try {
      const r = await db('/api/move', 'POST', { itemId: it.id, kind: mv.kind, qty: v, memo: $('mvMemo').value, trace: $('mvTrace').value, day: dayKey() });
      $('ovMove').hidden = true; await reloadInventory(true);
      toast(`${it.name} ${KIND[mv.kind]} 저장 · 현재 ${fmt(r.after)}${it.unit}` + (r.before !== +it.qty ? ' (다른 기기 변경 반영)' : ''));
      const s2 = state.items; if (mv.kind === 'cnt' && s2.length && s2.every(countedToday)) setTimeout(() => toast('🎉 오늘 전 품목 실사 완료!'), 2300);
    } catch (e) { $('mvErr').textContent = e.message; if (e.status === 404 || e.status === 409) reloadInventory(true); }
    finally { $('mvSave').disabled = false; }
    return;
  }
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
  $('itSpec').value = it ? it.spec || '' : ''; $('itCost').value = it ? (+it.cost || 0) : 0; $('itNote').value = it ? it.note || '' : '';
  $('catList').innerHTML = [...new Set(['원육', '양념육', ...state.items.map(i => i.cat)])].map(c => `<option value="${esc(c)}">`).join('');
  $('itCode').value = it ? (it.barcodes || []).join(', ') : '';
  $('itDel').hidden = !it; $('itDel').textContent = '삭제'; $('itDel').dataset.arm = ''; $('itErr').textContent = '';
  $('ovItem').hidden = false; setTimeout(() => $('itName').focus(), 50);
}
$('addItem').onclick = () => openItem(null);
$('itCancel').onclick = () => $('ovItem').hidden = true;
$('ovItem').onclick = e => { if (e.target.id === 'ovItem') $('ovItem').hidden = true; };
$('itSave').onclick = async () => {
  const name = $('itName').value.trim().slice(0, 40);
  if (!name) { $('itErr').textContent = '품목 이름을 입력해 주세요.'; return; }
  const codes = [...new Set($('itCode').value.split(/[,\s]+/).map(s => s.trim()).filter(Boolean))];
  const old = editId ? state.items.find(i => i.id === editId) : null;
  const data = { name, cat: $('itCat').value.trim().slice(0, 20) || '원육', origin: $('itOrg').value, unit: $('itUnit').value, min: Math.max(0, r2($('itMin').value)), barcodes: codes,
    spec: $('itSpec').value.trim().slice(0, 40), cost: Math.max(0, Math.round(+$('itCost').value || 0)), note: $('itNote').value.trim().slice(0, 80), regDate: old ? old.regDate || null : null };
  if (REMOTE) { // [5일차] 중복 검사도 서버(DB)가 한다
    try { await db(editId ? '/api/items/' + editId : '/api/items', editId ? 'PUT' : 'POST', data);
      $('ovItem').hidden = true; await reloadInventory(true); toast('품목을 저장했어요'); }
    catch (e) { $('itErr').textContent = e.message; }
    return;
  }
  const dup = codes.find(c => state.items.some(i => i.id !== editId && (i.barcodes || []).includes(c)));
  if (dup) { $('itErr').textContent = `바코드 ${dup}는 다른 품목에 이미 연결돼 있어요.`; return; }
  if (state.items.some(i => i.id !== editId && i.name === name && i.origin === data.origin && (i.spec || '') === data.spec)) { $('itErr').textContent = '같은 이름·원산지·규격 품목이 이미 있어요.'; return; }
  if (editId) Object.assign(state.items.find(i => i.id === editId), data);
  else state.items.push({ id: 'it' + (state.seq++), ...data, qty: 0, order: state.items.reduce((m, i) => Math.max(m, i.order), 0) + 1, updatedAt: null, countedOn: null });
  persist(); $('ovItem').hidden = true; renderAll(); toast('품목을 저장했어요');
};
$('itDel').onclick = () => {
  const b = $('itDel');
  if (!b.dataset.arm) { b.dataset.arm = '1'; b.textContent = '한 번 더 누르면 삭제'; return; }
  if (REMOTE) {
    db('/api/items/' + editId, 'DELETE').then(async () => { $('ovItem').hidden = true; await reloadInventory(true); toast('품목을 삭제했어요 (기록은 남아요)'); })
      .catch(e => { $('itErr').textContent = e.message; });
    return;
  }
  state.items = state.items.filter(i => i.id !== editId);
  persist(); $('ovItem').hidden = true; renderAll(); toast('품목을 삭제했어요 (기록은 남아요)');
};
$('resetAll').onclick = function () {
  if (!this.dataset.arm) { this.dataset.arm = '1'; this.textContent = REMOTE ? '한 번 더 누르면 서버의 모든 재고·기록이 지워져요' : '한 번 더 누르면 모든 데이터가 지워져요'; return; }
  if (REMOTE) {
    db('/api/reset', 'POST').then(async () => { await reloadInventory(true); toast('서버 데이터를 샘플로 초기화했어요'); })
      .catch(e => toast(e.message)).finally(() => { this.dataset.arm = ''; this.textContent = '샘플 데이터로 초기화'; });
    return;
  }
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
$('dlStock').onclick = () => download(`재고현황_${dayKey()}.csv`, csv([['대분류', '품목', '규격', '원산지', '단위', '현재고', '입고가', '재고금액', '안전재고', '오늘실사', '바코드', '비고'],
  ...sorted().map(i => [i.cat, i.name, i.spec && isLot(i.spec) ? '\t' + i.spec : i.spec || '', i.origin, i.unit, r2(i.qty), +i.cost || 0, value(i), r2(i.min), countedToday(i) ? 'O' : '', (i.barcodes || []).join(' '), i.note || ''])]));
$('dlLog').onclick = () => download(`재고기록_${viewDate}.csv`, csv([['시간', '품목', '원산지', '구분', '변동', '처리후재고', '단위', '이력번호', '메모'],
  ...dayLogs().sort((a, b) => a.t - b.t).map(e => [hm(e.t), e.name, e.origin, KIND[e.kind], r2(e.delta), r2(e.after), e.unit, e.trace ? '\t' + e.trace : '', e.memo])]));

/* ---------- [5일차] 예전(브라우저) 데이터를 서버 DB로 옮기기 ---------- */
$('importBtn').onclick = async function () {
  let old = null; try { old = JSON.parse(localStorage.getItem(KEY)); } catch {}
  if (!old || !Array.isArray(old.items)) return;
  if (!this.dataset.arm) { this.dataset.arm = '1'; this.textContent = `한 번 더 누르면 서버 재고를 이 기기의 ${old.items.length}개 품목·${(old.logs || []).length}개 기록으로 바꿔요`; return; }
  try {
    const r = await db('/api/import', 'POST', { items: old.items, logs: old.logs || [] });
    try { localStorage.setItem(KEY + '-moved', localStorage.getItem(KEY)); localStorage.removeItem(KEY); } catch {}
    await reloadInventory(true); toast(`품목 ${r.items}개, 기록 ${r.logs}개를 서버로 옮겼어요`);
  } catch (e) { toast(e.message); }
  this.dataset.arm = ''; this.textContent = '이 기기에 있던 예전 재고를 서버로 옮기기';
};

/* ---------- [5일차 추가] 재고보고서 엑셀 불러오기 · 내려받기 ----------
   엑셀 읽기·합계 검산·DB 반영은 모두 서버(report.js, db.js)가 한다. 화면은 파일을 보내고 결과를 보여주기만. */
let rpFile = null;
const rpBox = $('rpBox');
const rpMsg = (html, cls = '') => { rpBox.innerHTML = `<div class="${cls}">${html}</div>`; };
async function sendReport(apply) {
  const qs = apply ? `?apply=1&removeMissing=${$('rpRemove').checked ? 1 : 0}` : '';
  const r = await fetch('/api/import-report' + qs, { method: 'POST', headers: { 'Content-Type': 'application/octet-stream', 'X-Access-Code': accessCode() }, body: rpFile });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || `서버 오류 (${r.status})`);
  return data;
}
const rpList = (arr, f) => arr.length ? `<ul class="rplist">${arr.map(f).join('')}</ul>` : '';
function showPlan(d) {
  const c = d.counts, ft = d.fileTotal, ok = ft ? Math.abs(ft.qty - d.file.qty) < 0.01 && ft.amount === d.file.amount : null;
  rpBox.innerHTML = `
    <div class="rpsum"><b>${esc(d.reportDate ? d.reportDate.replace(/-/g, '.') : '날짜 없음')}</b> 재고보고서 · ${d.file.count}개 품목 · 재고 합계 ${fmt(d.file.qty)} · 금액 ${won(d.file.amount)}</div>
    ${ft ? `<div class="${ok ? 'okline' : 'warnline'}">${ok ? '✅ 엑셀 맨 아래 총계와 똑같아요' : '⚠ 엑셀 총계와 달라요'} (총계 ${fmt(ft.qty)} · ${won(ft.amount)})</div>` : ''}
    <div class="rpcounts"><span>새 품목 <b>${c.add}</b></span><span>수량 바뀜 <b>${c.qtyChange}</b></span><span>정보만 바뀜 <b>${c.change - c.qtyChange}</b></span><span>그대로 <b>${c.same}</b></span><span>보고서에 없음 <b>${c.missing}</b></span></div>
    ${c.qtyChange ? '<p class="meta">수량이 바뀌는 품목</p>' + rpList(d.change, x => `<li>${esc(x.name)} ${x.spec ? '<small>' + esc(x.spec) + '</small>' : ''} : ${fmt(x.before)} → <b>${fmt(x.after)}</b>${esc(x.unit)}</li>`) : ''}
    ${c.missing ? '<p class="meta">앱에는 있는데 보고서에는 없는 품목</p>' + rpList(d.missing, x => `<li>${esc(x.name)} ${x.spec ? '<small>' + esc(x.spec) + '</small>' : ''} (${fmt(x.qty)}${esc(x.unit)})</li>`) : ''}
    ${d.warnings.length ? '<p class="meta">확인할 점</p>' + rpList(d.warnings.slice(0, 20), w => `<li>${esc(w)}</li>`) : ''}`;
  $('rpRemoveRow').hidden = !c.missing;
  $('rpApply').hidden = !(c.add || c.change || c.missing);
  if (!(c.add || c.change || c.missing)) rpBox.insertAdjacentHTML('beforeend', '<div class="okline">이미 모두 반영돼 있어요. 바꿀 것이 없어요.</div>');
}
$('rpFile').onchange = async e => {
  rpFile = e.target.files[0] || null; $('rpApply').hidden = true; $('rpRemoveRow').hidden = true;
  if (!rpFile) return;
  if (!REMOTE) { rpMsg('엑셀 반영은 서버(DB)가 켜져 있을 때만 쓸 수 있어요. <b>npm start</b>로 서버를 켜고 http://localhost:3000 으로 열어 주세요.', 'warnline'); return; }
  if (!/\.xlsx$/i.test(rpFile.name)) { rpMsg('.xlsx 엑셀 파일을 골라 주세요. (예전 .xls 파일은 엑셀에서 .xlsx로 다시 저장)', 'warnline'); return; }
  rpMsg('엑셀을 읽고 지금 재고와 맞춰 보는 중…');
  try { showPlan(await sendReport(false)); } catch (err) { rpMsg(esc(err.message), 'warnline'); }
};
$('rpApply').onclick = async function () {
  if (!rpFile) return;
  this.disabled = true;
  try {
    const d = await sendReport(true);
    await reloadInventory(true);
    rpMsg(`✅ 반영했어요 — 새 품목 ${d.counts.add}개, 수량 바뀜 ${d.counts.qtyChange}개${d.counts.removed ? `, 지운 품목 ${d.counts.removed}개` : ''}.<br>지금 앱 재고: ${d.db.count}개 품목 · 합계 ${fmt(d.db.qty)} · 금액 <b>${won(d.db.amount)}</b><br><span class="meta">바뀐 수량은 기록 탭에 '실사 · ${esc((d.reportDate || '').replace(/-/g, '.'))} 재고보고서 반영'으로 남았어요.</span>`, 'okline');
    this.hidden = true; $('rpRemoveRow').hidden = true; $('rpFile').value = ''; rpFile = null;
    toast('재고보고서를 반영했어요');
  } catch (err) { rpMsg(esc(err.message), 'warnline'); }
  finally { this.disabled = false; }
};
$('dlReport').onclick = async () => {
  if (!REMOTE) { toast('재고보고서 엑셀은 서버가 켜져 있을 때 만들 수 있어요. 재고 CSV를 써 주세요'); return; }
  try {
    const r = await fetch('/api/export-report', { headers: { 'X-Access-Code': accessCode() } });
    if (!r.ok) throw new Error((await r.json().catch(() => ({}))).error || `서버 오류 (${r.status})`);
    const a = document.createElement('a');
    a.href = URL.createObjectURL(await r.blob()); a.download = `재고보고서_${dayKey()}.xlsx`;
    document.body.appendChild(a); a.click(); setTimeout(() => { URL.revokeObjectURL(a.href); a.remove(); }, 500);
  } catch (e) { toast(e.message); }
};

/* ---------- 시작 ---------- */
document.addEventListener('keydown', e => { if (e.key === 'Escape') { $('ovMove').hidden = true; $('ovItem').hidden = true; } });
renderAll();
setBadge(false, '서버 연결을 확인하고 있어요.');
reloadInventory();
