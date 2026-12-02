// 정육 재고조사 앱 — Node.js 서버 (4일차 과제: GitHub → Render 배포판)
// 역할 1) public 폴더의 웹페이지(HTML·CSS·JS)를 보여준다. (내 컴퓨터: http://localhost:3000 / Render: https://○○.onrender.com)
// 역할 2) API 키가 필요한 외부 API(OpenAI, Resend)는 브라우저가 아니라 이 서버가 대신 부른다.
// 키는 어디에?  내 컴퓨터 = .env 파일 / Render = 대시보드의 Environment Variables (코드·GitHub에는 없음)
// 실행: npm start   (= node server.js) — .env 파일이 있으면 읽고, 없으면(Render) 그냥 넘어간다.
// 외부 패키지 없이 Node.js 기본 기능만 사용합니다 (Node.js 18 이상).

import http from 'node:http';
import { readFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { timingSafeEqual, createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.dirname(fileURLToPath(import.meta.url));
const PUBLIC_DIR = path.join(ROOT, 'public');

// [4일차] .env 읽기 — 3일차의 `node --env-file=.env`는 .env가 없으면 바로 멈춘다.
// Render에는 .env를 올리지 않으므로(GitHub에 없으니까), "있으면 읽고 없으면 넘어가기"로 바꿨다.
// 이미 들어 있는 환경변수(Render 대시보드에서 넣은 값)는 덮어쓰지 않는다.
function loadDotEnv(file = path.join(ROOT, '.env')) {
  if (!existsSync(file)) return false;
  for (const line of readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (!m || line.trim().startsWith('#')) continue;
    let v = m[2].trim();
    if ((v.startsWith('"') && v.endsWith('"')) || (v.startsWith("'") && v.endsWith("'"))) v = v.slice(1, -1);
    if (process.env[m[1]] === undefined) process.env[m[1]] = v;
  }
  return true;
}
const DOTENV = loadDotEnv();

const PORT = Number(process.env.PORT) || 3000;          // Render는 PORT를 직접 정해 준다(보통 10000)
const ON_RENDER = !!process.env.RENDER;                  // Render 서버 안에서는 RENDER=true 가 자동으로 들어 있다
const PUBLIC_URL = process.env.RENDER_EXTERNAL_URL || ''; // 예: https://meat-inventory.onrender.com
const ACCESS_CODE = process.env.ACCESS_CODE || '';       // (선택) 배포 후 아무나 AI·메일을 못 쓰게 하는 접속 코드

// .env 에서 읽어 오는 값들 (코드에는 키가 한 글자도 없음)
const OPENAI_API_KEY = process.env.OPENAI_API_KEY || '';
const OPENAI_MODEL = process.env.OPENAI_MODEL || 'gpt-5.4-mini';
const OPENAI_BASE_URL = process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1';
const RESEND_API_KEY = process.env.RESEND_API_KEY || '';
const RESEND_BASE_URL = process.env.RESEND_BASE_URL || 'https://api.resend.com';
const MAIL_TO = process.env.MAIL_TO || '';           // 받는 사람은 서버가 정한다 (아무에게나 보내지 못하게)
const MAIL_FROM = process.env.MAIL_FROM || '정육 재고조사 <onboarding@resend.dev>';

const TYPES = { '.html': 'text/html; charset=utf-8', '.css': 'text/css; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.json': 'application/json; charset=utf-8', '.png': 'image/png', '.ico': 'image/x-icon', '.svg': 'image/svg+xml' };

function sendJSON(res, status, obj) {
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store' });
  res.end(JSON.stringify(obj));
}

// 요청 본문(JSON) 읽기 — 너무 큰 요청은 거절
function readBody(req, limit = 100_000) {
  return new Promise((resolve, reject) => {
    let size = 0; const chunks = [];
    req.on('data', c => { size += c.length; if (size > limit) { reject(new Error('too_large')); req.destroy(); } else chunks.push(c); });
    req.on('end', () => { try { resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}')); } catch { reject(new Error('bad_json')); } });
    req.on('error', reject);
  });
}

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const clean = (s, n = 40) => String(s ?? '').replace(/[\r\n\t]/g, ' ').slice(0, n);
const num = v => (Number.isFinite(+v) ? Math.round(+v * 100) / 100 : 0);

// 브라우저가 보낸 재고 목록을 안전한 모양으로 정리
function cleanItems(list) {
  return (Array.isArray(list) ? list : []).slice(0, 100).map(i => ({
    name: clean(i.name, 30), cat: clean(i.cat, 10), origin: clean(i.origin, 10), unit: clean(i.unit, 6),
    qty: num(i.qty), min: num(i.min), counted: !!i.counted,
  }));
}

/* ---------- [4일차] 배포하면 생기는 걱정 막기 ----------
   인터넷에 올리면 주소만 알면 누구나 버튼을 누를 수 있다 → 내 API 키로 요금이 나간다.
   ① 접속 코드(ACCESS_CODE)를 정해 두면 코드를 아는 사람만 AI·메일 사용
   ② 같은 사람(IP)이 너무 자주 부르면 잠시 막기 (AI 10분에 10번, 메일 1시간에 3번)       */
const sha = s => createHash('sha256').update(String(s)).digest();
function codeOK(req) {
  if (!ACCESS_CODE) return true;
  return timingSafeEqual(sha(req.headers['x-access-code'] || ''), sha(ACCESS_CODE));
}
const hits = new Map();
function clientIP(req) {
  return String(req.headers['x-forwarded-for'] || '').split(',')[0].trim() || req.socket.remoteAddress || '?'; // Render는 실제 IP를 x-forwarded-for로 알려준다
}
function tooMany(req, kind, max, windowMs) {
  const key = kind + ':' + clientIP(req), now = Date.now();
  const list = (hits.get(key) || []).filter(t => now - t < windowMs);
  if (list.length >= max) { hits.set(key, list); return Math.ceil((windowMs - (now - list[0])) / 60000); }
  list.push(now); hits.set(key, list); return 0;
}
setInterval(() => { const now = Date.now(); for (const [k, v] of hits) if (!v.some(t => now - t < 3600_000)) hits.delete(k); }, 600_000).unref();
function guard(req, res, kind, max, windowMs) {
  if (!codeOK(req)) { sendJSON(res, 401, { error: '접속 코드가 맞지 않아요. 위 "서버 연결" 카드에 접속 코드를 입력하세요.' }); return false; }
  const wait = tooMany(req, kind, max, windowMs);
  if (wait) { sendJSON(res, 429, { error: `너무 자주 눌렀어요. 약 ${wait}분 뒤에 다시 시도하세요. (API 요금 보호)` }); return false; }
  return true;
}
const WHERE = () => (ON_RENDER ? 'Render 대시보드의 Environment Variables' : '.env 파일');

/* ---------- API 1: AI 발주 도우미 (OpenAI) ---------- */
async function handleAdvice(req, res) {
  if (!OPENAI_API_KEY) return sendJSON(res, 503, { error: `OPENAI_API_KEY가 없어요. ${WHERE()}에 키를 넣고 서버를 다시 시작(재배포)하세요.` });
  if (!guard(req, res, 'ai', 10, 600_000)) return;
  const body = await readBody(req);
  const items = cleanItems(body.items);
  if (!items.length) return sendJSON(res, 400, { error: '재고 품목이 없어요.' });
  const w = body.weather || {}, h = body.holiday || {};
  const lines = items.map(i => `- ${i.name} (${i.cat}, ${i.origin}): 현재 ${i.qty}${i.unit}, 안전재고 ${i.min}${i.unit}${i.qty < i.min ? ' ← 부족' : ''}`).join('\n');
  const context = [
    w.place ? `매장 날씨(${clean(w.place)}): 오늘 최고 ${num(w.max)}°C, 최저 ${num(w.min)}°C, 강수확률 ${num(w.rain)}%` : '날씨 정보 없음',
    h.name ? `다가오는 공휴일: ${clean(h.name)} (D-${num(h.dday)})` : '다가오는 공휴일 정보 없음',
  ].join('\n');
  const prompt = `당신은 동네 정육점의 재고 관리 도우미입니다. 아래 재고와 날씨·공휴일 정보를 보고, 사장님이 오늘 바로 쓸 수 있게 한국어로 짧게 답하세요.\n형식: ① 오늘 우선 입고할 품목 3개 이내(품목명, 권장 수량, 이유 한 줄) ② 줄여도 되는 품목 ③ 한 줄 요약. 숫자는 현재 재고와 안전재고를 근거로 하고, 모르는 것은 지어내지 마세요.\n\n[재고]\n${lines}\n\n[참고]\n${context}`;
  const r = await fetch(`${OPENAI_BASE_URL}/chat/completions`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${OPENAI_API_KEY}` }, // 키는 서버 → OpenAI 로만 이동
    body: JSON.stringify({ model: OPENAI_MODEL, messages: [{ role: 'user', content: prompt }], max_completion_tokens: 700 }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok || data.error) return sendJSON(res, 502, { error: 'OpenAI 오류: ' + clean(data.error?.message || r.status, 200) });
  sendJSON(res, 200, { text: data.choices?.[0]?.message?.content || '(빈 답변)', model: OPENAI_MODEL });
}

/* ---------- API 2: 재고 부족 메일 알림 (Resend) ---------- */
async function handleAlertMail(req, res) {
  if (!RESEND_API_KEY || !MAIL_TO) return sendJSON(res, 503, { error: `RESEND_API_KEY 또는 MAIL_TO가 없어요. ${WHERE()}에 넣어 주세요.` });
  if (!guard(req, res, 'mail', 3, 3600_000)) return;
  const body = await readBody(req);
  const low = cleanItems(body.items).filter(i => i.min > 0 && i.qty < i.min);
  if (!low.length) return sendJSON(res, 400, { error: '안전재고보다 부족한 품목이 없어요.' });
  const today = new Date().toLocaleDateString('ko-KR', { timeZone: 'Asia/Seoul' });
  const rows = low.map(i => `<tr><td style="padding:6px 10px;border:1px solid #ddd">${esc(i.name)}</td><td style="padding:6px 10px;border:1px solid #ddd">${esc(i.origin)}</td><td style="padding:6px 10px;border:1px solid #ddd;text-align:right;color:#b45309"><b>${i.qty}${esc(i.unit)}</b></td><td style="padding:6px 10px;border:1px solid #ddd;text-align:right">${i.min}${esc(i.unit)}</td></tr>`).join('');
  const html = `<div style="font-family:sans-serif"><h2 style="color:#a51f28">정육 재고조사 — 안전재고 부족 알림</h2><p>${esc(today)} 기준, 아래 ${low.length}개 품목이 안전재고보다 적어요.</p><table style="border-collapse:collapse"><tr style="background:#f6ece9"><th style="padding:6px 10px;border:1px solid #ddd">품목</th><th style="padding:6px 10px;border:1px solid #ddd">원산지</th><th style="padding:6px 10px;border:1px solid #ddd">현재</th><th style="padding:6px 10px;border:1px solid #ddd">안전재고</th></tr>${rows}</table></div>`;
  const r = await fetch(`${RESEND_BASE_URL}/emails`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${RESEND_API_KEY}` },
    body: JSON.stringify({ from: MAIL_FROM, to: [MAIL_TO], subject: `[재고 부족] ${low.length}개 품목 확인 필요 (${today})`, html }),
  });
  const data = await r.json().catch(() => ({}));
  if (!r.ok) return sendJSON(res, 502, { error: 'Resend 오류: ' + clean(data.message || data.error || r.status, 200) });
  const masked = MAIL_TO.replace(/^(.{2}).*(@.*)$/, '$1***$2'); // 받는 주소도 일부만 보여줌
  sendJSON(res, 200, { ok: true, to: masked, count: low.length });
}

/* ---------- 정적 파일 (웹페이지) ---------- */
async function serveStatic(req, res) {
  let urlPath;
  try { urlPath = decodeURIComponent(new URL(req.url, 'http://x').pathname); }
  catch { res.writeHead(400, { 'Content-Type': 'text/plain; charset=utf-8' }); return res.end('잘못된 주소예요.'); }
  const file = path.normalize(path.join(PUBLIC_DIR, urlPath === '/' ? 'index.html' : urlPath));
  // public 폴더 밖은 못 보게. 끝에 '/'(path.sep)까지 붙여 비교해야 이름이 public으로 시작하는 옆 폴더(public-old 등)도 막힌다
  if (!file.startsWith(PUBLIC_DIR + path.sep)) { res.writeHead(403); return res.end('Forbidden'); }
  try {
    const buf = await readFile(file);
    res.writeHead(200, { 'Content-Type': TYPES[path.extname(file)] || 'application/octet-stream', 'X-Content-Type-Options': 'nosniff' });
    res.end(buf);
  } catch { res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' }); res.end('없는 파일이에요.'); }
}

const server = http.createServer(async (req, res) => {
  try {
    if (req.url === '/healthz') return sendJSON(res, 200, { ok: true }); // Render가 "서버 살아 있니?" 확인하는 주소
    if (req.url === '/api/status' && req.method === 'GET')
      return sendJSON(res, 200, { ai: !!OPENAI_API_KEY, mail: !!(RESEND_API_KEY && MAIL_TO), model: OPENAI_MODEL, // 키 '있음/없음'만 알려줌
        where: ON_RENDER ? 'render' : 'local', keySource: ON_RENDER ? 'Render 환경변수' : (DOTENV ? '.env 파일' : '환경변수'), needCode: !!ACCESS_CODE,
        version: '4.0.0' });
    if (req.url === '/api/advice' && req.method === 'POST') return await handleAdvice(req, res);
    if (req.url === '/api/alert-mail' && req.method === 'POST') return await handleAlertMail(req, res);
    if (req.url.startsWith('/api/')) return sendJSON(res, 404, { error: '없는 API예요.' });
    if (req.method !== 'GET') { res.writeHead(405); return res.end(); }
    return await serveStatic(req, res);
  } catch (e) {
    const msg = e.message === 'too_large' ? '요청이 너무 커요.' : e.message === 'bad_json' ? '요청 형식이 잘못됐어요.' : '서버에서 처리하지 못했어요. 인터넷 연결을 확인해 주세요.';
    if (!res.headersSent) sendJSON(res, 500, { error: msg });
  }
});

// Render 같은 클라우드에서는 바깥에서 들어오는 연결을 받아야 하므로 0.0.0.0 으로 연다.
server.listen(PORT, '0.0.0.0', () => {
  console.log(`\n정육 재고조사 서버가 켜졌어요 → ${PUBLIC_URL || `http://localhost:${PORT}`}`);
  console.log(`실행 위치: ${ON_RENDER ? 'Render (인터넷에 배포됨)' : '내 컴퓨터'} / 키 읽은 곳: ${ON_RENDER ? 'Render 환경변수' : DOTENV ? '.env 파일' : '없음(.env 파일이 없어요)'}`);
  console.log(`AI 발주 도우미: ${OPENAI_API_KEY ? '사용 가능' : `꺼짐 (${WHERE()}에 OPENAI_API_KEY 필요)`}`);
  console.log(`재고 부족 메일: ${RESEND_API_KEY && MAIL_TO ? '사용 가능' : `꺼짐 (${WHERE()}에 RESEND_API_KEY, MAIL_TO 필요)`}`);
  console.log(`접속 코드: ${ACCESS_CODE ? '사용 중' : '없음 (배포했다면 ACCESS_CODE를 정해 두는 것을 추천)'}`);
  if (!ON_RENDER) console.log('끄려면 이 창에서 Ctrl + C\n');
});
