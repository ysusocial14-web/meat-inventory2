// 2일차 과제: 외부 API로 재고조사 앱에 기능 더하기
// 1) Open-Meteo  : 매장 위치 → 위·경도(Geocoding API) → 현재 날씨·7일 예보(Forecast API) → 판매 힌트
// 2) Nager.Date  : 한국 공휴일 → 다가오는 공휴일 D-day와 입고 계획 알림
// 3) Frankfurter : 달러·호주달러 → 원화 환율 → 수입육 원가 참고
// 세 API 모두 무료이고 API 키가 필요 없어서, 키가 노출될 걱정 없이 정적 웹페이지에서 바로 부를 수 있습니다.

const API = {
  geo: 'https://geocoding-api.open-meteo.com/v1/search',
  wx: 'https://api.open-meteo.com/v1/forecast',
  hol: 'https://date.nager.at/api/v3/PublicHolidays',
  fx2: 'https://api.frankfurter.dev/v2/rate',
  fx1: 'https://api.frankfurter.dev/v1/latest',
};
const CACHE_KEY = 'meat-inventory-api-v1';
let cache = {};
try { cache = JSON.parse(localStorage.getItem(CACHE_KEY)) || {}; } catch (e) { cache = {}; }
const saveCache = () => { try { localStorage.setItem(CACHE_KEY, JSON.stringify(cache)); } catch (e) {} };

// 공통: 시간 제한이 있는 fetch → JSON
async function getJSON(url, ms = 10000) {
  const ctl = new AbortController();
  const timer = setTimeout(() => ctl.abort(), ms);
  try {
    const res = await fetch(url, { signal: ctl.signal });
    if (!res.ok) throw new Error('HTTP ' + res.status);
    return await res.json();
  } finally { clearTimeout(timer); }
}
const ago = t => {
  const m = Math.round((Date.now() - t) / 60000);
  return m < 1 ? '방금' : m < 60 ? `${m}분 전` : m < 1440 ? `${Math.round(m / 60)}시간 전` : `${Math.round(m / 1440)}일 전`;
};
const WD = '일월화수목금토';
const parseDay = s => { const [y, m, d] = s.split('-').map(Number); return new Date(y, m - 1, d); };
const dday = s => Math.round((parseDay(s) - parseDay(dayKey())) / 86400000);

// WMO 날씨 코드 → 아이콘·설명
function wmo(c) {
  if (c === 0) return ['☀️', '맑음'];
  if (c <= 2) return ['🌤', '구름 조금'];
  if (c === 3) return ['☁️', '흐림'];
  if (c <= 48) return ['🌫', '안개'];
  if (c <= 57) return ['🌦', '이슬비'];
  if (c <= 67) return ['🌧', '비'];
  if (c <= 77) return ['🌨', '눈'];
  if (c <= 82) return ['🌧', '소나기'];
  if (c <= 86) return ['🌨', '눈 소나기'];
  return ['⛈', '뇌우'];
}

// 재고와 연결: 품목 이름에 들어간 단어로 용도 분류
const GRILL = ['삼겹', '목살', '갈비', '차돌', '등심'];
const SOUP = ['국거리', '불고기', '주물럭', '찌개'];
const pick = keys => state.items.filter(i => keys.some(k => i.name.includes(k)));
const stockText = arr => arr.slice(0, 4).map(i => `${esc(i.name)} ${fmt(i.qty)}${esc(i.unit)}${isLow(i) ? ' ⚠' : ''}`).join(', ');

/* ---------- 1. 날씨 (Open-Meteo) ---------- */
let wxWarn = '';
async function loadWeather(place) {
  const box = $('wxBox');
  box.innerHTML = '<div class="empty">날씨를 불러오는 중…</div>';
  try {
    // ① Geocoding API: 지명 → 위·경도
    const g = await getJSON(`${API.geo}?name=${encodeURIComponent(place)}&count=1&language=ko&countryCode=KR&format=json`);
    const r = g.results && g.results[0];
    if (!r) { box.innerHTML = `<div class="empty">'${esc(place)}' 위치를 찾지 못했어요. 시·군 이름으로 다시 입력해 주세요.</div>`; return; }
    // ② Forecast API: 위·경도 → 현재 날씨 + 7일 예보
    const q = new URLSearchParams({
      latitude: r.latitude, longitude: r.longitude,
      current: 'temperature_2m,relative_humidity_2m,weather_code',
      daily: 'weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max',
      timezone: 'Asia/Seoul', forecast_days: 7,
    });
    const w = await getJSON(`${API.wx}?${q}`);
    cache.wx = { place, label: [r.name, r.admin1].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join(', '), data: w, at: Date.now() };
    wxWarn = ''; saveCache(); renderWeather(); renderStrip();
  } catch (e) {
    if (cache.wx) { wxWarn = '인터넷 연결을 확인해 주세요. 마지막으로 받은 정보예요.'; renderWeather(); }
    else box.innerHTML = '<div class="empty">날씨를 불러오지 못했어요. 인터넷 연결을 확인해 주세요.</div>';
  }
}

function weatherHints(w) {
  const d = w.daily, mx = d.temperature_2m_max[0], mn = d.temperature_2m_min[0], rain = d.precipitation_probability_max[0] ?? 0;
  const out = [];
  if (mx >= 25) out.push(`<b>더운 날씨(최고 ${Math.round(mx)}°)</b> — 구이용 수요가 늘어요. 쇼케이스 냉장 온도도 점검하세요. 재고: ${stockText(pick(GRILL)) || '해당 품목 없음'}`);
  else if (mx <= 5) out.push(`<b>추운 날씨(최고 ${Math.round(mx)}°)</b> — 국거리·찌개용 수요가 늘어요. 재고: ${stockText(pick(SOUP)) || '해당 품목 없음'}`);
  if (rain >= 60) out.push(`<b>비 예보(강수확률 ${rain}%)</b> — 방문 손님이 줄 수 있어요. 오늘 입고량을 조절하세요.`);
  const wk = new Date().getDay();
  if (wk === 4 || wk === 5) out.push(`<b>주말 앞</b> — 구이용·양념육을 넉넉히 준비하세요. 재고: ${stockText(pick(GRILL)) || '해당 품목 없음'}`);
  if (!out.length) out.push(`오늘은 기온(${Math.round(mn)}~${Math.round(mx)}°)이 무난해요. 평소대로 진행하세요.`);
  return out;
}

function renderWeather() {
  const c = cache.wx; if (!c) return;
  const warn = wxWarn;
  const w = c.data, cur = w.current, d = w.daily, [ic, desc] = wmo(cur.weather_code);
  const hol = new Set(((cache.hol && cache.hol.data) || []).map(h => h.date));
  $('loc').value = c.place;
  $('wxBox').innerHTML = `
    ${warn ? `<div class="hint">${warn}</div>` : ''}
    <div class="now"><span class="ic">${ic}</span><span class="t">${Math.round(cur.temperature_2m)}°</span>
      <span><b>${esc(c.label)}</b><br><span class="meta">${desc} · 습도 ${cur.relative_humidity_2m}%</span></span></div>
    ${weatherHints(w).map(h => `<div class="hint">${h}</div>`).join('')}
    <div class="days">${d.time.map((t, i) => {
      const dt = parseDay(t), [di] = wmo(d.weather_code[i]);
      return `<div class="day ${hol.has(t) ? 'hol' : ''}" title="${hol.has(t) ? '공휴일' : ''}"><span class="dn">${i ? WD[dt.getDay()] : '오늘'}</span>
        <span class="ic">${di}</span><span class="mx">${Math.round(d.temperature_2m_max[i])}°</span> <span class="mn">${Math.round(d.temperature_2m_min[i])}°</span>
        <span class="meta" style="display:block">☔${d.precipitation_probability_max[i] ?? 0}%</span></div>`;
    }).join('')}</div>
    <div class="when">${ago(c.at)} 받음 · 주황 테두리 = 공휴일</div>`;
}

/* ---------- 2. 공휴일 (Nager.Date) ---------- */
async function loadHolidays() {
  const y = new Date().getFullYear();
  try {
    // 연말에는 다음 해 공휴일도 필요해서 올해·내년을 함께 받습니다
    const [a, b] = await Promise.all([getJSON(`${API.hol}/${y}/KR`), getJSON(`${API.hol}/${y + 1}/KR`)]);
    const seen = new Set();
    cache.hol = { data: [...a, ...b].filter(h => !seen.has(h.date) && seen.add(h.date)).map(h => ({ date: h.date, name: h.localName || h.name })), at: Date.now() };
    saveCache(); renderHolidays();
  } catch (e) {
    if (cache.hol) renderHolidays('인터넷 연결을 확인해 주세요. 마지막으로 받은 정보예요.');
    else $('holBox').innerHTML = '<div class="empty">공휴일을 불러오지 못했어요.</div>';
  }
  renderStrip(); if (cache.wx) renderWeather();
}
const nextHolidays = () => ((cache.hol && cache.hol.data) || []).filter(h => dday(h.date) >= 0).sort((a, b) => a.date.localeCompare(b.date));

function renderHolidays(warn) {
  const list = nextHolidays().slice(0, 4);
  if (!list.length) { $('holBox').innerHTML = '<div class="empty">다가오는 공휴일 정보가 없어요.</div>'; return; }
  const n = list[0], dn = dday(n.date), dt = parseDay(n.date);
  const plan = new Date(dt); plan.setDate(plan.getDate() - 2);
  $('holBox').innerHTML = `
    ${warn ? `<div class="hint">${warn}</div>` : ''}
    <div class="hint">${dn === 0 ? `<b>오늘은 ${esc(n.name)}</b>이에요.` : `<b>${esc(n.name)} D-${dn}</b> — 공휴일 전날은 수요가 늘고 거래처가 쉴 수 있어요. <b>${plan.getMonth() + 1}월 ${plan.getDate()}일(${WD[plan.getDay()]})</b>까지 입고 계획을 세우세요.`}</div>
    <div class="hlist">${list.map(h => { const d = parseDay(h.date); return `<div class="hrow"><span>${d.getMonth() + 1}월 ${d.getDate()}일(${WD[d.getDay()]}) ${esc(h.name)}</span><span class="dd">${dday(h.date) ? 'D-' + dday(h.date) : '오늘'}</span></div>`; }).join('')}</div>
    <div class="when">${ago(cache.hol.at)} 받음</div>`;
}

/* ---------- 3. 환율 (Frankfurter) ---------- */
async function rate(base) {
  try { const d = await getJSON(`${API.fx2}/${base}/KRW`); if (d && d.rate) return { rate: +d.rate, date: d.date || '' }; } catch (e) {}
  const d = await getJSON(`${API.fx1}?base=${base}&symbols=KRW`); // v2가 안 되면 v1으로 한 번 더
  return { rate: +d.rates.KRW, date: d.date || '' };
}
async function loadFx() {
  try {
    const [usd, aud] = await Promise.all([rate('USD'), rate('AUD')]);
    const prev = cache.fx && cache.fx.data;
    cache.fx = { data: { USD: usd, AUD: aud }, prev: prev || null, at: Date.now() };
    saveCache(); renderFx();
  } catch (e) {
    if (cache.fx) renderFx('인터넷 연결을 확인해 주세요. 마지막으로 받은 정보예요.');
    else $('fxBox').innerHTML = '<div class="empty">환율을 불러오지 못했어요.</div>';
  }
  renderStrip();
}
function renderFx(warn) {
  const f = cache.fx; if (!f) return;
  const imp = state.items.filter(i => i.origin === '수입산');
  const cell = (code, label) => {
    const v = f.data[code].rate, p = f.prev && f.prev[code] && f.prev[code].rate, diff = p ? v - p : 0;
    return `<div class="fxc"><div class="meta">${label}</div><div class="v">${v.toLocaleString('ko-KR', { maximumFractionDigits: 1 })}원</div>
      <div class="meta">${p ? `지난 조회 대비 <span class="${diff > 0 ? 'up' : diff < 0 ? 'down' : ''}">${diff > 0 ? '▲' : diff < 0 ? '▼' : '−'} ${Math.abs(diff).toFixed(1)}원</span>` : '처음 조회'}${f.data[code].date ? ' · ' + esc(f.data[code].date) + ' 기준' : ''}</div></div>`;
  };
  $('fxBox').innerHTML = `
    ${warn ? `<div class="hint">${warn}</div>` : ''}
    <div class="fx">${cell('USD', '🇺🇸 미국 달러 (1 USD)')}${cell('AUD', '🇦🇺 호주 달러 (1 AUD)')}</div>
    <div class="hint">수입산 품목 ${imp.length}개(${imp.map(i => esc(i.name)).join(', ') || '없음'})는 주로 미국·호주산이에요. 환율이 오르면 다음 입고 단가가 오를 수 있어요.</div>
    <div class="when">${ago(f.at)} 받음 · 유럽중앙은행 등 공식 기준환율(실제 거래 환율과 다를 수 있음)</div>`;
}

/* ---------- 재고 탭 상단 요약 띠 ---------- */
function renderStrip() {
  const parts = [];
  if (cache.wx) { const w = cache.wx.data; parts.push(`${wmo(w.current.weather_code)[0]} <b>${esc(cache.wx.place)} ${Math.round(w.current.temperature_2m)}°</b> (최고 ${Math.round(w.daily.temperature_2m_max[0])}°)`); }
  const n = nextHolidays()[0]; if (n) parts.push(`🗓 <b>${esc(n.name)}</b> ${dday(n.date) ? 'D-' + dday(n.date) : '오늘'}`);
  if (cache.fx) parts.push(`💱 <b>$1 = ${Math.round(cache.fx.data.USD.rate).toLocaleString('ko-KR')}원</b>`);
  $('strip').innerHTML = parts.length ? parts.join(' · ') + ' <span class="meta">› 자세히</span>' : '외부 정보(날씨·공휴일·환율)를 보려면 누르세요 ›';
}

/* ---------- 연결 ---------- */
$('strip').onclick = () => document.querySelector('nav.tabs button[data-v=info]').click();
$('locForm').onsubmit = e => { e.preventDefault(); const v = $('loc').value.trim(); if (v) loadWeather(v); };
$('refreshAll').onclick = () => { loadWeather((cache.wx && cache.wx.place) || $('loc').value.trim() || '서울'); loadHolidays(); loadFx(); };
// 재고가 바뀌면 힌트 속 재고 수량도 다시 그리기
const _renderAll = renderAll;
renderAll = () => { _renderAll(); if (cache.wx) renderWeather(); if (cache.fx) renderFx(); };

// 시작: 저장된 정보 먼저 보여주고, 새로 받아오기
if (cache.wx) renderWeather(); if (cache.hol) renderHolidays(); if (cache.fx) renderFx(); renderStrip();
loadWeather((cache.wx && cache.wx.place) || '서울');
loadHolidays();
loadFx();
