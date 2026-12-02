// .env 에 키가 제대로 들어갔는지 확인하는 작은 프로그램 (3일차 실습 7~9와 같은 원리)
// 실행: npm run check   (= node check-env.js)
// 키 전체를 화면에 찍지 않고 앞 4글자만 보여줍니다.
// 4일차: .env가 있으면 읽고(내 컴퓨터), 없으면 이미 들어 있는 환경변수만 확인(Render)합니다.
import { readFileSync, existsSync } from 'node:fs';
const hasEnv = existsSync('.env');
if (hasEnv) for (const line of readFileSync('.env', 'utf8').split(/\r?\n/)) {
  const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
  if (m && !line.trim().startsWith('#') && process.env[m[1]] === undefined) process.env[m[1]] = m[2].trim().replace(/^(['"])(.*)\1$/, '$2');
}
console.log(hasEnv ? '\n.env 파일을 찾았어요.' : '\n.env 파일이 없어요. (.env.example을 복사해 .env로 이름을 바꾸세요. Render라면 정상이에요)');

const mask = v => (v ? `${v.slice(0, 4)}…(${v.length}글자)` : '없음');
const names = ['DATABASE_URL', 'OPENAI_API_KEY', 'OPENAI_MODEL', 'RESEND_API_KEY', 'MAIL_TO', 'ACCESS_CODE', 'PORT'];
// DATABASE_URL은 비밀번호가 들어 있어서 주소(호스트)만 보여준다
const dbShow = v => { if (!v) return '없음 → data/inventory.db (SQLite 파일)'; try { const u = new URL(v); return `${u.protocol}//${u.username}:****@${u.host}${u.pathname}` + (/YOUR-PASSWORD/i.test(v) ? '  ⚠ [YOUR-PASSWORD]를 아직 안 바꿨어요' : ''); } catch { return '형식 오류 — postgresql:// 로 시작하는 한 줄 전체를 붙여넣었는지 확인'; } };

console.log('읽은 값 (process.env)');
for (const n of names) {
  const v = process.env[n] || '';
  const shown = n === 'DATABASE_URL' ? dbShow(v) : n === 'ACCESS_CODE' ? (v ? `설정됨(${v.length}글자)` : '없음') : n.endsWith('_KEY') ? mask(v) : (v || '없음');
  console.log(`  ${n.padEnd(15)} ${shown}`);
}
const ready = !!process.env.OPENAI_API_KEY;
console.log(`\nAI 발주 도우미: ${ready ? '준비됨' : '키 필요'} / 메일 알림: ${process.env.RESEND_API_KEY && process.env.MAIL_TO ? '준비됨' : '키·받는 주소 필요'}\n`);
