// =============================================================
//  画面（ログイン / 従業員画面 / 管理者画面）
//  見せる・見せないは画面で分けているが、本当の守りは
//  database.rules.json（Firebase 側のルール）で行っている。
// =============================================================
import { LOGIC_VERSION, breakLen, workOf, legalSpan, fixBreaks, illegalSlots, LAW_DAY, LAW_WEEK, WD, esc, tm, fm, sh, r1, uid, pd, dow, md, wk, arr, keep, defPeriod, dates, weeks, empOf, isNG, ov, candIds, candTpls, stat, rowsOf, exOf, empByName, ctx, tgt, baseLoad, gen, unfilled, publishData } from './logic.js?v=1.6.0';
import { STORE_VERSION, createStore, isLocalMode, validId, normId, authMessage } from './store.js?v=1.6.0';

// ★ 更新して push するたびに、ここと store.js・logic.js のバージョンを上げる
const VERSION = '1.6.0';
const $ = (s) => document.querySelector(s), app = $('#app');
function showVersion() {
  // index.html が古いままでも表示できるよう、場所がなければ自分で作る
  let el = $('#ver');
  if (!el) {
    el = document.createElement('span'); el.id = 'ver'; el.className = 'ver';
    const who = $('#who');
    if (who) who.parentNode.insertBefore(el, who); else document.body.prepend(el);
  }
  const css = getComputedStyle(document.documentElement).getPropertyValue('--css-ver').replace(/['"\s]/g, '') || 'なし';
  const html = (document.querySelector('script[type=module][src*="app.js"]')?.getAttribute('src') || '').split('v=')[1] || 'なし';
  const ok = [STORE_VERSION, LOGIC_VERSION, css, html].every((v) => v === VERSION);
  el.textContent = 'v' + VERSION + (ok ? '' : ' ⚠ファイル不一致');
  el.title = ok ? '' : `app.js ${VERSION} / store.js ${STORE_VERSION} / logic.js ${LOGIC_VERSION} / style.css ${css} / index.html ${html}。古いファイルが残っています`;
  el.classList.toggle('bad-ver', !ok);
}
showVersion();
addEventListener('load', showVersion);
let B = null, me = null, subs = [], S = null, P = null, busy = false;
const UI = { tab: null, avEmp: null, mode: 'ok', bs: '09:00', be: '17:00', msg: '', arm: '', flash: '', saveState: '' };
const ADMIN_TABS = [['emp', '従業員'], ['av', '希望の確認'], ['tpl', 'ワークスケジュール'], ['shift', 'シフト作成・調整'], ['pub', '公開・一覧'], ['set', '設定']];
const STAFF_TABS = [['req', '希望を出す'], ['mine', '確定シフト'], ['pw', 'パスワード']];
const fmtAt = (t) => (t ? new Date(t).toLocaleString('ja-JP', { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' }) : '—');
const debounce = (fn, ms) => { let h; return (...a) => { clearTimeout(h); h = setTimeout(() => fn(...a), ms); }; };
const pure = (v) => JSON.parse(JSON.stringify(v ?? null));

/* ================= ログイン・振り分け ================= */
function unsubAll() { subs.forEach((f) => { try { f(); } catch {} }); subs = []; }
async function route(user) {
  unsubAll(); S = P = null; UI.tab = null; UI.msg = ''; UI.flash = '';
  if (!user) { me = null; render(); return; }
  me = { uid: user.uid, role: 'loading' }; render();
  let a = null, s = null;
  try { a = await B.get('admins/' + user.uid); } catch {}
  if (a) { me = { uid: user.uid, role: 'admin', loginId: a.loginId }; return startAdmin(); }
  try { s = await B.get('staff/' + user.uid); } catch {}
  if (s) { me = { uid: user.uid, role: 'staff', loginId: s.loginId }; return startStaff(); }
  me = { uid: user.uid, role: 'none' }; render();
}

function vLogin(ownerSet) {
  return `<section class="login">
  <h1>シフト</h1><p class="hint">従業員番号とパスワードでログインしてください。</p>
  <form id="fLogin" class="col"><label>従業員番号<input name="lid" inputmode="numeric" pattern="[0-9０-９]*" autocomplete="username" required></label>
  <label>パスワード<input name="pw" type="password" autocomplete="current-password" required></label>
  <button class="pri">ログイン</button><p class="err" id="loginErr"></p></form>
  ${ownerSet ? '' : `<details class="setup" ${UI.flash === 'setup' ? 'open' : ''}><summary>はじめて使う：管理者アカウントを作る</summary>
    <p class="hint">最初に作った1人だけが管理者になれます。公開したらすぐに作ってください。</p>
    <form id="fSetup" class="col"><label>管理者の従業員番号（数字）<input name="lid" inputmode="numeric" pattern="[0-9０-９]*" autocomplete="username" required></label>
    <label>パスワード（6文字以上）<input name="pw" type="password" autocomplete="new-password" required></label>
    <label>パスワード（確認）<input name="pw2" type="password" autocomplete="new-password" required></label>
    <button class="dark">管理者として登録</button><p class="err" id="setupErr"></p></form></details>`}
  </section>`;
}

/* ================= 管理者 ================= */
function startAdmin() {
  S = { period: defPeriod(), locked: false, shareAll: true, emps: [], avail: {}, notes: {}, admins: [], ownerUid: null, ng: [], tpls: [], wk: {}, dayTpls: {}, result: {}, lock: {}, pubAt: null, loaded: false };
  UI.tab = (() => { try { return localStorage.getItem('autoshift-tab') || 'emp'; } catch { return 'emp'; } })();
  if (!ADMIN_TABS.some(([k]) => k === UI.tab)) UI.tab = 'emp';
  const err = (e) => { UI.msg = authMessage(e); render(); };
  subs.push(B.on('staff', (v) => { S.emps = Object.entries(v || {}).map(([id, x]) => ({ id, ...x, wDays: +x.wDays || 0, wHours: +x.wHours || 0, trainee: !!x.trainee })).sort((a, b) => (a.createdAt || 0) - (b.createdAt || 0)); render(); }, err));
  subs.push(B.on('avail', (v) => { S.avail = {}; S.notes = {}; for (const [id, x] of Object.entries(v || {})) { S.avail[id] = x.days || {}; S.notes[id] = { note: x.note || '', at: x.updatedAt || 0 }; } if (!drag) render(); }, err));
  subs.push(B.on('public/settings', (v) => { if (v) { S.period = v.period || S.period; S.locked = !!v.locked; S.shareAll = v.shareAll !== false; } render(); }, err));
  subs.push(B.on('admins', (v) => { S.admins = Object.entries(v || {}).map(([id, x]) => ({ id, ...x })); render(); }, err));
  subs.push(B.on('owner', (v) => { S.ownerUid = v; }));
  subs.push(B.on('published/at', (v) => { S.pubAt = v; render(); }));
  B.get('admin/state').then((st) => {
    if (st) {
      S.tpls = arr(st.tpls).map((t) => ({ ...t, slots: arr(t.slots) }));
      S.ng = arr(st.ng).map((p) => arr(p));
      for (let w = 0; w < 7; w++) S.wk[w] = arr(st.wk?.[w]);
      S.dayTpls = Object.fromEntries(Object.entries(st.dayTpls || {}).map(([d, a]) => [d, arr(a)]));
      S.result = Object.fromEntries(Object.entries(st.result || {}).map(([d, r]) => [d, { tpl: r.tpl || '-', rows: arr(r.rows).map((x) => ({ ...x, emp: x.emp || null })), ex: arr(r.ex) }]));
      S.lock = st.lock || {};
    } else {
      const T = (name, sl) => ({ id: uid(), name, slots: sl.map(([label, s, e, n]) => ({ id: uid(), label, s, e, n })) });
      S.tpls = [T('通常', [['早番', '09:00', '14:00', 1], ['中番', '12:00', '18:00', 1], ['遅番', '17:00', '22:00', 2]]), T('ロングあり', [['ロング', '10:00', '19:00', 1], ['早番', '09:00', '13:00', 1], ['遅番', '17:00', '22:00', 1]])];
      for (let w = 0; w < 7; w++) S.wk[w] = S.tpls.map((t) => t.id);
      saveState();
    }
    S.loaded = true; render();
  }).catch(err);
}
const saveState = debounce(() => {
  if (!S) return;
  B.set('admin/state', pure({ tpls: S.tpls, ng: S.ng, wk: S.wk, dayTpls: S.dayTpls, result: S.result, lock: S.lock })).catch((e) => { UI.msg = '保存できませんでした：' + authMessage(e); render(); });
}, 500);
const saveSettings = () => B.set('public/settings', { period: S.period, locked: S.locked, shareAll: S.shareAll }).catch((e) => { UI.msg = authMessage(e); render(); });
const commitA = () => { for (const d in S.result) fixBreaks(S.result[d]); saveState(); render(); };
let curL = {}; // 週の実働（警告用）

function vEmp() {
  const opt = S.emps.map((e) => `<option value="${esc(e.id)}">${esc(e.name)}</option>`).join('');
  return `<div class="grid2"><section class="card"><h2>従業員</h2>
  <p class="hint">追加すると、従業員番号でログインできるアカウントが作られます。従業員番号と初期パスワードを本人に伝えてください。研修中の人は自動生成の対象外で、シフト調整画面で研修として追加できます。</p>
  <form id="fEmp" class="row" style="margin-bottom:14px" autocomplete="off">
   <label style="flex:1 1 120px">名前<input name="n" required placeholder="例：山田"></label>
   <label style="flex:1 1 110px">従業員番号<input name="lid" required placeholder="例：1001" inputmode="numeric" pattern="[0-9０-９]*"></label>
   <label style="flex:1 1 130px">初期パスワード<input name="pw" required minlength="6" placeholder="6文字以上" autocomplete="new-password"></label>
   <label>週の日数<input name="d" type="number" min="0" max="7" step="0.5" value="3"></label>
   <label>週の時間<input name="h" type="number" min="0" max="60" step="0.5" value="20"></label>
   <label class="chk"><input type="checkbox" name="t">研修中</label><button class="dark" ${busy ? 'disabled' : ''}>追加</button></form>
  ${UI.flash && UI.flash !== 'setup' ? `<p class="ok-msg">${esc(UI.flash)}</p>` : ''}
  ${S.emps.length ? `<table class="stack"><thead><tr><th>名前</th><th>従業員番号</th><th>週の日数</th><th>週の時間</th><th>研修中</th><th></th></tr></thead><tbody>${S.emps.map((e) => `<tr>
   <td><input data-e="${esc(e.id)}|name" value="${esc(e.name)}"></td><td class="num">${esc(e.loginId)}${e.test ? ' <span class="tag">テスト</span>' : ''}</td>
   <td><input type="number" min="0" max="7" step="0.5" data-e="${esc(e.id)}|wDays" value="${esc(e.wDays)}"></td>
   <td><input type="number" min="0" max="60" step="0.5" data-e="${esc(e.id)}|wHours" value="${esc(e.wHours)}"></td>
   <td><input type="checkbox" data-e="${esc(e.id)}|trainee" ${e.trainee ? 'checked' : ''}></td>
   <td><button class="x" data-del-emp="${esc(e.id)}">${UI.arm === 'e' + e.id ? '本当に削除' : '削除'}</button></td></tr>`).join('')}</tbody></table>
   <p class="hint">パスワードを忘れた人は、本人の「パスワード」画面では変えられないため、Firebaseコンソールの Authentication から再設定してください（README参照）。</p>` : '<p class="empty">まだ従業員がいません。</p>'}
  </section><section class="card"><h2>一緒にしない組み合わせ</h2><p class="hint">管理者にしか見えません。登録した2人は、同じ日に時間が重なる枠へ自動で入れません。</p>
  <div class="row"><label style="flex:1">1人目<select id="ngA">${opt}</select></label><label style="flex:1">2人目<select id="ngB">${opt}</select></label><button class="dark" id="addNg">追加</button></div>
  <div style="margin-top:10px">${S.ng.map((p, i) => `<span class="pill">${esc(empOf(S, p[0])?.name || '（削除済み）')} × ${esc(empOf(S, p[1])?.name || '（削除済み）')}<button class="x" data-del-ng="${i}" aria-label="削除">×</button></span>`).join('') || '<p class="hint">まだありません。</p>'}</div></section></div>`;
}

/* ---- 希望カレンダー（管理者・従業員で共用） ---- */
let paintTarget = null, onPaintEnd = null, canPaint = false;
function avCell(days, d) {
  const a = days?.[d], ok = a?.t === 'ok', c = ok ? 'ok' : 'off', l = ok ? `${sh(a.s)}–${sh(a.e)}` : '希望休';
  return `<div class="cc ${c}" data-date="${d}"><b>${md(d)}</b><span>${l}</span></div>`;
}
function avTools(extra = '') {
  const M = [['ok', '出勤可'], ['off', '希望休'], ['pick', 'スポイト']];
  return `<div class="tools">${extra}<div class="seg">${M.map(([k, l]) => `<button data-mode="${k}" class="${k === 'off' ? 'offm' : ''}" aria-pressed="${UI.mode === k}">${l}</button>`).join('')}</div>
  <span class="tm"><input type="time" step="900" id="bs" value="${UI.bs}" aria-label="開始"> 〜 <input type="time" step="900" id="be" value="${UI.be}" aria-label="終了"></span>
  <button id="applyAll" class="ghost">全日に適用</button><button id="clearAv" class="ghost">${UI.arm === 'clr' ? '本当に全部休みにする' : 'すべて希望休に戻す'}</button></div>
  <p class="hint">何も入れていない日は<b>希望休</b>になります。出勤できる日だけ、時間を決めて「出勤可」で塗ってください（なぞると連続で塗れます）。曜日名を押すとその曜日すべてに同じ時間をコピー。スポイトで入力済みの日を押すと、その時間を拾って他の日に塗れます。</p>`;
}
function avCal(period, days, editable) {
  return `<div class="cal ${editable ? 'paint' : ''}">${[1, 2, 3, 4, 5, 6, 0].map((w) => editable ? `<button class="ch ${w === 0 ? 'su' : ''}" data-dow="${w}">${WD[w]}</button>` : `<div class="ch ${w === 0 ? 'su' : ''}">${WD[w]}</div>`).join('')}${weeks(period).flat().map((d) => (d ? avCell(days, d) : '<div class="cc blank"></div>')).join('')}</div>`;
}
function paint(d) {
  const a = paintTarget(); if (!a) return;
  if (UI.mode === 'pick') { const v = a[d]; if (v?.t === 'ok') { UI.bs = v.s; UI.be = v.e; UI.mode = 'ok'; render(); } return; }
  if (UI.mode === 'ok') { if (tm(UI.be) <= tm(UI.bs)) return; a[d] = { t: 'ok', s: UI.bs, e: UI.be }; }
  else delete a[d]; // 希望休 = 何も入れない
  const el = app.querySelector(`.paint [data-date="${d}"]`); if (el) el.outerHTML = avCell(a, d);
}

function vAv() {
  if (!S.emps.length) return '<div class="card empty">先に「従業員」タブで従業員を登録してください。</div>';
  if (!empOf(S, UI.avEmp)) UI.avEmp = S.emps[0].id;
  const D = dates(S.period), n = S.notes[UI.avEmp];
  const sel = `<select id="avEmp" style="width:auto;font-weight:700">${S.emps.map((e) => `<option value="${esc(e.id)}" ${e.id === UI.avEmp ? 'selected' : ''}>${esc(e.name)}</option>`).join('')}</select>`;
  return `<section class="card"><p class="hint">従業員が自分の画面から出した希望がここに届きます。電話などで聞いた分は、ここから代わりに入力できます。</p>
  ${avTools(sel)}
  ${n?.note || n?.at ? `<p class="memo"><b>本人のメモ</b> ${esc(n.note || '（なし）')}<small>最終更新 ${fmtAt(n.at)}</small></p>` : '<p class="memo"><small>まだ希望が提出されていません</small></p>'}
  ${avCal(S.period, S.avail[UI.avEmp], true)}</section>
  <section class="card"><h2>全員の提出状況</h2><p class="hint">黒＝出勤可、赤＝希望休（何も入力していない日も希望休です）。「未提出」の人は全日が希望休の扱いになります。</p>
  <div class="scroll"><table class="mx"><thead><tr><th>名前</th><th>更新</th>${D.map((d) => `<th>${md(d).split('/')[1]}<br>${WD[dow(d)]}</th>`).join('')}</tr></thead><tbody>
  ${S.emps.map((e) => `<tr><td>${esc(e.name)}</td><td class="at">${S.notes[e.id]?.at ? fmtAt(S.notes[e.id].at) : '未提出'}</td>${D.map((d) => { const a = S.avail[e.id]?.[d]; return `<td class="${a?.t === 'ok' ? 'ok' : 'off'}" title="${a?.t === 'ok' ? esc(a.s + '-' + a.e) : a?.t === 'off' ? '希望休' : ''}"></td>`; }).join('')}</tr>`).join('')}</tbody></table></div></section>`;
}

function vTpl() {
  const all = S.tpls.flatMap((t) => t.slots);
  const R0 = Math.floor(Math.min(...all.map((s) => tm(s.s)), 540) / 60) * 60, R1 = Math.ceil(Math.max(...all.map((s) => tm(s.e)), 1320) / 60) * 60, span = R1 - R0 || 60;
  const pc = (v) => Math.max(0, Math.min(100, ((tm(v) - R0) / span) * 100));
  const W7 = [1, 2, 3, 4, 5, 6, 0];
  return `<section class="card"><div class="bar2" style="justify-content:space-between"><div><h2>ワークスケジュール（必要人数のパターン）</h2><p class="hint" style="margin:0">1日の時間帯ごとに必要な人数を決めます。「通常」「ロングあり」のように候補を複数作り、日付ごとに使える候補を選ぶと、自動生成が出勤できる人に一番合う候補を選びます。</p></div><button class="dark" id="addTpl">＋ パターンを追加</button></div></section>
  <div class="tpls">${S.tpls.map((t) => `<div class="tpl"><div class="th"><input data-tn="${t.id}" value="${esc(t.name)}" aria-label="パターン名"><button class="x" data-del-tpl="${t.id}">${UI.arm === 't' + t.id ? '本当に削除' : '削除'}</button></div>
    <div class="tl" style="--h:${span / 60}">${t.slots.map((s) => `<div class="b ${tm(s.e) - tm(s.s) >= 480 ? 'lg' : ''}" style="margin-left:${pc(s.s)}%;width:${Math.max(4, pc(s.e) - pc(s.s))}%">${esc(s.label)} ×${esc(s.n)}</div>`).join('')}</div>
    <div class="rl"><span>${sh(fm(R0))}時</span><span>${sh(fm(R1))}時</span></div>
    <table class="stack"><thead><tr><th>枠名</th><th>開始</th><th>終了</th><th>人数</th><th>実働</th><th></th></tr></thead><tbody>${t.slots.map((s) => `<tr><td><input data-sf="${t.id}|${s.id}|label" value="${esc(s.label)}"></td><td><input type="time" step="900" data-sf="${t.id}|${s.id}|s" value="${esc(s.s)}"></td><td><input type="time" step="900" data-sf="${t.id}|${s.id}|e" value="${esc(s.e)}"></td><td><input type="number" min="0" max="20" data-sf="${t.id}|${s.id}|n" value="${esc(s.n)}" style="max-width:70px"></td><td class="law ${legalSpan(tm(s.e) - tm(s.s)) ? '' : 'bad'}">${(() => { const sp = tm(s.e) - tm(s.s), b = breakLen(sp); return legalSpan(sp) ? `実働${r1((sp - b) / 60)}h${b ? '・休憩' + b + '分' : ''}` : '法定超え（拘束9時間まで）'; })()}</td><td><button class="x" data-del-slot="${t.id}|${s.id}" aria-label="枠を削除">×</button></td></tr>`).join('')}</tbody></table>
    <div class="bar2" style="margin-top:8px"><button class="ghost" data-add-slot="${t.id}">＋ 枠を追加</button><span class="hint" style="margin:0">延べ ${r1(t.slots.reduce((n, s) => n + ((tm(s.e) - tm(s.s)) / 60) * (+s.n || 0), 0))} 時間・${t.slots.reduce((n, s) => n + (+s.n || 0), 0)} 人</span></div></div>`).join('') || '<div class="card empty">パターンがありません。</div>'}</div>
  ${S.tpls.length ? `<section class="card" style="margin-top:16px"><h2>曜日ごとの候補</h2><p class="hint">どれにもチェックがない曜日は定休日として扱います。</p>
  <div class="scroll"><table><thead><tr><th>パターン</th>${W7.map((w) => `<th style="text-align:center">${WD[w]}</th>`).join('')}</tr></thead><tbody>${S.tpls.map((t) => `<tr><td>${esc(t.name)}</td>${W7.map((w) => `<td style="text-align:center"><input type="checkbox" data-wk="${t.id}|${w}" ${arr(S.wk[w]).includes(t.id) ? 'checked' : ''} aria-label="${WD[w]} ${esc(t.name)}"></td>`).join('')}</tr>`).join('')}</tbody></table></div></section>
  <section class="card"><h2>日付ごとの候補</h2><p class="hint">祝日やイベント日など、曜日の設定と違う日だけ変更します。変更した日は太枠になります。</p>
  <div class="cal cal2">${W7.map((w) => `<div class="ch ${w === 0 ? 'su' : ''}">${WD[w]}</div>`).join('')}${weeks(S.period).flat().map((d) => { if (!d) return '<div class="cc blank"></div>'; const on = candIds(S, d), o = !!S.dayTpls[d]; return `<div class="cc ${o ? 'ov' : ''}"><b>${md(d)}</b>${S.tpls.map((t) => `<label class="chip"><input type="checkbox" data-dc="${d}|${t.id}" ${on.includes(t.id) ? 'checked' : ''}>${esc(t.name)}</label>`).join('')}${o ? `<button class="lnk" data-reset-dc="${d}">曜日の設定に戻す</button>` : ''}</div>`; }).join('')}</div></section>` : ''}`;
}

function rowWarn(d, i, x, ents) {
  if (!x.emp) return '未割当';
  const w = [], [, m] = stat(S, x.emp, d, x.s, x.e); if (m) w.push(m);
  if (ents.filter((o) => o.emp === x.emp).length > 1) w.push('同じ日に重複');
  if (ents.filter((o) => o.emp === x.emp).reduce((n, o) => n + workOf(o), 0) > LAW_DAY) w.push('実働8時間超え');
  if ((curL[x.emp]?.[wk(d)]?.h || 0) * 60 > LAW_WEEK) w.push('週40時間超え');
  ents.forEach((o, j) => { if (j !== i && isNG(S, x.emp, o.emp) && ov(o, x)) w.push('NG：' + (empOf(S, o.emp)?.name || '')); });
  return w.join('・');
}
function brLine(key, d, i, x) {
  if (!x.bs) return '';
  return `<div class="brl"><span>休憩${x.bm ? '（手動）' : '（自動）'} 実働${r1(workOf(x) / 60)}h</span><input type="time" step="900" data-${key}="${d}|${i}|bs" value="${esc(x.bs)}" aria-label="休憩開始"><input type="time" step="900" data-${key}="${d}|${i}|be" value="${esc(x.be)}" aria-label="休憩終了"></div>`;
}
function vDay(d, L) {
  const r = S.result[d], cs = candTpls(S, d), lock = !!S.lock[d], tpl = S.tpls.find((t) => t.id === r?.tpl), k = wk(d), rows = r?.rows || [], ex = r?.ex || [];
  const ents = [...rows.map((x) => ({ emp: x.emp, s: x.s, e: x.e, bs: x.bs, be: x.be })), ...ex.map((x) => ({ emp: empByName(S, x.name)?.id, s: x.s, e: x.e, bs: x.bs, be: x.be }))];
  const rank = { '○': 0, '△': 1, '休': 3 }; let bad = 0;
  const rh = rows.map((x, i) => {
    const w = rowWarn(d, i, x, ents); if (w) bad++;
    const sl = tpl?.slots.find((s) => s.id === x.sl);
    const op = S.emps.map((m) => { const [st] = stat(S, m.id, d, x.s, x.e), ng = ents.some((o, j) => j !== i && isNG(S, m.id, o.emp) && ov(o, x)), wl = L[m.id]?.[k] || { d: 0 }; return { r: rank[st] + (ng ? 4 : 0), h: `<option value="${esc(m.id)}" ${x.emp === m.id ? 'selected' : ''}>${st} ${esc(m.name)}${m.trainee ? '(研修)' : ''}　今週${wl.d}日${ng ? ' NG' : ''}</option>` }; }).sort((a, b) => a.r - b.r).map((o) => o.h).join('');
    const free = !x.sl, moved = sl && (sl.s !== x.s || sl.e !== x.e);
    return `<div class="pos ${free ? 'free' : ''}"><div class="lab"><b>${free ? '追加（ワークスケジュール外）' : esc(sl?.label || '枠')}</b>${free ? '' : `<span class="num">${sh(sl?.s || x.s)}–${sh(sl?.e || x.e)}${moved ? ' → 時間変更あり' : ''}</span>`}${w ? `<span class="w">${esc(w)}</span>` : ''}${free ? `<button class="x" data-delrow="${d}|${i}" style="margin-left:auto">削除</button>` : ''}</div>
    <select data-pos="${d}|${i}" aria-label="担当者"><option value="">— 未割当 —</option>${op}</select><input type="time" step="900" data-pt="${d}|${i}|s" value="${esc(x.s)}" aria-label="開始"><input type="time" step="900" data-pt="${d}|${i}|e" value="${esc(x.e)}" aria-label="終了">${brLine('pb', d, i, x)}</div>`;
  }).join('');
  const xh = ex.map((x, j) => {
    const m = empByName(S, x.name), dup = m && rows.some((o) => o.emp === m.id);
    return `<div class="pos tr"><div class="lab"><span class="tag">研修</span><b>人数に含めない</b>${dup ? '<span class="w">通常枠と重複</span>' : ''}<button class="x" data-deltr="${d}|${j}" style="margin-left:auto">削除</button></div>
    <input list="dl" data-xf="${d}|${j}|name" value="${esc(x.name)}" placeholder="名前（一覧から選ぶか入力）"><input type="time" step="900" data-xf="${d}|${j}|s" value="${esc(x.s)}" aria-label="開始"><input type="time" step="900" data-xf="${d}|${j}|e" value="${esc(x.e)}" aria-label="終了">${brLine('xb', d, j, x)}</div>`;
  }).join('');
  const opts = `${tpl ? '' : '<option value="">—</option>'}${S.tpls.map((t) => `<option value="${t.id}" ${r?.tpl === t.id ? 'selected' : ''}>${esc(t.name)}${cs.includes(t) ? '' : '（候補外）'}</option>`).join('')}`;
  const body = !r ? `<p class="closed">${cs.length ? 'まだ生成していません。' : '候補なし（定休日）'}</p>` : !tpl && !ex.length ? '<p class="closed">候補なし（定休日）</p>' : rh;
  return `<article class="day ${bad ? 'warn' : ''} ${lock ? 'lock' : ''}"><div class="dh"><h3>${md(d)}<small class="${dow(d) === 0 ? 'su' : ''}">(${WD[dow(d)]})</small></h3>
  <div class="r"><select data-tplsel="${d}" aria-label="ワークスケジュール">${opts}</select><label class="chk" style="min-height:0"><input type="checkbox" data-lock="${d}" ${lock ? 'checked' : ''}>固定</label></div></div>
  ${r && (tpl || rows.length || ex.length) ? gantt(d, L) : ''}
  <details class="lst-ed" ${UI.listOpen ? 'open' : ''}><summary>枠ごとに担当者・時間を編集（${rows.length}枠${ex.length ? '・研修' + ex.length + '人' : ''}）</summary>${body}${xh}</details>
  <div class="bar2" style="margin-top:8px"><button class="ghost" data-addfree="${d}">＋ ワークスケジュール外で追加</button><button class="ghost" data-addtr="${d}">＋ 研修を追加</button><button class="ghost" data-regen="${d}">この日を作り直す</button></div></article>`;
}
/* ---- 1日のタイムライン（棒グラフ） ---- */
function dayIssues(d) {
  const r = S.result[d]; if (!r) return 0; const rows = r.rows || [], ex = r.ex || [];
  const ents = [...rows.map((x) => ({ emp: x.emp, s: x.s, e: x.e, bs: x.bs, be: x.be })), ...ex.map((x) => ({ emp: empByName(S, x.name)?.id, s: x.s, e: x.e, bs: x.bs, be: x.be }))];
  return rows.filter((x, i) => rowWarn(d, i, x, ents)).length;
}
function gantt(d, L) {
  const r = S.result[d], tpl = S.tpls.find((t) => t.id === r?.tpl), rows = r?.rows || [], ex = r?.ex || [], k = wk(d);
  const ts = [...(tpl?.slots || []).flatMap((s) => [s.s, s.e]), ...rows.flatMap((x) => [x.s, x.e]), ...ex.flatMap((x) => [x.s, x.e]), ...S.emps.flatMap((m) => { const a = S.avail[m.id]?.[d]; return a?.t === 'ok' ? [a.s, a.e] : []; })].map(tm);
  const R0 = Math.floor(Math.min(...ts, 540) / 60) * 60, R1 = Math.ceil(Math.max(...ts, 1320) / 60) * 60, span = R1 - R0;
  const pc = (m) => ((m - R0) / span) * 100, pos = (s, e) => `left:${pc(tm(s))}%;width:${Math.max(0.8, pc(tm(e)) - pc(tm(s)))}%`;
  const ents = [...rows.map((x) => ({ emp: x.emp, s: x.s, e: x.e, bs: x.bs, be: x.be })), ...ex.map((x) => ({ emp: empByName(S, x.name)?.id, s: x.s, e: x.e, bs: x.bs, be: x.be }))];
  // 人数（30分ごと）
  const cells = []; for (let b = R0; b < R1; b += 30) {
    const mid = b + 15, need = (tpl?.slots || []).reduce((n, s) => n + (tm(s.s) <= mid && tm(s.e) > mid ? +s.n || 0 : 0), 0);
    const on = rows.filter((x) => x.emp && tm(x.s) <= mid && tm(x.e) > mid), brk = on.filter((x) => x.bs && tm(x.bs) <= mid && tm(x.be) > mid).length, have = on.length - brk;
    const cl = have >= need ? (have > need ? 'over' : need ? 'ok' : '') : have + brk >= need ? 'brs' : 'short';
    cells.push(`<span class="${cl}" title="${sh(fm(b))}〜 必要${need}人・配置${have}人${brk ? `（休憩中${brk}人）` : ''}">${need || have ? have + '/' + need : ''}</span>`);
  }
  const hours = []; for (let h = R0; h <= R1; h += 60) hours.push(`<span style="left:${pc(h)}%">${h / 60}</span>`);
  // 行（人ごと）
  const people = S.emps.map((m) => {
    const a = S.avail[m.id]?.[d], ri = rows.map((x, i) => (x.emp === m.id ? i : -1)).filter((i) => i >= 0), xi = ex.map((x, j) => (empByName(S, x.name)?.id === m.id ? j : -1)).filter((j) => j >= 0);
    const st = ri.length || xi.length ? 0 : a?.t === 'ok' ? 1 : 2;
    const first = Math.min(...ri.map((i) => tm(rows[i].s)), ...xi.map((j) => tm(ex[j].s)), a?.t === 'ok' ? tm(a.s) : 9999);
    return { m, a, ri, xi, st, first };
  }).filter((p) => p.st < 2 || UI.showOff).sort((x, y) => x.st - y.st || x.first - y.first);
  const bar = (kind, i, x, cls, label) => { const sp = tm(x.e) - tm(x.s) || 1, brk = x.bs ? `<i class="brk" style="left:${((tm(x.bs) - tm(x.s)) / sp) * 100}%;width:${((tm(x.be) - tm(x.bs)) / sp) * 100}%"></i>` : '';
    return `<div class="bar ${cls}" data-kind="${kind}" data-i="${i}" style="${pos(x.s, x.e)}" title="${esc(label)} ${sh(x.s)}–${sh(x.e)}${x.bs ? `　休憩 ${sh(x.bs)}–${sh(x.be)}` : ''}（ダブルクリックで外す）">${brk}<span>${sh(x.s)}–${sh(x.e)} ${esc(label)}</span></div>`; };
  const lane = (key, inner) => `<div class="gl" data-d="${d}" data-emp="${esc(key)}" data-r0="${R0}" data-r1="${R1}" style="--h:${span / 60}">${inner}</div>`;
  const rowsHtml = people.map(({ m, a, ri, xi, st }) => {
    const wl = L[m.id]?.[k] || { d: 0 };
    const inner = (a?.t === 'ok' ? `<div class="av" style="${pos(a.s, a.e)}"></div>` : '') +
      ri.map((i) => { const x = rows[i], sl = tpl?.slots.find((s) => s.id === x.sl), out = !avOKs(m.id, d, x), ng = ents.some((o, j) => j !== i && isNG(S, m.id, o.emp) && ov(o, x)); return bar('row', i, x, (x.sl ? '' : 'free ') + (out ? 'out ' : '') + (ng ? 'ng' : ''), x.sl ? sl?.label || '' : '追加'); }).join('') +
      xi.map((j) => bar('ex', j, ex[j], 'tr', '研修')).join('');
    return `<div class="gr ${st === 2 ? 'off' : ''}"><div class="nm" title="${esc(m.name)}">${esc(m.name)}<small>${st === 2 ? '休' : '今週' + wl.d + '日'}</small></div>${lane(m.id, inner)}</div>`;
  }).join('');
  const others = ex.map((x, j) => (empByName(S, x.name) ? '' : `<div class="gr"><div class="nm">${esc(x.name || '（名前なし）')}<small>研修</small></div>${lane('', bar('ex', j, x, 'tr', '研修'))}</div>`)).join('');
  const offN = S.emps.length - people.filter((p) => p.st < 2).length;
  return `<div class="gw"><div class="legend"><span><i class="lg-asg"></i>採用</span><span><i class="lg-av"></i>希望（出勤可）</span><span><i class="lg-tr"></i>研修</span><span><i class="lg-out"></i>希望外・NG</span><span><i class="lg-brk"></i>休憩</span><span class="cvl"><i class="lg-short"></i>人数不足</span><span><i class="lg-brs"></i>休憩中で不足</span></div>
  <div class="gh"><div></div><div class="t">${hours.join('')}</div></div>
  <div class="gc"><div class="nm">人数<small>配置/必要</small></div><div class="cv">${cells.join('')}</div></div>
  ${rowsHtml}${others}
  <div class="bar2 gfoot"><label class="chk" style="min-height:0"><input type="checkbox" id="showOff" ${UI.showOff ? 'checked' : ''}>希望休の人も表示（${offN}人）</label>
  <span class="hint" style="margin:0">棒の端をドラッグで時間を伸び縮み、真ん中で移動、ダブルクリックで外す。灰色をクリックで合う空き枠に入れ、空いている所をドラッグでワークスケジュール外の勤務を追加。</span></div></div>`;
}
const avOKs = (id, d, x) => { const a = S.avail[id]?.[d]; return a?.t === 'ok' && tm(a.s) <= tm(x.s) && tm(a.e) >= tm(x.e); };
function vSum(c, L) {
  const ks = Object.keys(c.wd).sort(), E = S.emps.filter((e) => !e.trainee || ks.some((k) => L[e.id]?.[k])); if (!E.length) return '';
  const cell = (w, t, tr) => { const cl = tr ? '' : w.d > t.d + 0.3 || w.h > t.h + 1 ? 'over' : w.d < t.d - 0.7 || w.h < t.h - 2 ? 'under' : ''; return `<td class="${cl}"><b class="n">${w.d}日 ${r1(w.h)}h</b>${tr ? '' : `<small>目標 ${r1(t.d)}日 ${r1(t.h)}h</small>`}</td>`; };
  return `<section class="card"><h2>契約との比較</h2><p class="hint">赤＝契約より多い、黄＝少ない。週の途中で期間が切れる週は、日数に合わせて目標を按分しています。</p><div class="scroll"><table class="sum"><thead><tr><th>名前</th><th>契約</th>${ks.map((k) => `<th>${md(k)}の週</th>`).join('')}<th>期間合計</th></tr></thead><tbody>
  ${E.map((e) => { const T = { d: 0, h: 0 }, W = { d: 0, h: 0 }; const cs = ks.map((k) => { const w = L[e.id]?.[k] || { d: 0, h: 0 }, t = tgt(e, k, c); T.d += t.d; T.h += t.h; W.d += w.d; W.h += w.h; return cell(w, t, e.trainee); }).join(''); return `<tr><td>${esc(e.name)}${e.trainee ? ' <span class="tag">研修</span>' : ''}</td><td class="num">週${esc(e.wDays)}日 ${esc(e.wHours)}h</td>${cs}${cell(W, T, e.trainee)}</tr>`; }).join('')}</tbody></table></div></section>`;
}
function vShift() {
  if (!S.emps.length || !S.tpls.length) return '<div class="card empty">従業員とワークスケジュールを登録すると、ここでシフトを作れます。</div>';
  const c = ctx(S), L = baseLoad(S, new Set(), c), D = c.D, unf = unfilled(S, D), has = D.some((d) => S.result[d]), lk = D.filter((d) => S.lock[d]).length;
  curL = L; const bad = illegalSlots(S);
  if (!D.includes(UI.day)) UI.day = D.find((d) => dayIssues(d)) || D[0];
  return `<section class="card"><div class="bar2" style="justify-content:space-between"><div class="bar2"><button class="pri" id="gen">${has ? '自動生成し直す' : '自動生成する'}</button>${lk ? `<button class="ghost" id="unlockAll">固定を解除（${lk}日）</button>` : ''}<span class="hint" style="margin:0">${esc(UI.msg)}</span></div>
  ${has ? `<div class="bar2"><span>未割当</span><span class="big ${unf ? 'bad' : ''}">${unf}</span><span>枠</span></div>` : ''}</div>
  ${bad.length ? `<p class="err">法定（実働8時間）を超える枠があるため、自動生成では誰も入れません：${esc(bad.join('、'))}。ワークスケジュールで拘束9時間以内にしてください。</p>` : ''}
  <p class="hint" style="margin-bottom:0">労働基準法に合わせ、1日の実働8時間・週40時間を超えないように作り、実働6時間を超える勤務には45分、8時間を超える勤務には60分の休憩を自動で入れます（休憩は他の人と重ならないようにずらします）。${S.locked ? '' : '<b class="bad">希望の受付中です。</b>締め切ってから作ると、途中で希望が変わる心配がありません（設定タブ）。'}候補の中から、出勤できる人で一番埋まるワークスケジュールを日ごとに選び、契約の日数・時間に近づくよう割り当てます。手で直した日は自動で「固定」になり、生成し直しても変わりません。作り終えたら「公開・一覧」から従業員に公開します。</p></section>
  ${has ? vSum(c, L) : ''}
  <div class="dstrip">${D.map((d) => { const n = dayIssues(d); return `<button data-day="${d}" aria-current="${d === UI.day}" class="${S.lock[d] ? 'lk' : ''}"><b>${md(d)}</b><small class="${dow(d) === 0 ? 'su' : ''}">${WD[dow(d)]}</small>${n ? `<i>${n}</i>` : ''}</button>`; }).join('')}</div>
  <div class="bar2 dnav"><button class="ghost" data-dstep="-1">← 前の日</button><button class="ghost" data-dstep="1">次の日 →</button><span class="hint" style="margin:0">赤い数字は直したほうがよい枠の数です</span></div>
  <div class="vday">${vDay(UI.day, L)}</div>`;
}
function vPub() {
  const D = dates(S.period), { table } = publishData(S);
  return `<section class="card"><div class="bar2" style="justify-content:space-between"><div><h2>従業員への公開</h2><p class="hint" style="margin:0">公開すると、従業員の「確定シフト」画面に表示されます。${S.shareAll ? '全員分の表と、本人のシフトを見せます。' : '本人のシフトだけを見せます。'}（設定タブで変更）<br>最後に公開した日時：<b>${fmtAt(S.pubAt)}</b></p></div>
  <div class="bar2"><button class="pri" id="publish">${S.pubAt ? '今の内容で公開し直す' : 'この内容で公開する'}</button>${S.pubAt ? `<button class="ghost" id="unpublish">${UI.arm === 'unpub' ? '本当に取り下げる' : '公開を取り下げる'}</button>` : ''}</div></div>${UI.flash && UI.flash !== 'setup' ? `<p class="ok-msg">${esc(UI.flash)}</p>` : ''}</section>
  <section class="card"><div class="bar2" style="justify-content:space-between"><h2>シフト一覧表</h2><button class="dark" id="cpTsv">表をコピー（Excelに貼り付け）</button></div>
  <div class="scroll"><table class="lst"><thead><tr><th>名前</th>${D.map((d) => `<th>${md(d)}<br>${WD[dow(d)]}</th>`).join('')}</tr></thead><tbody>
  ${table.map((r) => `<tr><td>${esc(r.name)}</td>${D.map((d) => `<td class="${String(r.days[d] || '').includes('研') ? 't' : ''}">${esc(r.days[d] || '').replace(/ \/ /g, '<br>')}</td>`).join('')}</tr>`).join('')}
  <tr><td>未割当</td>${D.map((d) => { const n = rowsOf(S, d).filter((x) => !x.emp).length; return `<td class="${n ? 'bad' : ''}">${n || ''}</td>`; }).join('')}</tr></tbody></table></div><textarea id="io" class="hide" aria-label="コピー用"></textarea><p class="hint" id="ioMsg"></p></section>`;
}
function vPw() {
  return `<section class="card narrow"><h2>パスワードの変更</h2><form id="fPw" class="col"><label>今のパスワード<input name="cur" type="password" autocomplete="current-password" required></label>
  <label>新しいパスワード（6文字以上）<input name="pw" type="password" autocomplete="new-password" required minlength="6"></label><label>新しいパスワード（確認）<input name="pw2" type="password" autocomplete="new-password" required></label>
  <button class="dark">変更する</button><p class="err" id="pwErr"></p></form></section>`;
}
function vSet() {
  return `<div class="grid2"><section class="card"><h2>対象期間と受付</h2>
  <div class="row"><label>開始日<input type="date" id="ps" value="${esc(S.period.start)}"></label><label>終了日<input type="date" id="pe" value="${esc(S.period.end)}"></label></div>
  <label class="chk"><input type="checkbox" id="locked" ${S.locked ? 'checked' : ''}>希望の受付を締め切る（従業員は見るだけになります）</label>
  <label class="chk"><input type="checkbox" id="shareAll" ${S.shareAll ? 'checked' : ''}>公開するとき、全員分の表も見せる</label>
  <p class="hint">期間を変えると、従業員の希望入力画面のカレンダーも切り替わります。前の期間の希望は残ります。</p></section>
  <section class="card"><h2>管理者</h2><p class="hint">管理者は希望・契約・一緒にしない組み合わせなど、すべてを見て編集できます。</p>
  ${S.admins.map((a) => `<span class="pill">${esc(a.loginId)}${a.id === S.ownerUid ? '（最初の管理者）' : ''}${a.id !== S.ownerUid && a.id !== me.uid ? `<button class="x" data-del-admin="${esc(a.id)}">${UI.arm === 'a' + a.id ? '本当に外す' : '外す'}</button>` : ''}</span>`).join('')}
  <form id="fAdmin" class="row" style="margin-top:12px" autocomplete="off"><label style="flex:1">従業員番号<input name="lid" required inputmode="numeric" pattern="[0-9０-９]*"></label><label style="flex:1">初期パスワード<input name="pw" required minlength="6" autocomplete="new-password"></label><button class="dark">管理者を追加</button></form><p class="err" id="adminErr"></p></section></div>
  <section class="card"><h2>テストデータ</h2>
  <p class="hint">動作確認用に、テスト従業員${TEST.length}人（従業員番号 ${TEST_BASE + 1}〜${TEST_BASE + TEST.length}、パスワードはすべて <b class="n">${TEST_PW}</b>）を、今の対象期間の希望と「一緒にしない組み合わせ」1組付きで登録します。この番号とパスワードでログインすれば、従業員側の画面も確認できます。名前には「テスト」が付き、「テストデータを消す」でまとめて削除できます。</p>
  <div class="bar2"><button class="dark" id="addTest" ${busy ? 'disabled' : ''}>${S.emps.some((e) => e.test) ? 'テストデータを入れ直す' : 'テストデータを入れる'}</button>${S.emps.some((e) => e.test) ? `<button class="ghost" id="delTest" style="color:var(--red)">${UI.arm === 'deltest' ? '本当に消す' : 'テストデータを消す'}</button>` : ''}<span class="hint" style="margin:0" id="testMsg">${esc(UI.testMsg || '')}</span></div></section>
  ${vPw()}`;
}
const TEST_BASE = 8000, TEST_PW = 'test1234';
// [名前, 週日数, 週時間, 研修中, 出勤できる曜日, 開始, 終了]
const TEST = [
  ['テスト佐藤', 5, 35, 0, [1, 2, 3, 4, 5], '09:00', '22:00'], ['テスト鈴木', 4, 26, 0, [1, 2, 3, 5, 6], '09:00', '18:00'],
  ['テスト高橋', 3, 18, 0, [2, 4, 6, 0], '15:00', '22:00'], ['テスト田中', 3, 15, 0, [1, 3, 5, 6, 0], '12:00', '22:00'],
  ['テスト伊藤', 2, 10, 0, [6, 0, 3], '09:00', '22:00'], ['テスト渡辺', 4, 24, 0, [1, 2, 4, 5, 0], '09:00', '22:00'],
  ['テスト山本', 2, 12, 0, [3, 4, 6, 1], '17:00', '22:00'], ['テスト小林', 3, 20, 0, [2, 3, 4, 6, 0], '09:00', '17:00'],
  ['テスト加藤', 4, 22, 0, [1, 2, 3, 4, 5, 6], '16:00', '22:00'], ['テスト中村', 2, 8, 1, [6, 0], '09:00', '15:00'],
];
async function addTestData() {
  busy = true; UI.testMsg = '登録中…'; render();
  const D = dates(S.period), ids = [];
  try {
    for (let i = 0; i < TEST.length; i++) {
      const [name, wDays, wHours, tr, ds, s, e] = TEST[i], num = String(TEST_BASE + i + 1);
      UI.testMsg = `登録中… ${i + 1}/${TEST.length}`; const m = $('#testMsg'); if (m) m.textContent = UI.testMsg;
      const u = await B.createAccount(num, TEST_PW, true);
      const days = {};
      D.forEach((d, j) => { if (ds.includes(dow(d))) days[d] = { t: 'ok', s, e }; if ((j + i * 3) % 11 === 4) days[d] = { t: 'off' }; });
      await B.set('staff/' + u, { name, loginId: num, wDays, wHours, trainee: !!tr, test: true, createdAt: Date.now() + i });
      await B.set('avail/' + u, { days, note: i === 3 ? '月末はテストのため少なめ希望（テストデータ）' : '', updatedAt: Date.now() });
      ids.push(u);
    }
    if (!isNG(S, ids[1], ids[5])) S.ng.push([ids[1], ids[5]]);
    saveState();
    UI.testMsg = `テスト従業員${TEST.length}人を登録しました。`;
  } catch (x) { UI.testMsg = '途中で止まりました：' + authMessage(x); }
  busy = false; render();
}
async function delTestData() {
  const T = S.emps.filter((e) => e.test).map((e) => e.id), up = {};
  T.forEach((id) => { up['staff/' + id] = null; up['avail/' + id] = null; up['published/mine/' + id] = null; });
  S.ng = S.ng.filter((p) => !p.some((x) => T.includes(x)));
  for (const d in S.result) { S.result[d].rows.forEach((r) => { if (T.includes(r.emp)) r.emp = null; }); }
  try { await B.update('', up); UI.testMsg = 'テストデータを消しました。ログイン用のアカウント（8001〜）はFirebaseに残りますが、何も見られません。'; } catch (x) { UI.testMsg = authMessage(x); }
  commitA();
}

/* ================= 従業員 ================= */
function startStaff() {
  P = { profile: null, settings: null, days: {}, note: '', loaded: false, all: null, mine: null };
  UI.tab = 'req';
  subs.push(B.on('staff/' + me.uid, (v) => { if (!v) { B.signOut(); return; } P.profile = v; render(); }));
  subs.push(B.on('public/settings', (v) => { P.settings = v || { period: defPeriod() }; render(); }));
  subs.push(B.on('published/all', (v) => { P.all = v; render(); }, () => {}));
  subs.push(B.on('published/mine/' + me.uid, (v) => { P.mine = v; render(); }, () => {}));
  B.get('avail/' + me.uid).then((v) => { P.days = v?.days || {}; P.note = v?.note || ''; P.at = v?.updatedAt || 0; P.loaded = true; render(); }).catch(() => { P.loaded = true; render(); });
}
const saveMine = debounce(async () => {
  UI.saveState = '保存中…'; setSave();
  try { P.at = Date.now(); await B.update('avail/' + me.uid, { days: pure(P.days) || {}, note: P.note.slice(0, 300), updatedAt: P.at }); UI.saveState = '保存しました ' + fmtAt(P.at); }
  catch (e) { UI.saveState = P.settings?.locked ? '受付が締め切られたため保存できませんでした' : '保存できませんでした：' + authMessage(e); }
  setSave();
}, 400);
const setSave = () => { const el = $('#saveState'); if (el) el.textContent = UI.saveState; };
function vReq() {
  if (!P.loaded || !P.settings) return '<p class="empty">読み込み中…</p>';
  const per = P.settings.period || defPeriod(), D = dates(per), locked = !!P.settings.locked;
  const ok = D.filter((d) => P.days[d]?.t === 'ok').length, off = D.filter((d) => P.days[d]?.t === 'off').length;
  return `<section class="card"><div class="bar2" style="justify-content:space-between"><div><h2>${md(per.start)} 〜 ${md(per.end)} の希望</h2>
  <p class="hint" style="margin:0">契約：週${esc(P.profile?.wDays)}日・${esc(P.profile?.wHours)}時間　／　出勤可 <b>${ok}</b>日・希望休 <b>${D.length - ok}</b>日</p></div>
  <span class="status ${locked ? 'closed-s' : ''}">${locked ? '受付終了' : '受付中'}</span></div></section>
  <section class="card">${locked ? '<p class="hint"><b>受付は締め切られました。</b>変更したいときは店長に直接連絡してください。</p>' : avTools() + '<p class="hint">入力した内容は自動で保存されます。</p>'}
  ${avCal(per, P.days, !locked)}
  <label class="memo-in">店長へのメモ（任意）<textarea id="note" maxlength="300" ${locked ? 'disabled' : ''} placeholder="例：テスト期間なので1/20〜24はなるべく少なめ希望">${esc(P.note)}</textarea></label>
  <p class="hint" id="saveState">${esc(UI.saveState || (P.at ? '最終保存 ' + fmtAt(P.at) : ''))}</p></section>`;
}
function vMine() {
  const m = P.mine, all = P.all, name = P.profile?.name;
  if (!m && !all) return '<section class="card empty">まだシフトが公開されていません。</section>';
  const per = m?.period || all?.period, D = per ? dates(per) : [];
  const myDays = D.filter((d) => arr(m?.days?.[d]).length);
  return `<section class="card"><h2>あなたのシフト</h2><p class="hint">公開日時 ${fmtAt(m?.at || all?.at)}</p>
  ${myDays.length ? `<ul class="mylist">${myDays.map((d) => `<li><b class="n">${md(d)}<small class="${dow(d) === 0 ? 'su' : ''}">(${WD[dow(d)]})</small></b>${arr(m.days[d]).map((x) => `<span>${x.tr ? '<span class="tag">研修</span> ' : esc(x.label || '') + ' '}<b class="n">${sh(x.s)}–${sh(x.e)}</b>${x.bs ? `<small class="brk-t">休憩 ${sh(x.bs)}–${sh(x.be)}</small>` : ''}</span>`).join('')}</li>`).join('')}</ul>` : '<p class="empty">この期間のシフトはありません。</p>'}</section>
  ${all ? `<section class="card"><h2>全員のシフト</h2><div class="scroll"><table class="lst"><thead><tr><th>名前</th>${D.map((d) => `<th>${md(d)}<br>${WD[dow(d)]}</th>`).join('')}</tr></thead><tbody>
  ${arr(all.table).map((r) => `<tr class="${r.name === name ? 'me' : ''}"><td>${esc(r.name)}</td>${D.map((d) => `<td>${esc(r.days?.[d] || '').replace(/ \/ /g, '<br>')}</td>`).join('')}</tr>`).join('')}</tbody></table></div></section>` : ''}`;
}

/* ================= 描画 ================= */
let ownerSet = null;
function render() {
  const a = document.activeElement; let sel = null;
  if (a && app.contains(a)) { const at = [...a.attributes].find((x) => x.name.startsWith('data-')); sel = at ? `[${at.name}="${CSS.escape(at.value)}"]` : a.id ? '#' + a.id : null; }
  const bar = $('#who'), tabs = $('#tabs');
  $('#localNote').innerHTML = isLocalMode ? '<div class="note">ローカルテストモードです（Firebase未設定）。このブラウザの中だけで動き、ログインの守りはありません。本番はREADMEの手順でFirebaseを設定してください。</div>' : '';
  if (!me) {
    bar.innerHTML = ''; tabs.innerHTML = '';
    app.innerHTML = vLogin(ownerSet !== null && ownerSet !== false);
    if (ownerSet === null) B.get('owner').then((v) => { ownerSet = !!v; render(); }).catch(() => { ownerSet = true; render(); });
    return;
  }
  bar.innerHTML = me.role === 'loading' ? '' : `<span>${esc(me.role === 'admin' ? '管理者' : me.role === 'staff' ? (P?.profile?.name || '') : '')}<small>${esc(me.loginId || '')}</small></span><button id="logout">ログアウト</button>`;
  if (me.role === 'loading') { tabs.innerHTML = ''; app.innerHTML = '<p class="empty">読み込み中…</p>'; return; }
  if (me.role === 'none') { tabs.innerHTML = ''; app.innerHTML = '<section class="card empty">このアカウントは従業員として登録されていません。店長に確認してください。<br><br><button id="logout2" class="dark">ログアウト</button></section>'; return; }
  const T = me.role === 'admin' ? ADMIN_TABS : STAFF_TABS;
  tabs.innerHTML = T.map(([k, l]) => `<button data-tab="${k}" aria-current="${UI.tab === k}">${l}</button>`).join('');
  if (me.role === 'admin') {
    if (!S.loaded) { app.innerHTML = '<p class="empty">読み込み中…</p>'; return; }
    paintTarget = () => (S.avail[UI.avEmp] ??= {});
    onPaintEnd = () => B.set('avail/' + UI.avEmp + '/days', pure(S.avail[UI.avEmp]) || {}).then(() => B.set('avail/' + UI.avEmp + '/updatedAt', Date.now())).catch((e) => { UI.msg = authMessage(e); render(); });
    app.innerHTML = ({ emp: vEmp, av: vAv, tpl: vTpl, shift: vShift, pub: vPub, set: vSet })[UI.tab]();
    $('#dl').innerHTML = S.emps.map((e) => `<option value="${esc(e.name)}"></option>`).join('');
  } else {
    paintTarget = () => P.days;
    onPaintEnd = () => saveMine();
    app.innerHTML = ({ req: vReq, mine: vMine, pw: vPw })[UI.tab]();
  }
  if (sel) app.querySelector(sel)?.focus();
}
function arm(key, fn) { if (UI.arm === key) { UI.arm = ''; fn(); } else { UI.arm = key; render(); setTimeout(() => { if (UI.arm === key) { UI.arm = ''; render(); } }, 4000); } }
async function copyText(text) { const io = $('#io'), msg = $('#ioMsg'); try { await navigator.clipboard.writeText(text); if (msg) msg.textContent = 'コピーしました'; } catch { if (io) { io.classList.remove('hide'); io.value = text; io.select(); } if (msg) msg.textContent = '下の欄を選択してコピーしてください'; } }
const isA = () => me?.role === 'admin', isS = () => me?.role === 'staff';

/* ================= イベント ================= */
document.addEventListener('submit', async (ev) => {
  const f = ev.target, el = f.elements; ev.preventDefault();
  if (f.id === 'fLogin') {
    const e = $('#loginErr'); e.textContent = '';
    try { await B.signIn(el.lid.value, el.pw.value); } catch (x) { e.textContent = authMessage(x); }
  }
  if (f.id === 'fSetup') {
    const e = $('#setupErr'), id = normId(el.lid.value); e.textContent = '';
    if (!validId(id)) return (e.textContent = '従業員番号は数字（10桁まで）で入力してください');
    if (el.pw.value !== el.pw2.value) return (e.textContent = 'パスワードが一致しません');
    settingUp = true;
    try {
      const u = await B.signUpSelf(id, el.pw.value);
      try { await B.update('', { owner: u, ['admins/' + u]: { loginId: id, at: Date.now() } }); }
      catch (x) { e.textContent = '既に管理者が登録されています'; settingUp = false; await B.signOut(); return; }
      settingUp = false; ownerSet = true;
      await B.set('public/settings', { period: defPeriod(), locked: false, shareAll: true });
      route({ uid: u });
    } catch (x) { settingUp = false; e.textContent = authMessage(x); }
  }
  if (f.id === 'fEmp' && isA()) {
    const n = el.n.value.trim(), id = normId(el.lid.value), pw = el.pw.value;
    if (!validId(id)) { UI.flash = '従業員番号は数字（10桁まで）で入力してください'; return render(); }
    if (S.emps.some((e) => e.name === n)) { UI.flash = '同じ名前の人がいます。区別できる名前にしてください（例：山田A）'; return render(); }
    busy = true; render();
    try {
      const u = await B.createAccount(id, pw);
      await B.set('staff/' + u, { name: n, loginId: id, wDays: +el.d.value || 0, wHours: +el.h.value || 0, trainee: el.t.checked, createdAt: Date.now() });
      UI.flash = `${n}さんを追加しました。従業員番号「${id}」と初期パスワードを本人に伝えてください。`;
    } catch (x) { UI.flash = authMessage(x); }
    busy = false; render(); $('#fEmp [name=n]')?.focus();
  }
  if (f.id === 'fAdmin' && isA()) {
    const id = normId(el.lid.value), e = $('#adminErr');
    if (!validId(id)) return (e.textContent = '従業員番号は数字（10桁まで）で入力してください');
    try { const u = await B.createAccount(id, el.pw.value); await B.set('admins/' + u, { loginId: id, at: Date.now() }); f.reset(); } catch (x) { e.textContent = authMessage(x); }
  }
  if (f.id === 'fPw') {
    const e = $('#pwErr'); e.textContent = '';
    if (el.pw.value !== el.pw2.value) return (e.textContent = '新しいパスワードが一致しません');
    try { await B.changePassword(el.cur.value, el.pw.value); f.reset(); e.textContent = '変更しました'; e.className = 'ok-msg'; } catch (x) { e.textContent = authMessage(x); }
  }
});

document.addEventListener('click', async (ev) => {
  const t = ev.target.closest('button'); if (!t) return; const ds = t.dataset;
  if (t.id === 'logout' || t.id === 'logout2') { B.signOut(); return; }
  if (ds.tab) { UI.tab = ds.tab; UI.arm = ''; UI.flash = ''; if (isA()) try { localStorage.setItem('autoshift-tab', UI.tab); } catch {} render(); scrollTo(0, 0); return; }
  // 希望カレンダー（共用）
  if (ds.mode) { UI.mode = ds.mode; return render(); }
  if (ds.dow !== undefined && t.closest('.paint')) { if (UI.mode === 'pick') return; const per = isA() ? S.period : P.settings.period; dates(per).filter((d) => dow(d) === +ds.dow).forEach(paint); onPaintEnd(); return render(); }
  if (t.id === 'applyAll') { if (UI.mode !== 'pick') { dates(isA() ? S.period : P.settings.period).forEach(paint); onPaintEnd(); } return render(); }
  if (t.id === 'clearAv') return arm('clr', () => { const a = paintTarget(); for (const k in a) delete a[k]; onPaintEnd(); render(); });
  if (!isA()) return;
  // ---- 以下は管理者だけ ----
  if (ds.delEmp) return arm('e' + ds.delEmp, async () => {
    const id = ds.delEmp; S.ng = S.ng.filter((p) => !p.includes(id));
    for (const d in S.result) S.result[d].rows.forEach((r) => { if (r.emp === id) r.emp = null; });
    try { await B.update('', { ['staff/' + id]: null, ['avail/' + id]: null }); } catch (e) { UI.msg = authMessage(e); }
    commitA();
  });
  if (t.id === 'addNg') { const a = $('#ngA').value, b = $('#ngB').value; if (a && b && a !== b && !isNG(S, a, b)) S.ng.push([a, b]); return commitA(); }
  if (ds.delNg) { S.ng.splice(+ds.delNg, 1); return commitA(); }
  if (t.id === 'addTpl') { const n = { id: uid(), name: 'パターン' + (S.tpls.length + 1), slots: [{ id: uid(), label: '早番', s: '09:00', e: '14:00', n: 1 }, { id: uid(), label: '遅番', s: '17:00', e: '22:00', n: 1 }] }; S.tpls.push(n); for (let w = 0; w < 7; w++) S.wk[w] = [...arr(S.wk[w]).filter((x) => x !== '-'), n.id]; return commitA(); }
  if (ds.delTpl) return arm('t' + ds.delTpl, () => { const id = ds.delTpl; S.tpls = S.tpls.filter((x) => x.id !== id); for (let w = 0; w < 7; w++) S.wk[w] = keep(arr(S.wk[w]).filter((x) => x !== id && x !== '-')); for (const d in S.dayTpls) S.dayTpls[d] = keep(S.dayTpls[d].filter((x) => x !== id && x !== '-')); commitA(); });
  if (ds.addSlot) { const tp = S.tpls.find((x) => x.id === ds.addSlot), l = tp.slots[tp.slots.length - 1]; tp.slots.push({ id: uid(), label: '枠', s: l?.s || '09:00', e: l?.e || '17:00', n: 1 }); return commitA(); }
  if (ds.delSlot) { const [ti, si] = ds.delSlot.split('|'), tp = S.tpls.find((x) => x.id === ti); tp.slots = tp.slots.filter((s) => s.id !== si); return commitA(); }
  if (ds.resetDc) { delete S.dayTpls[ds.resetDc]; return commitA(); }
  if (t.id === 'gen') {
    const list = dates(S.period).filter((d) => !S.lock[d]); t.textContent = '生成中…'; t.disabled = true;
    setTimeout(() => { gen(S, list, Math.max(40, Math.min(300, Math.floor(9000 / (list.length || 1))))); const u = unfilled(S, dates(S.period)); UI.msg = `${list.length}日分を生成しました${S.emps.some((e) => e.trainee) ? '（研修中の人は対象外）' : ''}。${u ? '埋まらない枠は、出勤できる人がいないか、法定時間を超えてしまう枠です。' : ''}`; commitA(); }, 30);
    return;
  }
  if (t.id === 'unlockAll') { S.lock = {}; return commitA(); }
  if (ds.regen) { const d = ds.regen; delete S.lock[d]; gen(S, [d], 150); return commitA(); }
  if (ds.addtr) { const d = ds.addtr, r = (S.result[d] ??= { tpl: '-', rows: [], ex: [] }); const f = r.rows[0]; r.ex.push({ name: S.emps.find((e) => e.trainee)?.name || '', s: f?.s || '09:00', e: f?.e || '17:00' }); S.lock[d] = true; return commitA(); }
  if (ds.deltr) { const [d, j] = ds.deltr.split('|'); S.result[d].ex.splice(+j, 1); return commitA(); }
  if (t.id === 'publish') {
    const { mine, table } = publishData(S), at = Date.now(), M = {};
    S.emps.forEach((e) => { M[e.id] = { period: S.period, at, days: mine[e.id]?.days || {} }; });
    try { await B.set('published', pure({ at, all: S.shareAll ? { period: S.period, at, table } : null, mine: M })); UI.flash = '公開しました。従業員の「確定シフト」に表示されます。'; } catch (e) { UI.flash = '公開できませんでした：' + authMessage(e); }
    return render();
  }
  if (t.id === 'unpublish') return arm('unpub', async () => { try { await B.remove('published'); UI.flash = '公開を取り下げました。'; } catch (e) { UI.flash = authMessage(e); } render(); });
  if (t.id === 'cpTsv') { const D = dates(S.period), { table } = publishData(S); return copyText([['名前', ...D.map((d) => `${md(d)}(${WD[dow(d)]})`)].join('\t'), ...table.map((r) => [r.name, ...D.map((d) => r.days[d] || '')].join('\t'))].join('\n')); }
  if (ds.day) { UI.day = ds.day; return render(); }
  if (ds.dstep) { const D = dates(S.period), i = D.indexOf(UI.day) + +ds.dstep; if (D[i]) UI.day = D[i]; return render(); }
  if (ds.addfree) { const d = ds.addfree, r = (S.result[d] ??= { tpl: '-', rows: [], ex: [] }); r.rows.push({ sl: null, emp: null, s: '09:00', e: '17:00' }); S.lock[d] = true; UI.listOpen = true; return commitA(); }
  if (ds.delrow) { const [d, i] = ds.delrow.split('|'); S.result[d].rows.splice(+i, 1); S.lock[d] = true; return commitA(); }
  if (t.id === 'addTest') return addTestData();
  if (t.id === 'delTest') return arm('deltest', delTestData);
  if (ds.delAdmin) return arm('a' + ds.delAdmin, async () => { try { await B.remove('admins/' + ds.delAdmin); } catch (e) { $('#adminErr').textContent = authMessage(e); } });
});

document.addEventListener('change', (ev) => {
  const t = ev.target, ds = t.dataset;
  if (t.id === 'bs' || t.id === 'be') { UI[t.id] = t.value; if (UI.mode !== 'ok') { UI.mode = 'ok'; render(); } return; }
  if (t.id === 'note' && isS()) { P.note = t.value; saveMine(); return; }
  if (!isA()) return;
  if (t.id === 'ps' || t.id === 'pe') { if (t.value) S.period[t.id === 'ps' ? 'start' : 'end'] = t.value; if (S.period.end < S.period.start) S.period.end = S.period.start; saveSettings(); return render(); }
  if (t.id === 'locked') { S.locked = t.checked; saveSettings(); return render(); }
  if (t.id === 'shareAll') { S.shareAll = t.checked; saveSettings(); return render(); }
  if (ds.e) {
    const [id, k] = ds.e.split('|'), e = empOf(S, id); let v;
    if (k === 'trainee') v = t.checked;
    else if (k === 'name') { const o = e.name; v = t.value.trim() || o; for (const d in S.result) S.result[d].ex.forEach((x) => { if (x.name === o) x.name = v; }); saveState(); }
    else v = +t.value || 0;
    B.update('staff/' + id, { [k]: v }).catch((x) => { UI.msg = authMessage(x); render(); }); return;
  }
  if (t.id === 'avEmp') { UI.avEmp = t.value; return render(); }
  if (t.id === 'showOff') { UI.showOff = t.checked; return render(); }
  if (ds.tn) { S.tpls.find((x) => x.id === ds.tn).name = t.value.trim() || '無題'; return commitA(); }
  if (ds.sf) { const [ti, si, k] = ds.sf.split('|'), s = S.tpls.find((x) => x.id === ti).slots.find((x) => x.id === si); s[k] = k === 'n' ? Math.max(0, +t.value || 0) : t.value; return commitA(); }
  if (ds.wk) { const [ti, w] = ds.wk.split('|'), a = arr(S.wk[w]).filter((x) => x !== '-'); S.wk[w] = keep(t.checked ? [...a, ti] : a.filter((x) => x !== ti)); return commitA(); }
  if (ds.dc) { const [d, ti] = ds.dc.split('|'), a = candIds(S, d).filter((x) => x !== '-'); S.dayTpls[d] = keep(t.checked ? [...new Set([...a, ti])] : a.filter((x) => x !== ti)); return commitA(); }
  if (ds.tplsel) { const d = ds.tplsel; if (t.value) { gen(S, [d], 150, t.value); S.lock[d] = true; } return commitA(); }
  if (ds.lock) { if (t.checked) S.lock[ds.lock] = true; else delete S.lock[ds.lock]; return commitA(); }
  if (ds.pos) { const [d, i] = ds.pos.split('|'); S.result[d].rows[+i].emp = t.value || null; S.lock[d] = true; return commitA(); }
  if (ds.pt) { const [d, i, k] = ds.pt.split('|'); if (t.value) S.result[d].rows[+i][k] = t.value; S.lock[d] = true; return commitA(); }
  if (ds.pb || ds.xb) { const [d, i, k] = (ds.pb || ds.xb).split('|'), x = ds.pb ? S.result[d].rows[+i] : S.result[d].ex[+i]; if (t.value) { x[k] = t.value; x.bm = true; } if (tm(x.be) <= tm(x.bs)) delete x.bm; S.lock[d] = true; return commitA(); }
  if (ds.xf) { const [d, j, k] = ds.xf.split('|'); S.result[d].ex[+j][k] = k === 'name' ? t.value.trim() : t.value; return commitA(); }
});

document.addEventListener('toggle', (ev) => { if (ev.target.classList?.contains('lst-ed')) UI.listOpen = ev.target.open; }, true);
/* ---- タイムラインのドラッグ ---- */
let gd = null, lastTap = {};
const gMin = (lane, x) => { const r = lane.getBoundingClientRect(), r0 = +lane.dataset.r0, r1 = +lane.dataset.r1; return Math.max(r0, Math.min(r1, Math.round((r0 + ((x - r.left) / r.width) * (r1 - r0)) / 15) * 15)); };
app.addEventListener('pointerdown', (ev) => {
  const lane = ev.target.closest('.gl'); if (!lane || !isA() || ev.button > 0) return;
  const d = lane.dataset.d, r = S.result[d]; if (!r) return;
  const b = ev.target.closest('.bar'), m = gMin(lane, ev.clientX);
  if (b) {
    const item = b.dataset.kind === 'row' ? r.rows[+b.dataset.i] : r.ex[+b.dataset.i], br = b.getBoundingClientRect();
    const edge = ev.clientX - br.left < 10 ? 'l' : br.right - ev.clientX < 10 ? 'r' : 'm';
    gd = { d, lane, el: b, item, mode: edge, m0: m, s0: tm(item.s), e0: tm(item.e) };
  } else {
    if (!lane.dataset.emp) return;
    gd = { d, lane, mode: 'new', emp: lane.dataset.emp, m0: m, s0: m, e0: m };
  }
  gd.moved = false; lane.setPointerCapture?.(ev.pointerId); ev.preventDefault();
});
app.addEventListener('pointermove', (ev) => {
  if (!gd) return;
  const m = gMin(gd.lane, ev.clientX), r0 = +gd.lane.dataset.r0, r1 = +gd.lane.dataset.r1; let s = gd.s0, e = gd.e0;
  if (gd.mode === 'l') s = Math.min(m, gd.e0 - 15);
  else if (gd.mode === 'r') e = Math.max(m, gd.s0 + 15);
  else if (gd.mode === 'm') { const dl = Math.max(r0 - gd.s0, Math.min(r1 - gd.e0, m - gd.m0)); s += dl; e += dl; }
  else { s = Math.min(gd.m0, m); e = Math.max(gd.m0, m); if (e - s < 15) return; }
  if (s === gd.ns && e === gd.ne) return;
  gd.ns = s; gd.ne = e; if (s !== gd.s0 || e !== gd.e0) gd.moved = true;
  if (!gd.el) { gd.el = document.createElement('div'); gd.el.className = 'bar free ghost'; gd.lane.appendChild(gd.el); }
  const span = r1 - r0; gd.el.style.left = ((s - r0) / span) * 100 + '%'; gd.el.style.width = ((e - s) / span) * 100 + '%';
  gd.el.innerHTML = `<span>${sh(fm(s))}–${sh(fm(e))}</span>`;
});
const gEnd = () => {
  if (!gd) return; const g = gd; gd = null; const r = S.result[g.d];
  if (g.moved) {
    if (g.mode === 'new') r.rows.push({ sl: null, emp: g.emp, s: fm(g.ns), e: fm(g.ne) });
    else { g.item.s = fm(g.ns); g.item.e = fm(g.ne); }
    S.lock[g.d] = true; return commitA();
  }
  if (g.mode !== 'new') { // 棒のダブルクリックで外す（ポインタを捕まえているので自前で判定）
    const now = Date.now();
    if (lastTap.item === g.item && now - lastTap.t < 450) {
      lastTap = {}; const i = r.rows.indexOf(g.item);
      if (i < 0) r.ex.splice(r.ex.indexOf(g.item), 1); else if (!g.item.sl) r.rows.splice(i, 1); else g.item.emp = null;
      S.lock[g.d] = true; return commitA();
    }
    lastTap = { item: g.item, t: now }; return;
  }
  if (g.mode === 'new') { // クリック：希望時間に合う空き枠に入れる
    const c = r.rows.map((x, i) => ({ x, i })).filter(({ x }) => !x.emp && avOKs(g.emp, g.d, x)).sort((p, q) => Math.abs((tm(p.x.s) + tm(p.x.e)) / 2 - g.m0) - Math.abs((tm(q.x.s) + tm(q.x.e)) / 2 - g.m0));
    if (c.length && !r.rows.some((x) => x.emp === g.emp)) { c[0].x.emp = g.emp; S.lock[g.d] = true; UI.msg = ''; return commitA(); }
    UI.msg = r.rows.some((x) => x.emp === g.emp) ? 'この人はこの日すでに入っています。棒をドラッグして時間を変えられます。' : 'この人の希望時間に合う空き枠がありません。ドラッグで時間を指定すると追加できます。'; render();
  }
};
app.addEventListener('pointerup', gEnd); app.addEventListener('pointercancel', () => { gd = null; render(); });

let drag = false, last = null, settingUp = false;
app.addEventListener('pointerdown', (ev) => { const c = ev.target.closest('.paint [data-date]'); if (!c) return; ev.preventDefault(); drag = UI.mode !== 'pick'; last = c.dataset.date; paint(last); });
addEventListener('pointermove', (ev) => { if (!drag) return; const el = document.elementFromPoint(ev.clientX, ev.clientY)?.closest('.paint [data-date]'); if (el && el.dataset.date !== last) { last = el.dataset.date; paint(last); } });
const end = () => { if (drag) { drag = false; onPaintEnd?.(); render(); } };
addEventListener('pointerup', end); addEventListener('pointercancel', end);

/* ================= 起動 ================= */
(async () => {
  try { B = await createStore(); } catch (e) { app.innerHTML = `<section class="card empty">Firebaseに接続できませんでした。firebase-config.js を確認してください。<br><small>${esc(e.message)}</small></section>`; return; }
  B.onAuth((u) => { if (settingUp) return; route(u); });
})();
