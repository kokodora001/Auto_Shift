// =============================================================
//  日付・時間のユーティリティと、シフト自動生成のロジック
//  （画面にも Firebase にも依存しない純粋な関数だけを置く）
// =============================================================
// バージョン（app.js / store.js / logic.js の3つで同じ値にそろえる）
export const LOGIC_VERSION = '1.6.0';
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
  // 何も入力していない日も希望休として扱う
  if (!a || a.t !== 'ok') return ['休', '希望休'];
  return avOK(S, id, d, tm(s), tm(e)) ? ['○', ''] : ['△', '出勤可能時間外'];
}
export const rowsOf = (S, d) => arr(S.result[d]?.rows).map((x) => ({ ...x, emp: x.emp || null }));
export const exOf = (S, d) => arr(S.result[d]?.ex);
export const empByName = (S, n) => S.emps.find((e) => e.name === String(n || '').trim());

/* ---------- 労働基準法（1日8時間・週40時間・休憩） ---------- */
export const LAW_DAY = 480, LAW_WEEK = 2400;
// 拘束時間（分）から必要な休憩（分）：実働6時間を超えたら45分、8時間を超えたら60分
export const breakLen = (span) => (span <= 360 ? 0 : span - 45 <= 480 ? 45 : 60);
export const workOf = (x) => { const sp = Math.max(0, tm(x.e) - tm(x.s)); return sp - (x.bs && x.be ? Math.max(0, tm(x.be) - tm(x.bs)) : breakLen(sp)); };
export const legalSpan = (span) => span - breakLen(span) <= LAW_DAY; // 拘束9時間まで
const brOK = (x, need) => x.bs && x.be && tm(x.bs) >= tm(x.s) && tm(x.be) <= tm(x.e) && tm(x.be) - tm(x.bs) >= need;
// その日の勤務に休憩を入れる。手で決めた休憩（bm）や、条件を満たす既存の休憩はそのまま。他の人と重ならないようにずらす
export function fixBreaks(r) {
  if (!r) return;
  const items = [...(r.rows || []).filter((x) => x.emp), ...(r.ex || [])].sort((a, b) => tm(a.s) - tm(b.s));
  const taken = [];
  items.forEach((x) => {
    const sp = tm(x.e) - tm(x.s), need = breakLen(sp);
    if (!need) { delete x.bs; delete x.be; delete x.bm; return; }
    if (brOK(x, need) && (x.bm || tm(x.be) - tm(x.bs) === need)) { taken.push([tm(x.bs), tm(x.be)]); return; }
    delete x.bm;
    const lo = tm(x.s) + Math.ceil(((sp - need) * 0.3) / 15) * 15, hi = tm(x.s) + Math.floor(((sp - need) * 0.7) / 15) * 15, mid = tm(x.s) + (sp - need) / 2;
    let best = lo, bsc = 1e9;
    for (let t = lo; t <= Math.max(lo, hi); t += 15) {
      const ovl = taken.reduce((n, [a, b]) => n + Math.max(0, Math.min(b, t + need) - Math.max(a, t)), 0);
      const sc = ovl * 10 + Math.abs(t - mid);
      if (sc < bsc) { bsc = sc; best = t; }
    }
    x.bs = fm(best); x.be = fm(best + need); taken.push([best, best + need]);
  });
}

/* ---------- 契約との比較 ---------- */
export function ctx(S) { const D = dates(S.period), wd = {}; D.forEach((d) => { const k = wk(d); wd[k] = (wd[k] || 0) + 1; }); return { D, wd }; }
export const tgt = (e, k, c) => { const f = (c.wd[k] || 0) / 7; return { d: (+e.wDays || 0) * f, h: (+e.wHours || 0) * f }; };
export function entries(S, d) {
  const out = [];
  rowsOf(S, d).forEach((x) => { if (x.emp) out.push({ emp: x.emp, s: x.s, e: x.e, bs: x.bs, be: x.be }); });
  exOf(S, d).forEach((x) => { const m = empByName(S, x.name); if (m) out.push({ emp: m.id, s: x.s, e: x.e, bs: x.bs, be: x.be, tr: 1 }); });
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
      w.h += workOf(x) / 60; // 休憩を除いた実働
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
    const p = pos[i], len = (p.e - p.s - breakLen(p.e - p.s)) / 60; let b = null, bs = -1e18;
    if (!legalSpan(p.e - p.s)) { unf++; continue; } // 実働8時間を超える枠には入れない
    for (const m of p.c) {
      if (used.has(m.id) || clash(m.id, p.s, p.e)) continue;
      const w = loc[m.id] || L[m.id]?.[k] || { d: 0, h: 0 }, g = tgt(m, k, c), rd = g.d - w.d, rh = Math.max(0, g.h - w.h);
      if ((w.h + len) * 60 > LAW_WEEK) continue; // 週40時間を超えない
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
  if (best) { for (const d in best) fixBreaks(best[d]); Object.assign(S.result, best); }
  return best;
}
export const illegalSlots = (S) => S.tpls.flatMap((t) => arr(t.slots).filter((s) => !legalSpan(tm(s.e) - tm(s.s))).map((s) => `${t.name}の${s.label}（${sh(s.s)}–${sh(s.e)}）`));
export const unfilled = (S, D) => D.reduce((n, d) => n + rowsOf(S, d).filter((r) => !r.emp).length, 0);

/* ---------- 公開用の表 ---------- */
export function publishData(S) {
  const D = dates(S.period), mine = {}, names = S.emps.map((e) => e.name), table = {};
  D.forEach((d) => {
    const tpl = S.tpls.find((t) => t.id === S.result[d]?.tpl);
    rowsOf(S, d).forEach((x) => {
      if (!x.emp) return;
      const label = arr(tpl?.slots).find((s) => s.id === x.sl)?.label || '';
      ((mine[x.emp] ??= { days: {} }).days[d] ??= []).push({ s: x.s, e: x.e, label, ...(x.bs ? { bs: x.bs, be: x.be } : {}) });
    });
    exOf(S, d).forEach((x) => {
      const n = String(x.name || '').trim(); if (!n) return;
      const m = empByName(S, n);
      if (m) ((mine[m.id] ??= { days: {} }).days[d] ??= []).push({ s: x.s, e: x.e, label: '研修', tr: true, ...(x.bs ? { bs: x.bs, be: x.be } : {}) });
      if (!names.includes(n)) names.push(n);
    });
  });
  names.forEach((n, i) => {
    const m = S.emps.find((e) => e.name === n);
    const row = {};
    D.forEach((d) => {
      const cells = [];
      if (m) arr(mine[m.id]?.days[d]).forEach((x) => cells.push((x.tr ? '研' : '') + sh(x.s) + '-' + sh(x.e) + (x.bs ? `(休${sh(x.bs)}-${sh(x.be)})` : '')));
      else exOf(S, d).forEach((x) => { if (String(x.name || '').trim() === n) cells.push('研' + sh(x.s) + '-' + sh(x.e) + (x.bs ? `(休${sh(x.bs)}-${sh(x.be)})` : '')); });
      if (cells.length) row[d] = cells.join(' / ');
    });
    table[i] = { name: n, days: row };
  });
  return { mine, table: Object.values(table) };
}
