// .env 파일 읽기 (4일차부터 사용) — 서버(server.js)와 스킬 스크립트(scripts/*.mjs)가 같이 쓴다.
// 있으면 읽고, 없으면(Render) 넘어간다. 이미 들어 있는 환경변수는 덮어쓰지 않는다.
import { readFileSync, existsSync } from 'node:fs';
export function loadDotEnv(file) {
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
