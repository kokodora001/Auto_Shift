// =============================================================
//  通信・ログインのレイヤー
//  - Firebase（本番）：Authentication + Realtime Database
//  - ローカルテストモード：localStorage だけで動く（セキュリティなし・動作確認用）
//  どちらも同じインターフェースを返すので、app.js は違いを意識しない。
// =============================================================
import { firebaseConfig } from './firebase-config.js?v=2.0.0';

const FIREBASE_VERSION = '10.14.1';
export const STORE_VERSION = '2.0.0';
// 従業員番号を Firebase のメール形式に変換する（例：1001 → emp1001@shift.example.com。実際にメールは送られない）
const MAIL_DOMAIN = 'shift.example.com';
// 全角数字やスペースが混ざっても半角数字にそろえる
export const normId = (id) => String(id ?? '').replace(/[０-９]/g, (c) => String.fromCharCode(c.charCodeAt(0) - 0xfee0)).replace(/\s/g, '');
export const validId = (id) => /^\d{1,10}$/.test(normId(id));
export const toEmail = (id) => `emp${normId(id)}@${MAIL_DOMAIN}`;

// パスワードは4文字以上。Firebase は6文字以上しか受け付けないので、内部で前に決まった文字を付けて保存する
export const MIN_PW = 4;
const PW_PREFIX = 'shift#';
const fbPw = (pw) => PW_PREFIX + String(pw);
const checkPw = (pw) => { if (String(pw).length < MIN_PW) throw { code: 'weak-password' }; };
const isBadCred = (e) => /invalid-credential|wrong-password|invalid-login/.test(String(e?.code));

export const isLocalMode =
  !firebaseConfig || !firebaseConfig.databaseURL ||
  new URLSearchParams(location.search).has('local');

export async function createStore() {
  return isLocalMode ? createLocalStore() : createFirebaseStore();
}

const authMessage = (e) => {
  const c = e?.code || '';
  if (c.includes('invalid-credential') || c.includes('wrong-password') || c.includes('user-not-found') || c.includes('invalid-email')) return '従業員番号かパスワードが違います';
  if (c.includes('email-already-in-use')) return 'この従業員番号は既に使われています';
  if (c.includes('weak-password')) return 'パスワードは4文字以上にしてください';
  if (c.includes('too-many-requests')) return '失敗が続いたので一時的にロックされています。しばらく待ってください';
  if (c.includes('requires-recent-login')) return '安全のため、一度ログアウトしてログインし直してから変更してください';
  if (c.includes('PERMISSION_DENIED') || /permission/i.test(e?.message || '')) return '権限がありません';
  return e?.message || 'エラーが発生しました';
};
export { authMessage };

// ---------------- Firebase ----------------
async function createFirebaseStore() {
  const base = `https://www.gstatic.com/firebasejs/${FIREBASE_VERSION}`;
  const { initializeApp, deleteApp } = await import(`${base}/firebase-app.js`);
  const A = await import(`${base}/firebase-auth.js`);
  const F = await import(`${base}/firebase-database.js`);
  const app = initializeApp(firebaseConfig);
  const auth = A.getAuth(app);
  const db = F.getDatabase(app);
  const ref = (p) => (p ? F.ref(db, p) : F.ref(db));

  return {
    mode: 'firebase',
    onAuth(cb) { return A.onAuthStateChanged(auth, (u) => cb(u ? { uid: u.uid } : null)); },
    // v1.7.0 より前に作ったアカウントは前置きなしで保存されているので、だめなら元のまま試す
    async signIn(id, pw) {
      try { await A.signInWithEmailAndPassword(auth, toEmail(id), fbPw(pw)); }
      catch (e) { if (!isBadCred(e) || String(pw).length < 6) throw e; await A.signInWithEmailAndPassword(auth, toEmail(id), pw); }
    },
    async signUpSelf(id, pw) { checkPw(pw); const r = await A.createUserWithEmailAndPassword(auth, toEmail(id), fbPw(pw)); return r.user.uid; },
    signOut() { return A.signOut(auth); },
    // 管理者が他の人のアカウントを作る。別インスタンスで作るので管理者はログアウトされない
    // reuse=true のときは、既にあるアカウントでもパスワードが合えばそのuidを返す（テストデータの入れ直し用）
    async createAccount(id, pw, reuse = false) {
      const sec = initializeApp(firebaseConfig, 'sec-' + Date.now() + Math.random());
      try {
        const sa = A.getAuth(sec);
        let u;
        checkPw(pw);
        try { u = (await A.createUserWithEmailAndPassword(sa, toEmail(id), fbPw(pw))).user.uid; }
        catch (e) {
          if (!reuse || !String(e?.code).includes('email-already-in-use')) throw e;
          try { u = (await A.signInWithEmailAndPassword(sa, toEmail(id), fbPw(pw))).user.uid; }
          catch (e2) { if (!isBadCred(e2)) throw e2; u = (await A.signInWithEmailAndPassword(sa, toEmail(id), pw)).user.uid; }
        }
        await A.signOut(sa);
        return u;
      } finally { await deleteApp(sec); }
    },
    async changePassword(cur, pw) {
      checkPw(pw);
      const u = auth.currentUser;
      try { await A.reauthenticateWithCredential(u, A.EmailAuthProvider.credential(u.email, fbPw(cur))); }
      catch (e) { if (!isBadCred(e) || String(cur).length < 6) throw e; await A.reauthenticateWithCredential(u, A.EmailAuthProvider.credential(u.email, cur)); }
      await A.updatePassword(u, fbPw(pw));
    },
    async get(p) { return (await F.get(ref(p))).val(); },
    set(p, v) { return F.set(ref(p), v); },
    update(p, obj) { return F.update(ref(p), obj); },
    remove(p) { return F.remove(ref(p)); },
    on(p, cb, err) { return F.onValue(ref(p), (s) => cb(s.val()), (e) => err?.(e)); },
  };
}

// ---------------- Local (テスト用) ----------------
function createLocalStore() {
  const KEY = 'autoshift.localdb', AKEY = 'autoshift.localauth', SKEY = 'autoshift.localsession';
  const bc = 'BroadcastChannel' in window ? new BroadcastChannel('autoshift-local') : null;
  const listeners = new Set(), authCbs = new Set();
  const load = (k, d) => { try { return JSON.parse(localStorage.getItem(k)) ?? d; } catch { return d; } };
  const store = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch {} };
  let root = load(KEY, {});
  const parts = (p) => String(p).split('/').filter(Boolean);
  const getAt = (p) => parts(p).reduce((o, k) => (o == null ? undefined : o[k]), root);
  const clean = (v) => JSON.parse(JSON.stringify(v ?? null), (k, x) => (x === null ? undefined : x));
  const setAt = (p, v) => {
    const ks = parts(p); if (!ks.length) { root = clean(v) || {}; return; }
    let o = root; ks.slice(0, -1).forEach((k) => { if (typeof o[k] !== 'object' || o[k] === null) o[k] = {}; o = o[k]; });
    const c = clean(v); if (c === undefined) delete o[ks.at(-1)]; else o[ks.at(-1)] = c;
  };
  const fire = () => { store(KEY, root); listeners.forEach((l) => l.cb(structuredClone(getAt(l.p) ?? null))); };
  const changed = () => { fire(); bc?.postMessage('db'); };
  bc?.addEventListener('message', (m) => { root = load(KEY, {}); if (m.data === 'db') fire(); });
  let session = load(SKEY, null);
  const emitAuth = () => authCbs.forEach((cb) => cb(session));
  const accounts = () => load(AKEY, {});
  const newAccount = (id, pw) => {
    if (!validId(id)) throw { code: 'invalid-email' };
    checkPw(pw);
    const a = accounts(), key = normId(id);
    if (a[key]) throw { code: 'email-already-in-use' };
    const u = 'local_' + Math.random().toString(36).slice(2, 10);
    a[key] = { pw, uid: u }; store(AKEY, a); return u;
  };
  return {
    mode: 'local',
    onAuth(cb) { authCbs.add(cb); setTimeout(() => cb(session)); return () => authCbs.delete(cb); },
    async signIn(id, pw) {
      const a = accounts()[normId(id)];
      if (!a || a.pw !== pw) throw { code: 'invalid-credential' };
      session = { uid: a.uid }; store(SKEY, session); emitAuth();
    },
    async signUpSelf(id, pw) { const u = newAccount(id, pw); session = { uid: u }; store(SKEY, session); emitAuth(); return u; },
    async signOut() { session = null; store(SKEY, null); emitAuth(); },
    async createAccount(id, pw, reuse = false) {
      const a = accounts()[normId(id)];
      if (reuse && a && a.pw === pw) return a.uid;
      return newAccount(id, pw);
    },
    async changePassword(cur, pw) {
      const a = accounts(), k = Object.keys(a).find((x) => a[x].uid === session?.uid);
      if (!k || a[k].pw !== cur) throw { code: 'invalid-credential' };
      checkPw(pw);
      a[k].pw = pw; store(AKEY, a);
    },
    async get(p) { return structuredClone(getAt(p) ?? null); },
    async set(p, v) { setAt(p, v); changed(); },
    async update(p, obj) { for (const k in obj) setAt(parts(p).concat(parts(k)).join('/'), obj[k]); changed(); },
    async remove(p) { setAt(p, null); changed(); },
    on(p, cb) { const l = { p, cb }; listeners.add(l); setTimeout(() => cb(structuredClone(getAt(p) ?? null))); return () => listeners.delete(l); },
  };
}
