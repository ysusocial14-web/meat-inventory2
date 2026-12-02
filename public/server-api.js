// 3일차 과제: API 키가 필요한 기능은 브라우저가 직접 부르지 않고, 내 Node.js 서버(/api/...)에 부탁한다.
// 이 파일에는 API 키가 한 글자도 없다. F12 → 네트워크 탭을 봐도 /api/advice 요청에는 키가 없다.
// 4일차: Render에 배포해도 이 파일은 그대로. 주소만 localhost → ○○.onrender.com 으로 바뀐다.
//        서버가 접속 코드를 요구하면(ACCESS_CODE) 입력칸을 보여 주고, 요청할 때 함께 보낸다.

const onServer = location.protocol === 'http:' || location.protocol === 'https:';
let srv = { ai: false, mail: false };
const CODE_KEY = 'meat-inventory-access-code';
const getCode = () => { try { return sessionStorage.getItem(CODE_KEY) || ''; } catch { return ''; } };
const setCode = v => { try { sessionStorage.setItem(CODE_KEY, v); } catch {} };

async function postJSON(url, body) {
  const headers = { 'Content-Type': 'application/json' };
  if (srv.needCode) headers['X-Access-Code'] = getCode(); // 접속 코드는 이 탭을 닫으면 지워짐(sessionStorage)
  const r = await fetch(url, { method: 'POST', headers, body: JSON.stringify(body) });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) throw new Error(data.error || ('HTTP ' + r.status));
  return data;
}

// 서버에 보낼 재고 요약 (이름·수량만, 개인정보 없음)
const itemsForServer = () => state.items.map(i => ({ name: i.name, cat: i.cat, origin: i.origin, unit: i.unit, qty: i.qty, min: i.min, counted: countedToday(i) }));
function contextForServer() {
  const out = {};
  if (typeof cache !== 'undefined' && cache.wx) {
    const d = cache.wx.data.daily;
    out.weather = { place: cache.wx.place, max: d.temperature_2m_max[0], min: d.temperature_2m_min[0], rain: d.precipitation_probability_max[0] ?? 0 };
  }
  const h = typeof nextHolidays === 'function' ? nextHolidays()[0] : null;
  if (h) out.holiday = { name: h.name, dday: dday(h.date) };
  return out;
}

function renderServerStatus(err) {
  const box = $('srvBox');
  if (!onServer) {
    box.innerHTML = `<div class="guide">지금은 파일을 더블클릭해서 연 상태예요(주소가 <code>file://</code>). AI 발주 도우미와 메일 알림은 <b>서버</b>가 있어야 동작해요.<br>
      ① 이 폴더에서 터미널(PowerShell)을 열고 <code>npm start</code> 입력 → ② 브라우저에서 <code>http://localhost:3000</code> 접속</div>`;
    $('aiBtn').disabled = $('mailBtn').disabled = true; return;
  }
  if (err) { box.innerHTML = `<div class="guide">서버와 연결하지 못했어요. 내 컴퓨터라면 터미널에서 <code>npm start</code>가 켜져 있는지, Render·Vercel이라면 대시보드의 Logs를 확인하세요.</div>`; $('aiBtn').disabled = $('mailBtn').disabled = true; return; }
  const deployed = srv.where === 'render' || srv.where === 'vercel';
  const hostName = srv.where === 'vercel' ? 'Vercel' : 'Render';
  const envName = deployed ? hostName + ' 환경변수' : '.env';
  box.innerHTML = `<div class="hrow"><span>실행 위치</span><span class="${deployed ? 'ok' : 'off'}">${deployed ? `🌐 ${hostName} (인터넷에 배포됨)` : '💻 내 컴퓨터 (localhost)'}</span></div>
    <div class="hrow" style="margin-top:6px"><span>내 서버</span><span class="ok">연결됨 (${esc(location.host)})</span></div>
    <div class="hrow" style="margin-top:6px"><span>데이터베이스</span><span class="${srv.db && !srv.dbTemp ? 'ok' : 'off'}">${srv.db ? esc(srv.db) : '연결 안 됨 — ' + esc(srv.dbError || '')}</span></div>
    <div class="hrow" style="margin-top:6px"><span>OpenAI API 키</span><span class="${srv.ai ? 'ok' : 'off'}">${srv.ai ? '서버에 있음 (브라우저엔 없음)' : `없음 — ${envName}에 OPENAI_API_KEY 필요`}</span></div>
    <div class="hrow" style="margin-top:6px"><span>Resend API 키 · 받는 주소</span><span class="${srv.mail ? 'ok' : 'off'}">${srv.mail ? '서버에 있음 (브라우저엔 없음)' : `없음 — ${envName}에 RESEND_API_KEY, MAIL_TO 필요`}</span></div>
    ${srv.needCode ? `<div class="row" style="margin-top:8px"><input id="codeIn" type="password" placeholder="접속 코드 입력 (사장님께 받은 코드)" value="${esc(getCode())}" style="flex:1"><button class="btn ghost" id="codeBtn">저장</button></div>` : ''}
    <div class="when">키 값은 서버(${esc(srv.keySource || '.env')})에만 있고 이 화면에는 '있음/없음'만 표시돼요.${srv.where === 'render' ? ' 무료 Render는 15분 동안 아무도 안 쓰면 잠들어서, 처음 열 때 30초~1분 걸릴 수 있어요.' : ''}</div>`;
  if (srv.needCode) $('codeBtn').onclick = () => { setCode($('codeIn').value.trim()); $('codeBtn').textContent = '저장됨'; window.reloadInventory?.(); };
  $('aiBtn').disabled = !srv.ai; $('mailBtn').disabled = !srv.mail;
}

async function checkServer() {
  if (!onServer) return renderServerStatus();
  try { const r = await fetch('/api/status'); srv = await r.json(); renderServerStatus(); }
  catch (e) { renderServerStatus(true); }
}

$('aiBtn').onclick = async () => {
  const b = $('aiBtn'); b.disabled = true; b.textContent = 'AI가 생각하는 중…';
  $('aiBox').innerHTML = '';
  try {
    const d = await postJSON('/api/advice', { items: itemsForServer(), ...contextForServer() });
    $('aiBox').innerHTML = `<div class="ai">${esc(d.text)}</div><div class="when">${esc(d.model)} · 방금 받음 · AI 추천은 참고용이에요. 실제 입고량은 직접 판단하세요.</div>`;
  } catch (e) { $('aiBox').innerHTML = `<div class="hint">${esc(e.message)}</div>`; }
  finally { b.disabled = !srv.ai; b.textContent = '오늘 발주 추천 받기'; }
};

$('mailBtn').onclick = async () => {
  const low = state.items.filter(isLow);
  if (!low.length) { $('mailBox').innerHTML = '<div class="hint">안전재고보다 부족한 품목이 없어요. 보낼 내용이 없어요.</div>'; return; }
  const b = $('mailBtn'); b.disabled = true; b.textContent = '보내는 중…';
  try {
    const d = await postJSON('/api/alert-mail', { items: itemsForServer() });
    $('mailBox').innerHTML = `<div class="hint">✅ ${d.count}개 품목을 <b>${esc(d.to)}</b> 로 보냈어요.</div>`;
  } catch (e) { $('mailBox').innerHTML = `<div class="hint">${esc(e.message)}</div>`; }
  finally { b.disabled = !srv.mail; b.textContent = '부족 품목 메일 보내기'; }
};

checkServer();
