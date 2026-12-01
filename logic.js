// =============================================================
//  日付・時間のユーティリティと、シフト自動生成のロジック
//  （画面にも Firebase にも依存しない純粋な関数だけを置く）
// =============================================================
// バージョン（app.js / store.js / logic.js の3つで同じ値にそろえる）
export const LOGIC_VERSION = '1.3.0';
export const WD = ['日', '月', '火', '水', '木', '金', '土'];
export const esc = (v) => String(v ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const tm = (t) => { if (!t) return 0; const [h, m] = String(t).split(':').map(Number); return h * 60 + (m || 0); };
export const fm = (m) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
export const sh = (t) => (t ? String(t).replace(/^0(\d)/, '$1').replace(/:00$/, '') : '');
export const r1 = (n) => Math.round(n * 10) / 10;
export const uid = () => Math.random().toString(36).slice(2, 9);
export const pd = (s) => { const [y, m, d] = s.split('-').map(Number); return Date.UTC(y, m - 1, d); };
export const iso = (ms) => new Date(ms).toISOString().slice(0, 10);
export const dow = (d) => new Date(pd(d)).getUTCDay();
export const md = (d) => { const x = new Date(pd(d)); return (x.getUTCMonth() + 1) + '/' + x.getUTCDate(); };
export const wk = (d) => iso(pd(d) - ((dow(d) + 6) % 7) * 864e5);
// Firebase Realtime Database は配列を {0:..,1:..} で返したり、空配列を消したりするので必ずこれを通す
export const arr = (v) => (Array.isArray(v) ? v.filter((x) => x != null) : v && typeof v === 'object' ? Object.values(v) : []);
// 空配列は保存すると消えるので、意図的な「空」は '-' を1つ入れて表す
export const keep = (a) => (a.length ? a : ['-']);

export function defPeriod() {
  const n = new Date(), y = n.getFullYear(), m = n.getMonth();
  return { start: iso(Date.UTC(y, m + 1, 1)), end: iso(Date.UTC(y, m + 2, 0)) };
}
export function dates(period) {
  const a = [];
  if (!period?.start || !period?.end) return a;
  for (let t = pd(period.start), e = pd(period.end); t <= e && a.length < 62; t += 864e5) a.push(iso(t));
  return a;
}
export function weeks(period) {
  const D = dates(period); if (!D.length) return [];
  const set = new Set(D), out = [], end = pd(D[D.length - 1]);
  for (let t = pd(wk(D[0])); t <= end; t += 7 * 864e5) {
    const w = []; for (let i = 0; i < 7; i++) { const x = iso(t + i * 864e5); w.push(set.has(x) ? x : null); } out.push(w);
  }
  return out;
}

/* ---------- 状態を受け取って使うヘルパー ---------- */
export const empOf = (S, id) => S.emps.find((e) => e.id === id);
export const isNG = (S, a, b) => !!a && !!b && S.ng.some(([x, y]) => (x === a && y === b) || (x === b && y === a));
export const ov = (a, b) => tm(a.s) < tm(b.e) && tm(b.s) < tm(a.e);
export const candIds = (S, d) => arr(S.dayTpls[d] ?? S.wk[dow(d)]);
export const candTpls = (S, d) => candIds(S, d).map((id) => S.tpls.find((t) => t.id === id)).filter(Boolean);
export function avOK(S, id, d, s, e) { const a = S.avail[id]?.[d]; return !!a && a.t === 'ok' && tm(a.s) <= s && tm(a.e) >= e; }
export function stat(S, id, d, s, e) {
  const a = S.avail[id]?.[d];
  if (!a) return ['未', '希望が未提出'];
  if (a.t === 'off') return ['休', '希望休'];
  return avOK(S, id, d, tm(s), tm(e)) ? ['○', ''] : ['△', '出勤可能時間外'];
}
export const rowsOf = (S, d) => arr(S.result[d]?.rows).map((x) => ({ ...x, emp: x.emp || null }));
export const exOf = (S, d) => arr(S.result[d]?.ex);
export const empByName = (S, n) => S.emps.find((e) => e.name === String(n || '').trim());

/* ---------- 契約との比較 ---------- */
export function ctx(S) { const D = dates(S.period), wd = {}; D.forEach((d) => { const k = wk(d); wd[k] = (wd[k] || 0) + 1; }); return { D, wd }; }
export const tgt = (e, k, c) => { const f = (c.wd[k] || 0) / 7; return { d: (+e.wDays || 0) * f, h: (+e.wHours || 0) * f }; };
export function entries(S, d) {
  const out = [];
  rowsOf(S, d).forEach((x) => { if (x.emp) out.push({ emp: x.emp, s: x.s, e: x.e }); });
  exOf(S, d).forEach((x) => { const m = empByName(S, x.name); if (m) out.push({ emp: m.id, s: x.s, e: x.e, tr: 1 }); });
  return out;
}
export function baseLoad(S, skip, c) {
  const L = {};
  c.D.forEach((d) => {
    if (skip.has(d)) return;
    const k = wk(d), seen = new Set();
    entries(S, d).forEach((x) => {
      const w = ((L[x.emp] ??= {})[k] ??= { d: 0, h: 0 });
      if (!seen.has(x.emp)) { w.d++; seen.add(x.emp); }
      w.h += Math.max(0, tm(x.e) - tm(x.s)) / 60;
    });
  });
  return L;
}
function pen(S, L, c) {
  let p = 0;
  for (const e of S.emps) {
    if (e.trainee) continue;
    for (const k in c.wd) {
      const w = L[e.id]?.[k] || { d: 0, h: 0 }, t = tgt(e, k, c);
      p += Math.max(0, w.d - t.d) * 40 + Math.max(0, t.d - w.d) * 10 + Math.max(0, w.h - t.h) * 4 + Math.max(0, t.h - w.h) * 1.5;
    }
  }
  return p;
}

/* ---------- 自動生成 ---------- */
function fillDay(S, d, t, L, c, nz) {
  const k = wk(d), pos = [];
  arr(t.slots).forEach((sl) => { for (let i = 0; i < (+sl.n || 0); i++) pos.push({ sl: sl.id, s: tm(sl.s), e: tm(sl.e) }); });
  pos.forEach((p) => (p.c = S.emps.filter((m) => !m.trainee && avOK(S, m.id, d, p.s, p.e))));
  const ord = pos.map((p, i) => i).sort((a, b) => pos[a].c.length - pos[b].c.length || (pos[b].e - pos[b].s) - (pos[a].e - pos[a].s));
  const used = new Map(), loc = {}, res = pos.map((p) => ({ sl: p.sl, emp: null, s: fm(p.s), e: fm(p.e) }));
  const clash = (id, s, e) => { for (const [o, [a, b]] of used) if (isNG(S, id, o) && s < b && a < e) return true; return false; };
  let unf = 0;
  for (const i of ord) {
    const p = pos[i], len = (p.e - p.s) / 60; let b = null, bs = -1e18;
    for (const m of p.c) {
      if (used.has(m.id) || clash(m.id, p.s, p.e)) continue;
      const w = loc[m.id] || L[m.id]?.[k] || { d: 0, h: 0 }, g = tgt(m, k, c), rd = g.d - w.d, rh = Math.max(0, g.h - w.h);
      let sc = rd * 5 + Math.min(len, rh) * 0.6 - Math.max(0, len - rh) * 2 + Math.random() * nz;
      if (rd <= 0.25) sc -= 30;
      if (sc > bs) { bs = sc; b = m; }
    }
    if (b) { const w = loc[b.id] || L[b.id]?.[k] || { d: 0, h: 0 }; loc[b.id] = { d: w.d + 1, h: w.h + len }; used.set(b.id, [p.s, p.e]); res[i].emp = b.id; } else unf++;
  }
  return { res, unf, loc, k };
}
// list の日付を作り直す。fixed を渡すとそのワークスケジュールで固定。S.result を書き換えて返す
export function gen(S, list, iters, fixed) {
  const c = ctx(S), base = baseLoad(S, new Set(list), c);
  let best = null, bs = 1e18;
  for (let it = 0; it < iters; it++) {
    const L = JSON.parse(JSON.stringify(base)), plan = {}, nz = it ? 3 : 0; let unf = 0;
    const ord = it % 2 ? [...list].sort(() => Math.random() - 0.5) : list;
    for (const d of ord) {
      const cs = fixed ? S.tpls.filter((t) => t.id === fixed) : candTpls(S, d), ex = exOf(S, d);
      if (!cs.length) { plan[d] = { tpl: '-', rows: [], ex }; continue; }
      let pick = null, ps = 1e18;
      for (const t of cs) {
        const r = fillDay(S, d, t, L, c, nz); let sc = r.unf * 1000;
        for (const id in r.loc) { const g = tgt(empOf(S, id), r.k, c), w = r.loc[id]; sc += Math.max(0, w.d - g.d) * 40 + Math.max(0, w.h - g.h) * 4; }
        sc += Math.random() * nz * 3;
        if (sc < ps) { ps = sc; pick = { t, r }; }
      }
      for (const id in pick.r.loc) (L[id] ??= {})[pick.r.k] = pick.r.loc[id];
      unf += pick.r.unf; plan[d] = { tpl: pick.t.id, rows: pick.r.res, ex };
    }
    const sc = unf * 1000 + pen(S, L, c);
    if (sc < bs) { bs = sc; best = plan; }
  }
  if (best) Object.assign(S.result, best);
  return best;
}
export const unfilled = (S, D) => D.reduce((n, d) => n + rowsOf(S, d).filter((r) => !r.emp).length, 0);

/* ---------- 公開用の表 ---------- */
export function publishData(S) {
  const D = dates(S.period), mine = {}, names = S.emps.map((e) => e.name), table = {};
  D.forEach((d) => {
    const tpl = S.tpls.find((t) => t.id === S.result[d]?.tpl);
    rowsOf(S, d).forEach((x) => {
      if (!x.emp) return;
      const label = arr(tpl?.slots).find((s) => s.id === x.sl)?.label || '';
      ((mine[x.emp] ??= { days: {} }).days[d] ??= []).push({ s: x.s, e: x.e, label });
    });
    exOf(S, d).forEach((x) => {
      const n = String(x.name || '').trim(); if (!n) return;
      const m = empByName(S, n);
      if (m) ((mine[m.id] ??= { days: {} }).days[d] ??= []).push({ s: x.s, e: x.e, label: '研修', tr: true });
      if (!names.includes(n)) names.push(n);
    });
  });
  names.forEach((n, i) => {
    const m = S.emps.find((e) => e.name === n);
    const row = {};
    D.forEach((d) => {
      const cells = [];
      if (m) arr(mine[m.id]?.days[d]).forEach((x) => cells.push((x.tr ? '研' : '') + sh(x.s) + '-' + sh(x.e)));
      else exOf(S, d).forEach((x) => { if (String(x.name || '').trim() === n) cells.push('研' + sh(x.s) + '-' + sh(x.e)); });
      if (cells.length) row[d] = cells.join(' / ');
    });
    table[i] = { name: n, days: row };
  });
  return { mine, table: Object.values(table) };
}
