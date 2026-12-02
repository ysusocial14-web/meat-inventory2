// 정육 재고조사 앱 — 데이터베이스 담당 (5일차 과제)
//
// 4일차까지는 재고가 "각자의 브라우저(localStorage)"에만 있었다.
//   → 노트북에서 입력한 재고가 휴대폰에 안 보이고, 브라우저 기록을 지우면 사라졌다.
// 5일차: 재고를 서버 쪽 데이터베이스에 저장한다. 어느 기기에서 열어도 같은 재고가 보인다.
//
// 어떤 데이터베이스를 쓰나?
//   - DATABASE_URL 이 있으면  → Supabase(PostgreSQL)  ← Render에 배포할 때 (강의 실습 7·8)
//   - DATABASE_URL 이 없으면  → data/inventory.db 파일(SQLite) ← 내 노트북에서 연습할 때 (강의 실습 4~6)
//   Render 무료 서버는 다시 배포할 때마다 파일이 지워지므로, 배포 때는 꼭 Supabase를 쓴다.
//
// SQL은 두 데이터베이스에서 똑같이 쓰고(물음표 ? 자리표시), Postgres일 때만 $1, $2 … 로 바꿔 보낸다.
//
// [5일차 추가] 가게의 "재고보고서" 엑셀을 그대로 넣을 수 있게 품목에 칸을 더했다.
//   규격(spec: 이력번호·원산지 메모) · 입고가(cost, 원/단위) · 등록일자(reg_date) · 비고(note)
//   같은 품명이라도 규격(이력번호)이 다르면 다른 품목으로 본다 → 고유키 = 품명 + 원산지 + 규격

import path from 'node:path';
import os from 'node:os';
import { mkdirSync } from 'node:fs';
import { totals } from './report.js';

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

const r2 = n => Math.round((+n || 0) * 100) / 100;
export class AppError extends Error { constructor(status, msg) { super(msg); this.status = status; } }

/* ---------- 1) 연결 만들기: Postgres 또는 SQLite ---------- */
async function connect(root) {
  const url = process.env.DATABASE_URL || '';
  if (url) {
    const { default: pg } = await import('pg');
    const local = /@(localhost|127\.0\.0\.1)[:/]/.test(url) || /host=\/|@\//.test(url);
    // Supabase는 암호화(SSL) 연결을 쓴다. 내 컴퓨터의 연습용 Postgres는 SSL 없이.
    const pool = new pg.Pool({ connectionString: url, ssl: local ? false : { rejectUnauthorized: false }, max: 5 });
    const toPg = sql => { let i = 0; return sql.replace(/\?/g, () => '$' + (++i)); };
    const wrap = c => ({
      all: async (sql, p = []) => (await c.query(toPg(sql), p)).rows,
      get: async (sql, p = []) => (await c.query(toPg(sql), p)).rows[0],
      run: async (sql, p = []) => { await c.query(toPg(sql), p); },
    });
    await pool.query('select 1');
    return {
      kind: 'postgres', label: /supabase/.test(url) ? 'Supabase (PostgreSQL)' : 'PostgreSQL',
      ...wrap(pool),
      // 트랜잭션: 여러 SQL을 "한 덩어리"로 — 중간에 실패하면 전부 취소(ROLLBACK)
      async tx(fn) {
        const c = await pool.connect();
        try { await c.query('BEGIN'); const out = await fn(wrap(c)); await c.query('COMMIT'); return out; }
        catch (e) { await c.query('ROLLBACK').catch(() => {}); throw e; }
        finally { c.release(); }
      },
      lockItem: 'FOR UPDATE', // 같은 품목을 동시에 고치려는 다른 요청은 앞 요청이 끝날 때까지 기다림
      idType: 'BIGSERIAL PRIMARY KEY', real: 'DOUBLE PRECISION',
      close: () => pool.end(),
    };
  }
  const { DatabaseSync } = await import('node:sqlite'); // Node.js 22.13 이상에 들어 있는 SQLite (강의 실습 4)
  // Vercel 서버는 프로젝트 폴더에 파일을 쓸 수 없어서 임시 폴더(/tmp)에 만든다 → 잠시 뒤 사라짐. Vercel에서는 DATABASE_URL 필수!
  const temporary = !!process.env.VERCEL && !process.env.SQLITE_FILE;
  const dir = temporary ? os.tmpdir() : path.join(root, 'data'); mkdirSync(dir, { recursive: true });
  const file = process.env.SQLITE_FILE || path.join(dir, 'inventory.db');
  const db = new DatabaseSync(file);
  db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;');
  const api = {
    all: async (sql, p = []) => db.prepare(sql).all(...p),
    get: async (sql, p = []) => db.prepare(sql).get(...p),
    run: async (sql, p = []) => { db.prepare(sql).run(...p); },
  };
  let chain = Promise.resolve();
  return {
    kind: 'sqlite', temporary, ...api,
    label: temporary ? '임시 SQLite (Vercel — 곧 지워져요! Vercel 환경변수에 DATABASE_URL 필요)' : `SQLite 파일 (${path.relative(root, file) || file})`,
    // SQLite는 한 번에 한 트랜잭션만: 앞 작업이 끝나야 다음 작업이 시작되게 줄을 세운다
    tx(fn) {
      const run = async () => {
        db.exec('BEGIN IMMEDIATE');
        try { const out = await fn(api); db.exec('COMMIT'); return out; }
        catch (e) { try { db.exec('ROLLBACK'); } catch {} throw e; }
      };
      const p = chain.then(run, run); chain = p.catch(() => {}); return p;
    },
    lockItem: '', idType: 'INTEGER PRIMARY KEY AUTOINCREMENT', real: 'REAL',
    close: async () => db.close(),
  };
}

/* ---------- 2) 표(테이블) 만들기 — 처음 한 번만 ---------- */
const itemsTable = (db, table) => `CREATE TABLE IF NOT EXISTS ${table} (
    id ${db.idType},
    name TEXT NOT NULL, cat TEXT NOT NULL, origin TEXT NOT NULL, unit TEXT NOT NULL,
    min_qty ${db.real} NOT NULL DEFAULT 0, qty ${db.real} NOT NULL DEFAULT 0,
    barcodes TEXT NOT NULL DEFAULT '', sort_order INTEGER NOT NULL DEFAULT 0,
    updated_at BIGINT, counted_on TEXT,
    spec TEXT NOT NULL DEFAULT '', cost ${db.real} NOT NULL DEFAULT 0, reg_date TEXT, note TEXT NOT NULL DEFAULT '',
    UNIQUE (name, origin, spec))`;
async function columns(db) {
  if (db.kind === 'postgres') return (await db.all("SELECT column_name AS name FROM information_schema.columns WHERE table_name = 'items' AND table_schema = current_schema()")).map(r => r.name);
  return (await db.all('PRAGMA table_info(items)')).map(r => r.name);
}
async function migrate(db) {
  const R = db.real;
  const cols = await columns(db);
  if (cols.length && !cols.includes('spec')) {
    // 예전(5.0) 표에는 규격·입고가 칸이 없고 고유키도 (품명, 원산지)였다 → 새 표를 만들어 옮겨 담는다 (재고·기록은 그대로)
    await db.tx(async q => {
      await q.run(itemsTable(db, 'items_v51'));
      await q.run(`INSERT INTO items_v51 (id, name, cat, origin, unit, min_qty, qty, barcodes, sort_order, updated_at, counted_on)
        SELECT id, name, cat, origin, unit, min_qty, qty, barcodes, sort_order, updated_at, counted_on FROM items`);
      await q.run('DROP TABLE items');
      await q.run('ALTER TABLE items_v51 RENAME TO items');
      if (db.kind === 'postgres') await q.run("SELECT setval(pg_get_serial_sequence('items', 'id'), COALESCE((SELECT MAX(id) FROM items), 0) + 1, false)");
    });
    console.log('[데이터베이스] 품목 표에 규격·입고가·등록일자·비고 칸을 추가했어요 (재고·기록은 그대로).');
  }
  await db.run(itemsTable(db, 'items'));
  await db.run(`CREATE TABLE IF NOT EXISTS movements (
    id ${db.idType},
    t BIGINT NOT NULL, item_id BIGINT, name TEXT NOT NULL, origin TEXT, unit TEXT,
    kind TEXT NOT NULL CHECK (kind IN ('in','out','cnt')),
    delta ${R} NOT NULL, after_qty ${R} NOT NULL, memo TEXT DEFAULT '', trace TEXT DEFAULT '')`);
  await db.run('CREATE INDEX IF NOT EXISTS movements_t ON movements (t)');
  const n = await db.get('SELECT COUNT(*) AS n FROM items');
  if (Number(n.n) === 0 && !(await db.get('SELECT id FROM movements LIMIT 1'))) await seed(db);
}
async function seed(db) {
  let i = 0;
  for (const s of SAMPLE) await db.run('INSERT INTO items (name, cat, origin, unit, min_qty, qty, barcodes, sort_order) VALUES (?,?,?,?,?,?,?,?)',
    [s[0], s[1], s[2], s[3], s[4], s[5], s[6], ++i]);
}

/* ---------- 3) 화면과 주고받는 모양으로 바꾸기 ---------- */
const itemOut = r => ({ id: String(r.id), name: r.name, cat: r.cat, origin: r.origin, unit: r.unit, min: Number(r.min_qty), qty: Number(r.qty),
  barcodes: r.barcodes ? String(r.barcodes).split(',').filter(Boolean) : [], order: Number(r.sort_order),
  updatedAt: r.updated_at == null ? null : Number(r.updated_at), countedOn: r.counted_on || null,
  spec: r.spec || '', cost: Number(r.cost) || 0, regDate: r.reg_date || null, note: r.note || '' });
const logOut = r => ({ id: String(r.id), t: Number(r.t), item: r.item_id == null ? null : String(r.item_id), name: r.name, origin: r.origin, unit: r.unit,
  kind: r.kind, delta: Number(r.delta), after: Number(r.after_qty), memo: r.memo || '', trace: r.trace || '' });

const ORIGINS = ['국내산', '수입산', '미표기'], UNITS = ['kg', '팩', '개', '박스', '근', 'g'], KINDS = ['in', 'out', 'cnt'];
const tidy = (s, n) => String(s ?? '').replace(/[\r\n\t]+/g, ' ').replace(/\s+/g, ' ').trim().slice(0, n);
const isDay = s => /^\d{4}-\d{2}-\d{2}$/.test(String(s || ''));
function cleanItem(b) {
  const name = tidy(b.name, 40);
  if (!name) throw new AppError(400, '품목 이름을 입력해 주세요.');
  const codes = [...new Set((Array.isArray(b.barcodes) ? b.barcodes : String(b.barcodes || '').split(/[,\s]+/))
    .map(s => String(s).replace(/[^0-9A-Za-z-]/g, '').slice(0, 30)).filter(Boolean))].slice(0, 10);
  const cost = Math.round(+b.cost || 0);
  return { name, cat: tidy(b.cat, 20) || '원육', origin: ORIGINS.includes(b.origin) ? b.origin : '국내산',
    unit: UNITS.includes(b.unit) ? b.unit : 'kg', min: Math.max(0, Math.min(1e6, r2(b.min))), barcodes: codes,
    spec: tidy(b.spec, 40), cost: Math.max(0, Math.min(1e9, cost)), regDate: isDay(b.regDate) ? b.regDate : null, note: tidy(b.note, 80) };
}

/* ---------- 4) 재고 기능 (서버가 부르는 함수들) ---------- */
export async function openInventory(root) {
  const db = await connect(root);
  await migrate(db);

  async function checkDup(q, data, exceptId) {
    const same = await q.get('SELECT id FROM items WHERE name = ? AND origin = ? AND spec = ? AND id <> ?', [data.name, data.origin, data.spec, exceptId ?? -1]);
    if (same) throw new AppError(409, data.spec ? '같은 이름·원산지·규격 품목이 이미 있어요.' : '같은 이름·원산지 품목이 이미 있어요. 이력번호가 다른 묶음이면 규격 칸에 적어 주세요.');
    for (const c of data.barcodes) {
      const rows = await q.all('SELECT id, barcodes FROM items WHERE id <> ?', [exceptId ?? -1]);
      if (rows.some(r => String(r.barcodes).split(',').includes(c))) throw new AppError(409, `바코드 ${c}는 다른 품목에 이미 연결돼 있어요.`);
    }
  }

  return {
    kind: db.kind, label: db.label, temporary: !!db.temporary,
    async snapshot(logDays = 31) {
      const since = Date.now() - logDays * 86400_000;
      const items = (await db.all('SELECT * FROM items ORDER BY sort_order, id')).map(itemOut);
      const logs = (await db.all('SELECT * FROM movements WHERE t >= ? ORDER BY t, id', [since])).map(logOut);
      return { items, logs, serverTime: Date.now() };
    },
    // 입고·출고·실사 — 강의 실습 2의 "동시에 저장하면 앞 사람 기록이 사라지는" 문제를 트랜잭션으로 막는다.
    // 화면이 보낸 '현재고'를 믿지 않고, DB에 있는 지금 값에서 계산한다.
    async move(b) {
      const kind = String(b.kind), v = r2(b.qty);
      if (!KINDS.includes(kind)) throw new AppError(400, '입고·출고·실사 중 하나를 골라 주세요.');
      if (!(v >= 0) || v > 1e6 || (kind !== 'cnt' && v === 0)) throw new AppError(400, '수량을 확인해 주세요.');
      const day = isDay(b.day) ? b.day : new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10);
      return db.tx(async q => {
        const it = await q.get(`SELECT * FROM items WHERE id = ? ${db.lockItem}`, [Number(b.itemId) || -1]);
        if (!it) throw new AppError(404, '품목을 찾을 수 없어요. 다른 기기에서 삭제됐을 수 있어요.');
        const cur = Number(it.qty), after = r2(kind === 'in' ? cur + v : kind === 'out' ? cur - v : v);
        if (after < 0) throw new AppError(409, `현재 재고(${cur})보다 많이 출고할 수 없어요.`);
        const t = Date.now();
        await q.run(`UPDATE items SET qty = ?, updated_at = ?, counted_on = ${kind === 'cnt' ? '?' : 'counted_on'} WHERE id = ?`,
          kind === 'cnt' ? [after, t, day, it.id] : [after, t, it.id]);
        await q.run('INSERT INTO movements (t, item_id, name, origin, unit, kind, delta, after_qty, memo, trace) VALUES (?,?,?,?,?,?,?,?,?,?)',
          [t, it.id, it.name, it.origin, it.unit, kind, r2(after - cur), after,
           String(b.memo || '').trim().slice(0, 80), String(b.trace || '').replace(/\s/g, '').slice(0, 30)]);
        return { before: cur, after, item: itemOut(await q.get('SELECT * FROM items WHERE id = ?', [it.id])) };
      });
    },
    async addItem(b) {
      const d = cleanItem(b);
      return db.tx(async q => {
        await checkDup(q, d);
        const m = await q.get('SELECT COALESCE(MAX(sort_order), 0) AS m FROM items');
        await q.run('INSERT INTO items (name, cat, origin, unit, min_qty, qty, barcodes, sort_order, spec, cost, reg_date, note) VALUES (?,?,?,?,?,0,?,?,?,?,?,?)',
          [d.name, d.cat, d.origin, d.unit, d.min, d.barcodes.join(','), Number(m.m) + 1, d.spec, d.cost, d.regDate, d.note]);
        return itemOut(await q.get('SELECT * FROM items WHERE name = ? AND origin = ? AND spec = ?', [d.name, d.origin, d.spec]));
      });
    },
    async updateItem(id, b) {
      const d = cleanItem(b);
      return db.tx(async q => {
        if (!(await q.get('SELECT id FROM items WHERE id = ?', [Number(id) || -1]))) throw new AppError(404, '품목을 찾을 수 없어요.');
        await checkDup(q, d, Number(id));
        await q.run('UPDATE items SET name = ?, cat = ?, origin = ?, unit = ?, min_qty = ?, barcodes = ?, spec = ?, cost = ?, reg_date = ?, note = ? WHERE id = ?',
          [d.name, d.cat, d.origin, d.unit, d.min, d.barcodes.join(','), d.spec, d.cost, d.regDate, d.note, Number(id)]);
        return itemOut(await q.get('SELECT * FROM items WHERE id = ?', [Number(id)]));
      });
    },
    async deleteItem(id) { // 기록(movements)은 남긴다 — 품목 이름을 기록에 따로 적어 두었기 때문
      await db.run('DELETE FROM items WHERE id = ?', [Number(id) || -1]);
    },
    async reset() {
      await db.tx(async q => { await q.run('DELETE FROM movements'); await q.run('DELETE FROM items'); await seed(q); });
    },
    // 4일차까지 브라우저에 쌓아 둔 데이터를 서버 DB로 한 번에 옮기기 (전부 바꿔치기)
    async importAll(b) {
      const items = Array.isArray(b.items) ? b.items.slice(0, 500) : [], logs = Array.isArray(b.logs) ? b.logs.slice(-20000) : [];
      if (!items.length) throw new AppError(400, '옮길 품목이 없어요.');
      return db.tx(async q => {
        await q.run('DELETE FROM movements'); await q.run('DELETE FROM items');
        const idMap = new Map(); let order = 0;
        for (const raw of items) {
          let d; try { d = cleanItem(raw); } catch { continue; }
          if (await q.get('SELECT id FROM items WHERE name = ? AND origin = ? AND spec = ?', [d.name, d.origin, d.spec])) continue;
          await q.run('INSERT INTO items (name, cat, origin, unit, min_qty, qty, barcodes, sort_order, updated_at, counted_on, spec, cost, reg_date, note) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)',
            [d.name, d.cat, d.origin, d.unit, d.min, Math.max(0, r2(raw.qty)), d.barcodes.join(','), ++order,
             Number.isFinite(+raw.updatedAt) && raw.updatedAt ? Math.trunc(+raw.updatedAt) : null, isDay(raw.countedOn) ? raw.countedOn : null, d.spec, d.cost, d.regDate, d.note]);
          idMap.set(String(raw.id), (await q.get('SELECT id FROM items WHERE name = ? AND origin = ? AND spec = ?', [d.name, d.origin, d.spec])).id);
        }
        let n = 0;
        for (const l of logs) {
          if (!KINDS.includes(l.kind) || !Number.isFinite(+l.t)) continue;
          await q.run('INSERT INTO movements (t, item_id, name, origin, unit, kind, delta, after_qty, memo, trace) VALUES (?,?,?,?,?,?,?,?,?,?)',
            [Math.trunc(+l.t), idMap.get(String(l.item)) ?? null, String(l.name || '').slice(0, 40), String(l.origin || '').slice(0, 10), String(l.unit || '').slice(0, 5),
             l.kind, r2(l.delta), r2(l.after), String(l.memo || '').slice(0, 80), String(l.trace || '').slice(0, 30)]);
          n++;
        }
        return { items: idMap.size, logs: n };
      });
    },
    /* [5일차 추가] 재고보고서 엑셀 반영 — report.js가 읽은 줄(rows)을 DB와 맞춰 본다.
       apply=false 이면 "무엇이 바뀔지"만 알려 주고(미리보기), apply=true 이면 한 트랜잭션으로 반영한다.
       - 품명+규격이 같은 품목이 있으면: 대분류·입고가·등록일자·비고를 보고서 값으로, 수량이 다르면 '실사' 기록을 남기고 바꾼다
       - 없으면: 새 품목으로 추가 (0 → 보고서 수량, '실사' 기록)
       - 보고서에 없는 기존 품목: removeMissing=true 일 때만 지운다 (기록은 남음)                         */
    async importReport(parsed, { apply = false, removeMissing = false } = {}) {
      const rows = parsed.rows || [];
      if (!rows.length) throw new AppError(400, '엑셀에서 읽은 품목이 없어요.');
      if (rows.length > 3000) throw new AppError(400, '품목이 너무 많아요 (최대 3000개).');
      const label = '재고보고서 ' + (parsed.reportDate ? parsed.reportDate.replace(/-/g, '.') : '') + ' 반영';
      const work = async q => {
        const cur = await q.all('SELECT * FROM items');
        const byKey = new Map(cur.map(r => [r.name + '|' + (r.spec || ''), r]));
        const plan = { add: [], change: [], same: [], missing: [] }, used = new Set();
        for (const x of rows) {
          const old = byKey.get(x.name + '|' + x.spec);
          if (!old) { plan.add.push(x); continue; }
          used.add(old.id);
          const qtyDiff = r2(x.qty - Number(old.qty));
          const infoDiff = Number(old.cost) !== x.cost || old.cat !== x.cat || (old.reg_date || '') !== (x.regDate || '') || (old.note || '') !== x.note;
          (qtyDiff || infoDiff ? plan.change : plan.same).push({ ...x, id: old.id, before: Number(old.qty), qtyDiff, unit: old.unit, origin: old.origin });
        }
        for (const r of cur) if (!used.has(r.id)) plan.missing.push(itemOut(r));
        if (!apply) return plan;
        const t = Date.now(), day = parsed.reportDate || new Date(t + 9 * 3600_000).toISOString().slice(0, 10);
        const log = (id, x, before) => q.run('INSERT INTO movements (t, item_id, name, origin, unit, kind, delta, after_qty, memo, trace) VALUES (?,?,?,?,?,?,?,?,?,?)',
          [t, id, x.name, x.origin, x.unit, 'cnt', r2(x.qty - before), x.qty, label, isLotLike(x.spec) ? x.spec.slice(0, 30) : '']);
        let order = Number((await q.get('SELECT COALESCE(MAX(sort_order), 0) AS m FROM items')).m);
        for (const x of plan.change) {
          await q.run(`UPDATE items SET cat = ?, cost = ?, reg_date = ?, note = ?${x.qtyDiff ? ', qty = ?, updated_at = ?, counted_on = ?' : ''} WHERE id = ?`,
            x.qtyDiff ? [x.cat, x.cost, x.regDate || null, x.note, x.qty, t, day, x.id] : [x.cat, x.cost, x.regDate || null, x.note, x.id]);
          if (x.qtyDiff) await log(x.id, x, x.before);
        }
        for (const x of plan.add) {
          await q.run('INSERT INTO items (name, cat, origin, unit, min_qty, qty, barcodes, sort_order, updated_at, counted_on, spec, cost, reg_date, note) VALUES (?,?,?,?,0,?,?,?,?,?,?,?,?,?)',
            [x.name, x.cat, x.origin, x.unit, x.qty, '', ++order, t, day, x.spec, x.cost, x.regDate || null, x.note]);
          const row = await q.get('SELECT id FROM items WHERE name = ? AND origin = ? AND spec = ?', [x.name, x.origin, x.spec]);
          await log(row.id, x, 0);
        }
        if (removeMissing) for (const m of plan.missing) await q.run('DELETE FROM items WHERE id = ?', [Number(m.id)]);
        return plan;
      };
      const plan = apply ? await db.tx(work) : await work(db);
      const after = apply ? (await db.all('SELECT qty, cost FROM items')).map(r => ({ qty: Number(r.qty), cost: Number(r.cost) })) : null;
      return {
        applied: apply, reportDate: parsed.reportDate || null, sheet: parsed.sheet || '', warnings: parsed.warnings || [],
        file: totals(rows), fileTotal: parsed.total || null,
        counts: { add: plan.add.length, change: plan.change.length, qtyChange: plan.change.filter(x => x.qtyDiff).length, same: plan.same.length, missing: plan.missing.length, removed: apply && removeMissing ? plan.missing.length : 0 },
        add: plan.add.slice(0, 30).map(x => ({ name: x.name, spec: x.spec, qty: x.qty, unit: x.unit })),
        change: plan.change.filter(x => x.qtyDiff).slice(0, 30).map(x => ({ name: x.name, spec: x.spec, before: x.before, after: x.qty, unit: x.unit })),
        missing: plan.missing.slice(0, 30).map(x => ({ name: x.name, spec: x.spec, qty: x.qty, unit: x.unit })),
        db: after ? totals(after) : null,
      };
    },
    close: () => db.close(),
  };
}
const isLotLike = s => /^(L?\d{10,16}|\d{12,13}외?)$/.test(String(s || '').trim());
