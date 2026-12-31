// 博樂居家系統
// 直接呼叫 Supabase 的 REST API（不需要額外套件）。

const CFG = window.BOLE_CONFIG || {};
const BASE = (CFG.url || '').replace(/\/+$/, '');
const KEY = CFG.anonKey || '';

/* ================= 小工具 ================= */
const $ = (s, el = document) => el.querySelector(s);
const $$ = (s, el = document) => [...el.querySelectorAll(s)];
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const store = {
  get(k) { try { return JSON.parse(localStorage.getItem(k)); } catch { return null; } },
  set(k, v) { try { localStorage.setItem(k, JSON.stringify(v)); } catch { /* 無法儲存時略過 */ } },
  del(k) { try { localStorage.removeItem(k); } catch { /* 略過 */ } },
};
const todayISO = () => { const d = new Date(); d.setMinutes(d.getMinutes() - d.getTimezoneOffset()); return d.toISOString().slice(0, 10); };
const rocYear = (iso) => (iso ? Number(iso.slice(0, 4)) - 1911 : null);
const fmtDate = (iso) => (iso ? `${rocYear(iso)}/${iso.slice(5, 7)}/${iso.slice(8, 10)}` : '');
const fmtMD = (iso) => (iso ? `${Number(iso.slice(5, 7))}/${Number(iso.slice(8, 10))}` : '');
const fmtTime = (ts) => { if (!ts) return ''; const d = new Date(ts); return `${d.getFullYear() - 1911}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`; };
// 系統內所有日期統一民國年；月份字串（YYYY-MM，例如 auditCases() 用的 visit_month/nextDue）轉成「民國年/MM」，
// 不是這個格式的字串（例如「尚無訪視歷史」這種文字狀態）原樣輸出，不強制轉換。
const fmtMonth = (ym) => { if (!ym || !/^\d{4}-\d{2}$/.test(ym)) return ym || ''; const [y, m] = ym.split('-'); return `${Number(y) - 1911}/${m}`; };
const opt = (v, label, sel) => `<option value="${esc(v)}"${String(v) === String(sel ?? '') ? ' selected' : ''}>${esc(label)}</option>`;
// 00:00~24:00、每 5 分鐘一格的時間下拉選單（給個案細項與安排的時段用），避免原生 time 欄位跳出上午/下午選擇。
const TIME_OPTIONS = (() => {
  const out = ['<option value="">--:--</option>'];
  for (let m = 0; m <= 24 * 60; m += 5) {
    const v = `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;
    out.push(`<option value="${v}">${v}</option>`);
  }
  return out.join('');
})();
// 全站只要是「全部／新莊／淡水」的頁面篩選，一律用這組 .seg 卡片樣式呈現
// （<div class="seg" role="group" aria-label="區域">…<button data-xxxregion>…</div>，
// 參考 viewInquiries 的寫法），不要用下拉選單或 checkbox；之後新增功能需要
// 區域篩選時也請沿用同一組樣式，保持全站一致。
const REGIONS = ['新莊', '淡水'];
// 新北市居服月回填表單（報表中心→google月報）要求統計的 6 種特殊訓練/證照取得
// 人數。管理頁面（居服員／居督）用這份清單畫勾選用的特殊證照小卡，跟資料庫
// special_certificates 的 cert_key 一一對應，兩邊改動要一起改（見
// sql/49_special_certificates.sql）。
const CERT_LIST = [
  ['cna3', '照顧服務員單一級技術士證'],
  ['dementia20', '失智症照顧服務20小時訓練課程'],
  ['disability_core', '身心障礙支持服務核心課程'],
  ['foot_care', '長期照顧足部照護服務訓練'],
  ['airway_suction', '人工氣道管內分泌物之清潔、抽吸與移除訓練'],
  ['oral_suction', '口腔內（懸雍垂之前）分泌物之清潔、抽吸與移除訓練'],
];
// 管理頁面欄位太多放不下全名，表頭用這份縮寫＋title 顯示全名（滑鼠停留看得到）。
const CERT_ABBR = { cna3: '單一級', dementia20: '失智', disability_core: '身心障礙', foot_care: '足部', airway_suction: '氣道管路', oral_suction: '口腔' };
const STATUSES = ['問案中', '成案', '未成案'];

function toast(msg, isErr = false) {
  const t = $('#toast'); t.textContent = msg; t.className = 'show' + (isErr ? ' err' : '');
  clearTimeout(toast._t); toast._t = setTimeout(() => { t.className = ''; }, isErr ? 5000 : 2500);
}

function modal(html, onMount, onClose, opts) {
  const root = $('#modal-root');
  const lockClose = Boolean(opts?.lockClose); // 表單內容較多、容易不小心點背景或按 Esc 導致資料遺失時用，僅能按「取消」關閉。
  root.innerHTML = `<div class="modal-bg"><div class="modal" role="dialog" aria-modal="true">${html}</div></div>`;
  const close = () => { if (!root.firstElementChild) return; root.innerHTML = ''; document.removeEventListener('keydown', onKey); onClose?.(); };
  const onKey = (e) => { if (e.key === 'Escape' && !lockClose) close(); };
  document.addEventListener('keydown', onKey);
  $('.modal-bg', root).addEventListener('click', (e) => { if (e.target.classList.contains('modal-bg') && !lockClose) close(); });
  onMount?.($('.modal', root), close);
  $('.modal input, .modal select, .modal textarea, .modal button', root)?.focus();
  return close;
}

function confirmBox(text, okLabel = '確定', danger = false) {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value, close) => {
      if (settled) return;
      settled = true;
      close?.();
      resolve(value);
    };
    modal(`<p style="margin:0">${esc(text)}</p><div class="acts"><button type="button" class="btn" data-no>取消</button><button type="button" class="btn ${danger ? 'danger' : 'primary'}" data-yes>${esc(okLabel)}</button></div>`,
      (m, close) => {
        $('[data-no]', m).onclick = () => finish(false, close);
        $('[data-yes]', m).onclick = () => finish(true, close);
      }, () => finish(false));
  });
}

/* ================= 登入 ================= */
let session = store.get('bole.session');
const LOGIN_DOMAIN = 'bole-inquiry.local';
const codeToEmail = (code) => `${code.trim().toLowerCase()}@${LOGIN_DOMAIN}`;

async function authCall(path, body, bearer) {
  const res = await fetch(`${BASE}/auth/v1/${path}`, {
    method: path === 'user' ? 'PUT' : 'POST',
    headers: { apikey: KEY, 'Content-Type': 'application/json', ...(bearer ? { Authorization: `Bearer ${bearer}` } : {}) },
    body: JSON.stringify(body || {}),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(data.error_description || data.msg || data.message || data.error || `登入服務錯誤（${res.status}）`);
  return data;
}

function keepSession(d) {
  session = { access_token: d.access_token, refresh_token: d.refresh_token, expires_at: d.expires_at || Math.floor(Date.now() / 1000) + (d.expires_in || 3600), user: d.user };
  store.set('bole.session', session);
}

async function signIn(email, password) {
  keepSession(await authCall('token?grant_type=password', { email, password }));
}

async function accessToken() {
  if (!session) throw new AuthError();
  if (session.expires_at * 1000 - Date.now() < 60_000) {
    try { keepSession(await authCall('token?grant_type=refresh_token', { refresh_token: session.refresh_token })); }
    catch { signOutLocal(); throw new AuthError(); }
  }
  return session.access_token;
}

function signOutLocal() { session = null; store.del('bole.session'); }
async function signOut() {
  try { if (session) await authCall('logout', {}, session.access_token); } catch { /* 已失效也沒關係 */ }
  signOutLocal(); me = null; location.hash = '#/'; render();
}

class AuthError extends Error { constructor() { super('請重新登入'); } }

/* ================= 資料存取 ================= */
async function rest(method, path, { params, body, prefer, headers } = {}) {
  const tok = await accessToken();
  const qs = params ? '?' + new URLSearchParams(params).toString() : '';
  const res = await fetch(`${BASE}/rest/v1/${path}${qs}`, {
    method,
    headers: { apikey: KEY, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}), ...(headers || {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 401) { signOutLocal(); throw new AuthError(); }
  const text = await res.text();
  const data = text ? JSON.parse(text) : null;
  if (!res.ok) {
    const m = data?.message || `資料庫錯誤（${res.status}）`;
    throw new Error(/row-level security|permission denied/.test(m) ? '你的帳號沒有這個操作的權限'
      : /inquiries_case_no_uniq/.test(m) ? '這個仁寶案號已經連結到另一筆問案了'
      : m);
  }
  return data;
}

const db = {
  get: (table, params) => rest('GET', table, { params }),
  // 大表（像 rk_visits 這種上萬筆的訪視歷史）分頁抓取：
  // 原本用「offset 分頁」實測發現 Postgres 底層會隨著 offset 越深越慢——offset=0 抓一頁約
  // 0.3~0.4 秒，offset=13000 抓同樣大小的一頁卻要 2.8 秒（要整批掃過＋丟棄前面 13000 筆才拿得到
  // 下一批），這是 OFFSET 分頁的已知通病，不是網路或併發的問題，之前改成「平行抓取」頂多是讓這些
  // 變慢的請求同時發生，總時間只有小幅改善（14 頁要 16~35 秒）。
  // 改成「id 遊標分頁」（下一頁用 id > 上一頁最後一筆的 id，直接走主鍵索引）後，不管第幾頁速度都
  // 差不多快，同樣 14 頁實測只要約 5 秒。只有在呼叫端沒有自訂 order 時才能這樣做（遊標分頁的前提
  // 是依 id 排序；系統裡少數幾個呼叫會自訂 order 做下拉選單/列表排序用，那些資料表都很小、
  // 用不到第二頁，所以維持原本的 offset 分頁，兩種情況分開處理，互不影響。
  async all(table, params = {}) {
    const size = 1000;
    if (params.order) {
      // 呼叫端指定了排序（通常是小型清單，一頁抓得完），用原本的 offset 分頁即可。
      const out = [];
      for (let off = 0; ; off += size) {
        const page = await rest('GET', table, { params: { ...params, limit: size, offset: off } });
        out.push(...page);
        if (page.length < size) return out;
      }
    }
    // 沒指定排序：用 id 遊標分頁，自動確保 select 裡有 id 可以當遊標（即使呼叫端的 select 沒寫 id）。
    const selectWithId = params.select && !params.select.split(',').includes('id') ? `id,${params.select}` : params.select;
    const pageParams = { ...params, ...(selectWithId ? { select: selectWithId } : {}), order: 'id' };
    const fetchPage = async (lastId, triesLeft = 3) => {
      try { return await rest('GET', table, { params: { ...pageParams, limit: size, ...(lastId === null ? {} : { id: `gt.${lastId}` }) } }); }
      catch (e) {
        if (triesLeft <= 1) throw e;
        await new Promise((r) => setTimeout(r, 400));
        return fetchPage(lastId, triesLeft - 1);
      }
    };
    const out = [];
    let lastId = null;
    for (;;) {
      const page = await fetchPage(lastId);
      out.push(...page);
      if (page.length < size) return out;
      lastId = page[page.length - 1].id;
    }
  },
  insert: (table, body) => rest('POST', table, { body, prefer: 'return=representation' }).then((r) => r[0]),
  insertMany: (table, rows) => rest('POST', table, { body: rows, prefer: 'return=minimal' }),
  upsert: (table, body, onConflict) => rest('POST', table, { params: { on_conflict: onConflict }, body, prefer: 'resolution=merge-duplicates,return=representation' }).then((r) => r[0]),
  upsertMany: (table, rows, onConflict) => rest('POST', table, { params: { on_conflict: onConflict }, body: rows, prefer: 'resolution=merge-duplicates,return=minimal' }),
  update: (table, id, body) => rest('PATCH', table, { params: { id: `eq.${id}` }, body, prefer: 'return=representation' }).then((r) => {
    if (!r.length) throw new Error('你的帳號沒有這個操作的權限');
    return r[0];
  }),
  async remove(table, id) {
    const r = await rest('DELETE', table, { params: { id: `eq.${id}` }, prefer: 'return=representation' });
    if (!r.length) throw new Error('你的帳號沒有這個操作的權限');
  },
};

// 管理後台「督導與帳號」的建立／重設密碼／刪除登入帳號，呼叫 admin-staff-account
// 這個 Edge Function（它持有 service role key，前端 anon key 做不到這些操作）。
async function callStaffAccount(action, staffId, extra) {
  const tok = await accessToken();
  const res = await fetch(`${BASE}/functions/v1/admin-staff-account`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, staff_id: staffId, ...(extra || {}) }),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(data.error || `帳號服務錯誤（${res.status}）`);
  return data;
}

/* ================= 附件上傳（Supabase Storage） ================= */
// 直接打 Storage 的 REST API，不用額外套件，跟 rest() 同一套風格。目前只有
// 居服員稽核的附件在用；路徑規則、權限檢查見 sql/32_caregiver_audit_attachments.sql。
const randFileId = () => `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
const fmtBytes = (n) => (n >= 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`);
const encodeStoragePath = (path) => path.split('/').map(encodeURIComponent).join('/');
function storageErrMsg(text, fallback) {
  try { const d = JSON.parse(text); return d.message || d.error || fallback; } catch { return fallback; }
}
async function storageUpload(bucket, path, file) {
  const tok = await accessToken();
  const res = await fetch(`${BASE}/storage/v1/object/${bucket}/${encodeStoragePath(path)}`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${tok}`, 'Content-Type': file.type || 'application/octet-stream' },
    body: file,
  });
  if (!res.ok) throw new Error(storageErrMsg(await res.text(), `上傳失敗（${res.status}）`));
}
async function storageSignedUrl(bucket, path, expiresIn = 60) {
  const tok = await accessToken();
  const res = await fetch(`${BASE}/storage/v1/object/sign/${bucket}/${encodeStoragePath(path)}`, {
    method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ expiresIn }),
  });
  const text = await res.text();
  const data = text ? JSON.parse(text) : {};
  if (!res.ok) throw new Error(data.message || '取得下載連結失敗');
  return `${BASE}${data.signedURL}`;
}
async function storageRemove(bucket, paths) {
  const tok = await accessToken();
  const res = await fetch(`${BASE}/storage/v1/object/${bucket}`, {
    method: 'DELETE',
    headers: { apikey: KEY, Authorization: `Bearer ${tok}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ prefixes: paths }),
  });
  if (!res.ok) throw new Error(storageErrMsg(await res.text(), '刪除附件失敗'));
}

// 建立／重設密碼都需要輸入密碼，共用這個小 modal。
function promptPassword(title, onSubmit) {
  modal(`<h2>${esc(title)}</h2>
    <label class="f">密碼（至少 8 碼）<input type="text" id="acctPw" autocomplete="off"></label>
    <p class="err-text" id="acctPwErr" hidden></p>
    <div class="acts"><button type="button" class="btn" data-no>取消</button><button type="button" class="btn primary" data-yes>確定</button></div>`,
  (m, close) => {
    $('[data-no]', m).onclick = close;
    $('[data-yes]', m).onclick = async () => {
      const pw = $('#acctPw', m).value;
      const er = $('#acctPwErr', m);
      if (pw.length < 8) { er.textContent = '密碼至少需要 8 碼'; er.hidden = false; return; }
      try { await onSubmit(pw); close(); } catch (e) { er.textContent = e.message; er.hidden = false; }
    };
  });
}

/* ================= 目前使用者與選項 ================= */
let me = null;            // 登入者在 staff 表的資料
let L = null;             // 下拉選項
const isDirector = () => me && (me.role === 'director' || me.role === 'admin');
const isAdmin = () => me && me.role === 'admin';
// 行政：只開放編輯個案清單的「結案箱年度」，其他主任／管理者專屬功能一律看不到、也不能動。
const isArchiveClerk = () => me && me.role === 'clerk';
const canEditArchiveBox = () => isDirector() || isArchiveClerk();
// 轉未成案：限主任/管理者——跟 DB 端 case_roster_revert_to_noncase() 的權限判斷必須
// 一致，這裡只是先擋 UI，真正的授權仍以資料庫函式內的檢查為準。
const canRevertCase = () => isDirector();

async function loadMe() {
  const rows = await db.get('staff', { user_id: `eq.${session.user.id}`, active: 'eq.true', select: '*' });
  me = rows[0] || null;
}

async function loadLookups() {
  const [units, nc, rj, cond, sc, cg, staff, permGrants, pagePerms] = await Promise.all([
    db.all('referral_units', { order: 'sort,name' }), db.all('nc_reasons', { order: 'sort,name' }),
    db.all('reject_reasons', { order: 'sort,name' }), db.all('special_conditions', { order: 'sort,name' }),
    db.all('service_codes', { order: 'sort,name' }),
    db.all('caregivers', { order: 'name' }), db.all('staff', { order: 'code,name' }),
    db.all('staff_permission_grants', { select: 'staff_id,permission_key' }),
    // role_page_permissions 是複合主鍵（role, page_key），沒有 id 欄位，db.all()
    // 沒指定 order 時預設的「id 遊標分頁」用不了，一定要指定 order（跟
    // todo_assignees 踩過同一個坑）。
    db.all('role_page_permissions', { order: 'role' }),
  ]);
  const byId = (a) => Object.fromEntries(a.map((x) => [x.id, x]));
  // 督導下拉選單順序：先新莊（依員編）、後淡水（依員編），跟 REGIONS 的區域順序一致；
  // 區域是 null 的（還沒設定區域）排最後。
  staff.sort((a, b) => {
    const ra = REGIONS.indexOf(a.region), rb = REGIONS.indexOf(b.region);
    return (ra < 0 ? 99 : ra) - (rb < 0 ? 99 : rb) || (a.code || '').localeCompare(b.code || '') || a.name.localeCompare(b.name);
  });
  L = { units, nc, rj, cond, sc, cg, staff, unitById: byId(units), ncById: byId(nc), rjById: byId(rj), condById: byId(cond), scById: byId(sc), cgById: byId(cg), staffById: byId(staff) };
  // 通用業務權限：{staff_id}:{permission_key} 這種字串組成 Set，之後要加其他業務的
  // 授權判斷，程式裡只要多寫一個 permission_key 字串，不用改資料結構。
  L.permSet = new Set(permGrants.map((g) => `${g.staff_id}:${g.permission_key}`));
  // 頁面可見性矩陣：{role}:{page_key} → visible，以角色為單位，跟上面的業務權限
  // （以個人為單位）是兩種不同性質的授權，刻意分開存放。查無資料列（理論上不該
  // 發生，migration 已經把現有行為全部 seed 進去）時預設可見，不要因為資料庫
  // 一時查不到就把整個導覽列擋光。
  L.pagePermMap = new Map(pagePerms.map((p) => [`${p.role}:${p.page_key}`, p.visible]));
}
// 這個角色看不看得到某個頁面：查矩陣，查無資料時預設可見（fail-open，避免
// migration 還沒跑完或資料列意外缺漏時擋住所有人進不去任何頁面）。
const canSeePage = (pageKey) => { const v = L.pagePermMap?.get(`${me?.role}:${pageKey}`); return v !== false; };
// 主任/管理者一律視為有任何業務權限（跟資料庫端 is_director() 的判斷一致），
// 不用特別幫他們在 staff_permission_grants 裡勾選。
const hasPerm = (key, staffId = me?.id) => isDirector() || (staffId != null && L.permSet?.has(`${staffId}:${key}`));

// 下拉選單：只列啟用中的，但目前已選的值即使停用也保留
const activeOr = (list, cur) => list.filter((x) => x.active || String(x.id) === String(cur ?? ''));

/* ================= 外框與導覽 ================= */
let pendingJudge = 0;
async function refreshJudgeCount() {
  if (!isDirector()) return;
  try {
    const rows = await db.all('matches', { select: 'id', result: 'eq.拒絕', judgement: 'is.null' });
    pendingJudge = rows.length;
  } catch { pendingJudge = 0; }
  drawNav();
}

// 待辦事項導覽列紅字提醒：比照拒案判定的作法，統計「被交辦給自己、自己還沒
// 標記完成」的件數（不含每月範本本身，只算實際要做的事項；每人獨立計算，
// 不受其他被指派人的完成狀態影響），讓人一眼看出還有多少事沒做。
let pendingMyTodos = 0;
async function refreshMyTodoCount() {
  if (!me) return;
  try {
    const mine = await db.all('todo_assignees', { select: 'todo_id', staff_id: `eq.${me.id}`, completed_at: 'is.null', order: 'todo_id' });
    const ids = mine.map((a) => a.todo_id);
    if (!ids.length) { pendingMyTodos = 0; }
    else {
      const rows = await db.all('todos', { select: 'id', id: `in.(${ids.join(',')})`, is_monthly: 'eq.false' });
      pendingMyTodos = rows.length;
    }
  } catch { pendingMyTodos = 0; }
  drawNav();
}

function drawNav() {
  const h = location.hash || '#/';
  // 每個頁面的可見性改成查「頁面權限」矩陣（以角色為單位，管理頁面可調整），
  // 不再是寫死判斷角色；頁面裡面的細部操作權限（只有管理者能刪帳號之類）
  // 完全不受這裡影響，繼續維持原本寫死在各自功能裡的判斷。
  const allItems = [
    ['inquiries', '#/', '問案', /^#\/($|i\/|new)/],
    ['cases', '#/cases', '個案清單', /^#\/cases/],
    ['report', '#/report', '派案紀錄', /^#\/report/],
    ['visitaudit', '#/visitaudit', '家電訪稽核', /^#\/visitaudit/],
    ['todos', '#/todos', `待辦事項${pendingMyTodos ? `<span class="badge-n">${pendingMyTodos}</span>` : ''}`, /^#\/todos/],
    ['cgaudit', '#/cgaudit', '居服員稽核', /^#\/cgaudit/],
    ['cgsup', '#/cgsup', '個督檢核', /^#\/cgsup/],
    ['judge', '#/judge', `拒案判定${pendingJudge ? `<span class="badge-n">${pendingJudge}</span>` : ''}`, /^#\/judge/],
    ['synclog', '#/synclog', '同步紀錄', /^#\/synclog/],
    ['admin', '#/admin', '管理', /^#\/admin/],
    ['stats', '#/stats', '統計', /^#\/stats/],
    ['reports', '#/reports', '報表中心', /^#\/reports/],
  ];
  const items = allItems.filter(([key]) => canSeePage(key));
  // 「管理」改成下拉選單：滑鼠移過去／觸碰展開，分組直接列出帳號/權限/資料庫
  // 底下的子頁面，點了直接跳過去，不用先進管理頁面再點一次分頁。分組設定
  // 跟管理頁面內部的分頁列共用同一份 ADMIN_GROUPS，兩邊永遠一致。
  const navHtml = ([key, href, label, re]) => {
    if (key === 'stats') {
      const visibleTabs = STATS_TABS.filter(([k]) => canSeePage(`stats_${k}`));
      const itemsHtml = `<div class="nav-dropdown-group">${visibleTabs.map(([k, l]) => `<a href="#/stats/${k}">${esc(l)}</a>`).join('')}</div>`;
      return `<span class="nav-dropdown"><a href="${href}" class="${re.test(h) ? 'on' : ''}">${label}</a><div class="nav-dropdown-menu">${itemsHtml}</div></span>`;
    }
    if (key === 'reports') {
      const itemsHtml = `<div class="nav-dropdown-group">${REPORT_TABS.map(([k, l]) => `<a href="#/reports/${k}">${esc(l)}</a>`).join('')}</div>`;
      return `<span class="nav-dropdown"><a href="${href}" class="${re.test(h) ? 'on' : ''}">${label}</a><div class="nav-dropdown-menu">${itemsHtml}</div></span>`;
    }
    if (key !== 'admin') return `<a href="${href}" class="${re.test(h) ? 'on' : ''}">${label}</a>`;
    const groupsHtml = ADMIN_GROUPS.map((g) => {
      const keys = g.keys.filter((k) => k !== 'rotation' || isAdmin());
      if (!keys.length) return '';
      return `<div class="nav-dropdown-group"><div class="nav-dropdown-group-label">${esc(g.label)}</div>${keys.map((k) => {
        const kLabel = k === 'rotation' ? '輪接' : ADMIN_TABS[k].label;
        const kHref = k === 'rotation' ? '#/admin/rotation' : `#/admin/${k}`;
        return `<a href="${kHref}">${esc(kLabel)}</a>`;
      }).join('')}</div>`;
    }).join('');
    return `<span class="nav-dropdown"><a href="${href}" class="${re.test(h) ? 'on' : ''}">${label}</a><div class="nav-dropdown-menu">${groupsHtml}</div></span>`;
  };
  $('#nav').innerHTML = items.map(navHtml).join('');
  $('#whoami').textContent = me ? `${me.name}${me.region ? ' · ' + me.region : ''}${isDirector() ? ' · ' + (me.role === 'admin' ? '管理者' : '主任') : isArchiveClerk() ? ' · 行政' : ''}` : '';
}

/* ================= 路由 ================= */
async function render() {
  const main = $('#main');
  if (!BASE || BASE.includes('你的專案') || BASE.includes('YOUR-TEST-PROJECT')) {
    $('#topbar').hidden = true;
    main.innerHTML = '<div class="card login"><h1>尚未設定</h1><p>請在 config.js 填入 Supabase 的網址與 anon key。</p></div>';
    return;
  }
  if (!session) { $('#topbar').hidden = true; return renderLogin(); }
  try {
    if (!me) { await loadMe(); }
    if (!me) {
      $('#topbar').hidden = true;
      main.innerHTML = `<div class="card login stack"><h1>帳號尚未啟用</h1><p>這個帳號還沒有連到人員名單，或已被停用。請聯絡管理者。</p><button type="button" class="btn" id="lo">登出</button></div>`;
      $('#lo').onclick = signOut; return;
    }
    if (!L) { await loadLookups(); refreshJudgeCount(); refreshMyTodoCount(); }
    $('#topbar').hidden = false; drawNav();
    const h = location.hash || '#/';
    let m;
    // 頁面可見性查「頁面權限」矩陣（canSeePage），跟導覽列用同一套判斷，不要
    // 讓人直接打網址繞過導覽列沒顯示的限制。#/admin/rotation 刻意額外多一層
    // isAdmin() 寫死檢查，不受矩陣影響——輪接設定是故意不開放彈性調整的。
    if ((h === '#/' || h === '#' || h === '') && canSeePage('inquiries')) await viewList();
    else if (h === '#/new' && canSeePage('inquiries')) await viewForm(null);
    else if ((m = h.match(/^#\/i\/(\d+)\/edit(?:\?status=(.+))?$/)) && canSeePage('inquiries')) await viewForm(Number(m[1]), m[2] ? decodeURIComponent(m[2]) : null);
    else if ((m = h.match(/^#\/i\/(\d+)$/)) && canSeePage('inquiries')) await viewDetail(Number(m[1]));
    else if (h === '#/judge' && canSeePage('judge')) await viewJudge();
    else if (h === '#/synclog' && canSeePage('synclog')) await viewSyncLog();
    else if (h === '#/visitaudit' && canSeePage('visitaudit')) await viewVisitAudit();
    else if (h === '#/todos' && canSeePage('todos')) await viewTodos();
    else if (h === '#/cgaudit' && canSeePage('cgaudit')) await viewCaregiverAuditList();
    else if ((m = h.match(/^#\/cgaudit\/(\d+)$/)) && canSeePage('cgaudit')) await viewCaregiverAuditDetail(Number(m[1]));
    else if (h === '#/cgsup' && canSeePage('cgsup')) await viewCgSupervisionList();
    else if ((m = h.match(/^#\/cgsup\/(\d+)$/)) && canSeePage('cgsup')) await viewCgSupervisionDetail(Number(m[1]));
    else if (h === '#/cases' && canSeePage('cases')) await viewCases();
    else if (h === '#/report' && canSeePage('report')) await viewReport();
    else if ((m = h.match(/^#\/stats(?:\/(overview|monthly|reconciliation|revenue|edu_credit|meeting|retention))?$/)) && canSeePage('stats')) await viewStats(m[1]);
    else if ((m = h.match(/^#\/reports(?:\/(a3|a11|b72|meeting|turnover|a12|a7))?$/)) && canSeePage('reports')) await viewReportCenter(m[1]);
    else if (h === '#/admin/rotation' && isAdmin()) await viewRotationAdmin();
    else if ((m = h.match(/^#\/admin(?:\/(\w+))?$/)) && canSeePage('admin')) await viewAdmin(m[1] || 'units');
    else main.innerHTML = '<div class="card empty">找不到這個頁面。<a href="#/">回問案列表</a></div>';
  } catch (e) {
    if (e instanceof AuthError) { render(); return; }
    main.innerHTML = `<div class="card"><p class="err-text">${esc(e.message)}</p><button type="button" class="btn" onclick="location.reload()">重新整理</button></div>`;
  }
  window.scrollTo(0, 0);
}
window.addEventListener('hashchange', render);

/* ================= 登入頁 ================= */
function renderLogin() {
  $('#main').innerHTML = `
  <form class="card login stack" id="login">
    <div><h1>博樂居家系統</h1><p class="muted small" style="margin:4px 0 0">請用管理者給你的帳號登入</p></div>
    <label class="f">員工編號<input type="text" name="code" autocomplete="username" required></label>
    <label class="f">密碼<input type="password" name="password" autocomplete="current-password" required></label>
    <p class="err-text" id="lerr" hidden></p>
    <button class="btn primary" type="submit">登入</button>
    <p class="small faint" style="margin:0">忘記密碼請找管理者重設。</p>
  </form>`;
  $('#login').onsubmit = async (e) => {
    e.preventDefault(); const f = e.target; const b = $('button', f); b.disabled = true;
    try {
      await signIn(codeToEmail(f.code.value), f.password.value);
      me = null; L = null; render();
    } catch (err) {
      const msg = /invalid/i.test(err.message) ? '帳號或密碼錯誤' : err.message;
      $('#lerr').textContent = msg; $('#lerr').hidden = false; b.disabled = false;
    }
  };
}

function changePassword() {
  modal(`<h2>修改密碼</h2>
    <label class="f">新密碼（至少 8 碼）<input type="password" id="pw1" autocomplete="new-password" minlength="8"></label>
    <label class="f">再輸入一次<input type="password" id="pw2" autocomplete="new-password"></label>
    <p class="err-text" id="pwerr" hidden></p>
    <div class="acts"><button type="button" class="btn" data-no>取消</button><button type="button" class="btn primary" data-yes>儲存</button></div>`,
  (m, close) => {
    $('[data-no]', m).onclick = close;
    $('[data-yes]', m).onclick = async () => {
      const a = $('#pw1', m).value, b = $('#pw2', m).value, er = $('#pwerr', m);
      if (a.length < 8) { er.textContent = '密碼至少要 8 碼'; er.hidden = false; return; }
      if (a !== b) { er.textContent = '兩次輸入的密碼不一樣'; er.hidden = false; return; }
      try { await authCall('user', { password: a }, await accessToken()); close(); toast('密碼已更新'); }
      catch (e) { er.textContent = e.message; er.hidden = false; }
    };
  });
}

/* ================= 居督輪接（資料庫為唯一正式分配來源） ================= */
const rotationRpc = (name, args) => rest('POST', `rpc/${name}`, { body: args });
// 輪接問案的建立、一般欄位修改及改派均以資料庫單一交易完成。
const rotationSave = (id, payload, overrideId = null, reason = null) =>
  rotationRpc('rotation_save_inquiry', { p_inquiry_id: id, p_payload: payload, p_override_staff_id: overrideId, p_reason: reason });
async function rotationState(region) {
  const cfgs = await db.get('rotation_regions', { region: `eq.${region}`, select: '*' });
  const cfg = cfgs[0];
  if (!cfg) return { enabled: false, slots: [], next: null };
  const slots = await db.get('rotation_slots', { region: `eq.${region}`, generation: `eq.${cfg.generation}`, select: 'id,position,staff_id', order: 'position' });
  if (!cfg.enabled || !slots.length) return { ...cfg, slots, next: null };
  const allocs = await db.all('rotation_allocations', { region: `eq.${region}`, generation: `eq.${cfg.generation}`, select: 'id,sequence_number,released_at' });
  const open = new Set(allocs.filter((a) => !a.released_at).map((a) => Number(a.sequence_number)));
  const freed = allocs.filter((a) => a.released_at && !open.has(Number(a.sequence_number))).map((a) => Number(a.sequence_number));
  const sequence = freed.length ? Math.min(...freed) : Number(cfg.next_sequence);
  return { ...cfg, slots, next: { sequence, staff_id: slots[(sequence - 1) % slots.length].staff_id, isBackfill: !!freed.length } };
}
// 輪接現況表：照「目前實際主責居督」判斷每個順位的人手上有沒有案子，不是照「原始分配到哪個順位」。
// 這樣人工改派進來的案子，會正確顯示在接收者名下；被改派走、或未成案／被刪除釋出的人則顯示待承接。
async function rotationStatusBoard(region) {
  const s = await rotationState(region);
  if (!s.enabled || !s.slots.length) return null;
  const allocs = await db.all('rotation_allocations', { region: `eq.${region}`, generation: `eq.${s.generation}`, select: 'inquiry_id' });
  const ids = [...new Set(allocs.map((a) => a.inquiry_id).filter(Boolean))];
  let byLead = {};
  if (ids.length) {
    const rows = await db.get('inquiries', { id: `in.(${ids.join(',')})`, select: 'id,code,client_name,lead_staff_id,status' });
    rows.filter((r) => r.status !== '未成案' && r.lead_staff_id).forEach((r) => {
      if (!byLead[r.lead_staff_id]) byLead[r.lead_staff_id] = `${r.code}${r.client_name ? '　' + r.client_name : ''}`;
    });
  }
  const rows = s.slots.map((sl) => {
    const label = byLead[sl.staff_id];
    return { position: sl.position, name: L.staffById[sl.staff_id]?.name || '未知人員', waiting: !label, label: label || '待承接' };
  });
  rows.sort((a, b) => (a.waiting === b.waiting ? a.position - b.position : (a.waiting ? -1 : 1)));
  return rows;
}
function rotationNames(s) { return (s.slots || []).map((x) => `${x.position}. ${L.staffById[x.staff_id]?.name || '未知人員'}`).join(' → '); }
async function rotationShow(region) {
  if (region === '全部') region = me.region || REGIONS[0];
  try {
    const s = await rotationState(region);
    modal(`<h2>${esc(region)}居督輪接順序</h2><p>${s.enabled ? '已啟用' : '未啟用'}</p>
      <p class="rotation-sequence">${s.slots.length ? esc(rotationNames(s)) : '尚未設定輪接名單'}</p>
      ${s.enabled && s.next ? `<p class="small muted">目前預覽下一順位：${esc(L.staffById[s.next.staff_id]?.name || '')}${s.next.isBackfill ? '（遞補未成案空缺）' : ''}。正式儲存時以資料庫即時分配結果為準。</p>` : ''}
      <div class="acts"><button type="button" class="btn" data-close>關閉</button></div>`, (box, close) => { $('[data-close]', box).onclick = close; });
  } catch(e) { toast(`無法讀取輪接設定：${e.message}`, true); }
}
async function rotationChanges(inquiryId) {
  return db.get('rotation_changes', { inquiry_id: `eq.${inquiryId}`, select: '*', order: 'changed_at.desc,id.desc' });
}
function rotationChangeLines(changes) {
  return changes.map((c) => `<li><span class="small muted">${fmtTime(c.changed_at)}</span> ${esc(L.staffById[c.previous_staff_id]?.name || '—')} → ${esc(L.staffById[c.new_staff_id]?.name || '—')}
     ${c.amendment_of ? '<span class="small muted">（原因更正）</span>' : ''}｜${esc(c.reason)}
     ${isAdmin() ? `<button class="btn small" type="button" data-amend="${c.id}">修正原因</button>` : ''}</li>`).join('');
}
function rotationAskReason(fromName, toName) {
  return new Promise((resolve) => {
    modal(`<h2>更換主責居督</h2><p>由「${esc(fromName)}」更換為「${esc(toName)}」</p>
      <label class="f">異動原因 <span class="req">*</span><textarea id="rotation-reason" rows="3" placeholder="請說明更換原因"></textarea></label>
      <p class="err-text" id="rotation-reason-error" hidden></p>
      <div class="acts"><button type="button" class="btn" data-cancel>取消</button><button type="button" class="btn primary" data-confirm>確認更換</button></div>`, (box, close) => {
      $('[data-cancel]', box).onclick = () => { close(); resolve(null); };
      $('[data-confirm]', box).onclick = () => {
        const reason = $('#rotation-reason',box).value.trim();
        if (!reason) { $('#rotation-reason-error',box).textContent = '請填寫異動原因'; $('#rotation-reason-error',box).hidden = false; return; }
        resolve(reason); close();
      };
    }, () => resolve(null), { lockClose: true });
  });
}
function rotationAskDeleteReason(code) {
  return new Promise((resolve) => {
    modal(`<h2>刪除有輪接歷程的問案</h2><p>問案「${esc(code)}」已有輪接歷程，刪除後輪接的順位分配與異動紀錄仍會保留，不會一併刪除。</p>
      <label class="f">刪除原因 <span class="req">*</span><textarea id="rotation-del-reason" rows="3" placeholder="請說明刪除原因"></textarea></label>
      <p class="err-text" id="rotation-del-reason-error" hidden></p>
      <div class="acts"><button type="button" class="btn" data-cancel>取消</button><button type="button" class="btn ghost-danger" data-confirm>確認刪除</button></div>`, (box, close) => {
      $('[data-cancel]', box).onclick = () => { close(); resolve(null); };
      $('[data-confirm]', box).onclick = () => {
        const reason = $('#rotation-del-reason',box).value.trim();
        if (!reason) { $('#rotation-del-reason-error',box).textContent = '請填寫刪除原因'; $('#rotation-del-reason-error',box).hidden = false; return; }
        resolve(reason); close();
      };
    }, () => resolve(null), { lockClose: true });
  });
}
async function rotationAmend(id) {
  if (!isAdmin()) { toast('僅管理者可以修正改派原因', true); return; }
  const reason = await rotationAskReason('原異動原因', '更正後原因');
  if (!reason) return;
  try { await rotationRpc('rotation_amend_reason', { p_change_id: id, p_reason: reason }); toast('原因已更正，原紀錄仍保留'); render(); }
  catch(e) { toast(e.message,true); }
}

// ---- 輪替系統 Log：以每筆問案為單位，記載輪接預計分配到的主責居督、最終成案
// 居督，以及備註（未成案後額度釋出、人工改派原因）。允許刪除過的問案（inquiries_v
// 查不到資料）在這份清單裡被略過不顯示——刪除原因本身已經記在 rotation_changes
// 的「[刪除問案 ...]」文字裡，只是沒有個案姓名／狀態可以呈現一整列。
function buildRotationLog(allocs, changes, inqRows) {
  const allocByInquiry = new Map();
  for (const a of allocs) { if (!allocByInquiry.has(a.inquiry_id)) allocByInquiry.set(a.inquiry_id, []); allocByInquiry.get(a.inquiry_id).push(a); }
  for (const list of allocByInquiry.values()) list.sort((x, y) => x.id - y.id);
  const changesByInquiry = new Map();
  for (const c of changes) { if (!changesByInquiry.has(c.inquiry_id)) changesByInquiry.set(c.inquiry_id, []); changesByInquiry.get(c.inquiry_id).push(c); }
  for (const list of changesByInquiry.values()) list.sort((x, y) => new Date(x.changed_at) - new Date(y.changed_at));
  const inquiryById = new Map(inqRows.map((r) => [r.id, r]));
  const log = [];
  for (const [inquiryId, allocList] of allocByInquiry) {
    const r = inquiryById.get(inquiryId);
    if (!r) continue;
    const notes = [];
    if (r.status === '未成案') {
      const reasonText = [r.nc_reason_name, r.nc_note].filter(Boolean).join('：');
      notes.push(`未成案${reasonText ? `（${reasonText}）` : ''}，輪接額度已釋出`);
    }
    for (const c of (changesByInquiry.get(inquiryId) || [])) {
      const fromName = L.staffById[c.previous_staff_id]?.name || '—';
      const toName = L.staffById[c.new_staff_id]?.name || '—';
      notes.push(`主責由「${fromName}」改派為「${toName}」（原因：${c.reason}；${fmtTime(c.changed_at)}）`);
    }
    log.push({
      inquiryId, timestamp: r.created_at, region: r.region, code: r.code, clientName: r.client_name,
      status: r.status, expectedStaffId: allocList[0].assigned_staff_id,
      finalStaffId: r.status === '成案' ? r.lead_staff_id : null,
      note: notes.join('；'),
    });
  }
  log.sort((a, b) => new Date(b.timestamp) - new Date(a.timestamp));
  return log;
}
function renderRotationLogSection(rotationLog, state) {
  const rows = rotationLog.filter((x) => state.region === '全部' || x.region === state.region);
  return `<section class="card stack" style="margin-top:16px">
    <h2 style="margin:0">管理 · 輪替系統 Log</h2>
    <p class="small muted" style="margin:0">以每筆問案為單位記載：輪接預計分配到的主責居督、最終成案居督；未成案後額度釋出、人工改派原因都會列在備註裡。</p>
    <div class="card filters" style="margin:0"><div class="seg" role="group" aria-label="區域">${['全部', ...REGIONS].map((r) => `<button type="button" data-rlogregion="${r}" class="${state.region === r ? 'on' : ''}">${r}</button>`).join('')}</div>
      <span class="small muted">共 ${rows.length} 筆</span></div>
    <div class="tbox"><table class="t"><thead><tr><th>時間戳</th><th>區域</th><th>個案姓名</th><th>輪替預計主責居督</th><th>最終成案居督</th><th>備註</th></tr></thead>
      <tbody>${rows.map((x) => `<tr><td class="nowrap">${fmtTime(x.timestamp)}</td><td class="nowrap">${esc(x.region)}</td><td class="nowrap">${esc(x.clientName || '')}</td>
        <td class="nowrap">${esc(L.staffById[x.expectedStaffId]?.name || '未知人員')}</td>
        <td class="nowrap">${x.finalStaffId ? esc(L.staffById[x.finalStaffId]?.name || '未知人員') : '—'}</td>
        <td>${esc(x.note || '—')}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">目前沒有輪接紀錄。</td></tr>'}</tbody></table></div>
  </section>`;
}

// ---- 各輪接人員承接案量面板：以實際成案結果計算（狀態＝成案才算，依簽約日／
// 照會日／問案日歸入月份），人工改派走的案子算在最終承接的人身上；未成案、
// 額度已釋出的不計入。名單取「目前輪接名單」（各區最新一輪 generation 的順位
// 人員），跟上面輪接設定區塊用的是同一份 configs。
function monthKeyOf(dateStr) { return dateStr ? dateStr.slice(0, 7) : null; }
function recentMonthKeys(n) {
  const out = []; const d = new Date();
  for (let i = 0; i < n; i++) { out.push(`${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`); d.setMonth(d.getMonth() - 1); }
  return out;
}
function buildCaseloadCounts(inqRows) {
  const byStaff = new Map();
  for (const r of inqRows) {
    if (r.status !== '成案' || !r.lead_staff_id) continue;
    const mk = monthKeyOf(r.contract_date || r.referral_date || r.inquiry_date);
    if (!mk) continue;
    if (!byStaff.has(r.lead_staff_id)) byStaff.set(r.lead_staff_id, new Map());
    const m = byStaff.get(r.lead_staff_id);
    m.set(mk, (m.get(mk) || 0) + 1);
  }
  return byStaff;
}
function caseloadCount(byStaff, staffId, months) {
  const m = byStaff.get(staffId);
  if (!m) return 0;
  return months.reduce((sum, mk) => sum + (m.get(mk) || 0), 0);
}
function renderCaseloadSection(configs, byStaff, mode) {
  const months = mode === 'month' ? recentMonthKeys(1) : recentMonthKeys(3);
  const label = mode === 'month' ? '當月' : '近三個月';
  return `<section class="card stack" style="margin-top:16px">
    <div class="head" style="margin-bottom:0"><h2 style="margin:0">各輪接人員承接案量</h2>
      <div class="right"><button type="button" class="btn" id="rlog-caseload-toggle">切換為顯示${mode === 'month' ? '近三個月' : '當月'}</button></div></div>
    <p class="small muted" style="margin:0">以實際成案結果計算（狀態＝成案，依簽約日／照會日歸入月份）；未成案、額度已釋出的不計入。目前顯示：${label}</p>
    ${configs.map((cfg) => {
      const staffIds = [...new Set((cfg.slots || []).map((s) => s.staff_id))];
      return `<div class="tbox" style="margin-top:8px"><table class="t"><thead><tr><th colspan="2">${esc(cfg.region)}</th></tr><tr><th>督導</th><th class="num">${label}案量</th></tr></thead>
      <tbody>${staffIds.length ? staffIds.map((sid) => `<tr><td>${esc(L.staffById[sid]?.name || '未知人員')}</td><td class="num">${caseloadCount(byStaff, sid, months)}</td></tr>`).join('') : '<tr><td colspan="2" class="empty">尚未設定輪接名單</td></tr>'}</tbody></table></div>`;
    }).join('')}
  </section>`;
}
async function viewRotationAdmin() {
  if (!isAdmin()) throw new Error('僅管理者可修改輪接設定');
  const configs = await Promise.all(REGIONS.map(rotationState));
  const [allocs, changes, inqRows] = await Promise.all([
    db.all('rotation_allocations', { select: 'id,inquiry_id,region,assigned_staff_id,allocated_at,released_at' }),
    db.all('rotation_changes', { select: 'id,inquiry_id,previous_staff_id,new_staff_id,reason,changed_at' }),
    db.all('inquiries_v', { select: 'id,region,client_name,status,lead_staff_id,created_at,contract_date,referral_date,inquiry_date,nc_reason_name,nc_note,code' }),
  ]);
  const rotationLog = buildRotationLog(allocs, changes, inqRows);
  const caseloadByStaff = buildCaseloadCounts(inqRows);
  let region = me.region && REGIONS.includes(me.region) ? me.region : REGIONS[0];
  let choices = [];
  let enabledChoice=Boolean(configs[REGIONS.indexOf(region)].enabled);
  let rotationLogState = { region: '全部' };
  let caseloadMode = 'month';
  const main = $('#main');
  const draw = () => {
    const state = configs[REGIONS.indexOf(region)];
    const eligible = L.staff.filter((x) => x.region === region && x.active && x.role === 'supervisor');
    main.innerHTML = `<div class="head"><div><h1>管理 · 居督輪接</h1><div class="muted small">僅管理者可修改。每次啟用或儲存新順序都從第 1 順位重新開始，舊資料與異動紀錄保留。</div></div></div>
      <nav class="tabs"><a href="#/admin/staff">← 返回管理</a></nav>
      <section class="card stack"><label class="f">區域<select id="rotation-region">${REGIONS.map((x)=>opt(x,x,region)).join('')}</select></label>
      <p class="small muted">目前狀態：${state.enabled?'啟用':'停用'}；循環版本 ${state.generation}</p>
      <label class="inline-check"><input type="checkbox" id="rotation-enabled" ${enabledChoice?'checked':''}> 啟用輪接</label>
      <div id="rotation-edit-list" class="stack">${choices.map((staffId,i)=>`<div class="rotation-edit-row"><span>順位 ${i+1}</span><select data-slot="${i}">${eligible.map((x)=>opt(x.id,x.name,staffId)).join('')}</select>
       <button class="btn small" data-up="${i}" ${i===0?'disabled':''}>上移</button><button class="btn small" data-down="${i}" ${i===choices.length-1?'disabled':''}>下移</button><button class="btn small" data-remove="${i}">移除</button></div>`).join('')}</div>
      <div class="acts"><button class="btn" type="button" id="rotation-add" ${!eligible.length?'disabled':''}>＋ 增加順位</button><button class="btn primary" type="button" id="rotation-save">儲存設定</button></div>
      <p class="small muted">同一居督可重複選擇，例如甲－乙－甲－丙；異動順序會建立新的循環版本。若停用後重新啟用，請確認名單再儲存。</p></section>
      ${renderCaseloadSection(configs, caseloadByStaff, caseloadMode)}
      ${renderRotationLogSection(rotationLog, rotationLogState)}`;
    $('#rlog-caseload-toggle').onclick = () => { caseloadMode = caseloadMode === 'month' ? 'recent3' : 'month'; draw(); };
    $$('[data-rlogregion]').forEach((el) => el.onclick = () => { rotationLogState.region = el.dataset.rlogregion; draw(); });
    $('#rotation-region').onchange=(e)=>{ region=e.target.value; const next=configs[REGIONS.indexOf(region)];enabledChoice=Boolean(next.enabled); choices=next.slots.map((x)=>x.staff_id); draw(); };
    $('#rotation-enabled').onchange=(e)=>{enabledChoice=e.target.checked;};
    $$('[data-slot]').forEach((el)=>el.onchange=()=>{choices[Number(el.dataset.slot)]=Number(el.value);});
    $$('[data-up]').forEach((el)=>el.onclick=()=>{let i=Number(el.dataset.up); [choices[i-1],choices[i]]=[choices[i],choices[i-1]];draw();});
    $$('[data-down]').forEach((el)=>el.onclick=()=>{let i=Number(el.dataset.down); [choices[i+1],choices[i]]=[choices[i],choices[i+1]];draw();});
    $$('[data-remove]').forEach((el)=>el.onclick=()=>{choices.splice(Number(el.dataset.remove),1);draw();});
    $('#rotation-add').onclick=()=>{ choices.push(eligible[0].id);draw(); };
    $('#rotation-save').onclick=async()=>{
      const button=$('#rotation-save');
      const enabled=enabledChoice;
      const regionToSave=region;
      const oldGeneration=Number(configs[REGIONS.indexOf(regionToSave)].generation);
      const intendedSlots=[...choices].map(Number);
      if (enabled && intendedSlots.length===0) {toast('啟用時至少需要一個順位',true);return;}
      if (enabled && intendedSlots.some((id)=>!eligible.some((s)=>s.id===id))) {toast('輪接名單包含非本區在職居督，請重新選擇',true);return;}
      // 明列所有順位，避免使用者新增列後忘記更改預設人選（例如甲甲甲甲）。
      const summary=enabled ? intendedSlots.map((id,i)=>`${i+1}. ${L.staffById[id]?.name || '未知居督'}`).join(' → ') : '停用（不再自動分配新問案）';
      if (!await confirmBox(`確認儲存「${regionToSave}」輪接設定？\n${summary}\n每次儲存會從第 1 順位開啟新的輪接週期，歷史紀錄保留。`))return;
      button.disabled=true;
      try {
        await rotationRpc('rotation_configure',{p_region:regionToSave,p_enabled:enabled,p_staff_ids:enabled?intendedSlots:null});
        // 不能因 RPC 沒報錯就宣稱儲存完成；必須重新讀取 DB 並比對每一順位。
        const verified=await rotationState(regionToSave);
        const actualSlots=verified.slots.map((s)=>Number(s.staff_id));
        if (Number(verified.generation)<=oldGeneration || Boolean(verified.enabled)!==enabled || (enabled &&
          (actualSlots.length!==intendedSlots.length || actualSlots.some((id,i)=>id!==intendedSlots[i])))) {
          throw new Error('資料庫設定與畫面提交內容不一致；請重新整理確認，勿連續重複儲存。');
        }
        await viewRotationAdmin();
        toast(`已確認${regionToSave}輪接設定儲存成功（版本 ${verified.generation}）`);
      } catch(e) { toast(`輪接設定未確認成功：${e.message}`,true); }
      finally { if(button.isConnected) button.disabled=false; }
    };
  };
  choices=configs[REGIONS.indexOf(region)].slots.map((x)=>x.staff_id);
  draw();
}

/* ================= 問案列表 ================= */
const listState = store.get('bole.list') || { region: null, status: '全部', year: '全部', month: '全部', q: '', mine: false, dateSort: 'desc' };
if (!listState.dateSort) listState.dateSort = 'desc';
if (!listState.month) listState.month = '全部';
if (listState.needsFollowup === undefined) listState.needsFollowup = false;
let listShow = 100;

async function viewList() {
  if (listState.region === null) listState.region = me.region || '全部';
  const [rotationConfigs, rotationFlags] = await Promise.all([
    db.get('rotation_regions', { select:'region,enabled' }),
    db.all('rotation_changes',{select:'id,inquiry_id'})
  ]);
  const changedIds = new Set(rotationFlags.map((x)=>x.inquiry_id));
  const rows = await db.all('inquiries_v', {
    select: 'id,code,region,inquiry_date,unit_name,case_manager,client_name,address,service_detail,condition_names,intake_staff_id,lead_staff_id,intake_name,status,match_total,match_rejected,match_accepted,match_pending,referral_date,contract_date',
    order: 'inquiry_date.desc.nullslast,code.desc',
  });
  const years = [...new Set(rows.map((r) => rocYear(r.inquiry_date)).filter(Boolean))].sort((a, b) => b - a);
  // 照會日期／簽約日改成非必填後，成案當下可能還沒補齊，用這個判斷找出「已成案但
  // 兩個欄位至少有一個還沒填」的問案，讓主責督導可以篩選出來補登，取代原本「存檔
  // 時強制填寫」的做法。
  const needsFollowupCount = rows.filter((r) => r.status === '成案' && (!r.referral_date || !r.contract_date)).length;
  const draw = () => {
    store.set('bole.list', listState);
    const q = listState.q.trim().toLowerCase();
    const base = rows.filter((r) => (listState.region === '全部' || r.region === listState.region)
      && (listState.year === '全部' || String(rocYear(r.inquiry_date)) === String(listState.year))
      && (listState.month === '全部' || (r.inquiry_date && Number(r.inquiry_date.slice(5, 7)) === Number(listState.month)))
      && (!listState.mine || r.intake_staff_id === me.id || r.lead_staff_id === me.id)
      && (!listState.needsFollowup || (r.status === '成案' && (!r.referral_date || !r.contract_date)))
      && (!q || [r.code, r.client_name, r.unit_name, r.case_manager, r.address, r.service_detail].some((x) => (x || '').toLowerCase().includes(q))));
    const shown = base.filter((r) => listState.status === '全部' || r.status === listState.status)
      .sort((a, b) => {
        if (!a.inquiry_date && !b.inquiry_date) return 0;
        if (!a.inquiry_date) return 1;
        if (!b.inquiry_date) return -1;
        return listState.dateSort === 'asc' ? a.inquiry_date.localeCompare(b.inquiry_date) : b.inquiry_date.localeCompare(a.inquiry_date);
      });
    const count = (s) => base.filter((r) => s === '全部' || r.status === s).length;
    const sortIcon = listState.dateSort === 'asc' ? '▲' : '▼';
    $('#main').innerHTML = `
    <div class="head"><div><h1>問案</h1><div class="muted small" style="margin-top:4px">共 ${shown.length} 筆</div></div>
      <div class="right"><button type="button" class="btn" id="rotation-peek" ${rotationConfigs.some((x)=>x.enabled && (listState.region === '全部' || x.region === listState.region))?"":"hidden"}>查看輪接順序</button><a class="btn primary" href="#/new">＋ 新增問案</a></div></div>
    <div class="card filters">
      <div class="seg" role="group" aria-label="區域">${['全部', ...REGIONS].map((r) => `<button type="button" data-region="${r}" class="${listState.region === r ? 'on' : ''}">${r}</button>`).join('')}</div>
      <div class="pills" role="group" aria-label="狀態">${['全部', ...STATUSES].map((s) => `<button type="button" data-status="${s}" class="${listState.status === s ? 'on' : ''}">${s}<span>${count(s)}</span></button>`).join('')}</div>
      <label class="inline-check">年度 <select id="fyear">${opt('全部', '全部', listState.year)}${years.map((y) => opt(y, `${y} 年`, listState.year)).join('')}</select></label>
      <label class="inline-check">月份 <select id="fmonth" ${listState.year === '全部' ? 'disabled' : ''}>${opt('全部', '全部', listState.month)}${Array.from({ length: 12 }, (_, i) => opt(i + 1, `${i + 1} 月`, listState.month)).join('')}</select></label>
      <label class="inline-check"><input type="checkbox" id="fmine" ${listState.mine ? 'checked' : ''}>我負責的</label>
      <label class="inline-check" ${needsFollowupCount ? '' : 'style="color:var(--ink2)"'}><input type="checkbox" id="fneedsfollowup" ${listState.needsFollowup ? 'checked' : ''}>成案資料待補${needsFollowupCount ? ` <span class="badge-n">${needsFollowupCount}</span>` : ''}</label>
      <input type="search" class="grow" id="fq" placeholder="搜尋個案、單位、地址、編號" value="${esc(listState.q)}" aria-label="搜尋">
    </div>
    <div class="tbox"><table class="t" style="min-width:1000px">
      <thead><tr><th>編號</th><th id="th-date" style="cursor:pointer;user-select:none" title="點擊排序">問案日期 <span class="small muted">${sortIcon}</span></th><th>區域</th><th>轉介單位</th><th>個案</th><th>服務需求</th><th>特殊條件</th><th>收案督導</th><th>媒合</th><th>狀態</th></tr></thead>
      <tbody>${shown.slice(0, listShow).map((r) => `
        <tr class="click" data-id="${r.id}">
          <td class="nowrap"><a href="#/i/${r.id}">${esc(r.code)}</a>${changedIds.has(r.id)?` <span title="主責督導有異動紀錄" aria-label="有主責督導異動紀錄">✎</span>`:""}</td>
          <td class="nowrap">${fmtDate(r.inquiry_date)}</td>
          <td>${esc(r.region)}</td>
          <td class="nowrap">${esc(r.unit_name)}${r.case_manager ? `<div class="sub">個管 ${esc(r.case_manager)}</div>` : ''}</td>
          <td class="nowrap">${esc(r.client_name || '—')}<div class="sub">${esc(r.address || '')}</div></td>
          <td class="mono" style="max-width:240px">${esc(r.service_detail || '')}</td>
          <td>${(r.condition_names || []).map((c) => `<span class="chip">${esc(c)}</span>`).join('')}</td>
          <td class="nowrap">${esc(r.intake_name || '')}</td>
          <td class="nowrap small">${matchSummary(r)}</td>
          <td><span class="st s-${r.status}">${r.status}</span>${r.status === '成案' && (!r.referral_date || !r.contract_date) ? `<div class="sub" style="color:var(--warn)">⚠ ${[!r.referral_date && '照會日期', !r.contract_date && '簽約日'].filter(Boolean).join('、')}待補</div>` : ''}</td>
        </tr>`).join('') || '<tr><td colspan="10" class="empty">沒有符合條件的問案</td></tr>'}</tbody>
    </table>${shown.length > listShow ? `<div class="more"><button type="button" class="btn" id="more">再顯示 100 筆（還有 ${shown.length - listShow} 筆）</button></div>` : ''}</div>`;
    $('#rotation-peek')?.addEventListener('click',()=>rotationShow(listState.region));
    $$('[data-region]').forEach((b) => (b.onclick = () => { listState.region = b.dataset.region; listShow = 100; draw(); }));
    $$('[data-status]').forEach((b) => (b.onclick = () => { listState.status = b.dataset.status; listShow = 100; draw(); }));
    $('#fyear').onchange = (e) => { listState.year = e.target.value; if (listState.year === '全部') listState.month = '全部'; listShow = 100; draw(); };
    $('#fmonth').onchange = (e) => { listState.month = e.target.value; listShow = 100; draw(); };
    $('#fmine').onchange = (e) => { listState.mine = e.target.checked; listShow = 100; draw(); };
    // 「成案資料待補」篩選出來的一定是狀態=成案的問案；如果使用者之前把上面的狀態
    // 篩選停在「問案中」或「未成案」，兩個條件會互相打架，篩出 0 筆卻還顯示待補筆數
    // 的徽章，看起來像 bug。勾選時順手把狀態篩選重設回「全部」，避免這種衝突。
    $('#fneedsfollowup').onchange = (e) => {
      listState.needsFollowup = e.target.checked;
      if (listState.needsFollowup && listState.status !== '全部' && listState.status !== '成案') listState.status = '全部';
      listShow = 100; draw();
    };
    // 跟「個案清單」搜尋框同樣的問題：每次輸入都整個重畫表格（含搜尋框本身），框本身
    // 被換掉會讓焦點、游標位置跟著消失，打字打到一半畫面重畫就會感覺「被中斷」，中文
    // 注音/拼音輸入法選字選到一半被打斷更明顯。修法同個案清單：(1) 中文組字期間
    // （compositionstart~compositionend）完全不重畫，等選字完成才重畫；(2) 重畫完後
    // 自動把焦點、游標位置還原回搜尋框。
    const fq = $('#fq');
    let fqComposing = false;
    const scheduleFqDraw = () => {
      clearTimeout(draw._t);
      draw._t = setTimeout(() => {
        const cursor = fq.selectionStart;
        draw();
        const i = $('#fq');
        if (i) { i.focus(); i.setSelectionRange(cursor, cursor); }
      }, 250);
    };
    fq.addEventListener('compositionstart', () => { fqComposing = true; });
    fq.addEventListener('compositionend', () => { fqComposing = false; listState.q = fq.value; listShow = 100; scheduleFqDraw(); });
    fq.oninput = (e) => {
      listState.q = e.target.value; listShow = 100;
      if (fqComposing) return; // 組字過程中先不重畫，等 compositionend 再重畫
      scheduleFqDraw();
    };
    $('#more')?.addEventListener('click', () => { listShow += 100; draw(); });
    $('#th-date').onclick = () => { listState.dateSort = listState.dateSort === 'asc' ? 'desc' : 'asc'; listShow = 100; draw(); };
    $$('tr.click').forEach((tr) => (tr.onclick = (e) => { if (e.target.closest('a')) return; location.hash = `#/i/${tr.dataset.id}`; }));
  };
  draw();
}

function matchSummary(r) {
  if (!r.match_total) return '<span class="faint">尚未媒合</span>';
  const parts = [`已問 ${r.match_total} 位`];
  if (r.match_accepted) parts.push(`${r.match_accepted} 接受`);
  if (r.match_rejected) parts.push(`${r.match_rejected} 拒絕`);
  if (r.match_pending) parts.push(`${r.match_pending} 待回覆`);
  return parts.join(' · ');
}

/* ================= 問案表單（新增／編輯） ================= */
async function viewForm(id, presetStatus) {
  let r = { region: me.region || '新莊', inquiry_date: todayISO(), intake_staff_id: me.id, status: '問案中', condition_ids: [] };
  if (id) { const rows = await db.get('inquiries', { id: `eq.${id}`, select: '*' }); if (!rows.length) throw new Error('找不到這筆問案'); r = rows[0]; }
  if (presetStatus) r.status = presetStatus;
  const rotation = await rotationState(r.region);
  const hadRotation = id ? (await db.get('rotation_allocations',{inquiry_id:`eq.${id}`,select:'id',limit:1})).length>0 : false;
  const originalLeadId = id ? r.lead_staff_id : null;
  if (!id && rotation.enabled && rotation.next && r.status !== '未成案') r.lead_staff_id=rotation.next.staff_id;
  // 輪接時只列出同區、在職督導；原主責若失去資格仍保留歷史顯示。
  const staffOpts = (cur, region=null, rotationOnly=false) => {
    const pool=L.staff.filter((s)=>(!region || s.region===region) && (!rotationOnly || (s.role==='supervisor' && s.active)));
    const available=rotationOnly ? pool : activeOr(pool,cur);
    const current=rotationOnly && cur && !available.some((s)=>String(s.id)===String(cur))
      ? L.staff.find((s)=>String(s.id)===String(cur) && s.region===region) : null;
    return opt('', '請選擇',cur) + available.map((s)=>opt(s.id,s.name+(s.region?`（${s.region}）`:''),cur)).join('')+
      (current ? `<option value="${Number(current.id)}" selected>${esc(current.name)}（歷史主責，已不符合輪接資格）</option>` : '');
  };
  $('#main').innerHTML = `
  <a href="${id ? `#/i/${id}` : '#/'}" class="small" style="text-decoration:none">← ${id ? '回問案明細' : '回問案列表'}</a>
  <div class="head" style="margin-top:10px"><h1>${id ? `編輯問案 ${esc(r.code)}` : '新增問案'}</h1></div>
  <form class="card stack" id="f" novalidate>
    <div class="grid3">
      <label class="f">區域 <span class="req">*</span><select name="region">${REGIONS.map((x) => opt(x, x, r.region)).join('')}</select></label>
      <label class="f">問案日期 <span class="req">*</span><input type="date" name="inquiry_date" value="${esc(r.inquiry_date || '')}"></label>
      <label class="f">收案督導 <span class="req">*</span><select name="intake_staff_id">${staffOpts(r.intake_staff_id)}</select></label>
      <label class="f">轉介單位 <span class="req">*</span><input type="text" name="unit_name" list="unitlist" autocomplete="off" value="${esc(L.unitById[r.unit_id]?.name || '')}" placeholder="輸入一個字搜尋">
      <datalist id="unitlist">${activeOr(L.units, r.unit_id).map((u) => `<option value="${esc(u.name)}">`).join('')}</datalist></label>
      <label class="f">個管師<input type="text" name="case_manager" value="${esc(r.case_manager || '')}" placeholder="姓氏即可"></label>
      <label class="f">個案姓名<input type="text" name="client_name" value="${esc(r.client_name || '')}" placeholder="選填，尚未知道可先留空"></label>
      <label class="f spanall">地址（區／路名即可） <span class="req">*</span><input type="text" name="address" value="${esc(r.address || '')}"></label>
      <fieldset class="spanall" id="svc-builder">
        <legend>個案細項與安排 <span class="req">*</span></legend>
        <p class="small muted" style="margin:0 0 6px">每個時段可各自勾選星期、選時間（24 小時制下拉選單）、選碼別並補充說明；同一個案不同天時段不同時，按「＋ 增加時段」多開一組。</p>
        <div id="svc-segments" class="stack"></div>
        <div class="acts" style="margin-top:8px"><button class="btn" type="button" id="svc-add">＋ 增加時段</button></div>
        <label class="f spanall" style="margin-top:8px">其他補充說明<textarea name="svc_extra" placeholder="不屬於單一時段的補充內容${id ? '（原始內容已帶入，可直接編輯）' : '（選填）'}"></textarea></label>
        <div class="small muted" style="margin-top:6px">預覽：<span id="svc-preview" class="mono">（尚未填寫）</span></div>
        <textarea name="service_detail" hidden></textarea>
      </fieldset>
      <fieldset class="spanall"><legend>特殊條件</legend><div class="checks">${activeOr(L.cond, null).concat(L.cond.filter((c) => !c.active && (r.condition_ids || []).includes(c.id))).map((c) => `<label><input type="checkbox" name="cond" value="${c.id}" data-other="${c.name === '其他' ? '1' : ''}" ${(r.condition_ids || []).includes(c.id) ? 'checked' : ''}>${esc(c.name)}</label>`).join('')}</div>
        <label class="f" id="cond-other-note" hidden>其他說明<input type="text" name="condition_other_note" value="${esc(r.condition_other_note || '')}"></label>
      </fieldset>
    </div>
    <hr style="border:0;border-top:1px solid var(--line2);margin:4px 0">
    <div class="grid3">
      <label class="f">狀態<select name="status" id="fstatus">${(id ? STATUSES : STATUSES.filter((s) => s !== '成案')).map((s) => opt(s, s, r.status)).join('')}</select></label>
      <label class="f">預計主責居服<input type="text" name="expected_caregiver" list="cglist" value="${esc(r.expected_caregiver || '')}" placeholder="媒合接受後會自動帶入"></label>
      <datalist id="cglist">${L.cg.filter((c) => c.active).map((c) => `<option value="${esc(c.name)}">`).join('')}</datalist>
      <label class="f" id="rotation-lead" data-for="成案">主責督導 <span class="req">*</span><select name="lead_staff_id">${staffOpts(r.lead_staff_id,r.region)}</select></label>
      <div class="spanall small muted" id="rotation-note" hidden>輪接預覽僅供參考，實際分配以儲存時為準。若人工改派，必須填寫原因；新增問案與改派將在同一筆資料庫交易內完成。</div>
      ${!id ? `<div class="spanall card" id="rotation-board" hidden><h2 class="small" style="margin:0 0 8px">輪接現況（僅供查看）</h2><div id="rotation-board-body" class="small mono"></div></div>` : ''}
      <label class="f" data-for="成案">照會日期<input type="date" name="referral_date" value="${esc(r.referral_date || '')}"></label>
      <label class="f" data-for="成案">簽約日<input type="date" name="contract_date" value="${esc(r.contract_date || '')}"></label>
      <label class="f" data-for="成案">仁寶案號<input type="text" name="case_no" value="${esc(r.case_no || '')}" placeholder="選填"></label>
      <label class="f" data-for="未成案">未成案原因 <span class="req">*</span><select name="nc_reason_id">${opt('', '請選擇', r.nc_reason_id)}${activeOr(L.nc, r.nc_reason_id).map((x) => opt(x.id, x.name, r.nc_reason_id)).join('')}</select></label>
      <label class="f span2" data-for="未成案">未成案說明<input type="text" name="nc_note" value="${esc(r.nc_note || '')}"></label>
      <label class="f spanall">特殊事項<textarea name="remarks" style="min-height:60px">${esc(r.remarks || '')}</textarea></label>
    </div>
    <p class="err-text" id="ferr" hidden></p>
    <div style="display:flex;gap:8px;justify-content:flex-end"><a class="btn" href="${id ? `#/i/${id}` : '#/'}">取消</a><button type="submit" class="btn primary">儲存</button></div>
  </form>`;
  const f = $('#f');
  // 已建立輪接歷程的問案不可改區，避免更新時才被資料庫拒絕。
  if (id && hadRotation) {
    f.region.disabled = true;
    f.region.title = '已有輪接紀錄，不能變更問案區域；如需轉區請依機構正式轉案程序處理';
  }
  const rotationByRegion = { [r.region]: rotation };
  const syncRotation = async () => {
    const region=f.region.value;
    if (!rotationByRegion[region]) rotationByRegion[region]=await rotationState(region);
    const cfg=rotationByRegion[region];
    const rotated=cfg.enabled && f.status.value!=='未成案';
    const historical=id && hadRotation;
    $('#rotation-lead').hidden= !rotated && !historical && f.status.value!=='成案';
    $('#rotation-note').hidden= !rotated;
    const select=f.lead_staff_id;
    const previous=select.value;
    select.innerHTML=staffOpts(previous,region,rotated || historical);
    // 輪接問案僅管理者可人工改派；一般同仁可查看主責但不可變更。
    select.disabled=Boolean((historical || rotated) && !isAdmin());
    if (!id && rotated && cfg.next) select.value=String(cfg.next.staff_id);
    if (!id) {
      const board = $('#rotation-board');
      if (cfg.enabled) {
        const rows = await rotationStatusBoard(region);
        $('#rotation-board-body').innerHTML = (rows || []).map((x) => `${esc(x.name)} - ${esc(x.label)}`).join('<br>');
        board.hidden = false;
      } else { board.hidden = true; }
    }
  };
  const sync = () => { $$('[data-for]', f).forEach((el) => { el.hidden = el.dataset.for !== f.status.value; }); syncRotation().catch((e)=>toast(e.message,true)); };
  f.status.onchange = sync; f.region.onchange=()=>{rotationByRegion[f.region.value]=null;syncRotation().catch((e)=>toast(e.message,true));};sync();
  const syncOther = () => { $('#cond-other-note').hidden = !$('input[data-other="1"]', f)?.checked; };
  $$('input[name=cond]', f).forEach((c) => (c.onchange = syncOther)); syncOther();
  // 多時段建構工具：每個時段是獨立的卡片（DOM 直接是資料來源），新增/移除只動單一卡片，
  // 不整批重繪，才不會讓使用者正在打字的其他卡片被清空或失焦。
  const segLine = (card) => {
    const days = $$('.seg-day:checked', card).map((c) => c.value);
    const codes = $$('.seg-code:checked', card).map((c) => {
      const qty = Number($(`.seg-qty[data-for="${c.value}"]`, card)?.value || 1);
      return c.dataset.code + (qty > 1 ? `*${qty}` : '');
    });
    const start = $('.seg-start', card).value.trim(), end = $('.seg-end', card).value.trim();
    const note = $('.seg-note', card).value.trim();
    const parts = [];
    if (days.length) parts.push('W' + days.join(''));
    if (start && end) parts.push(`${start}-${end}`);
    if (codes.length) parts.push(codes.join('/'));
    let s = parts.join(' ');
    if (note) s += (s ? '　' : '') + note;
    return s;
  };
  const syncSvc = () => {
    $$('.svc-segment', f).forEach((card) => {
      $$('.seg-code', card).forEach((cb) => { const q = $(`.seg-qty[data-for="${cb.value}"]`, card); if (q) q.hidden = !cb.checked; });
    });
    const lines = $$('.svc-segment', f).map(segLine).filter(Boolean);
    const extra = f.svc_extra.value.trim();
    if (extra) lines.push(extra);
    const s = lines.join('\n');
    f.service_detail.value = s;
    $('#svc-preview').textContent = s || '（尚未填寫）';
  };
  const addSegmentCard = () => {
    const card = document.createElement('div');
    card.className = 'svc-segment card stack';
    card.innerHTML = `
      <div class="checks">${['一', '二', '三', '四', '五', '六', '日'].map((d, i) => `<label><input type="checkbox" class="seg-day" value="${i + 1}">週${d}</label>`).join('')}</div>
      <div class="grid3" style="margin-top:8px">
        <label class="f">開始時間<select class="seg-start">${TIME_OPTIONS}</select></label>
        <label class="f">結束時間<select class="seg-end">${TIME_OPTIONS}</select></label>
      </div>
      <div class="checks" style="margin-top:8px">${activeOr(L.sc, null).map((c) => `<label class="svc-code"><input type="checkbox" class="seg-code" value="${c.id}" data-code="${esc(c.code || '')}">${esc(c.code ? c.code + ' ' : '')}${esc(c.name)}<input type="number" class="seg-qty" data-for="${c.id}" min="1" value="1" style="width:48px;margin-left:4px" hidden></label>`).join('')}</div>
      <label class="f spanall" style="margin-top:8px">此時段說明<input type="text" class="seg-note" placeholder="（選填）"></label>
      <div class="acts" style="margin-top:6px"><button type="button" class="btn seg-remove">移除此時段</button></div>`;
    $('#svc-segments').appendChild(card);
    $('.seg-remove', card).onclick = () => { card.remove(); syncSvc(); };
  };
  $('#svc-builder').addEventListener('input', syncSvc);
  $('#svc-builder').addEventListener('change', syncSvc);
  $('#svc-add').onclick = addSegmentCard;
  if (id) {
    // 既有問案的舊格式無法可靠反解析回時段卡片，原文整段帶入「其他補充說明」，不遺失資料；
    // 使用者可以視需要另外用「＋ 增加時段」把部分內容拆成結構化時段。
    f.svc_extra.value = r.service_detail || '';
  } else {
    addSegmentCard();
  }
  syncSvc();
  if (presetStatus) $(`[data-for="${presetStatus}"] select, [data-for="${presetStatus}"] input`, f)?.focus();
  f.onsubmit = async (e) => {
    e.preventDefault();
    const v = (n) => f[n].value.trim() || null;
    const num = (n) => (f[n].value ? Number(f[n].value) : null);
    // 轉介單位改成輸入文字＋datalist 建議清單加速搜尋，存檔時用名稱精確比對回 unit_id
    // （啟用中、或目前已選但已停用的單位都算在建議清單內，所以已選的舊單位改別的狀態後還是比對得到）。
    const unitByName = new Map(activeOr(L.units, r.unit_id).map((u) => [u.name, u.id]));
    const unitNameRaw = v('unit_name');
    const unit_id = unitNameRaw ? (unitByName.get(unitNameRaw) ?? null) : null;
    const body = {
      region: v('region'), inquiry_date: v('inquiry_date'), intake_staff_id: num('intake_staff_id'), unit_id,
      case_manager: v('case_manager'), client_name: v('client_name'), address: v('address'), service_detail: v('service_detail'),
      condition_ids: $$('input[name=cond]:checked', f).map((c) => Number(c.value)),
      condition_other_note: $('input[data-other="1"]', f)?.checked ? v('condition_other_note') : null,
      status: v('status'), expected_caregiver: v('expected_caregiver'), remarks: v('remarks'),
      lead_staff_id: num('lead_staff_id'), referral_date: v('referral_date'), contract_date: v('contract_date'),
      case_no: v('case_no'),
      nc_reason_id: num('nc_reason_id'), nc_note: v('nc_note'),
    };
    const miss = [];
    if (!body.region) miss.push('區域'); if (!body.inquiry_date) miss.push('問案日期'); if (!body.intake_staff_id) miss.push('收案督導');
    if (!body.unit_id) miss.push(unitNameRaw ? '轉介單位（輸入的名稱不在清單裡，請從建議選單選擇）' : '轉介單位'); if (!body.address) miss.push('地址');
    if (!body.service_detail) miss.push('個案細項與安排');
    $$('.svc-segment', f).forEach((card, i) => {
      const s = $('.seg-start', card).value, en = $('.seg-end', card).value;
      if ((s && !en) || (!s && en)) miss.push(`第 ${i + 1} 個時段的起訖時間請選完整或都留空`);
    });
    // 照會日期／簽約日改成非必填（115/11/20 起）：督導有時來不及當下補齊，先讓成案
    // 流程不被卡住，缺漏的部分改用「問案」列表的「成案資料待補」篩選提醒補登，
    // 不在這裡擋存檔。主責督導仍是必填，沒有它輪接/派案邏輯會失去意義。
    if (body.status === '成案') { if (!body.lead_staff_id && !rotationByRegion[body.region]?.enabled) miss.push('主責督導'); }
    if (body.status === '未成案' && !body.nc_reason_id) miss.push('未成案原因');
    const er = $('#ferr');
    if (miss.length) { er.textContent = `請填寫：${miss.join('、')}`; er.hidden = false; return; }
    const btn = $('button[type=submit]', f); btn.disabled = true;
    try {
      const activeRotation = rotationByRegion[body.region]?.enabled && body.status!=='未成案';
      // 輪接啟用「前」就存在、且從未進出過未成案狀態的舊問案不會有 hadRotation，
      // 但只要現在這區輪接是啟用的（且不是未成案），DB 的 rotation_guard_inquiry()
      // 觸發器一樣會擋下主責督導異動、要求填寫原因——所以判斷條件要跟觸發器一致，
      // 不能只看這張問案過去有沒有輪接紀錄，否則會變成「要原因但走不到填寫原因的流程」。
      const rotationEngaged = Boolean(id && (hadRotation || activeRotation));
      const manuallyChanged = Boolean(rotationEngaged && body.lead_staff_id !== originalLeadId);
      if ((manuallyChanged || (!id && activeRotation && body.lead_staff_id && Number(body.lead_staff_id) !== Number(rotationByRegion[body.region]?.next?.staff_id))) && !isAdmin()) throw new Error('僅管理者可以人工改派主責督導');
      const overrideOnCreate = !id && activeRotation && body.lead_staff_id && Number(body.lead_staff_id) !== Number(rotationByRegion[body.region]?.next?.staff_id);
      let reason=null;
      if (manuallyChanged || overrideOnCreate) {
        reason=await rotationAskReason(L.staffById[id ? originalLeadId : rotationByRegion[body.region]?.next?.staff_id]?.name||'未分配',L.staffById[body.lead_staff_id]?.name||'—');
        if (!reason) {btn.disabled=false;return;}
      }
      if (manuallyChanged && !body.lead_staff_id) throw new Error('主責督導不得清空，請選擇新主責督導並填寫原因');
      let saved;
      if (id && rotationEngaged) {
        // 已有輪接歷程、或這區輪接目前啟用中（含舊問案現在才第一次加入）一律走原子 RPC。
        saved=await rotationSave(id,body,manuallyChanged ? Number(body.lead_staff_id) : null,reason);
      } else if (!id && activeRotation) {
        // 只傳使用者主動選擇的改派；實際輪接預覽可能因他人搶先儲存而變動。
        // 帶入預覽時的原順位供資料庫核對；若其他問案先占用順位，需重新確認改派。
        const payload = overrideOnCreate
          ? { ...body, rotation_preview_staff_id: Number(rotationByRegion[body.region]?.next?.staff_id) }
          : body;
        saved=await rotationSave(null,payload,overrideOnCreate ? Number(body.lead_staff_id) : null,reason);
      } else if (id) {
        saved=await db.update('inquiries',id,body);
      } else {
        saved=await db.insert('inquiries',body);
      }
      toast(id ? '已儲存' : `已新增問案 ${saved.code}`);
      location.hash = `#/i/${saved.id}`;
    } catch (err) { er.textContent = err.message; er.hidden = false; btn.disabled = false; }
  };
}

/* ================= 問案明細 ================= */
const FIELD_LABEL = {
  region: '區域', inquiry_date: '問案日期', unit_id: '轉介單位', case_manager: '個管師', client_name: '個案姓名', address: '地址',
  service_detail: '個案細項與安排', condition_ids: '特殊條件', condition_other_note: '特殊條件其他說明', intake_staff_id: '收案督導', status: '狀態', expected_caregiver: '預計主責居服',
  lead_staff_id: '主責督導', referral_date: '照會日期', contract_date: '簽約日', case_no: '仁寶案號', nc_reason_id: '未成案原因', nc_note: '未成案說明', remarks: '特殊事項',
  contact_date: '聯絡日期', caregiver_id: '居服員', staff_id: '問案督導', within_7km: '7 公里內', result: '結果', reject_reason_ids: '拒絕原因',
  reject_note: '拒絕說明', judgement: '是否列為拒案', judge_note: '判定備註',
};
const HIDDEN_FIELDS = new Set(['id', 'code', 'created_at', 'created_by', 'updated_at', 'updated_by', 'inquiry_id', 'judged_by', 'judged_at', 'legacy_ref']);
function showVal(k, v) {
  if (v === null || v === undefined || v === '' || (Array.isArray(v) && !v.length)) return '（空）';
  if (k === 'unit_id') return L.unitById[v]?.name || v;
  if (k === 'intake_staff_id' || k === 'lead_staff_id' || k === 'staff_id') return L.staffById[v]?.name || v;
  if (k === 'caregiver_id') return L.cgById[v]?.name || v;
  if (k === 'nc_reason_id') return L.ncById[v]?.name || v;
  if (k === 'condition_ids') return v.map((x) => L.condById[x]?.name || x).join('、');
  if (k === 'reject_reason_ids') return v.map((x) => L.rjById[x]?.name || x).join('、');
  if (k === 'within_7km') return v ? '是' : '否';
  if (/_date$/.test(k)) return fmtDate(v);
  return String(v);
}
function describeLog(a) {
  const what = a.table_name === 'inquiries' ? '問案' : '媒合紀錄';
  if (a.action === 'insert') {
    if (a.table_name === 'matches') return `新增媒合紀錄：${showVal('caregiver_id', a.changes.caregiver_id)}（${a.changes.result}）`;
    return '建立問案';
  }
  if (a.action === 'delete') return a.table_name === 'matches' ? `刪除媒合紀錄：${showVal('caregiver_id', a.changes.caregiver_id)}` : '刪除問案';
  const parts = Object.entries(a.changes).filter(([k]) => !HIDDEN_FIELDS.has(k)).map(([k, [o, n]]) => `${FIELD_LABEL[k] || k}：${showVal(k, o)} → ${showVal(k, n)}`);
  return parts.length ? `修改${what}｜${parts.join('；')}` : null;
}

async function viewDetail(id) {
  const [rows, matches, logs] = await Promise.all([
    db.get('inquiries_v', { id: `eq.${id}`, select: '*' }),
    db.all('matches_v', { inquiry_id: `eq.${id}`, order: 'contact_date.desc,id.desc' }),
    db.all('audit_log', { inquiry_id: `eq.${id}`, order: 'at.desc' }),
  ]);
  if (!rows.length) throw new Error('找不到這筆問案');
  const r = rows[0];
  const rotationHistory = await rotationChanges(id);
  // 判斷刪除時要不要走輪接專用流程，不能只看「有沒有改派紀錄」（rotation_changes）——
  // 只要透過輪接自動分配過，即使從沒被人工改派，rotation_allocations 也會有紀錄，
  // 資料庫的刪除保護是兩張表任一有紀錄就擋，這裡要跟資料庫判斷一致。
  const hasRotationAlloc = (await db.get('rotation_allocations', { inquiry_id: `eq.${id}`, select: 'id', limit: 1 })).length > 0;
  const dd = (label, val, wide) => `<div class="${wide ? 'wide' : ''}"><dt>${label}</dt><dd>${val || '<span class="faint">—</span>'}</dd></div>`;
  const nRej = matches.filter((m) => m.result === '拒絕').length, nAcc = matches.filter((m) => m.result === '接受').length, nWait = matches.filter((m) => m.result === '待回覆').length;
  const logItems = logs.map((a) => { const d = describeLog(a); return d ? `<li>${fmtTime(a.at)} ${esc(a.actor_name || '')}｜${esc(d)}</li>` : ''; }).join('');

  $('#main').innerHTML = `
  <a href="#/" class="small" style="text-decoration:none">← 回問案列表</a>
  <div class="head" style="margin-top:10px">
    <h1>${esc(r.client_name || '（未填姓名）')}</h1>
    <span class="st s-${r.status}">${r.status}</span>
    <span class="muted small">${esc(r.code)} · ${esc(r.region)} · ${fmtDate(r.inquiry_date)} 問案</span>
    <div class="right">
      ${isDirector() ? '<button type="button" class="btn ghost-danger" id="del">刪除</button>' : ''}
      <a class="btn" href="#/i/${id}/edit">編輯</a>
      ${r.status !== '未成案' ? `<a class="btn" href="#/i/${id}/edit?status=${encodeURIComponent('未成案')}">標記未成案</a>` : ''}
      ${r.status !== '成案' ? `<a class="btn primary" href="#/i/${id}/edit?status=${encodeURIComponent('成案')}">標記成案</a>` : ''}
    </div>
  </div>
  <div class="cols">
    <section class="card side stack">
      <h2>問案資料</h2>
      <dl class="data">
        ${rotationHistory.length ? dd('主責異動', `<span title="已有異動紀錄">✎ 有 ${rotationHistory.length} 筆紀錄</span>`) : ''}
        ${dd('轉介單位', esc(r.unit_name))}${dd('個管師', esc(r.case_manager))}
        ${dd('收案督導', esc(r.intake_name))}${dd('主責督導', esc(r.lead_name))}
        ${dd('地址', esc(r.address), true)}
        ${dd('個案細項與安排', r.service_detail ? `<span class="mono">${esc(r.service_detail)}</span>` : '', true)}
        ${dd('特殊條件', (r.condition_names || []).map((c) => `<span class="chip">${esc(c)}</span>`).join('') + (r.condition_other_note ? ` <span class="small muted">${esc(r.condition_other_note)}</span>` : ''), true)}
        ${dd('預計主責居服', esc(r.expected_caregiver))}${dd('照會日期／簽約日', [fmtDate(r.referral_date), fmtDate(r.contract_date)].filter(Boolean).join(' ／ ') + (r.status === '成案' && (!r.referral_date || !r.contract_date) ? ` <span style="color:var(--warn)">⚠ 尚未補齊，請至編輯頁補登</span>` : ''))}
        ${dd('仁寶案號', esc(r.case_no))}
        ${r.status === '未成案' ? dd('未成案原因', esc(r.nc_reason_name)) + dd('未成案說明', esc(r.nc_note)) : ''}
        ${dd('特殊事項', esc(r.remarks), true)}
        ${r.legacy_ref ? dd('舊資料來源', `<span class="small muted">${esc(r.legacy_ref)}</span>`, true) : ''}
      </dl>
    </section>
    <section class="main stack">
      ${rotationHistory.length?`<div class="card"><h2>主責督導異動歷程</h2><ul class="rotation-history">${rotationChangeLines(rotationHistory)}</ul></div>`:''}
      <div class="card">
        <div style="display:flex;align-items:baseline;gap:12px;flex-wrap:wrap;margin-bottom:6px">
          <h2>媒合紀錄</h2>
          <span class="muted small">${matches.length ? `已問 ${matches.length} 位${nAcc ? ` · ${nAcc} 接受` : ''}${nRej ? ` · ${nRej} 拒絕` : ''}${nWait ? ` · ${nWait} 待回覆` : ''}` : '尚未媒合'}</span>
        </div>
        ${matches.map(matchItem).join('') || '<p class="muted small" style="margin:8px 0 0">還沒有媒合紀錄，從下方新增。</p>'}
      </div>
      <div class="card" id="mform-box"></div>
    </section>
  </div>
  <details class="card log" style="margin-top:20px"><summary>修改紀錄（${logs.length}）</summary>
    ${logItems ? `<ul>${logItems}</ul>` : '<p class="muted small">沒有修改紀錄（匯入的舊資料不會產生紀錄）。</p>'}
  </details>`;

  $$('[data-amend]').forEach((b)=>b.onclick=()=>rotationAmend(Number(b.dataset.amend)));
  drawMatchForm(r, null);
  $$('[data-edit-match]').forEach((b) => (b.onclick = () => { drawMatchForm(r, matches.find((m) => m.id === Number(b.dataset.editMatch))); $('#mform-box').scrollIntoView({ behavior: 'smooth' }); }));
  $$('[data-del-match]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('確定要刪除這筆媒合紀錄嗎？', '刪除', true))) return;
    try { await db.remove('matches', Number(b.dataset.delMatch)); toast('已刪除'); render(); } catch (e) { toast(e.message, true); }
  }));
  $$('[data-judge]').forEach((b) => (b.onclick = async () => {
    const [mid, val] = b.dataset.judge.split(':');
    try { await db.update('matches', Number(mid), { judgement: val || null }); toast('已判定'); refreshJudgeCount(); render(); } catch (e) { toast(e.message, true); }
  }));
  $('#del')?.addEventListener('click', async () => {
    if (hasRotationAlloc || rotationHistory.length) {
      if (!isAdmin()) { toast('僅管理者可以刪除有輪接歷程的問案', true); return; }
      const reason = await rotationAskDeleteReason(r.code);
      if (!reason) return;
      try { await rotationRpc('rotation_delete_inquiry', { p_inquiry_id: id, p_reason: reason }); toast('已刪除'); location.hash = '#/'; }
      catch (e) { toast(e.message, true); }
      return;
    }
    if (!(await confirmBox(`確定要刪除問案 ${r.code} 嗎？底下的媒合紀錄也會一起刪除，無法復原。`, '刪除', true))) return;
    try { await db.remove('inquiries', id); toast('已刪除'); location.hash = '#/'; } catch (e) { toast(e.message, true); }
  });
}

function judgeBadge(m) {
  if (m.result !== '拒絕') return '';
  if (m.judgement === 'V') return '<span class="st j-V">列為拒案 V</span>';
  if (m.judgement === 'X') return '<span class="st j-X">不列為拒案 X</span>';
  return '<span class="st j-pending">待主任判定</span>';
}

function matchItem(m) {
  return `<article class="match">
    <div class="date">${fmtDate(m.contact_date)}</div>
    <div class="body">
      <div class="top"><strong>${esc(m.caregiver_name)}</strong><span class="st r-${m.result}">${m.result}</span>
        <span class="small muted">7 公里內：${m.within_7km === null ? '—' : m.within_7km ? '是' : '否'}${m.staff_name ? ` · 問案督導 ${esc(m.staff_name)}` : ''}</span></div>
      ${(m.reject_reason_names || []).length ? `<div>${m.reject_reason_names.map((x) => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}
      ${m.reject_note ? `<div class="small" style="color:var(--ink2)">${esc(m.reject_note)}</div>` : ''}
      <div class="acts">${judgeBadge(m)}${m.judge_note ? `<span class="small muted">備註：${esc(m.judge_note)}</span>` : ''}${m.judged_by_name ? `<span class="small faint">${esc(m.judged_by_name)} ${fmtTime(m.judged_at)}</span>` : ''}</div>
      <div class="acts">
        <button type="button" class="link" data-edit-match="${m.id}">編輯</button>
        ${isDirector() && m.result === '拒絕' ? `${m.judgement !== 'V' ? `<button type="button" class="btn small" data-judge="${m.id}:V">列為拒案 V</button>` : ''}${m.judgement !== 'X' ? `<button type="button" class="btn small" data-judge="${m.id}:X">不列為拒案 X</button>` : ''}${m.judgement ? `<button type="button" class="link" data-judge="${m.id}:">清除判定</button>` : ''}` : ''}
        ${isDirector() ? `<button type="button" class="link" style="color:var(--bad)" data-del-match="${m.id}">刪除</button>` : ''}
      </div>
    </div></article>`;
}

function drawMatchForm(inq, m) {
  const box = $('#mform-box');
  const cur = m || { contact_date: todayISO(), result: '拒絕', within_7km: true, reject_reason_ids: [] };
  // 居服員欄位改成文字輸入＋datalist（跟「轉介單位」同一套做法）：瀏覽器會依
  // 輸入的關鍵字自動比對清單裡最符合的選項（名字、員編都比對得到），不用再
  // 從「本區／其他區」兩組下拉選單裡自己慢慢找，找人更快。本區排前面、其他
  // 區排後面，都依員編遞增排序；沒有員編的排最後。目前已選的居服員（就算已
  // 停用）一定會出現在清單裡，不會因為停用而讓既有紀錄顯示不出名字。
  const byCode = (a, b) => { if (!a.code && !b.code) return 0; if (!a.code) return 1; if (!b.code) return -1; return a.code < b.code ? -1 : a.code > b.code ? 1 : 0; };
  const cgs = L.cg.filter((c) => (c.active && (!c.region || c.region === inq.region)) || c.id === cur.caregiver_id).sort(byCode);
  const others = L.cg.filter((c) => c.active && c.region && c.region !== inq.region && c.id !== cur.caregiver_id).sort(byCode);
  const cgLabel = (c) => `${c.code ? `${c.code} ` : ''}${c.name}${c.region ? `（${c.region}）` : ''}`;
  const curCg = cur.caregiver_id ? [...cgs, ...others].find((c) => c.id === cur.caregiver_id) : null;
  box.innerHTML = `<form class="stack" id="mf" novalidate>
    <h2>${m ? `編輯媒合紀錄：${esc(m.caregiver_name)}` : '新增媒合紀錄'}</h2>
    <div class="grid2">
      <label class="f">居服員 <span class="req">*</span><input type="text" name="caregiver_name" list="mf-cglist" autocomplete="off" value="${esc(curCg ? cgLabel(curCg) : '')}" placeholder="輸入姓名或員編搜尋">
        <datalist id="mf-cglist">${[...cgs, ...others].map((c) => `<option value="${esc(cgLabel(c))}">`).join('')}</datalist></label>
      <label class="f">聯絡日期 <span class="req">*</span><input type="date" name="contact_date" value="${esc(cur.contact_date)}"></label>
    </div>
    <div style="display:flex;flex-wrap:wrap;gap:12px 32px">
      <fieldset><legend>前後案距離皆在 7 公里內</legend><div class="radios">
        <label><input type="radio" name="km" value="1" ${cur.within_7km === true ? 'checked' : ''}>是</label>
        <label><input type="radio" name="km" value="0" ${cur.within_7km === false ? 'checked' : ''}>否</label></div></fieldset>
      <fieldset><legend>結果</legend><div class="radios">${['接受', '拒絕', '待回覆'].map((x) => `<label><input type="radio" name="result" value="${x}" ${cur.result === x ? 'checked' : ''}>${x}</label>`).join('')}</div></fieldset>
    </div>
    <div id="rj-part" class="stack">
      <fieldset><legend>拒絕原因（可複選） <span style="color:var(--bad-strong)">*</span></legend><div class="checks">
        ${L.rj.filter((x) => x.active || (cur.reject_reason_ids || []).includes(x.id)).map((x) => `<label><input type="checkbox" name="rj" value="${x.id}" data-other="${x.name === '其他' ? '1' : ''}" ${(cur.reject_reason_ids || []).includes(x.id) ? 'checked' : ''}>${esc(x.name)}</label>`).join('')}
      </div></fieldset>
      <label class="f">拒絕說明<span class="req" id="rj-other-req" hidden> *</span><textarea name="reject_note" style="min-height:60px" placeholder="居服員原話或細節">${esc(cur.reject_note || '')}</textarea></label>
    </div>
    <p class="err-text" id="merr" hidden></p>
    <div style="display:flex;gap:8px;justify-content:flex-end">${m ? '<button type="button" class="btn" id="mcancel">取消編輯</button>' : ''}<button type="submit" class="btn primary">${m ? '儲存修改' : '儲存紀錄'}</button></div>
  </form>`;
  const f = $('#mf');
  const sync = () => { $('#rj-part').hidden = f.result.value !== '拒絕'; };
  $$('input[name=result]', f).forEach((x) => (x.onchange = sync)); sync();
  const syncOtherRj = () => { $('#rj-other-req').hidden = !$('input[name=rj][data-other="1"]', f)?.checked; };
  $$('input[name=rj]', f).forEach((x) => (x.onchange = syncOtherRj)); syncOtherRj();
  $('#mcancel')?.addEventListener('click', () => drawMatchForm(inq, null));
  f.onsubmit = async (e) => {
    e.preventDefault();
    const er = $('#merr');
    const km = $('input[name=km]:checked', f)?.value;
    // 居服員改成文字輸入後，存檔時用輸入的文字精確比對回 caregiver_id（跟「轉介
    // 單位」同一套做法）；輸入的文字不在清單裡（打錯字、亂打）就當作沒選。
    const cgByLabel = new Map([...cgs, ...others].map((c) => [cgLabel(c), c.id]));
    const caregiverNameRaw = f.caregiver_name.value.trim();
    const caregiver_id = caregiverNameRaw ? (cgByLabel.get(caregiverNameRaw) ?? null) : null;
    const body = {
      caregiver_id, contact_date: f.contact_date.value || null,
      within_7km: km === undefined ? null : km === '1', result: f.result.value,
      reject_reason_ids: f.result.value === '拒絕' ? $$('input[name=rj]:checked', f).map((x) => Number(x.value)) : [],
      reject_note: f.result.value === '拒絕' ? (f.reject_note.value.trim() || null) : null,
    };
    const otherChecked = $('input[name=rj][data-other="1"]', f)?.checked;
    const miss = [];
    if (!body.caregiver_id) miss.push(caregiverNameRaw ? '居服員（輸入的名字不在清單裡，請從建議選單選擇）' : '居服員'); if (!body.contact_date) miss.push('聯絡日期');
    if (body.within_7km === null) miss.push('7 公里內');
    if (body.result === '拒絕' && !body.reject_reason_ids.length) miss.push('拒絕原因');
    if (body.result === '拒絕' && otherChecked && !body.reject_note) miss.push('拒絕說明（勾選其他時必填）');
    if (miss.length) { er.textContent = `請填寫：${miss.join('、')}`; er.hidden = false; return; }
    const btn = $('button[type=submit]', f); btn.disabled = true;
    try {
      if (m) await db.update('matches', m.id, body);
      else await db.insert('matches', { ...body, inquiry_id: inq.id, staff_id: me.id });
      if (body.result === '接受' && inq.status !== '成案') await promptAcceptCase(inq);
      toast('已儲存媒合紀錄'); refreshJudgeCount(); render();
    } catch (err) { er.textContent = err.message; er.hidden = false; btn.disabled = false; }
  };
}

/* 居服員接受媒合後，詢問是否直接標記成案並補齊進階欄位 */
async function promptAcceptCase(inq) {
  const hasRotation = (await db.get('rotation_allocations',{inquiry_id:`eq.${inq.id}`,select:'id',limit:1})).length>0;
  return new Promise((resolve) => {
    // 已輪接的問案只能從同區在職督導中選擇改派對象；避免跨區或非督導人員。
    const candidates = hasRotation
      ? L.staff.filter((s) => s.region === inq.region && s.active && s.role === 'supervisor')
      : activeOr(L.staff, inq.lead_staff_id);
    const currentLead = hasRotation ? inq.lead_staff_id : (inq.lead_staff_id || me.id);
    const staffOpts = opt('', '請選擇', currentLead) + candidates.map((s) => opt(s.id, s.name + (s.region ? `（${s.region}）` : ''), currentLead)).join('');
    modal(`<h2>居服員已接受，要標記成案嗎？</h2>
      <p class="muted small" style="margin:0 0 8px">確定承接才需要填寫以下欄位，之後也可以在問案明細裡補填。</p>
      <div class="stack">
        <label class="f">主責督導 <span class="req">*</span><select name="lead_staff_id" ${hasRotation && !isAdmin() ? 'disabled' : ''}>${staffOpts}</select></label>
        ${hasRotation ? `<label class="f" id="accept-reason-wrap" hidden>更換主責督導原因 <span class="req">*</span>
          <textarea name="rotation_reason" rows="3" placeholder="請說明更換原因，將保留異動歷程"></textarea></label>` : ''}
        <label class="f">照會日期<input type="date" name="referral_date" value="${esc(todayISO())}"></label>
        <label class="f">簽約日<input type="date" name="contract_date"></label>
        <p class="err-text" id="acerr" hidden></p>
      </div>
      <div class="acts"><button type="button" class="btn" data-no>先不要</button><button type="button" class="btn primary" data-yes>標記成案</button></div>`,
    (box, close) => {
      const lead = $('[name=lead_staff_id]', box);
      const reasonWrap = $('#accept-reason-wrap', box);
      const refreshReason = () => {
        if (reasonWrap) reasonWrap.hidden = Number(lead.value) === Number(inq.lead_staff_id);
      };
      lead.onchange = refreshReason; refreshReason();
      $('[data-no]', box).onclick = () => { close(); resolve(); };
      $('[data-yes]', box).onclick = async () => {
        const lead_staff_id = lead.value ? Number(lead.value) : null;
        const referral_date = $('[name=referral_date]', box).value || null;
        const contract_date = $('[name=contract_date]', box).value || null;
        if (hasRotation && !isAdmin() && lead_staff_id !== Number(inq.lead_staff_id)) { $('#acerr', box).textContent='僅管理者可以人工改派主責督導'; $('#acerr', box).hidden=false; return; }
        const reason = hasRotation && lead_staff_id !== Number(inq.lead_staff_id)
          ? $('[name=rotation_reason]', box).value.trim() : null;
        const er = $('#acerr', box);
        const miss = [];
        if (!lead_staff_id) miss.push('主責督導');
        if (hasRotation && lead_staff_id !== Number(inq.lead_staff_id) && !reason) miss.push('更換主責督導原因');
        if (miss.length) { er.textContent = `請填寫：${miss.join('、')}`; er.hidden = false; return; }
        const submit = $('[data-yes]', box);
        submit.disabled = true;
        try {
          if (hasRotation) {
            await rotationRpc('rotation_accept_case', {
              p_inquiry_id:inq.id, p_lead_staff_id:lead_staff_id,
              p_referral_date:referral_date, p_contract_date:contract_date, p_reason:reason
            });
          } else {
            await db.update('inquiries', inq.id, { status: '成案', lead_staff_id, referral_date, contract_date });
          }
          close(); resolve();
        } catch (e) { er.textContent = e.message; er.hidden = false; submit.disabled = false; }
      };
    }, null, { lockClose: true });
  });
}

/* ================= 拒案判定（主任） ================= */
const judgeState = { tab: '待判定', region: '全部', year: '全部', month: '全部' };
async function viewJudge() {
  const yearStart = `${new Date().getFullYear()}-01-01`;
  const [list, vThisYear] = await Promise.all([
    db.all('matches_v', { result: 'eq.拒絕', judgement: judgeState.tab === '待判定' ? 'is.null' : 'not.is.null', order: judgeState.tab === '待判定' ? 'contact_date.desc,id.desc' : 'judged_at.desc.nullslast,contact_date.desc' }),
    db.all('matches', { select: 'caregiver_id', judgement: 'eq.V', contact_date: `gte.${yearStart}` }),
  ]);
  const vCount = {}; vThisYear.forEach((x) => { vCount[x.caregiver_id] = (vCount[x.caregiver_id] || 0) + 1; });
  const years = [...new Set(list.map((m) => rocYear(m.contact_date)).filter(Boolean))].sort((a, b) => b - a);
  const shown = list.filter((m) => (judgeState.region === '全部' || m.region === judgeState.region)
    && (judgeState.year === '全部' || String(rocYear(m.contact_date)) === String(judgeState.year))
    && (judgeState.month === '全部' || (m.contact_date && Number(m.contact_date.slice(5, 7)) === Number(judgeState.month))))
    .slice(0, judgeState.tab === '待判定' ? 500 : 200);
  $('#main').innerHTML = `
  <div class="head"><div><h1>拒案判定</h1><div class="muted small" style="margin-top:4px">督導記錄居服員「拒絕」後會出現在這裡。只有主任與管理者看得到這一頁。</div></div></div>
  <div class="filters">
    <div class="seg" role="group" aria-label="判定狀態">${['待判定', '已判定'].map((t) => `<button type="button" data-tab="${t}" class="${judgeState.tab === t ? 'on' : ''}">${t}${t === '待判定' ? `（${pendingJudge}）` : ''}</button>`).join('')}</div>
    <div class="seg" role="group" aria-label="區域">${['全部', ...REGIONS].map((r) => `<button type="button" data-region="${r}" class="${judgeState.region === r ? 'on' : ''}">${r}</button>`).join('')}</div>
    <label class="inline-check">年度 <select id="jyear">${opt('全部', '全部', judgeState.year)}${years.map((y) => opt(y, `${y} 年`, judgeState.year)).join('')}</select></label>
    <label class="inline-check">月份 <select id="jmonth" ${judgeState.year === '全部' ? 'disabled' : ''}>${opt('全部', '全部', judgeState.month)}${Array.from({ length: 12 }, (_, i) => opt(i + 1, `${i + 1} 月`, judgeState.month)).join('')}</select></label>
    ${judgeState.tab === '已判定' ? '<span class="small muted">顯示最近 200 筆</span>' : ''}
  </div>
  <div class="stack">${shown.map((m) => `
    <article class="card jcard">
      <div class="info">
        <div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 10px">
          <strong style="font-size:16px">${esc(m.caregiver_name)}</strong>
          <span class="small" style="color:var(--ink2)">拒絕 ${m.inquiry_id ? `<a href="#/i/${m.inquiry_id}">${esc(m.client_name || m.inquiry_code)}</a>` : `${esc(m.client_name || m.case_no)}`}${m.scenario && m.scenario !== '問案' ? `<span class="tag">${esc(m.scenario)}</span>` : ''}（${esc(m.unit_name)} · ${esc(m.region)}）</span>
          <span class="small muted">${fmtDate(m.contact_date)}${m.staff_name ? ` · 記錄 ${esc(m.staff_name)}` : ''}${m.inquiry_id ? ` · 7 公里內：${m.within_7km === null ? '—' : m.within_7km ? '是' : '否'}` : ''}</span>
        </div>
        ${m.service_detail ? `<div class="mono" style="color:var(--ink2)">${esc(m.service_detail)}</div>` : ''}
        <div>${(m.reject_reason_names || []).map((x) => `<span class="tag">${esc(x)}</span>`).join('')}</div>
        ${m.reject_note ? `<div class="small" style="color:var(--ink2)">${esc(m.reject_note)}</div>` : ''}
        <div class="small muted">此居服員今年已被列為拒案 ${vCount[m.caregiver_id] || 0} 次</div>
      </div>
      <div class="do">${m.judgement ? `
        <div>${judgeBadge(m)}</div>
        ${m.judge_note ? `<div class="small">備註：${esc(m.judge_note)}</div>` : ''}
        <div class="small muted">${esc(m.judged_by_name || '')} ${fmtTime(m.judged_at)}</div>
        <div><button type="button" class="link" data-undo="${m.id}" style="padding-left:0">改判</button></div>` : `
        <div class="two"><button type="button" class="btn danger" data-v="${m.id}">列為拒案 V</button><button type="button" class="btn" data-x="${m.id}">不列為拒案 X</button></div>
        <label class="f">判定備註（選填）<input type="text" data-note="${m.id}" placeholder="例：前後案確實超過 7 公里"></label>`}
      </div>
    </article>`).join('') || `<div class="card empty">${judgeState.tab === '待判定' ? '目前沒有待判定的拒絕紀錄。' : '還沒有判定過的紀錄。'}</div>`}</div>`;
  $$('[data-tab]').forEach((b) => (b.onclick = () => { judgeState.tab = b.dataset.tab; render(); }));
  $$('[data-region]').forEach((b) => (b.onclick = () => { judgeState.region = b.dataset.region; render(); }));
  $('#jyear').onchange = (e) => { judgeState.year = e.target.value; if (judgeState.year === '全部') judgeState.month = '全部'; render(); };
  $('#jmonth').onchange = (e) => { judgeState.month = e.target.value; render(); };
  const act = async (id, val) => {
    const note = $(`[data-note="${id}"]`)?.value.trim() || null;
    try { await db.update('matches', id, { judgement: val, judge_note: val ? note : null }); toast(val ? `已判定：${val}` : '已清除判定，回到待判定'); await refreshJudgeCount(); render(); }
    catch (e) { toast(e.message, true); }
  };
  $$('[data-v]').forEach((b) => (b.onclick = () => act(Number(b.dataset.v), 'V')));
  $$('[data-x]').forEach((b) => (b.onclick = () => act(Number(b.dataset.x), 'X')));
  $$('[data-undo]').forEach((b) => (b.onclick = () => act(Number(b.dataset.undo), null)));
}

/* ================= 派案紀錄 ================= */
const repState = { year: new Date().getFullYear() - 1911, region: null };
// 報表本體抽成共用函式：「派案紀錄」頁本身跟「報表中心」的 A11 分頁都呼叫這個，
// 畫到各自傳入的 box 裡，state/redraw 由呼叫端決定，邏輯完全不重複一份。
async function renderDispatchReport(box, state, redraw, exportBtn) {
  if (state.region === null) state.region = me.region || '淡水';
  const y = state.year + 1911;
  const rows = await db.all('matches_v', { contact_date: `gte.${y}-01-01`, and: `(contact_date.lte.${y}-12-31)`, order: 'contact_date,id' });
  const mine = state.region === '全部' ? rows : rows.filter((m) => m.region === state.region);
  const by = new Map();
  // 先把這個區域（或「全部」）的居服員整批放進去，不論今年有沒有被派案到——
  // 評鑑報表要看到完整名單，沒有媒合紀錄的留白即可，不能因為沒派到就整個人
  // 從報表上消失，不然名單筆數對不起來。
  const cgInScope = state.region === '全部' ? L.cg : L.cg.filter((c) => c.region === state.region);
  for (const c of cgInScope) by.set(c.id, { name: c.name, code: c.code, months: Array.from({ length: 12 }, () => []), acc: 0, v: 0, rej: 0 });
  for (const m of mine) {
    if (!by.has(m.caregiver_id)) by.set(m.caregiver_id, { name: m.caregiver_name, code: m.caregiver_code, months: Array.from({ length: 12 }, () => []), acc: 0, v: 0, rej: 0 });
    const g = by.get(m.caregiver_id);
    g.months[Number(m.contact_date.slice(5, 7)) - 1].push(m);
    if (m.result === '接受') g.acc++; if (m.result === '拒絕') g.rej++; if (m.judgement === 'V') g.v++;
  }
  const groups = [...by.values()].sort((a, b) => (a.code || 'zz').localeCompare(b.code || 'zz') || a.name.localeCompare(b.name));
  const label = (m) => `${fmtMD(m.contact_date)} ${m.unit_name}${m.client_name && !m.client_name.startsWith(m.unit_name) ? m.client_name.slice(0, 1) : ''}${m.scenario && m.scenario !== '問案' ? `(${m.scenario})` : ''}`;
  const mark = (m) => m.result === '接受' ? ['ok', 'v'] : m.result === '待回覆' ? ['wait', '?'] : m.judgement === 'V' ? ['bad', 'X'] : ['gray', 'X'];
  const years = []; for (let k = new Date().getFullYear() - 1911; k >= 114; k--) years.push(k);
  box.innerHTML = `
  ${exportBtn ? '<div class="head" style="margin-bottom:0"><div><h2 style="margin:0">居服員派案紀錄</h2><div class="muted small" style="margin-top:4px">由媒合紀錄自動產生</div></div></div>'
    : '<div class="head"><div><h1>居服員派案紀錄</h1><div class="muted small" style="margin-top:4px">由媒合紀錄自動產生</div></div><div class="right"><button type="button" class="btn" id="csv">匯出 Excel（CSV）</button></div></div>'}
  <div class="filters">
    <div class="seg" role="group" aria-label="區域">${['全部', ...REGIONS].map((r) => `<button type="button" data-region="${r}" class="${state.region === r ? 'on' : ''}">${r}</button>`).join('')}</div>
    <label class="inline-check">年度 <select id="ryear">${years.map((k) => opt(k, `${k} 年`, state.year)).join('')}</select></label>
  </div>
  <div class="legend"><span><span class="mk ok">v</span> 接受</span><span><span class="mk bad">X</span> 拒絕，主任判定列為拒案</span><span><span class="mk gray">X</span> 拒絕，不列為拒案或待判定</span><span><span class="mk wait">?</span> 待回覆</span></div>
  <div class="tbox"><table class="t" style="min-width:1500px">
    <thead><tr><th>居服員</th>${Array.from({ length: 12 }, (_, i) => `<th>${i + 1} 月</th>`).join('')}<th class="num">接受</th><th class="num">拒絕</th><th class="num">拒案 V</th></tr></thead>
    <tbody>${groups.map((g) => `<tr><td class="nowrap"><strong>${esc(g.name)}</strong><div class="sub">${esc(g.code || '')}</div></td>
      ${g.months.map((ms) => `<td style="min-width:96px">${ms.map((m) => { const [c, t] = mark(m); const title = esc(m.inquiry_code || m.case_no || ''); return m.inquiry_id
        ? `<a href="#/i/${m.inquiry_id}" class="mk ${c}" style="text-decoration:none;display:block;width:max-content" title="${title}">${esc(label(m))} ${t}</a>`
        : `<span class="mk ${c}" style="display:block;width:max-content" title="${title}">${esc(label(m))} ${t}</span>`; }).join('')}</td>`).join('')}
      <td class="num">${g.acc}</td><td class="num">${g.rej}</td><td class="num"><strong>${g.v}</strong></td></tr>`).join('') || '<tr><td colspan="16" class="empty">這個年度與區域沒有媒合紀錄</td></tr>'}</tbody>
  </table></div>`;
  $$('[data-region]', box).forEach((b) => (b.onclick = () => { state.region = b.dataset.region; redraw(); }));
  $('#ryear', box).onchange = (e) => { state.year = Number(e.target.value); redraw(); };
  const exportCsv = () => {
    const lines = [['員編', '居服員', ...Array.from({ length: 12 }, (_, i) => `${i + 1}月`), '接受', '拒絕', '拒案V']];
    groups.forEach((g) => lines.push([g.code || '', g.name, ...g.months.map((ms) => ms.map((m) => `${label(m)}(${mark(m)[1]})`).join('\n')), g.acc, g.rej, g.v]));
    download(`${state.year}年${state.region}居服員派案紀錄.csv`, lines);
  };
  if (exportBtn) exportBtn.onclick = exportCsv; else $('#csv', box).onclick = exportCsv;
}
async function viewReport() {
  $('#main').innerHTML = '<div id="dispatch-report-box"></div>';
  await renderDispatchReport($('#dispatch-report-box'), repState, () => viewReport());
}

function download(name, lines) {
  const csv = '﻿' + lines.map((r) => r.map((c) => `"${String(c ?? '').replace(/"/g, '""')}"`).join(',')).join('\r\n');
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([csv], { type: 'text/csv;charset=utf-8' }));
  a.download = name; document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

/* ================= 統計 ================= */
// 跟導覽列「統計」下拉選單共用同一份分頁設定，兩邊永遠一致（比照 ADMIN_GROUPS）。
const STATS_TABS = [['overview', '派案統計'], ['monthly', '每月個案數統計'], ['reconciliation', '核銷比對'], ['revenue', '營業額統計'], ['edu_credit', '教育訓練積分稽核'], ['meeting', '月會出席統計'], ['retention', '留任率統計']];
// 跟 STATS_TABS 同一個用途：導覽列（drawNav）跟頁面內的子分頁（viewReportCenter）
// 共用這份清單，兩邊才會永遠一致。報表中心不像「統計」有逐分頁的頁面權限，
// 三份報表都跟著 'reports' 這一個 page_key 走。
const REPORT_TABS = [['turnover', 'google月報'], ['a3', 'A3 個督檢核'], ['meeting', 'A3 月會團督出席'], ['a7', 'A7 居督人力比'], ['a11', 'A11 派案紀錄'], ['a12', 'A12 留任率'], ['b72', 'B7-2 家電訪總表']];
const statState = { year: new Date().getFullYear() - 1911, region: '全部', sub: 'overview' };
async function viewStats(sub) {
  if (sub) statState.sub = sub;
  // 每個子頁籤各自有獨立的頁面權限（stats_overview／stats_monthly／…，見「頁面權限」
  // 管理頁），跟「統計」這個主項目的可見性（整個導覽列看不看得到）分開控制。網址或
  // 導覽列點到一個目前角色沒權限的子頁籤時，自動退到第一個有權限的子頁籤；一個都
  // 沒有的話顯示提示，不要悄悄顯示成「派案統計」讓人誤以為那就是有開放的頁面。
  const visibleTabs = STATS_TABS.filter(([k]) => canSeePage(`stats_${k}`));
  if (!visibleTabs.some(([k]) => k === statState.sub)) statState.sub = visibleTabs[0]?.[0] || null;
  $('#main').innerHTML = `
  <div class="head"><h1>統計</h1></div>
  <div class="seg" role="group" aria-label="統計子頁籤" style="margin-bottom:16px">${visibleTabs.map(([k, l]) => `<button type="button" data-statsub="${k}" class="${statState.sub === k ? 'on' : ''}">${l}</button>`).join('')}</div>
  <div id="stats-body"><p class="muted">載入中…</p></div>`;
  $$('[data-statsub]').forEach((b) => (b.onclick = () => { location.hash = `#/stats/${b.dataset.statsub}`; }));
  const box = $('#stats-body');
  if (!statState.sub) box.innerHTML = '<div class="card empty">目前的角色沒有任何「統計」子頁籤的權限，請聯絡管理者到「頁面權限」調整。</div>';
  else if (statState.sub === 'monthly') await drawMonthlyCaseStats(box);
  else if (statState.sub === 'reconciliation') await drawReconciliation(box);
  else if (statState.sub === 'revenue') await drawRevenueStats(box);
  else if (statState.sub === 'edu_credit') await drawEduCredit(box);
  else if (statState.sub === 'meeting') await drawMeetingAttendance(box);
  else if (statState.sub === 'retention') await drawRetentionStats(box);
  else await drawStatsOverview(box);
}

async function drawStatsOverview(box) {
  const y = statState.year + 1911;
  const range = { inquiry_date: `gte.${y}-01-01`, and: `(inquiry_date.lte.${y}-12-31)` };
  const [inqs, ms] = await Promise.all([
    db.all('inquiries_v', { select: 'id,region,status,unit_name,nc_reason_name', ...range }),
    db.all('matches_v', { select: 'caregiver_id,caregiver_name,region,result,judgement,reject_reason_names', contact_date: `gte.${y}-01-01`, and: `(contact_date.lte.${y}-12-31)` }),
  ]);
  const inR = (x) => statState.region === '全部' || x.region === statState.region;
  const I = inqs.filter(inR), M = ms.filter(inR);
  const pct = (a, b) => (b ? `${Math.round((a / b) * 100)}%` : '—');
  const bar = (n, max) => `<div class="bar-cell"><div class="b" style="width:${max ? Math.max(2, Math.round((n / max) * 140)) : 0}px"></div><span>${n}</span></div>`;
  const tally = (arr, key) => { const c = {}; arr.forEach((x) => { const k = key(x) || '未填'; c[k] = (c[k] || 0) + 1; }); return Object.entries(c).sort((a, b) => b[1] - a[1]); };
  const done = I.filter((x) => x.status === '成案').length, fail = I.filter((x) => x.status === '未成案').length, open = I.filter((x) => x.status === '問案中').length;
  const ncT = tally(I.filter((x) => x.status === '未成案'), (x) => x.nc_reason_name);
  const unitMap = {}; I.forEach((x) => { const u = (unitMap[x.unit_name] ||= { n: 0, ok: 0, no: 0 }); u.n++; if (x.status === '成案') u.ok++; if (x.status === '未成案') u.no++; });
  const units = Object.entries(unitMap).sort((a, b) => b[1].n - a[1].n);
  const rjT = {}; M.filter((m) => m.result === '拒絕').forEach((m) => (m.reject_reason_names || []).forEach((n) => { rjT[n] = (rjT[n] || 0) + 1; }));
  const rjList = Object.entries(rjT).sort((a, b) => b[1] - a[1]);
  const cgMap = {}; M.forEach((m) => { const c = (cgMap[m.caregiver_id] ||= { name: m.caregiver_name, n: 0, acc: 0, rej: 0, v: 0 }); c.n++; if (m.result === '接受') c.acc++; if (m.result === '拒絕') c.rej++; if (m.judgement === 'V') c.v++; });
  const cgs = Object.values(cgMap).sort((a, b) => b.v - a.v || b.rej - a.rej || b.n - a.n);
  const years = []; for (let k = new Date().getFullYear() - 1911; k >= 114; k--) years.push(k);
  const maxNc = Math.max(0, ...ncT.map((x) => x[1])), maxRj = Math.max(0, ...rjList.map((x) => x[1]));
  box.innerHTML = `
  <div class="filters">
    <div class="seg" role="group" aria-label="區域">${['全部', ...REGIONS].map((r) => `<button type="button" data-region="${r}" class="${statState.region === r ? 'on' : ''}">${r}</button>`).join('')}</div>
    <label class="inline-check">年度 <select id="syear">${years.map((k) => opt(k, `${k} 年`, statState.year)).join('')}</select></label>
  </div>
  <div class="card" style="margin-bottom:16px"><div style="display:flex;flex-wrap:wrap;gap:16px 40px">
    ${[['問案', I.length], ['成案', done], ['未成案', fail], ['問案中', open], ['成案率', pct(done, done + fail)]].map(([k, v]) => `<div><div class="small muted">${k}</div><div style="font-size:26px;font-weight:700;font-variant-numeric:tabular-nums">${v}</div></div>`).join('')}
  </div><p class="small faint" style="margin:10px 0 0">成案率 = 成案 ÷（成案＋未成案），不含問案中。</p></div>
  <div class="cols">
    <div class="side stack">
      <div class="tbox"><table class="t"><thead><tr><th>未成案原因</th><th>筆數</th></tr></thead><tbody>${ncT.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${bar(v, maxNc)}</td></tr>`).join('') || '<tr><td colspan="2" class="empty">無資料</td></tr>'}</tbody></table></div>
      <div class="tbox"><table class="t"><thead><tr><th>拒絕原因</th><th>次數</th></tr></thead><tbody>${rjList.map(([k, v]) => `<tr><td>${esc(k)}</td><td>${bar(v, maxRj)}</td></tr>`).join('') || '<tr><td colspan="2" class="empty">無資料</td></tr>'}</tbody></table></div>
      <p class="small faint" style="margin:0">一筆拒絕可能有多個原因，所以次數加總會大於拒絕筆數。</p>
    </div>
    <div class="main stack">
      <div class="tbox"><table class="t"><thead><tr><th>轉介單位</th><th class="num">問案</th><th class="num">成案</th><th class="num">未成案</th><th class="num">成案率</th></tr></thead>
        <tbody>${units.map(([k, u]) => `<tr><td>${esc(k)}</td><td class="num">${u.n}</td><td class="num">${u.ok}</td><td class="num">${u.no}</td><td class="num">${pct(u.ok, u.ok + u.no)}</td></tr>`).join('') || '<tr><td colspan="5" class="empty">無資料</td></tr>'}</tbody></table></div>
      <div class="tbox"><table class="t"><thead><tr><th>居服員</th><th class="num">詢問</th><th class="num">接受</th><th class="num">拒絕</th><th class="num">列為拒案 V</th></tr></thead>
        <tbody>${cgs.map((c) => `<tr><td>${esc(c.name)}</td><td class="num">${c.n}</td><td class="num">${c.acc}</td><td class="num">${c.rej}</td><td class="num"><strong>${c.v}</strong></td></tr>`).join('') || '<tr><td colspan="5" class="empty">無資料</td></tr>'}</tbody></table></div>
    </div>
  </div>`;
  $$('[data-region]').forEach((b) => (b.onclick = () => { statState.region = b.dataset.region; viewStats(); }));
  $('#syear').onchange = (e) => { statState.year = Number(e.target.value); viewStats(); };
}

/* ---- 離職細項原因：純粹累積統計用（跟留任率剔除判斷的 resign_reason 是
   分開的欄位），對應評鑑報告「離職原因分析」的三大分類＋各自細項。 ---- */
const RESIGN_DETAIL_GROUPS = [
  ['個人生涯規劃', ['服兵役', '搬遷返鄉', '升學進修', '家庭照顧需求', '健康因素', '其他生涯規劃']],
  ['職涯轉換與薪資期待', ['薪資期待落差', '轉職其他專業領域']],
  ['勞動契約終止', ['不適任資遣', '其他勞動契約終止']],
  ['其他', ['其他']],
];
const RESIGN_DETAIL_TO_GROUP = Object.fromEntries(RESIGN_DETAIL_GROUPS.flatMap(([g, items]) => items.map((it) => [it, g])));

/* ---- 留任率統計：計算公式與剔除標準定義見使用者需求文件。年度區間固定用
   民國年 1/1–12/31，跟系統其他統計頁一致（內部換算西元年）。 ---- */
let retentionState = null;
// 到職三個月內離職：用「到職日 + 3 個月」當基準日比對離職日，不是用天數概算，
// 避免 28/30/31 天的月份長度不一造成邊界誤判。
const quickResignExcluded = (s) => {
  if (!s.hire_date || !s.resign_date) return false;
  const hire = new Date(s.hire_date);
  const cutoff = new Date(hire.getFullYear(), hire.getMonth() + 3, hire.getDate());
  return new Date(s.resign_date) <= cutoff;
};
// 四種剔除標準，符合其中一種就整個人從統計母體剔除（不分年度）：兼職人員、
// 屆齡退休、內部轉任個管人員（這兩種看 resign_reason，離職時手動選填，staff/
// caregivers 都有這個欄位）、到職三個月內離職（日期算得出來，不用額外欄位）。
// 身分標籤（可複選）：取代舊的 count_in_retention/is_business_owner 兩個各自
// 獨立的布林欄位，統一成一個陣列欄位，留任率、A12、A7 等報表都讀同一份
// duty_tags，不用每加一份新報表就要重新兜一次「這幾個布林要 OR 在一起」的
// 組合（漏掉就會算錯人數，A7 居督人數起初漏算業務負責人就是這樣來的）。
// 跟 staff.role（登入權限層級：supervisor/director/admin/clerk）是不同概念，
// 不要混用：role 決定「這個人能做什麼操作」，duty_tags 決定「這個人算不算
// 某種統計身分」，兩者可以不一致（例如 role=admin 的主任，也可能同時身兼
// 居督，duty_tags 要勾居家服務督導員）。
const hasDuty = (s, tag) => Array.isArray(s.duty_tags) && s.duty_tags.includes(tag);
const retentionExcludeReason = (s) => {
  if (s.employment_type === 'part') return '兼職人員';
  if (s.resign_reason === '屆齡退休') return '屆齡退休';
  if (s.resign_reason === '內部轉任個管人員') return '內部轉任個管人員';
  if (quickResignExcluded(s)) return '到職三個月內離職';
  return null;
};
// 評鑑 A12 報表用的分類：業務負責人（主任）、居家服務督導員（「計入留任率」
// 勾選為 true 的 staff，管理頁可針對個人覆寫）、居家照顧服務員（整個 caregivers
// 表）。三類各自套用同一套剔除標準，年度總人數(A)/期末在職(C)/留任率(C/A)
// 算法完全一致，只是母體來源不同；「全機構總計」三類加總。這份計算同時供
// 「統計→留任率統計」頁面跟「報表中心→A12」報表共用，避免兩邊各自算一次、
// 之後改公式要改兩個地方。
const RETENTION_CATEGORIES = [
  ['director', '業務負責人', () => L.staff.filter((s) => hasDuty(s, 'owner'))],
  ['supervisor', '居家服務督導員', () => L.staff.filter((s) => hasDuty(s, 'supervisor'))],
  ['caregiver', '居家照顧服務員', () => L.cg],
];
const addDays = (dateStr, n) => {
  const d = new Date(dateStr);
  d.setDate(d.getDate() + n);
  return d.toISOString().slice(0, 10);
};
// 離職日是最後上班日（當天仍在職），離職「生效」算隔天：12/31 離職的人整年
// 都算在職，異動歸屬到隔一年度——配合評鑑報告對跨年交界異動的認列方式
// （例如 12/31 離職、隔年 1/1 轉任個管，前一年整年留任，排除算隔一年度）。
const resignEffectiveDate = (s) => (s.resign_date ? addDays(s.resign_date, 1) : null);
function computeRetentionBreakdown(y) {
  const yearStart = `${y + 1911}-01-01`, yearEnd = `${y + 1911}-12-31`;
  const categories = RETENTION_CATEGORIES.map(([key, label, getPool]) => {
    const pool = getPool();
    const withReason = pool.map((s) => {
      const reason = retentionExcludeReason(s);
      if (!reason) return { s, reason: null, relevant: false };
      // 兼職人員是持續性質，只要這一年度有在職（不論是否離職）就排除；其餘
      // 三種剔除原因只在離職生效的那一年度排除，其他年度這個人仍正常列入
      // 在職人員（例如前一年整年在職，只是年底才異動，不影響前一年留任率；
      // 也不會因為兼職人員已經離職多年，還一直出現在往後每一年的剔除名單）。
      const relevant = reason === '兼職人員'
        ? (s.hire_date && s.hire_date <= yearEnd && (!s.resign_date || s.resign_date >= yearStart))
        : (resignEffectiveDate(s) >= yearStart && resignEffectiveDate(s) <= yearEnd);
      return { s, reason, relevant };
    });
    const eligible = withReason.filter((x) => !x.relevant).map((x) => x.s);
    const excludedRelevant = withReason.filter((x) => x.relevant);
    const beginList = eligible.filter((s) => s.hire_date && s.hire_date <= yearStart && (!s.resign_date || resignEffectiveDate(s) > yearStart));
    // 新進／離職名單依日期排序（年初到年底），方便跟評鑑報告的敘述順序對照。
    const newHireList = eligible.filter((s) => s.hire_date && s.hire_date >= yearStart && s.hire_date <= yearEnd).sort((a, b) => a.hire_date.localeCompare(b.hire_date));
    const endList = eligible.filter((s) => s.hire_date && s.hire_date <= yearEnd && (!s.resign_date || resignEffectiveDate(s) > yearEnd));
    // 當年度離職名單：年初在職或當年度新進（屬於年度總人數 A），但離職生效日
    // 落在這一年之內，所以沒有留在期末在職名單裡的人。
    const leftList = eligible.filter((s) => s.resign_date && resignEffectiveDate(s) >= yearStart && resignEffectiveDate(s) <= yearEnd && s.hire_date && s.hire_date <= yearEnd).sort((a, b) => a.resign_date.localeCompare(b.resign_date));
    const A = beginList.length + newHireList.length, C = endList.length, B = A - C;
    return { key, label, beginList, newHireList, endList, leftList, excludedRelevant, A, B, C, rate: A ? (C / A) * 100 : null };
  });
  const total = categories.reduce((a, c) => ({ A: a.A + c.A, B: a.B + c.B, C: a.C + c.C }), { A: 0, B: 0, C: 0 });
  total.rate = total.A ? (total.C / total.A) * 100 : null;
  return { y, yearStart, yearEnd, categories, total };
}
// 評鑑報告固定用的剔除備註句（見 114 年留任率報告範本）：「本表已剔除{原因}
// {人數}人（{分類}）、…」，依出現順序列出，同一個（原因,分類）組合合併成一筆。
const RETENTION_NOTE_LABEL = { '屆齡退休': '退休', '內部轉任個管人員': '轉任個管人員', '到職三個月內離職': '未滿3個月離職', '兼職人員': '兼職人員' };
function retentionExclusionNote(breakdown) {
  const counts = new Map();
  const order = [];
  for (const c of breakdown.categories) {
    for (const { reason } of c.excludedRelevant) {
      const key = `${reason}|${c.label}`;
      if (!counts.has(key)) { counts.set(key, 0); order.push(key); }
      counts.set(key, counts.get(key) + 1);
    }
  }
  if (!order.length) return '本表這一年沒有人被剔除。';
  const parts = order.map((key) => {
    const [reason, label] = key.split('|');
    return `${RETENTION_NOTE_LABEL[reason] || reason}${counts.get(key)}人（${label}）`;
  });
  return `註：本表已剔除${parts.join('、')}。`;
}
// 離職原因分析：把三個分類的「當年度離職」名單合併，依離職細項原因分組，
// 細項再捲到評鑑報告的三大分類（個人生涯規劃／職涯轉換與薪資期待／勞動契約
// 終止），算出各自人數跟佔「當年度離職總人數」的比例。沒填細項原因的人單獨
// 歸在「未填寫」，不硬塞進某個分類，避免比例失真。
function retentionDetailAnalysis(bd) {
  const leftAll = bd.categories.flatMap((c) => c.leftList);
  const total = leftAll.length;
  const byDetail = new Map();
  for (const s of leftAll) {
    const detail = s.resign_detail || '未填寫';
    if (!byDetail.has(detail)) byDetail.set(detail, []);
    byDetail.get(detail).push(s);
  }
  const groupOrder = [...RESIGN_DETAIL_GROUPS.map(([g]) => g), '未填寫'];
  const groups = groupOrder.map((group) => {
    const details = [...byDetail.entries()].filter(([detail]) => (RESIGN_DETAIL_TO_GROUP[detail] || '未填寫') === group);
    const n = details.reduce((a, [, list]) => a + list.length, 0);
    return { group, n, details: details.map(([detail, list]) => ({ detail, n: list.length, list })) };
  }).filter((g) => g.n > 0);
  return { total, groups };
}
async function drawRetentionStats(box) {
  if (!retentionState) retentionState = { year: currentRocYM().y };
  const y = retentionState.year;
  const bd = computeRetentionBreakdown(y);
  const pct = (v) => (v === null ? '—' : `${v.toFixed(1)}%`);
  const years = []; for (let k = currentRocYM().y + 1; k >= 113; k--) years.push(k);
  const nameList = (arr) => (arr.length ? arr.map((s) => esc(s.name)).join('、') : '（無）');

  box.innerHTML = `
  <div class="filters" style="margin-bottom:16px">
    <button type="button" class="btn small" id="rtPrev">‹ 上一年</button>
    <label class="inline-check">年<select id="rtYear">${years.map((k) => opt(k, `${k} 年`, y)).join('')}</select></label>
    <button type="button" class="btn small" id="rtNext">下一年 ›</button>
  </div>
  <div class="card" style="margin-bottom:16px">
    <h2 style="margin:0 0 10px">${y} 年留任率（${y + 1911}/1/1–${y + 1911}/12/31）</h2>
    <div style="display:flex;flex-wrap:wrap;gap:16px 40px">
      <div><div class="small muted">年度總人數(A)</div><div style="font-size:26px;font-weight:700">${bd.total.A}</div></div>
      <div><div class="small muted">年度離職人數(B)</div><div style="font-size:26px;font-weight:700">${bd.total.B}</div></div>
      <div><div class="small muted">期末在職人數(C)</div><div style="font-size:26px;font-weight:700">${bd.total.C}</div></div>
      <div><div class="small muted">全機構留任率</div><div style="font-size:26px;font-weight:700;color:var(--accent-d)">${pct(bd.total.rate)}</div></div>
    </div>
    <p class="small faint" style="margin:10px 0 0">留任率 = 期末在職人數(C) ÷ 年度總人數(A) × 100%，A = 年初在職人數＋當年度新進人員，C = A − 年度離職人數(B)。${esc(retentionExclusionNote(bd))}</p>
  </div>
  <div class="card" style="margin-bottom:16px">
    <h2 style="margin:0 0 10px">依職稱分類</h2>
    <div class="tbox"><table class="t"><thead><tr><th>職稱分類</th><th class="num">年度總人數(A)</th><th class="num">年度離職人數(B)</th><th class="num">期末在職人數(C=A-B)</th><th class="num">當年度留任率(C/A)</th></tr></thead>
    <tbody>${bd.categories.map((c) => `<tr><td>${esc(c.label)}</td><td class="num">${c.A}</td><td class="num">${c.B}</td><td class="num">${c.C}</td><td class="num">${pct(c.rate)}</td></tr>`).join('')}
      <tr style="font-weight:700"><td>全機構總計</td><td class="num">${bd.total.A}</td><td class="num">${bd.total.B}</td><td class="num">${bd.total.C}</td><td class="num">${pct(bd.total.rate)}</td></tr></tbody></table></div>
  </div>
  <div class="card" style="margin-bottom:16px">
    <h2 style="margin:0 0 10px">名單明細</h2>
    <div class="stack" style="gap:10px">
      ${bd.categories.map((c) => {
        const newLine = `<p class="small" style="margin:0 0 2px"><strong>${esc(c.label)}－當年度新進（${c.newHireList.length}）：</strong>${c.newHireList.length ? c.newHireList.map((s) => `${esc(s.name)}（${s.hire_date}）`).join('、') : '（無）'}</p>`;
        const leftLine = `<p class="small" style="margin:0"><strong>${esc(c.label)}－當年度離職（${c.leftList.length}）：</strong>${c.leftList.length ? c.leftList.map((s) => `${esc(s.name)}（${s.resign_date}）`).join('、') : '（無）'}</p>`;
        // 居家照顧服務員人數較多，年初在職／期末在職這兩份完整名單不列出，
        // 只看新進跟離職這種異動名單——跟督導/業務負責人（人數少）的呈現方式不同。
        if (c.key === 'caregiver') return `<div>${newLine}${leftLine}</div>`;
        const beginLine = `<p class="small" style="margin:0 0 2px"><strong>${esc(c.label)}－年初在職（${c.beginList.length}）：</strong>${nameList(c.beginList)}</p>`;
        const endLine = `<p class="small" style="margin:0 0 2px"><strong>${esc(c.label)}－期末在職（${c.endList.length}）：</strong>${nameList(c.endList)}</p>`;
        return `<div>${beginLine}${newLine}${endLine}${leftLine}</div>`;
      }).join('<hr style="border:none;border-top:1px solid var(--line);margin:10px 0">')}
    </div>
    <p class="small faint" style="margin:10px 0 0">居家照顧服務員人數較多，只列出當年度新進／離職名單，年初在職與期末在職完整名單不在此列出（已算進上方統計表）。</p>
  </div>
  <div class="card">
    <h2 style="margin:0 0 10px">剔除名單（不計入這一年的統計母體）</h2>
    <div class="tbox"><table class="t"><thead><tr><th>姓名</th><th>分類</th><th>剔除原因</th><th>到職日</th><th>離職日</th></tr></thead>
    <tbody>${(() => {
      const rows = bd.categories.flatMap((c) => c.excludedRelevant.map(({ s, reason }) => ({ s, reason, label: c.label })));
      return rows.length
        ? rows.map(({ s, reason, label }) => `<tr><td>${esc(s.name)}</td><td>${esc(label)}</td><td>${esc(reason)}</td><td>${s.hire_date || '—'}</td><td>${s.resign_date || '—'}</td></tr>`).join('')
        : '<tr><td colspan="5" class="empty">這一年沒有人被剔除</td></tr>';
    })()}</tbody></table></div>
  </div>
  <div class="card" style="margin-top:16px">
    <h2 style="margin:0 0 10px">離職原因分析（${y} 年度離職共 ${retentionDetailAnalysis(bd).total} 人）</h2>
    ${(() => {
      const da = retentionDetailAnalysis(bd);
      if (!da.total) return '<p class="empty">這一年沒有人離職。</p>';
      return `<div class="stack" style="gap:8px">${da.groups.map((g) => `
        <div>
          <p class="small" style="margin:0 0 2px"><strong>${esc(g.group)}（佔 ${((g.n / da.total) * 100).toFixed(0)}%，${g.n}人）</strong>：${g.details.map((d) => `${esc(d.detail)}（${d.n}人）`).join('、')}</p>
          <p class="small faint" style="margin:0 0 6px">${g.details.flatMap((d) => d.list.map((s) => esc(s.name))).join('、')}</p>
        </div>`).join('')}</div>
      <p class="small faint" style="margin:10px 0 0">「未填寫」是離職時還沒有在管理頁補上「離職細項原因」的人；補填後這裡會自動重新分類，方便之後累積多年的離職原因統計。</p>`;
    })()}
  </div>`;

  const gotoYear = (ny) => { retentionState = { year: ny }; drawRetentionStats(box); };
  $('#rtYear').onchange = (e) => gotoYear(Number(e.target.value));
  $('#rtPrev').onclick = () => gotoYear(y - 1);
  $('#rtNext').onclick = () => gotoYear(y + 1);
}

/* ---- 每月個案統計：督導行政會議既有的「每月個案量統計」搬進系統。
   見 sql/33_monthly_case_stats.sql 的完整設計說明。 ---- */
let monthlyCaseState = null;
let signedHistoryCollapsed = true;
function currentRocYM() {
  const d = new Date();
  return { y: d.getFullYear() - 1911, m: d.getMonth() + 1 };
}

async function drawMonthlyCaseStats(box) {
  if (!monthlyCaseState) { const now = currentRocYM(); monthlyCaseState = { year: now.y, month: now.m }; }
  const canEdit = isDirector();
  const y = monthlyCaseState.year, m = monthlyCaseState.month;
  let statRows, reports, signedHistory;
  try {
    [statRows, reports, signedHistory] = await Promise.all([
      db.all('monthly_case_stats', { roc_year: `eq.${y}`, roc_month: `eq.${m}` }),
      db.all('monthly_case_reports', { roc_year: `eq.${y}`, roc_month: `eq.${m}` }),
      loadSignedHistory(),
    ]);
  } catch (e) { box.innerHTML = `<div class="card"><p class="err-text">${esc(e.message)}</p></div>`; return; }
  const report = reports[0] || null;
  const byStaff = {}; statRows.forEach((r) => { byStaff[r.staff_id] = r; });
  // 這個月要列出的督導：到職日／離職日跟這個月有重疊的督導，加上這個月已經有
  // 資料的人（含離職、或非督導角色但實際有帶案的管理者，例如歷史資料裡的
  // 邱羿綺/陳冠文）。不能只看「目前是否在職」——否則還沒到職的督導會出現在
  // 他到職以前的月份，已離職的督導翻到他離職以前的月份卻又看不到自己。
  const monthStart = `${y + 1911}-${String(m).padStart(2, '0')}-01`;
  const monthEnd = `${y + 1911}-${String(m).padStart(2, '0')}-${String(new Date(y + 1911, m, 0).getDate()).padStart(2, '0')}`;
  const inServiceAtMonth = (s) => (!s.hire_date || s.hire_date <= monthEnd) && (!s.resign_date || s.resign_date >= monthStart);
  const knownIds = new Set(L.staff.filter((s) => s.role === 'supervisor' && inServiceAtMonth(s)).map((s) => s.id));
  statRows.forEach((r) => knownIds.add(r.staff_id));
  const sortIds = (ids) => ids.sort((a, b) => {
    const sa = L.staffById[a], sb = L.staffById[b];
    return (sa?.region || '').localeCompare(sb?.region || '') || (sa?.name || '').localeCompare(sb?.name || '');
  });
  let idList = sortIds([...knownIds]);

  const years = []; for (let k = currentRocYM().y + 1; k >= 113; k--) years.push(k);
  const FIELDS = [['in_case_count', '在案量'], ['new_case_count', '新案'], ['paused_count', '暫停'], ['closed_count', '結案']];
  // 簽約數歷史：跟上面「新案」欄位不同來源——這裡是問案功能裡成案且已填簽約日的紀錄，
  // 自動算出來的，年度固定跟著目前選取的年（y），不用另外加一個年度選單。滑鼠停在
  // 數字上用瀏覽器原生 title 顯示是哪幾個案主（姓名＋仁寶案號）。
  const signedTitle = (items) => (items && items.length ? items.map((r) => `${r.client_name || '（未填姓名）'}${r.case_no ? `（${r.case_no}）` : ''}`).join('\n') : '');
  // 每個月是否「在職」：到職日／離職日跟這個月有重疊才算。找不到對應 staff 資料
  // （理論上不該發生，signedStaffInfo 是從同一批 inquiries 反查出來的）時視為一直在職，
  // 不要因為查不到資料就把整列擋掉。
  const signedInServiceAtYM = (s, mm) => {
    if (!s) return true;
    const ms = `${y + 1911}-${String(mm).padStart(2, '0')}-01`;
    const me_ = `${y + 1911}-${String(mm).padStart(2, '0')}-${String(new Date(y + 1911, mm, 0).getDate()).padStart(2, '0')}`;
    return (!s.hire_date || s.hire_date <= me_) && (!s.resign_date || s.resign_date >= ms);
  };
  // 當年度完全沒有在職過的（還沒到職、或整年都已離職）不列出；其餘的人，不屬於他的
  // 月份一律用「－」取代，到職月份就算當月沒簽約也要顯示 0（而不是留空）。
  const signedRows = signedHistory.signedStaffNames.map((name) => {
    const info = signedHistory.signedStaffInfo[name];
    const months = Array.from({ length: 12 }, (_, i) => {
      const mm = i + 1;
      const items = signedHistory.signedByNameMonth.get(`${name}|${y + 1911}-${String(mm).padStart(2, '0')}`) || [];
      return { items, inService: signedInServiceAtYM(info, mm) };
    });
    return { name, info, months, total: months.reduce((sum, x) => sum + x.items.length, 0), anyInService: months.some((x) => x.inService) };
  }).filter((r) => r.anyInService);
  const signedMonthSubtotals = Array.from({ length: 12 }, (_, i) => signedRows.reduce((sum, r) => sum + r.months[i].items.length, 0));
  const signedGrandTotal = signedMonthSubtotals.reduce((a, b) => a + b, 0);
  // 區域統計：依督導所屬區域（新莊／淡水）把上面每個人的簽約數加總。
  const signedRegionRows = REGIONS.map((region) => {
    const rowsInRegion = signedRows.filter((r) => r.info?.region === region);
    const monthsSum = Array.from({ length: 12 }, (_, i) => rowsInRegion.reduce((sum, r) => sum + r.months[i].items.length, 0));
    return { region, monthsSum, total: monthsSum.reduce((a, b) => a + b, 0) };
  });

  const rowHtml = (id) => {
    const s = L.staffById[id]; const r = byStaff[id] || {};
    const cell = (field) => canEdit
      ? `<input type="number" class="mc-input" data-mcfield="${field}" data-staff="${id}" value="${r[field] ?? ''}" style="width:64px">`
      : `<span>${r[field] ?? '—'}</span>`;
    return `<tr data-mcrow="${id}">
      <td>${esc(s?.name || `#${id}`)}${s?.region ? ` <span class="small muted">（${esc(s.region)}）</span>` : ''}${s?.active ? '' : ' <span class="small muted">（離職）</span>'}</td>
      ${FIELDS.map(([f]) => `<td class="num">${cell(f)}</td>`).join('')}
      ${canEdit ? `<td><button type="button" class="link" style="color:var(--bad)" data-mcdel="${id}">移除</button></td>` : ''}
    </tr>`;
  };

  box.innerHTML = `
  <div class="filters" style="margin-bottom:16px">
    <button type="button" class="btn small" id="mcPrev">‹ 上個月</button>
    <label class="inline-check">年<select id="mcYear">${years.map((k) => opt(k, `${k}`, y)).join('')}</select></label>
    <label class="inline-check">月<select id="mcMonth">${Array.from({ length: 12 }, (_, i) => i + 1).map((k) => opt(k, `${k}`, m)).join('')}</select></label>
    <button type="button" class="btn small" id="mcNext">下個月 ›</button>
  </div>
  <div class="card" style="margin-bottom:16px">
    <h2 style="margin:0 0 10px">服務案量報告</h2>
    ${canEdit
      ? `<textarea id="mcReport" style="min-height:50px;width:100%">${esc(report?.report_text || '')}</textarea>`
      : `<p class="small" style="white-space:pre-wrap">${esc(report?.report_text || '（尚無資料）')}</p>`}
  </div>
  <div class="card">
    <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:10px;flex-wrap:wrap;gap:8px">
      <h2 style="margin:0">督導個案分配</h2>
      ${canEdit ? `<span style="display:flex;gap:6px;align-items:center" id="mcAddWrap"></span>` : ''}
    </div>
    <div class="tbox"><table class="t">
      <thead><tr><th>督導</th>${FIELDS.map(([, l]) => `<th class="num">${l}</th>`).join('')}${canEdit ? '<th></th>' : ''}</tr></thead>
      <tbody id="mcBody">${idList.length ? idList.map(rowHtml).join('') : `<tr><td colspan="${canEdit ? 6 : 5}" class="empty">這個月還沒有資料。</td></tr>`}</tbody>
      <tfoot><tr><td><strong>總計</strong></td>${FIELDS.map(([f]) => `<td class="num" id="mcTot-${f}"></td>`).join('')}${canEdit ? '<td></td>' : ''}</tr></tfoot>
    </table></div>
  </div>
  <div class="card" style="margin-top:16px">
    <div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;margin-bottom:${signedHistoryCollapsed ? '0' : '8px'}">
      <h2 style="margin:0">簽約數歷史（${y} 年，依簽約日，滑鼠停在數字上可看是哪幾案）</h2>
      <button type="button" class="btn small" id="signedToggle" title="${signedHistoryCollapsed ? '展開' : '縮小'}" style="min-height:auto;padding:2px 10px;font-size:16px;line-height:1;margin-left:auto">${signedHistoryCollapsed ? '+' : '−'}</button>
    </div>
    ${signedHistoryCollapsed ? '' : `<div class="tbox"><table class="t"><thead><tr><th>督導</th>${Array.from({ length: 12 }, (_, i) => `<th class="num">${i + 1}月</th>`).join('')}<th class="num">全年合計</th></tr></thead>
      <tbody>${signedRows.length ? signedRows.map((r) => `<tr${r.name === me.name ? ' style="background:var(--accent-l)"' : ''}><td>${esc(r.name)}</td>${r.months.map((x) => x.inService
        ? `<td class="num" title="${esc(signedTitle(x.items))}" style="cursor:default">${x.items.length}</td>`
        : `<td class="num muted" style="cursor:default">－</td>`).join('')}<td class="num"><strong>${r.total}</strong></td></tr>`).join('') : `<tr><td colspan="14" class="empty">這個年度沒有簽約紀錄</td></tr>`}</tbody>
      <tfoot><tr><td><strong>每月小計</strong></td>${signedMonthSubtotals.map((v) => `<td class="num"><strong>${v}</strong></td>`).join('')}<td class="num"><strong>${signedGrandTotal}</strong></td></tr></tfoot>
      </table></div>
      <h3 style="margin:16px 0 8px">區域統計</h3>
      <div class="tbox"><table class="t"><thead><tr><th>區域</th>${Array.from({ length: 12 }, (_, i) => `<th class="num">${i + 1}月</th>`).join('')}<th class="num">全年合計</th></tr></thead>
      <tbody>${signedRegionRows.map((rr) => `<tr><td>${esc(rr.region)}</td>${rr.monthsSum.map((v) => `<td class="num">${v}</td>`).join('')}<td class="num"><strong>${rr.total}</strong></td></tr>`).join('')}</tbody>
      <tfoot><tr><td><strong>每月小計</strong></td>${Array.from({ length: 12 }, (_, i) => signedRegionRows.reduce((sum, rr) => sum + rr.monthsSum[i], 0)).map((v) => `<td class="num"><strong>${v}</strong></td>`).join('')}<td class="num"><strong>${signedRegionRows.reduce((sum, rr) => sum + rr.total, 0)}</strong></td></tr></tfoot>
      </table></div>`}
  </div>`;

  const recalcTotals = () => {
    FIELDS.forEach(([f]) => {
      const total = canEdit
        ? $$(`[data-mcfield="${f}"]`).reduce((a, el) => a + (Number(el.value) || 0), 0)
        : idList.reduce((a, id) => a + (Number(byStaff[id]?.[f]) || 0), 0);
      $(`#mcTot-${f}`).textContent = total;
    });
  };
  recalcTotals();
  $('#signedToggle').onclick = () => { signedHistoryCollapsed = !signedHistoryCollapsed; drawMonthlyCaseStats(box); };

  const gotoMonth = (ny, nm) => { monthlyCaseState = { year: ny, month: nm }; drawMonthlyCaseStats(box); };
  $('#mcYear').onchange = (e) => gotoMonth(Number(e.target.value), m);
  $('#mcMonth').onchange = (e) => gotoMonth(y, Number(e.target.value));
  $('#mcPrev').onclick = () => { const total = y * 12 + m - 2; gotoMonth(Math.floor(total / 12), (total % 12) + 1); };
  $('#mcNext').onclick = () => { const total = y * 12 + m; gotoMonth(Math.floor(total / 12), (total % 12) + 1); };
  if (!canEdit) return;

  const wireRow = (id) => {
    $$(`[data-mcrow="${id}"] [data-mcfield]`).forEach((el) => (el.oninput = recalcTotals));
    $(`[data-mcrow="${id}"] [data-mcdel]`).onclick = async () => {
      if (byStaff[id] && !(await confirmBox('確定要移除這位督導這個月的資料嗎？按「儲存」後才會真的從資料庫刪除。', '移除', true))) return;
      $(`[data-mcrow="${id}"]`)?.remove();
      idList = idList.filter((x) => x !== id);
      knownIds.delete(id);
      recalcTotals();
      drawAddPicker();
    };
  };
  idList.forEach(wireRow);

  const drawAddPicker = () => {
    const wrap = $('#mcAddWrap'); if (!wrap) return;
    const pool = L.staff.filter((s) => inServiceAtMonth(s) && s.role !== 'clerk' && !knownIds.has(s.id));
    wrap.innerHTML = pool.length ? `<select id="mcAddPick">${opt('', '+ 新增督導…', '')}${pool.map((s) => opt(s.id, `${s.name}${s.region ? `（${s.region}）` : ''}`, '')).join('')}</select><button type="button" class="btn primary small" id="mcSave">儲存</button>` : '<button type="button" class="btn primary small" id="mcSave">儲存</button>';
    $('#mcAddPick')?.addEventListener('change', (e) => {
      const id = Number(e.target.value); if (!id) return;
      knownIds.add(id); idList.push(id);
      $('#mcBody [class=empty]')?.closest('tr')?.remove();
      $('#mcBody').insertAdjacentHTML('beforeend', rowHtml(id));
      wireRow(id);
      recalcTotals();
      drawAddPicker();
    });
    $('#mcSave').onclick = saveMonthlyCaseStats;
  };
  drawAddPicker();

  async function saveMonthlyCaseStats() {
    const btn = $('#mcSave'); btn.disabled = true;
    try {
      const reportText = $('#mcReport').value.trim() || null;
      await db.upsert('monthly_case_reports', { roc_year: y, roc_month: m, report_text: reportText, created_by_staff_id: report?.created_by_staff_id || me.id, updated_by_staff_id: me.id }, 'roc_year,roc_month');
      const rows = idList.map((id) => {
        const val = (f) => { const v = $(`[data-mcfield="${f}"][data-staff="${id}"]`).value; return v === '' ? null : Number(v); };
        return { roc_year: y, roc_month: m, staff_id: id, updated_by_staff_id: me.id, ...Object.fromEntries(FIELDS.map(([f]) => [f, val(f)])) };
      });
      if (rows.length) await db.upsertMany('monthly_case_stats', rows, 'roc_year,roc_month,staff_id');
      const keptIds = new Set(idList);
      for (const r of statRows) { if (!keptIds.has(r.staff_id)) await rest('DELETE', 'monthly_case_stats', { params: { roc_year: `eq.${y}`, roc_month: `eq.${m}`, staff_id: `eq.${r.staff_id}` } }); }
      toast('已儲存');
      drawMonthlyCaseStats(box);
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  }
}

/* ================= 核銷比對 =================
   把原本在 Excel 增益集上跑的「照管系統 vs 仁寶系統」核銷比對巨集搬進系統，
   比對規則（姓名/福利身分別/服務項目類別的標準化、補助用申報費用、自費用
   次數×單價重算）跟原巨集逐項對過，細節見 sql/35_reconciliation.sql。 */
const isNum = (v) => v !== undefined && v !== null && v !== '' && isFinite(Number(v));
// 標頭文字裡常常夾著 \n（合併欄位的子標頭），比對前先把換行拿掉再比較。
function indexHeaders(headerRow) {
  const map = {};
  (headerRow || []).forEach((h, i) => {
    const norm = (h === undefined || h === null) ? '' : String(h).replace(/[\r\n]/g, '').trim();
    if (norm && !(norm in map)) map[norm] = i;
  });
  return map;
}
const standardizePatientName = (name) => String(name ?? '').trim().replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, '');
// 仁寶跟照管對同一個服務項目的文字描述偶爾不同，目前只發現這兩組不一致
// （照管系統的文字為準）；之後如果再發現新的不一致，往這個表加一行即可。
const SERVICE_CATEGORY_FIXUPS = { 'BA04協助進食或管灌餵食': 'BA04協助餵食或灌食', 'SC09居家短照服務': 'SC09短照-居家喘息服務' };
function standardizeServiceCategory(raw) {
  let s = String(raw ?? '').trim();
  if (SERVICE_CATEGORY_FIXUPS[s]) s = SERVICE_CATEGORY_FIXUPS[s];
  return s.replace(/\s*\([^)]*\)/g, '').replace(/\s+/g, '');
}
const WELFARE_STATUS_GROUPS = [
  ['第二類', ['長照中低收（1.5~2.5倍）', '中低收', '第二類']],
  ['第一類', ['第一類-中低收入戶或中低老津1.5倍以下', '第一類-社會救助法低收入戶', '社會救助法低收入戶（未達1倍）', '長照低收（未達1.5倍）', '第一類']],
  ['第三類', ['第三類', '一般戶']],
];
function standardizeWelfareStatus(raw) {
  const s = String(raw ?? '').trim().replace(/\s+/g, '');
  for (const [out, list] of WELFARE_STATUS_GROUPS) if (list.includes(s)) return out;
  return s;
}
function guessRocMonthFromFilename(name) {
  const m = String(name || '').match(/(\d{4})年(\d{1,2})月/);
  if (!m) return null;
  const yNum = Number(m[1]);
  return { y: yNum > 1911 ? yNum - 1911 : yNum, m: Number(m[2]) };
}

// 照管系統「服務費用項目清冊」（B碼清冊／SC清冊）：標頭在第 5 列（0-index 4），
// 資料從第 6 列（0-index 5）開始，用標頭文字比對欄位，不用固定欄位位置（比
// 固定欄位位置穩固，欄位順序萬一調整也不受影響）。
async function parseCareFile(file) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1 });
  const idx = indexHeaders(aoa[4]);
  const need = ['個案姓名', '福利身分別', '服務項目類別', '次數', '申報費用'];
  const missingHeaders = need.filter((h) => idx[h] === undefined);
  const map = new Map();
  let total = 0, skipped = 0;
  if (!missingHeaders.length) {
    for (const row of aoa.slice(5)) {
      if (!row || !row.some((c) => c !== undefined && c !== '' && c !== null)) continue;
      total++;
      const nameRaw = row[idx['個案姓名']];
      const count = row[idx['次數']], fee = row[idx['申報費用']];
      if (!nameRaw || !isNum(count) || !isNum(fee)) { skipped++; continue; }
      const name = standardizePatientName(nameRaw);
      const welfare = standardizeWelfareStatus(row[idx['福利身分別']]);
      const category = standardizeServiceCategory(row[idx['服務項目類別']]);
      const key = `${name}||${welfare}||${category}`;
      const cur = map.get(key) || { name, welfare, category, count: 0, fee: 0 };
      cur.count += Number(count); cur.fee += Number(fee);
      map.set(key, cur);
    }
  }
  return { map, total, skipped, missingHeaders };
}

// 仁寶系統「服務紀錄總表」：標頭在第 3 列（0-index 2），資料從第 5 列
// （0-index 4）開始——跟每月個案數統計同步腳本讀的是同一份報表，但這裡
// 多抓金額、福利身分別、A單位、個管等核銷比對需要的欄位。姓名／福利身分別
// 遇到空白時沿用上一筆有效值（仁寶偶爾會有合併儲存格視覺效果但資料是空的
// 狀況，沿用原巨集的防呆邏輯）。
async function parseRenbaoReconFile(file) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames.includes('服務紀錄總表') ? '服務紀錄總表' : wb.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1 });
  const idx = indexHeaders(aoa[2]);
  const need = ['服務項目代碼', '服務項目類別', '姓名', '服務類別1.補助2.自費', '項目服務次數', '項目單價', '申報費用(S)+(A)', '督導員姓名', '福利身份別', 'A單位名稱', 'A個管姓名'];
  const missingHeaders = need.filter((h) => idx[h] === undefined);
  const subsidized = new Map(), selfPay = new Map();
  let total = 0, skipped = 0;
  if (!missingHeaders.length) {
    let lastName = '', lastWelfare = '';
    for (const row of aoa.slice(4)) {
      if (!row || !row.some((c) => c !== undefined && c !== '' && c !== null)) continue;
      total++;
      const nameCell = row[idx['姓名']];
      if (nameCell !== undefined && nameCell !== null && String(nameCell).trim() !== '') {
        lastName = String(nameCell).trim();
        lastWelfare = String(row[idx['福利身份別']] ?? '').trim();
      }
      if (!lastName) { skipped++; continue; }
      const itemCode = row[idx['服務項目代碼']], itemCategoryRaw = row[idx['服務項目類別']];
      if (!itemCode && !itemCategoryRaw) { skipped++; continue; }
      const count = row[idx['項目服務次數']], fee = row[idx['申報費用(S)+(A)']], unitPrice = row[idx['項目單價']];
      if (!isNum(count) || !isNum(fee)) { skipped++; continue; }
      const name = standardizePatientName(lastName);
      const welfare = standardizeWelfareStatus(lastWelfare);
      const category = standardizeServiceCategory(`${String(itemCode ?? '').trim()}${String(itemCategoryRaw ?? '').trim()}`);
      const key = `${name}||${welfare}||${category}`;
      const supervisor = String(row[idx['督導員姓名']] ?? '').trim();
      const aUnit = String(row[idx['A單位名稱']] ?? '').trim();
      const caseManager = String(row[idx['A個管姓名']] ?? '').trim();
      const payType = String(row[idx['服務類別1.補助2.自費']] ?? '').trim();
      if (payType === '2' || payType === '自費') {
        if (!isNum(unitPrice)) { skipped++; continue; }
        const cur = selfPay.get(key) || { name, welfare, category, count: 0, fee: 0, supervisor, aUnit, caseManager };
        cur.count += Number(count); cur.fee += Number(count) * Number(unitPrice);
        selfPay.set(key, cur);
      } else {
        const cur = subsidized.get(key) || { name, welfare, category, count: 0, fee: 0, supervisor, aUnit, caseManager };
        cur.count += Number(count); cur.fee += Number(fee);
        subsidized.set(key, cur);
      }
    }
  }
  return { subsidized, selfPay, total, skipped, missingHeaders };
}

/* ================= 營業額統計 =================
   資料來源一樣是仁寶系統每月「服務紀錄總表」（跟核銷比對上傳的是同一份檔案），
   但核銷比對只核對 B碼/SC碼（要跟照管系統比對的項目），會漏掉 AA碼（加值/加計
   服務）；這裡改成不分服務代碼類別，依「督導員姓名」逐列直接加總「申報費用
   (S)+(A)」（補助列）跟「民眾自費金額」（不論補助/自費都照實際金額加總，仁寶
   這欄本來就只有自費項目才會有值）——已經跟督導員業績表 Excel 的「業績明細」
   分頁逐人核對過，11月份數字完全一致，可以放心當業績資料來源。 */
// 輕量折線圖：不依賴外部圖表套件，單純用 inline SVG 畫，跟全站其他地方
// （例如進階篩選按鈕的 icon）一致的作法。series: [{ name, color, values }]，
// values 長度固定 12（1~12月），缺資料的月份用 null，折線在缺口處會斷開、
// 不會畫成 0。points 參數 true 時每個資料點畫圓點並附 <title> 提示文字
// （可點擊時另外在呼叫端用 class="rv-line-pt" + data-m 接 onclick）。
function buildLineChartSVG(seriesList, { width = 720, height = 180, points = true, selectedMonth = null, pointClass = '' } = {}) {
  const padL = 44, padR = 12, padT = 12, padB = 22;
  const innerW = width - padL - padR, innerH = height - padT - padB;
  const allVals = seriesList.flatMap((s) => s.values.filter((v) => v !== null && v !== undefined));
  const maxV = Math.max(1, ...allVals);
  const xAt = (i) => padL + (innerW * i) / 11;
  const yAt = (v) => padT + innerH - (innerH * v) / maxV;
  const gridLines = [0, 0.5, 1].map((f) => `<line x1="${padL}" y1="${padT + innerH * (1 - f)}" x2="${padL + innerW}" y2="${padT + innerH * (1 - f)}" stroke="var(--line)" stroke-width="1"/>
    <text x="${padL - 6}" y="${padT + innerH * (1 - f) + 3}" font-size="10" text-anchor="end" fill="var(--muted)">${Math.round(maxV * f).toLocaleString()}</text>`).join('');
  const seriesSVG = seriesList.map((s) => {
    let d = '', started = false;
    const dots = [];
    s.values.forEach((v, i) => {
      if (v === null || v === undefined) { started = false; return; }
      const x = xAt(i), y = yAt(v);
      d += `${started ? 'L' : 'M'}${x.toFixed(1)} ${y.toFixed(1)} `;
      started = true;
      if (points) {
        const sel = selectedMonth === i + 1;
        dots.push(`<circle class="${pointClass}" data-m="${i + 1}" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="${sel ? 5 : 3}" fill="${sel ? 'var(--accent-d)' : s.color}" style="${pointClass ? 'cursor:pointer' : ''}"><title>${esc(s.name)} ${i + 1}月：${v.toLocaleString()}</title></circle>`);
      }
    });
    return `<g><title>${esc(s.name)}</title><path d="${d}" fill="none" stroke="${s.color}" stroke-width="2"/><path d="${d}" fill="none" stroke="transparent" stroke-width="10" style="cursor:default"/></g>${dots.join('')}`;
  }).join('');
  const xLabels = Array.from({ length: 12 }, (_, i) => `<text x="${xAt(i).toFixed(1)}" y="${height - 4}" font-size="10" text-anchor="middle" fill="var(--muted)">${i + 1}月</text>`).join('');
  return `<svg viewBox="0 0 ${width} ${height}" width="100%" height="${height}" style="overflow:visible">${gridLines}${seriesSVG}${xLabels}</svg>`;
}
const CHART_PALETTE = ['#2563eb', '#dc2626', '#16a34a', '#d97706', '#9333ea', '#0891b2', '#db2777', '#65a30d', '#7c3aed', '#ea580c', '#0d9488', '#be123c'];

async function parseRevenueFile(file) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames.includes('服務紀錄總表') ? '服務紀錄總表' : wb.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1 });
  const idx = indexHeaders(aoa[2]);
  const need = ['姓名', '身分證字號', '服務類別1.補助2.自費', '申報費用(S)+(A)', '民眾自費金額', '督導員姓名'];
  const missingHeaders = need.filter((h) => idx[h] === undefined);
  const bySupervisor = new Map();
  const byCase = new Map();
  let total = 0, skipped = 0;
  if (!missingHeaders.length) {
    let lastName = '', lastNid = '';
    for (const row of aoa.slice(4)) {
      if (!row || !row.some((c) => c !== undefined && c !== '' && c !== null)) continue;
      total++;
      const nameCell = row[idx['姓名']], nidCell = row[idx['身分證字號']];
      if (nameCell !== undefined && nameCell !== null && String(nameCell).trim() !== '') lastName = String(nameCell).trim();
      if (nidCell !== undefined && nidCell !== null && String(nidCell).trim() !== '') lastNid = String(nidCell).trim();
      if (!lastName || !lastNid) { skipped++; continue; }
      const supervisor = String(row[idx['督導員姓名']] ?? '').trim();
      if (!supervisor) { skipped++; continue; }
      const payType = String(row[idx['服務類別1.補助2.自費']] ?? '').trim();
      const fee = row[idx['申報費用(S)+(A)']], selfPayFee = row[idx['民眾自費金額']];
      const subsidyAdd = (payType === '補助' || payType === '1') && isNum(fee) ? Number(fee) : 0;
      const selfPayAdd = isNum(selfPayFee) && Number(selfPayFee) ? Number(selfPayFee) : 0;
      const cur = bySupervisor.get(supervisor) || { supervisor, subsidyFee: 0, selfPayFee: 0 };
      cur.subsidyFee += subsidyAdd; cur.selfPayFee += selfPayAdd;
      bySupervisor.set(supervisor, cur);
      const curCase = byCase.get(lastNid) || { nationalId: lastNid, name: lastName, subsidyFee: 0, selfPayFee: 0 };
      curCase.subsidyFee += subsidyAdd; curCase.selfPayFee += selfPayAdd;
      byCase.set(lastNid, curCase);
    }
  }
  return { bySupervisor, byCase, total, skipped, missingHeaders };
}

async function saveCaseRevenueStats(y, m, rows) {
  await rest('DELETE', 'case_revenue_monthly', { params: { roc_year: `eq.${y}`, roc_month: `eq.${m}` } });
  if (rows.length) await db.insertMany('case_revenue_monthly', rows.map((r) => ({ roc_year: y, roc_month: m, ...r })));
}

async function saveRevenueStats(y, m, rows) {
  await rest('DELETE', 'supervisor_revenue_stats', { params: { roc_year: `eq.${y}`, roc_month: `eq.${m}` } });
  if (rows.length) await db.insertMany('supervisor_revenue_stats', rows.map((r) => ({ roc_year: y, roc_month: m, ...r })));
}

// 個案業績趨勢（連續下滑警示）：從「出現第一筆業績的月份」開始，看到資料涵蓋的
// 最後一個月為止，逐月取業績合計（這段期間沒有資料的月份視為0，代表那個月沒有
// 計費服務，是真的信號，不是缺資料）；從最後一個月往回數，只要連續「不升反降
// 或持平」就算進連續下滑月數，但至少要有2次真的下降（不是只打平）才算，且至少
// 連續3個月才列入警示，避免正常波動被誤判。
function computeDecliningCases(caseRows) {
  const byNid = new Map();
  for (const r of caseRows) {
    const cur = byNid.get(r.national_id) || { nationalId: r.national_id, name: r.case_name, byMonth: new Map() };
    cur.byMonth.set(r.roc_month, Number(r.total_fee) || 0);
    byNid.set(r.national_id, cur);
  }
  const lastMonth = Math.max(0, ...caseRows.map((r) => r.roc_month));
  const out = [];
  for (const c of byNid.values()) {
    const months = [...c.byMonth.keys()].sort((a, b) => a - b);
    const firstMonth = months.find((m) => c.byMonth.get(m) > 0);
    if (firstMonth === undefined || firstMonth >= lastMonth) continue;
    const values = [];
    for (let m = firstMonth; m <= lastMonth; m++) values.push(c.byMonth.get(m) || 0);
    let streak = 0, strictDrops = 0;
    for (let i = values.length - 1; i > 0; i--) {
      if (values[i] <= values[i - 1]) { streak++; if (values[i] < values[i - 1]) strictDrops++; } else break;
    }
    if (streak < 3 || strictDrops < 2) continue;
    const peak = Math.max(...values);
    const latest = values[values.length - 1];
    out.push({
      nationalId: c.nationalId, name: c.name, streak,
      latest, prev: values[values.length - 2], peak,
      dropPct: peak ? ((peak - latest) / peak) * 100 : 0,
    });
  }
  return out.sort((a, b) => (b.streak - a.streak) || (b.dropPct - a.dropPct));
}

let revenueState = null;
async function drawRevenueStats(box) {
  if (!revenueState) revenueState = { year: currentRocYM().y, month: currentRocYM().m };
  const canEdit = isDirector();
  const y = revenueState.year;
  const years = []; for (let k = currentRocYM().y + 1; k >= 115; k--) years.push(k);
  const [rows, caseRows, roster] = await Promise.all([
    db.all('supervisor_revenue_stats', { roc_year: `eq.${y}` }),
    db.all('case_revenue_monthly', { roc_year: `eq.${y}` }),
    db.all('case_roster', { select: 'national_id,name,status,lead_supervisor,lead_caregiver,city,district' }),
  ]);
  const rosterByNid = new Map(roster.filter((r) => r.national_id).map((r) => [r.national_id, r]));
  const decliningCases = computeDecliningCases(caseRows)
    .map((c) => ({ ...c, roster: rosterByNid.get(c.nationalId) }))
    .filter((c) => !c.roster || c.roster.status === '服務中');
  const byMonth = Array.from({ length: 12 }, (_, i) => {
    const m = i + 1;
    const mrows = rows.filter((r) => r.roc_month === m);
    const subsidy = mrows.reduce((a, r) => a + Number(r.subsidy_fee || 0), 0);
    const selfPay = mrows.reduce((a, r) => a + Number(r.self_pay_fee || 0), 0);
    return { m, subsidy, selfPay, total: subsidy + selfPay, rows: mrows };
  });
  const yearTotal = byMonth.reduce((a, r) => a + r.total, 0);
  const monthsWithData = byMonth.filter((r) => r.total > 0);
  if (!byMonth.some((r) => r.m === revenueState.month && r.total > 0)) {
    revenueState.month = monthsWithData.length ? monthsWithData[monthsWithData.length - 1].m : currentRocYM().m;
  }
  const m = revenueState.month;
  const monthRow = byMonth[m - 1];
  const supRows = monthRow.rows.slice().sort((a, b) => (b.total_fee || 0) - (a.total_fee || 0));

  // 全年度依督導月份總表：比照原本 Excel「會計」分頁的用途（追蹤每位督導每月
  // 業績，核對獎金級距），這裡用業績合計（補助+自費）當每格的數字；督導依
  // 年度總業績由高到低排序，月份沒有資料就顯示「—」不當作0（避免跟真的0混淆）。
  const pivotStaffIds = [...new Set(rows.map((r) => r.staff_id))];
  const pivotRows = pivotStaffIds.map((sid) => {
    const byM = Array.from({ length: 12 }, (_, i) => rows.find((r) => r.staff_id === sid && r.roc_month === i + 1)?.total_fee ?? null);
    const yearSum = byM.reduce((a, v) => a + (v || 0), 0);
    return { staffId: sid, byM, yearSum };
  }).sort((a, b) => b.yearSum - a.yearSum);
  const pivotMonthTotals = Array.from({ length: 12 }, (_, i) => byMonth[i].total);
  const pivotGrandTotal = pivotMonthTotals.reduce((a, v) => a + v, 0);

  const companyChartSVG = buildLineChartSVG(
    [{ name: '全公司業績合計', color: 'var(--accent)', values: byMonth.map((r) => (r.rows.length ? r.total : null)) }],
    { selectedMonth: m, pointClass: 'rv-line-pt' },
  );
  const supervisorChartSVG = buildLineChartSVG(
    pivotRows.map((pr, i) => ({ name: L.staffById[pr.staffId]?.name || '未知人員', color: CHART_PALETTE[i % CHART_PALETTE.length], values: pr.byM })),
    { points: false },
  );

  box.innerHTML = `
  <div class="filters" style="margin-bottom:16px">
    <button type="button" class="btn small" id="rvPrev">‹ 上一年</button>
    <label class="inline-check">年<select id="rvYear">${years.map((k) => opt(k, `${k} 年`, y)).join('')}</select></label>
    <button type="button" class="btn small" id="rvNext">下一年 ›</button>
  </div>
  <div class="card" style="margin-bottom:16px">
    <h2 style="margin:0 0 10px">${y} 年累計營業額</h2>
    <div style="display:flex;flex-wrap:wrap;gap:16px 40px">
      <div><div class="small muted">補助+部分負擔</div><div style="font-size:26px;font-weight:700">${byMonth.reduce((a, r) => a + r.subsidy, 0).toLocaleString()}</div></div>
      <div><div class="small muted">民眾自費</div><div style="font-size:26px;font-weight:700">${byMonth.reduce((a, r) => a + r.selfPay, 0).toLocaleString()}</div></div>
      <div><div class="small muted">合計</div><div style="font-size:26px;font-weight:700;color:var(--accent-d)">${yearTotal.toLocaleString()}</div></div>
    </div>
  </div>
  <div class="card" style="margin-bottom:16px">
    <h2 style="margin:0 0 10px">業績折線圖（點選資料點可切換下方明細月份）</h2>
    ${companyChartSVG}
  </div>
  ${canEdit ? `<div class="card stack" style="margin-bottom:16px">
    <h2 style="margin:0">匯入本月資料</h2>
    <p class="small muted" style="margin:0">上傳仁寶系統「服務紀錄總表」（跟核銷比對上傳的是同一份檔案）；分析完會自動從檔名偵測月份，送出前請確認年月。重新上傳會覆蓋該月已有的業績資料。</p>
    <label class="f">仁寶系統服務紀錄總表<input type="file" id="rvFile" accept=".xlsx,.xls"></label>
    <label class="inline-check">匯入到：民國<input type="number" id="rvTargetY" value="${y}" style="width:70px"> 年 <input type="number" id="rvTargetM" min="1" max="12" value="${m}" style="width:50px"> 月</label>
    <p class="err-text" id="rvErr" hidden></p>
    <div id="rvPreview"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button type="button" class="btn" id="rvAnalyze">分析</button>
      <button type="button" class="btn primary" id="rvSave" hidden>確認儲存</button>
    </div>
  </div>` : ''}
  <div class="card">
    <h2 style="margin:0 0 10px">${y} 年 ${m} 月 依督導業績明細</h2>
    <div class="tbox"><table class="t"><thead><tr><th>督導</th><th class="num">補助+部分負擔</th><th class="num">民眾自費</th><th class="num">業績合計</th></tr></thead>
    <tbody>${supRows.map((r) => `<tr><td>${esc(L.staffById[r.staff_id]?.name || '未知人員')}</td>
      <td class="num">${Number(r.subsidy_fee).toLocaleString()}</td><td class="num">${Number(r.self_pay_fee).toLocaleString()}</td><td class="num">${Number(r.total_fee).toLocaleString()}</td>
    </tr>`).join('') || `<tr><td colspan="4" class="empty">${y} 年 ${m} 月還沒有業績資料。</td></tr>`}</tbody>
    ${supRows.length ? `<tfoot><tr style="font-weight:700"><td>總計</td><td class="num">${monthRow.subsidy.toLocaleString()}</td><td class="num">${monthRow.selfPay.toLocaleString()}</td><td class="num">${monthRow.total.toLocaleString()}</td></tr></tfoot>` : ''}
    </table></div>
  </div>
  <div class="card" style="margin-top:16px">
    <h2 style="margin:0 0 10px">${y} 年全年度依督導月份總表（業績合計）</h2>
    <div class="tbox"><table class="t"><thead><tr><th>督導</th>${Array.from({ length: 12 }, (_, i) => `<th class="num">${i + 1}月</th>`).join('')}<th class="num">年度總計</th></tr></thead>
    <tbody>${pivotRows.map((pr) => `<tr><td>${esc(L.staffById[pr.staffId]?.name || '未知人員')}</td>
      ${pr.byM.map((v) => `<td class="num">${v === null ? '<span class="muted">—</span>' : v.toLocaleString()}</td>`).join('')}
      <td class="num" style="font-weight:700">${pr.yearSum.toLocaleString()}</td>
    </tr>`).join('') || `<tr><td colspan="14" class="empty">${y} 年還沒有業績資料。</td></tr>`}</tbody>
    ${pivotRows.length ? `<tfoot><tr style="font-weight:700"><td>合計</td>${pivotMonthTotals.map((v) => `<td class="num">${v ? v.toLocaleString() : '<span class="muted">—</span>'}</td>`).join('')}<td class="num">${pivotGrandTotal.toLocaleString()}</td></tr></tfoot>` : ''}
    </table></div>
  </div>
  <div class="card" style="margin-top:16px">
    <h2 style="margin:0 0 10px">${y} 年居督業績折線圖（依年度總業績排序）</h2>
    ${pivotRows.length ? supervisorChartSVG : '<p class="empty">還沒有業績資料。</p>'}
    <div style="display:flex;flex-wrap:wrap;gap:6px 16px;margin-top:10px">
      ${pivotRows.map((pr, i) => `<span class="small" style="display:flex;align-items:center;gap:4px"><span style="width:10px;height:10px;border-radius:50%;background:${CHART_PALETTE[i % CHART_PALETTE.length]};display:inline-block"></span>${esc(L.staffById[pr.staffId]?.name || '未知人員')}</span>`).join('')}
    </div>
  </div>
  <div class="card" style="margin-top:16px">
    <h2 style="margin:0 0 10px">${y} 年個案業績趨勢分析（連續下滑警示）</h2>
    <p class="small muted" style="margin:0 0 10px">抓出業績連續至少3個月「不升反降」且其中至少2次真的下降的在案個案（只列「服務中」狀態，排除已結案、暫停）。這是用服務金額趨勢判斷，不是額度使用率，單純提早發現可能流失或服務量萎縮的個案，實際狀況仍要請居督確認。</p>
    <div class="tbox"><table class="t"><thead><tr><th>個案姓名</th><th>名冊狀態</th><th>主責居督</th><th>區域</th><th class="num">最近月業績</th><th class="num">上月業績</th><th class="num">連續下滑月數</th><th class="num">近期最高月業績</th><th class="num">目前降幅</th></tr></thead>
    <tbody>${decliningCases.map((c) => `<tr>
      <td>${esc(c.name)}</td>
      <td>${c.roster ? esc(c.roster.status) : '<span class="muted">（名冊無資料）</span>'}</td>
      <td>${esc(c.roster?.lead_supervisor || '—')}</td>
      <td>${esc(c.roster ? `${c.roster.city || ''}${c.roster.district || ''}` : '—')}</td>
      <td class="num">${c.latest.toLocaleString()}</td>
      <td class="num">${c.prev.toLocaleString()}</td>
      <td class="num">${c.streak}</td>
      <td class="num">${c.peak.toLocaleString()}</td>
      <td class="num">${c.dropPct.toFixed(0)}%</td>
    </tr>`).join('') || '<tr><td colspan="9" class="empty">目前沒有符合條件的個案。</td></tr>'}</tbody>
    </table></div>
  </div>`;

  const gotoYear = (ny) => { revenueState = { year: ny, month: revenueState.month }; drawRevenueStats(box); };
  $('#rvYear').onchange = (e) => gotoYear(Number(e.target.value));
  $('#rvPrev').onclick = () => gotoYear(y - 1);
  $('#rvNext').onclick = () => gotoYear(y + 1);
  $$('.rv-line-pt').forEach((b) => (b.onclick = () => { revenueState = { year: y, month: Number(b.dataset.m) }; drawRevenueStats(box); }));
  if (!canEdit) return;

  let analyzed = null;
  $('#rvAnalyze').onclick = async () => {
    const er = $('#rvErr'); er.hidden = true; $('#rvSave').hidden = true;
    const f = $('#rvFile').files[0];
    if (!f) { er.textContent = '請選擇服務紀錄總表檔案'; er.hidden = false; return; }
    const btn = $('#rvAnalyze'); btn.disabled = true;
    try {
      const parsed = await parseRevenueFile(f);
      if (parsed.missingHeaders.length) { er.textContent = `找不到欄位：${parsed.missingHeaders.join('、')}，請確認匯出格式是否正確`; er.hidden = false; return; }
      const unmatched = [];
      const nameToStaff = new Map(L.staff.map((s) => [s.name, s]));
      const rowsOut = [];
      for (const [name, v] of parsed.bySupervisor) {
        const staff = nameToStaff.get(name);
        if (!staff) { unmatched.push(name); continue; }
        rowsOut.push({ staff_id: staff.id, subsidy_fee: v.subsidyFee, self_pay_fee: v.selfPayFee, total_fee: v.subsidyFee + v.selfPayFee });
      }
      const totalSubsidy = rowsOut.reduce((a, r) => a + r.subsidy_fee, 0);
      const totalSelfPay = rowsOut.reduce((a, r) => a + r.self_pay_fee, 0);
      const caseRowsOut = [...parsed.byCase.values()].map((v) => ({ national_id: v.nationalId, case_name: v.name, subsidy_fee: v.subsidyFee, self_pay_fee: v.selfPayFee, total_fee: v.subsidyFee + v.selfPayFee }));
      const guess = guessRocMonthFromFilename(f.name);
      analyzed = { supervisorRows: rowsOut, caseRows: caseRowsOut };
      $('#rvPreview').innerHTML = `<div class="card small" style="margin-top:8px">
        共 ${parsed.total} 筆（略過 ${parsed.skipped}），分到 ${rowsOut.length} 位督導、${caseRowsOut.length} 位個案，補助+部分負擔合計 ${totalSubsidy.toLocaleString()}，自費合計 ${totalSelfPay.toLocaleString()}。
        ${unmatched.length ? `<span class="err-text">以下督導姓名在系統裡找不到對應人員，這些人的業績不會被匯入：${unmatched.join('、')}</span>` : ''}
        ${guess ? `從檔名偵測到月份：民國 ${guess.y} 年 ${guess.m} 月（已更新上方年月，送出前請確認）。` : '從檔名偵測不到月份，請確認上方年月是否正確。'}
      </div>`;
      if (guess) { $('#rvTargetY').value = guess.y; $('#rvTargetM').value = guess.m; }
      $('#rvSave').hidden = false;
    } catch (e) { er.textContent = e.message; er.hidden = false; }
    finally { btn.disabled = false; }
  };
  $('#rvSave').onclick = async () => {
    if (!analyzed) return;
    const btn = $('#rvSave'); btn.disabled = true;
    const targetY = Number($('#rvTargetY').value), targetM = Number($('#rvTargetM').value);
    if (!await confirmBox(`確認將業績資料儲存為民國 ${targetY} 年 ${targetM} 月？如果這個月已有資料會被覆蓋。`)) { btn.disabled = false; return; }
    try {
      await Promise.all([saveRevenueStats(targetY, targetM, analyzed.supervisorRows), saveCaseRevenueStats(targetY, targetM, analyzed.caseRows)]);
      toast('已儲存');
      revenueState = { year: targetY, month: targetM };
      drawRevenueStats(box);
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
}

function mergeCareMaps(a, b) {
  const out = new Map(a);
  for (const [k, v] of b) {
    const cur = out.get(k);
    out.set(k, cur ? { ...cur, count: cur.count + v.count, fee: cur.fee + v.fee } : { ...v });
  }
  return out;
}
// 補助比對：以照管、仁寶（補助）兩邊 key 的聯集逐筆比對；任一邊缺資料、或
// 兩邊都有但次數/費用不一致，都算有差異（is_diff），跟原巨集的紅色標記邏輯
// 一致。主責居督/A單位/個管是仁寶系統裡的原始文字，照管系統沒有這些欄位。
function buildReconciliationItems(careMap, renbaoSubsidizedMap) {
  const keys = new Set([...careMap.keys(), ...renbaoSubsidizedMap.keys()]);
  return [...keys].sort().map((key) => {
    const c = careMap.get(key), r = renbaoSubsidizedMap.get(key);
    const [person_name, welfare_status, service_category] = key.split('||');
    const is_diff = Boolean(c) !== Boolean(r) || (c && r && (c.count !== r.count || c.fee !== r.fee));
    return {
      person_name, welfare_status, service_category,
      care_count: c ? c.count : null, care_fee: c ? c.fee : null,
      renbao_count: r ? r.count : null, renbao_fee: r ? r.fee : null,
      supervisor_name: r?.supervisor || null, a_unit_name: r?.aUnit || null, case_manager_name: r?.caseManager || null,
      is_diff: Boolean(is_diff),
    };
  });
}
function buildSelfPayItems(selfPayMap) {
  return [...selfPayMap.keys()].sort().map((key) => {
    const v = selfPayMap.get(key);
    const [person_name, welfare_status, service_category] = key.split('||');
    return { person_name, welfare_status, service_category, pay_count: v.count, pay_fee: v.fee, supervisor_name: v.supervisor || null, a_unit_name: v.aUnit || null, case_manager_name: v.caseManager || null };
  });
}

// 整批覆蓋：同一個月重新上傳會先刪舊資料再寫新的，不是累加，避免重複上傳
// 造成數字加倍（跟每月個案數統計「重新儲存整頁」的邏輯一致）。
async function saveReconciliation(y, m, { items, selfPay, totals, fileNames }) {
  await Promise.all([
    rest('DELETE', 'reconciliation_items', { params: { roc_year: `eq.${y}`, roc_month: `eq.${m}` } }),
    rest('DELETE', 'reconciliation_self_pay', { params: { roc_year: `eq.${y}`, roc_month: `eq.${m}` } }),
  ]);
  if (items.length) await db.insertMany('reconciliation_items', items.map((it) => ({ roc_year: y, roc_month: m, ...it })));
  if (selfPay.length) await db.insertMany('reconciliation_self_pay', selfPay.map((it) => ({ roc_year: y, roc_month: m, ...it })));
  await db.upsert('reconciliation_runs', {
    roc_year: y, roc_month: m, care_file_names: fileNames.care, renbao_file_name: fileNames.renbao,
    total_care_fee: totals.care, total_renbao_fee: totals.renbao, total_self_pay_fee: totals.selfPay,
    has_diff: totals.care !== totals.renbao, run_by_staff_id: me.id, run_at: new Date().toISOString(),
  }, 'roc_year,roc_month');
}

async function exportReconciliation(y, m, items, selfPay, totalCare, totalRenbao, totalSelfPay) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const mainRows = [
    ['個案姓名', '福利身分別', '服務項目類別', '照管次數', '照管費用', '仁寶次數', '仁寶費用', '比對結果', '主責居督', '主責A單位', '主責個管'],
    ...items.map((r) => [r.person_name, r.welfare_status, r.service_category, r.care_count, r.care_fee, r.renbao_count, r.renbao_fee,
      r.is_diff ? '不一致' : '一致', r.supervisor_name || '', r.a_unit_name || '', r.case_manager_name || '']),
    ['總計', '', '', '', totalCare, '', totalRenbao, totalCare === totalRenbao ? '一致' : '不一致', '', '', ''],
  ];
  const selfRows = [
    ['個案姓名', '福利身分別', '服務項目類別', '次數', '自費費用', '主責居督', '主責A單位', '主責個管'],
    ...selfPay.map((r) => [r.person_name, r.welfare_status, r.service_category, r.pay_count, r.pay_fee, r.supervisor_name || '', r.a_unit_name || '', r.case_manager_name || '']),
    ['總計', '', '', '', totalSelfPay, '', '', ''],
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mainRows), '核銷分析');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(selfRows), '自費分析');
  XLSX.writeFile(wb, `${y}年${String(m).padStart(2, '0')}月核銷分析.xlsx`);
}

let reconState = null;
async function drawReconciliation(box) {
  if (!reconState) { const now = currentRocYM(); reconState = { year: now.y, month: now.m }; }
  const canEdit = isDirector();
  const y = reconState.year, m = reconState.month;
  let runRows, items, selfPay;
  try {
    [runRows, items, selfPay] = await Promise.all([
      db.all('reconciliation_runs', { roc_year: `eq.${y}`, roc_month: `eq.${m}` }),
      db.all('reconciliation_items', { roc_year: `eq.${y}`, roc_month: `eq.${m}`, order: 'person_name,welfare_status,service_category' }),
      db.all('reconciliation_self_pay', { roc_year: `eq.${y}`, roc_month: `eq.${m}`, order: 'person_name,welfare_status,service_category' }),
    ]);
  } catch (e) { box.innerHTML = `<div class="card"><p class="err-text">${esc(e.message)}</p></div>`; return; }
  const runInfo = runRows[0] || null;
  items = items.slice().sort((a, b) => (b.is_diff === a.is_diff ? 0 : b.is_diff ? 1 : -1));
  const years = []; for (let k = currentRocYM().y + 1; k >= 113; k--) years.push(k);
  const totalCare = items.reduce((a, r) => a + (Number(r.care_fee) || 0), 0);
  const totalRenbao = items.reduce((a, r) => a + (Number(r.renbao_fee) || 0), 0);
  const totalSelfPay = selfPay.reduce((a, r) => a + (Number(r.pay_fee) || 0), 0);

  box.innerHTML = `
  <div class="filters" style="margin-bottom:16px">
    <button type="button" class="btn small" id="rcPrev">‹ 上個月</button>
    <label class="inline-check">年<select id="rcYear">${years.map((k) => opt(k, `${k}`, y)).join('')}</select></label>
    <label class="inline-check">月<select id="rcMonth">${Array.from({ length: 12 }, (_, i) => i + 1).map((k) => opt(k, `${k}`, m)).join('')}</select></label>
    <button type="button" class="btn small" id="rcNext">下個月 ›</button>
    ${items.length || selfPay.length ? '<button type="button" class="btn" id="rcExport">匯出下載</button>' : ''}
  </div>
  ${canEdit ? `<div class="card stack" style="margin-bottom:16px">
    <h2 style="margin:0">上傳比對檔案</h2>
    <p class="small muted" style="margin:0">照管系統「服務費用項目清冊」固定有 B 碼、SC 碼兩份，仁寶系統用每月同步在抓的「服務紀錄總表」。分析完會自動從仁寶檔名偵測月份，送出前請確認上方年月；重新上傳會覆蓋這個月已有的資料。</p>
    <label class="f">照管系統 B 碼清冊<input type="file" id="rcCareB" accept=".xlsx,.xls"></label>
    <label class="f">照管系統 SC 碼清冊<input type="file" id="rcCareSC" accept=".xlsx,.xls"></label>
    <label class="f">仁寶系統服務紀錄總表<input type="file" id="rcRenbao" accept=".xlsx,.xls"></label>
    <p class="err-text" id="rcErr" hidden></p>
    <div id="rcPreview"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button type="button" class="btn" id="rcAnalyze">分析比對</button>
      <button type="button" class="btn primary" id="rcSave" hidden>確認儲存</button>
    </div>
  </div>` : ''}
  ${runInfo ? `<p class="small muted">最後比對時間：${fmtTime(runInfo.run_at)}${runInfo.run_by_staff_id ? `（${esc(L.staffById[runInfo.run_by_staff_id]?.name || '')}）` : ''}</p>` : ''}
  <div class="card" style="margin-bottom:16px">
    <h2 style="margin:0 0 10px">補助比對（照管系統 vs 仁寶系統）</h2>
    <div class="tbox"><table class="t"><thead><tr>
      <th>個案姓名</th><th>福利身分別</th><th>服務項目類別</th>
      <th class="num">照管次數</th><th class="num">照管費用</th>
      <th class="num">仁寶次數</th><th class="num">仁寶費用</th>
      <th>主責居督</th><th>主責A單位</th><th>主責個管</th>
    </tr></thead>
    <tbody>${items.map((r) => `<tr${r.is_diff ? ' style="background:var(--bad-bg)"' : ''}>
      <td class="nowrap">${esc(r.person_name)}</td><td class="nowrap">${esc(r.welfare_status)}</td><td>${esc(r.service_category)}</td>
      <td class="num">${r.care_count ?? '—'}</td><td class="num">${r.care_fee ?? '—'}</td>
      <td class="num">${r.renbao_count ?? '—'}</td><td class="num">${r.renbao_fee ?? '—'}</td>
      <td class="nowrap">${esc(r.supervisor_name || '')}</td><td class="nowrap">${esc(r.a_unit_name || '')}</td><td class="nowrap">${esc(r.case_manager_name || '')}</td>
    </tr>`).join('') || '<tr><td colspan="10" class="empty">這個月還沒有比對資料。</td></tr>'}</tbody>
    ${items.length ? `<tfoot><tr style="background:${totalCare === totalRenbao ? 'var(--ok-bg)' : 'var(--bad-bg)'}"><td colspan="3"><strong>總計</strong></td><td></td><td class="num"><strong>${totalCare}</strong></td><td></td><td class="num"><strong>${totalRenbao}</strong></td><td colspan="3"></td></tr></tfoot>` : ''}
    </table></div>
  </div>
  <div class="card">
    <h2 style="margin:0 0 10px">自費分析</h2>
    <div class="tbox"><table class="t"><thead><tr><th>個案姓名</th><th>福利身分別</th><th>服務項目類別</th><th class="num">次數</th><th class="num">自費費用</th><th>主責居督</th><th>主責A單位</th><th>主責個管</th></tr></thead>
    <tbody>${selfPay.map((r) => `<tr><td class="nowrap">${esc(r.person_name)}</td><td class="nowrap">${esc(r.welfare_status)}</td><td>${esc(r.service_category)}</td>
      <td class="num">${r.pay_count}</td><td class="num">${r.pay_fee}</td>
      <td class="nowrap">${esc(r.supervisor_name || '')}</td><td class="nowrap">${esc(r.a_unit_name || '')}</td><td class="nowrap">${esc(r.case_manager_name || '')}</td>
    </tr>`).join('') || '<tr><td colspan="8" class="empty">這個月沒有自費資料。</td></tr>'}</tbody>
    ${selfPay.length ? `<tfoot><tr><td colspan="3"><strong>總計</strong></td><td></td><td class="num"><strong>${totalSelfPay}</strong></td><td colspan="3"></td></tr></tfoot>` : ''}
    </table></div>
  </div>`;

  const gotoMonth = (ny, nm) => { reconState = { year: ny, month: nm }; drawReconciliation(box); };
  $('#rcYear').onchange = (e) => gotoMonth(Number(e.target.value), m);
  $('#rcMonth').onchange = (e) => gotoMonth(y, Number(e.target.value));
  $('#rcPrev').onclick = () => { const total = y * 12 + m - 2; gotoMonth(Math.floor(total / 12), (total % 12) + 1); };
  $('#rcNext').onclick = () => { const total = y * 12 + m; gotoMonth(Math.floor(total / 12), (total % 12) + 1); };
  $('#rcExport')?.addEventListener('click', () => exportReconciliation(y, m, items, selfPay, totalCare, totalRenbao, totalSelfPay));
  if (!canEdit) return;

  let analyzed = null;
  $('#rcAnalyze').onclick = async () => {
    const er = $('#rcErr'); er.hidden = true; $('#rcSave').hidden = true;
    const fB = $('#rcCareB').files[0], fSC = $('#rcCareSC').files[0], fR = $('#rcRenbao').files[0];
    if (!fB || !fSC || !fR) { er.textContent = '請選擇三個檔案（B 碼清冊、SC 碼清冊、仁寶服務紀錄總表）'; er.hidden = false; return; }
    const btn = $('#rcAnalyze'); btn.disabled = true;
    try {
      const [careB, careSC, renbao] = await Promise.all([parseCareFile(fB), parseCareFile(fSC), parseRenbaoReconFile(fR)]);
      const missing = [...new Set([...careB.missingHeaders, ...careSC.missingHeaders, ...renbao.missingHeaders])];
      if (missing.length) { er.textContent = `找不到欄位：${missing.join('、')}，請確認匯出格式是否正確`; er.hidden = false; return; }
      const careMap = mergeCareMaps(careB.map, careSC.map);
      const items2 = buildReconciliationItems(careMap, renbao.subsidized);
      const selfPay2 = buildSelfPayItems(renbao.selfPay);
      const totalCare2 = items2.reduce((a, r) => a + (Number(r.care_fee) || 0), 0);
      const totalRenbao2 = items2.reduce((a, r) => a + (Number(r.renbao_fee) || 0), 0);
      const totalSelfPay2 = selfPay2.reduce((a, r) => a + (Number(r.pay_fee) || 0), 0);
      const diffCount = items2.filter((r) => r.is_diff).length;
      const guess = guessRocMonthFromFilename(fR.name);
      analyzed = { items: items2, selfPay: selfPay2, totalCare: totalCare2, totalRenbao: totalRenbao2, totalSelfPay: totalSelfPay2, fileNames: { care: [fB.name, fSC.name], renbao: fR.name } };
      $('#rcPreview').innerHTML = `<div class="card small" style="margin-top:8px">
        照管共 ${careB.total + careSC.total} 筆（略過 ${careB.skipped + careSC.skipped}）；仁寶共 ${renbao.total} 筆（略過 ${renbao.skipped}）。
        比對出 ${items2.length} 組（補助），其中 ${diffCount} 組有差異；自費 ${selfPay2.length} 組。
        ${guess ? `從檔名偵測到月份：民國 ${guess.y} 年 ${guess.m} 月（已更新上方年月選單，送出前請確認）。` : '從檔名偵測不到月份，請確認上方年月選單是否正確。'}
      </div>`;
      if (guess) {
        if ($('#rcYear').querySelector(`option[value="${guess.y}"]`)) $('#rcYear').value = String(guess.y);
        if ($('#rcMonth').querySelector(`option[value="${guess.m}"]`)) $('#rcMonth').value = String(guess.m);
      }
      $('#rcSave').hidden = false;
    } catch (e) { er.textContent = e.message; er.hidden = false; }
    finally { btn.disabled = false; }
  };
  $('#rcSave').onclick = async () => {
    if (!analyzed) return;
    const btn = $('#rcSave'); btn.disabled = true;
    const targetY = Number($('#rcYear').value), targetM = Number($('#rcMonth').value);
    if (!await confirmBox(`確認將比對結果儲存為民國 ${targetY} 年 ${targetM} 月？如果這個月已有資料會被覆蓋。`)) { btn.disabled = false; return; }
    try {
      await saveReconciliation(targetY, targetM, {
        items: analyzed.items, selfPay: analyzed.selfPay,
        totals: { care: analyzed.totalCare, renbao: analyzed.totalRenbao, selfPay: analyzed.totalSelfPay },
        fileNames: analyzed.fileNames,
      });
      toast('已儲存');
      reconState = { year: targetY, month: targetM };
      drawReconciliation(box);
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
}

/* ================= 教育訓練積分稽核 =================
   核心稽核規則（120 點／24~36 點／核心四項合計≥10／原民多元各年次／網路積分上限80）
   不是由本系統另外重新推算，而是直接匯入使用者既有、已經照這整套規則算好的
   「積分統計追蹤表.xlsx」（積分追蹤分頁，依身分證字號＋小卡效期逐人算好）——
   避免跟使用者原本信任的工具兩邊算法兜不起來。「機構人員教育訓練積分表」
   （政府平台匯出的逐筆課程紀錄）則是選填，只用來額外抓「認可狀態＝不符合」
   的紀錄疊加警示。 */
function eduNum(v) { const n = Number(String(v ?? '').trim()); return Number.isFinite(n) ? n : 0; }
// 60 分鐘＝1.2 積分 → 1 積分＝50 分鐘；積分換算時數只是額外顯示用，不影響稽核本身。
function creditsToHours(c) { return Math.round((eduNum(c) * 50 / 60) * 100) / 100; }
// 小卡效期起/迄在來源檔案裡西元年、民國年混用（新進人員是民國年），年份<1000視為民國年。
function parseFlexDate(s) {
  const m = String(s ?? '').trim().match(/^(\d{2,4})\/(\d{1,2})\/(\d{1,2})/);
  if (!m) return null;
  let y = Number(m[1]);
  if (y < 1000) y += 1911;
  return `${y}-${String(Number(m[2])).padStart(2, '0')}-${String(Number(m[3])).padStart(2, '0')}`;
}
async function parseEduTrackerFile(file) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames.includes('積分追蹤') ? '積分追蹤' : wb.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
  const idx = indexHeaders(aoa[0]);
  const need = ['姓名', '身分證字號', '小卡效期起', '小卡效期迄', '距到期', '總積分(登錄)', '採計總積分', '總積分檢核(120)',
    '專業課程', '專業品質', '專業倫理', '專業法規', '品質+倫理+法規檢核(≥24,>36以36計)',
    '消防安全', '緊急應變', '感染管制', '性別敏感度', '核心四項檢核(各≥1堂,合計≥10)',
    '舊制文化合計(≤113/6/2)', '舊制文化檢核(≥2)', '原民合計', '多元合計', '網路積分', '剩餘可上分數', '查詢日期', '原民缺年數', '多元缺年數'];
  const missingHeaders = need.filter((h) => idx[h] === undefined);
  const items = [];
  let total = 0, skipped = 0;
  if (!missingHeaders.length) {
    const indigBase = idx['原民合計'], diverBase = idx['多元合計'];
    for (const row of aoa.slice(1)) {
      if (!row || !row.some((c) => c !== undefined && c !== '' && c !== null)) continue;
      total++;
      const name = row[idx['姓名']], nid = row[idx['身分證字號']];
      if (!name || !nid) { skipped++; continue; }
      const totalRaw = eduNum(row[idx['總積分(登錄)']]);
      const totalCounted = eduNum(row[idx['採計總積分']]);
      items.push({
        staff_code: row[idx['編號']] || null,
        person_name: String(name).trim(),
        job_types: row[idx['職類']] || null,
        national_id: String(nid).trim(),
        birth_date_roc: row[idx['出生日期(民國)']] || null,
        employment_status: row[idx['在職狀態']] || null,
        card_valid_from: parseFlexDate(row[idx['小卡效期起']]),
        card_valid_to: parseFlexDate(row[idx['小卡效期迄']]),
        months_to_expiry: row[idx['距到期']] || null,
        total_credit_raw: totalRaw,
        total_credit_counted: totalCounted,
        total_hours: creditsToHours(totalRaw),
        counted_hours: creditsToHours(totalCounted),
        total_check_text: row[idx['總積分檢核(120)']] || '缺 120 點(採計 0/120)',
        cat_professional: eduNum(row[idx['專業課程']]),
        cat_quality: eduNum(row[idx['專業品質']]),
        cat_ethics: eduNum(row[idx['專業倫理']]),
        cat_regulation: eduNum(row[idx['專業法規']]),
        qer_check_text: row[idx['品質+倫理+法規檢核(≥24,>36以36計)']] || '缺 24 點(現 0/24)',
        topic_fire: eduNum(row[idx['消防安全']]),
        topic_emergency: eduNum(row[idx['緊急應變']]),
        topic_infection: eduNum(row[idx['感染管制']]),
        topic_gender: eduNum(row[idx['性別敏感度']]),
        core4_check_text: row[idx['核心四項檢核(各≥1堂,合計≥10)']] || '缺:消防安全 緊急應變 感染管制 性別敏感度 合計缺 10 點(現 0/10)',
        old_culture_total: eduNum(row[idx['舊制文化合計(≤113/6/2)']]),
        old_culture_check_text: row[idx['舊制文化檢核(≥2)']] || null,
        indigenous_total: eduNum(row[indigBase]),
        indigenous_years: [1, 2, 3, 4, 5, 6].map((n) => row[indigBase + n] || '0次'),
        indigenous_note: row[indigBase + 7] || null,
        indigenous_missing_years: eduNum(row[idx['原民缺年數']]),
        diversity_total: eduNum(row[diverBase]),
        diversity_years: [1, 2, 3, 4, 5, 6].map((n) => row[diverBase + n] || '0次'),
        diversity_note: row[diverBase + 7] || null,
        diversity_missing_years: eduNum(row[idx['多元缺年數']]),
        online_credit: eduNum(row[idx['網路積分']]),
        online_remaining: eduNum(row[idx['剩餘可上分數']]),
        as_of_date: row[idx['查詢日期']] || null,
      });
    }
  }
  return { items, total, skipped, missingHeaders };
}
async function parseEduCourseLogFile(file) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
  const idx = indexHeaders(aoa[2]);
  const need = ['人員姓名', '身分證字號/統一證號', '課程日期', '課程名稱', '課程屬性', '積分', '認可狀態'];
  const missingHeaders = need.filter((h) => idx[h] === undefined);
  const nonconformByNid = new Map();
  let total = 0, skipped = 0;
  if (!missingHeaders.length) {
    for (const row of aoa.slice(3)) {
      if (!row || !row.some((c) => c !== undefined && c !== '' && c !== null)) continue;
      total++;
      const nid = row[idx['身分證字號/統一證號']];
      if (!nid) { skipped++; continue; }
      const status = row[idx['認可狀態']];
      if (String(status || '').trim() === '符合') continue;
      const key = String(nid).trim();
      const list = nonconformByNid.get(key) || [];
      list.push({ course_name: row[idx['課程名稱']] || '', course_date: row[idx['課程日期']] || '', category: row[idx['課程屬性']] || '', credit: eduNum(row[idx['積分']]), status: status || '' });
      nonconformByNid.set(key, list);
    }
  }
  return { nonconformByNid, total, skipped, missingHeaders };
}
// 大部分人 6 年效期才剛開始沒多久，中途積分還沒到 120 本來就是正常進度，不是稽核沒過，
// 所以「缺」字不能直接等於警示——只有已到期，或距到期 12 個月內積分缺口還沒補齊，才算
// 真正需要處理，避免 9 成在職人員被誤標成異常。
function monthsToExpiryNum(s) {
  if (/⚠/.test(s || '')) return -1;
  const m = String(s || '').match(/(\d+)\s*個月/);
  return m ? Number(m[1]) : Infinity;
}
const EDU_EXPIRY_WARN_MONTHS = 12;
// 「管理 → 居服員」改小卡效期起/迄時，同步寫回這個人在教育訓練積分稽核的紀錄
// （用員編 code=staff_code 對應），距到期文字跟稽核結果都要一起重算，不然會跟
// 畫面上的小卡效期兜不起來。
function formatMonthsToExpiry(cardValidTo) {
  if (!cardValidTo) return null;
  const to = new Date(`${cardValidTo}T00:00:00`);
  const now = new Date();
  if (to < now) return '⚠ 已到期';
  let months = (to.getFullYear() - now.getFullYear()) * 12 + (to.getMonth() - now.getMonth());
  if (to.getDate() < now.getDate()) months -= 1;
  return `${Math.max(months, 0)} 個月`;
}
async function syncEduCreditCardDates(code, cardFrom, cardTo) {
  if (!code) return;
  const rows = await db.all('edu_credit_items', { staff_code: `eq.${code}` });
  const item = rows[0];
  if (!item) return;
  const monthsToExpiry = formatMonthsToExpiry(cardTo);
  const monthsLeft = monthsToExpiryNum(monthsToExpiry);
  const hasGap = [item.total_check_text, item.qer_check_text, item.core4_check_text].some((t) => /缺/.test(t || ''));
  const expired = monthsLeft < 0;
  const expiringSoonWithGap = !expired && monthsLeft <= EDU_EXPIRY_WARN_MONTHS && hasGap;
  const audit_fail = Boolean(expired || expiringSoonWithGap || item.nonconform_count > 0);
  await db.update('edu_credit_items', item.id, { card_valid_from: cardFrom, card_valid_to: cardTo, months_to_expiry: monthsToExpiry, audit_fail });
}
function buildEduCreditItems(trackerItems, nonconformByNid) {
  return trackerItems.map((it) => {
    const nc = nonconformByNid.get(it.national_id) || [];
    const hasGap = [it.total_check_text, it.qer_check_text, it.core4_check_text].some((t) => /缺/.test(t || ''));
    const monthsLeft = monthsToExpiryNum(it.months_to_expiry);
    const expired = monthsLeft < 0;
    const expiringSoonWithGap = !expired && monthsLeft <= EDU_EXPIRY_WARN_MONTHS && hasGap;
    return { ...it, nonconform_count: nc.length, nonconform_courses: nc, audit_fail: Boolean(expired || expiringSoonWithGap || nc.length > 0) };
  });
}

/* ---- 方式二：只用「機構人員教育訓練積分名冊」更新（不需要追蹤表）----
   積分統計追蹤表只在第一次建檔時用過一次，之後使用者只會定期提供政府平台匯出的
   原始課程紀錄。120 點／24~36 點上限／核心四項這三塊規則很明確，直接照使用者原始
   文字說明在這裡重新計算；原民、多元文化則依使用者決定「效期內累計 6+6 點、不分
   年度」，不重現追蹤表逐年檢查的那套（那套新舊制切換規則無法只從原始名冊安全重建）。
   6 年效期一律採用「管理 → 居服員」裡維護的小卡效期起/迄，不是從名冊裡的日期反推。
   120 點、24~36 點上限、網路課程 80 點上限這三個公式是直接拿這次匯入時的真實資料
   （97 人）反向驗證過的：total_credit_counted = total_credit_raw
   - max(0, 品質+倫理+法規-36) - max(0, 網路課程積分-80)，97 筆全部兜得起來，沒有例外。 */
const EDU_TOPIC_KEYS = { 消防安全: 'topic_fire', 緊急應變: 'topic_emergency', 感染管制: 'topic_infection', 性別敏感度: 'topic_gender' };
// 政府平台匯出的「機構人員教育訓練積分名冊」每次只涵蓋某一段期間（實測一次只有當年度
// 的課程），不是逐人完整 6 年歷史，所以這裡回傳的是「這次上傳檔案裡的課程清單」（flat
// 陣列，附 course_date_raw 當去重鍵），不是某個人的最終結果；真正的 6 年累積要靠
// edu_credit_courses 這張表持續 upsert 疊加，見 upsertEduCourseRows/fetchEduCourseMap。
async function parseEduCourseLogFull(file) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1, raw: false, defval: '' });
  const idx = indexHeaders(aoa[2]);
  const need = ['人員姓名', '身分證字號/統一證號', '課程日期', '課程名稱', '實施方式', '課程屬性', '課程類別', '積分', '認可狀態'];
  const missingHeaders = need.filter((h) => idx[h] === undefined);
  const rows = [];
  let total = 0, skipped = 0;
  if (!missingHeaders.length) {
    for (const row of aoa.slice(3)) {
      if (!row || !row.some((c) => c !== undefined && c !== '' && c !== null)) continue;
      total++;
      const name = row[idx['人員姓名']], nid = row[idx['身分證字號/統一證號']];
      const dateRaw = row[idx['課程日期']];
      const courseName = row[idx['課程名稱']];
      const credit = row[idx['積分']];
      if (!nid || !courseName || !isNum(credit)) { skipped++; continue; }
      rows.push({
        national_id: String(nid).trim(), person_name: name || '',
        course_date_raw: String(dateRaw || '').trim(), course_date: parseFlexDate(dateRaw), course_name: String(courseName).trim(),
        implement_mode: row[idx['實施方式']] || '', attribute: row[idx['課程屬性']] || '', category: row[idx['課程類別']] || '',
        credit: eduNum(credit), status: row[idx['認可狀態']] || '',
      });
    }
  }
  return { rows, total, skipped, missingHeaders };
}
async function upsertEduCourseRows(rows) {
  if (rows.length) await db.upsertMany('edu_credit_courses', rows, 'national_id,course_date_raw,course_name');
}
async function fetchEduCourseMap() {
  const rows = await db.all('edu_credit_courses', {});
  const byNid = new Map();
  for (const r of rows) { const list = byNid.get(r.national_id) || []; list.push(r); byNid.set(r.national_id, list); }
  return byNid;
}
// 預覽用：不寫資料庫，把這次上傳的課程疊加到既有累積課程上面（同一門課同一人同一時段
// 重複上傳會覆蓋成新值，不會算兩次），算出「如果現在存檔」會是什麼結果。
function mergeEduCourseMap(existingByNid, newRows) {
  const merged = new Map();
  for (const [nid, list] of existingByNid) merged.set(nid, new Map(list.map((c) => [`${c.course_date_raw}||${c.course_name}`, c])));
  for (const row of newRows) {
    if (!merged.has(row.national_id)) merged.set(row.national_id, new Map());
    merged.get(row.national_id).set(`${row.course_date_raw}||${row.course_name}`, row);
  }
  const out = new Map();
  for (const [nid, map] of merged) out.set(nid, [...map.values()]);
  return out;
}
function computeEduItemFromLog(caregiver, courses) {
  const { card_valid_from: cardFrom, card_valid_to: cardTo } = caregiver;
  const inWindow = courses.filter((c) => c.course_date && (!cardFrom || c.course_date >= cardFrom) && (!cardTo || c.course_date <= cardTo));
  const nonconform = inWindow.filter((c) => String(c.status).trim() !== '符合');
  const sumBy = (pred) => inWindow.filter(pred).reduce((a, c) => a + c.credit, 0);
  const cat_professional = sumBy((c) => c.attribute === '專業課程');
  const cat_quality = sumBy((c) => c.attribute === '專業品質');
  const cat_ethics = sumBy((c) => c.attribute === '專業倫理');
  const cat_regulation = sumBy((c) => c.attribute === '專業法規');
  const topics = { topic_fire: 0, topic_emergency: 0, topic_infection: 0, topic_gender: 0 };
  for (const [zh, key] of Object.entries(EDU_TOPIC_KEYS)) topics[key] = sumBy((c) => c.category === zh);
  const indigenous_total = round2(sumBy((c) => c.category === '原住民族文化敏感度及能力'));
  const diversity_total = round2(sumBy((c) => c.category === '多元族群文化敏感度及能力'));
  const online_raw = round2(sumBy((c) => c.implement_mode.includes('網路課程')));
  const total_raw = round2(inWindow.reduce((a, c) => a + c.credit, 0));
  const qer_raw = round2(cat_quality + cat_ethics + cat_regulation);
  const qer_overage = Math.max(0, round2(qer_raw - 36));
  const online_overage = Math.max(0, round2(online_raw - 80));
  const total_counted = round2(total_raw - qer_overage - online_overage);
  const total_check_text = total_counted >= 120 ? `已達標(採計 ${total_counted}/120)` : `缺 ${round2(120 - total_counted)} 點(採計 ${total_counted}/120)`;
  const qer_check_text = qer_raw > 36 ? `已達標(36/24;超出 ${round2(qer_raw - 36)} 點不採計)`
    : qer_raw >= 24 ? `已達標(${qer_raw}/24)` : `缺 ${round2(24 - qer_raw)} 點(現 ${qer_raw}/24)`;
  const topicSum = round2(topics.topic_fire + topics.topic_emergency + topics.topic_infection + topics.topic_gender);
  const missingTopics = Object.entries(EDU_TOPIC_KEYS).filter(([, key]) => !topics[key]).map(([zh]) => zh);
  const core4_check_text = !missingTopics.length && topicSum >= 10 ? `已達標(${topicSum}/10)`
    : `缺:${missingTopics.join(' ')} ${topicSum < 10 ? `合計缺 ${round2(10 - topicSum)} 點(現 ${topicSum}/10)` : ''}`.trim();
  const indigenous_missing_years = Math.max(0, round2(6 - indigenous_total));
  const diversity_missing_years = Math.max(0, round2(6 - diversity_total));
  return {
    staff_code: caregiver.code, person_name: caregiver.name, job_types: null, national_id: caregiver.national_id,
    birth_date_roc: null, employment_status: caregiver.active ? '在職' : '離職',
    card_valid_from: cardFrom, card_valid_to: cardTo, months_to_expiry: formatMonthsToExpiry(cardTo),
    total_credit_raw: total_raw, total_credit_counted: total_counted, total_hours: creditsToHours(total_raw), counted_hours: creditsToHours(total_counted),
    total_check_text, cat_professional: round2(cat_professional), cat_quality: round2(cat_quality), cat_ethics: round2(cat_ethics), cat_regulation: round2(cat_regulation),
    qer_check_text, ...topics, core4_check_text,
    old_culture_total: 0, old_culture_check_text: null,
    indigenous_total, indigenous_years: null, indigenous_note: null, indigenous_missing_years,
    diversity_total, diversity_years: null, diversity_note: null, diversity_missing_years,
    online_credit: online_raw, online_remaining: Math.max(0, round2(80 - online_raw)), as_of_date: new Date().toISOString().slice(0, 10),
    nonconform_count: nonconform.length,
    nonconform_courses: nonconform.map((c) => ({ course_name: c.course_name, course_date: c.course_date, category: c.attribute, credit: c.credit, status: c.status })),
  };
}
function round2(n) { return Math.round(n * 100) / 100; }
function buildEduCreditItemsFromLog(caregivers, byNid) {
  const ready = [], needsSetup = [];
  for (const cg of caregivers) {
    if (!cg.active) continue;
    if (!cg.national_id || !cg.card_valid_from || !cg.card_valid_to) { needsSetup.push(cg); continue; }
    const courses = byNid.get(cg.national_id) || [];
    const item = computeEduItemFromLog(cg, courses);
    const hasGap = [item.total_check_text, item.qer_check_text, item.core4_check_text].some((t) => /缺/.test(t || ''));
    const gapIncludingCulture = hasGap || item.indigenous_missing_years > 0 || item.diversity_missing_years > 0;
    const monthsLeft = monthsToExpiryNum(item.months_to_expiry);
    const expired = monthsLeft < 0;
    const expiringSoonWithGap = !expired && monthsLeft <= EDU_EXPIRY_WARN_MONTHS && gapIncludingCulture;
    item.audit_fail = Boolean(expired || expiringSoonWithGap || item.nonconform_count > 0);
    ready.push(item);
  }
  return { ready, needsSetup };
}

// 整批覆蓋：edu_credit_items 沒有自然的期間 key（它是「目前在職名單的最新一份稽核結果」，
// 不是逐月累積），所以每次重新上傳都整批刪掉重寫；edu_credit_runs 則是附加記錄、永久保留，
// 用來回答「這份名單最後是誰、什麼時候更新的」。
async function saveEduCredit(items, fileNames) {
  const run = await db.insert('edu_credit_runs', {
    tracker_file_name: fileNames.tracker, course_log_file_name: fileNames.courseLog || null,
    employee_count: items.length, audit_fail_count: items.filter((it) => it.audit_fail).length,
    nonconform_count: items.reduce((a, it) => a + it.nonconform_count, 0), uploaded_by_staff_id: me.id,
  });
  await rest('DELETE', 'edu_credit_items', { params: { id: 'not.is.null' } });
  if (items.length) await db.insertMany('edu_credit_items', items.map((it) => ({ ...it, run_id: run.id })));
  return run;
}
async function exportEduCredit(items) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const mainRows = [
    ['姓名', '職類', '身分證字號', '小卡效期起', '小卡效期迄', '距到期', '總積分(登錄)', '換算時數', '採計總積分', '總積分檢核(120)',
      '專業課程', '專業品質', '專業倫理', '專業法規', '品質+倫理+法規檢核', '消防安全', '緊急應變', '感染管制', '性別敏感度', '核心四項檢核',
      '原民合計', '原民缺年數', '多元合計', '多元缺年數', '網路積分', '剩餘可上分數', '不符合次數', '查詢日期', '稽核結果'],
    ...items.map((r) => [r.person_name, r.job_types, r.national_id, r.card_valid_from, r.card_valid_to, r.months_to_expiry,
      r.total_credit_raw, r.total_hours, r.total_credit_counted, r.total_check_text,
      r.cat_professional, r.cat_quality, r.cat_ethics, r.cat_regulation, r.qer_check_text,
      r.topic_fire, r.topic_emergency, r.topic_infection, r.topic_gender, r.core4_check_text,
      r.indigenous_total, r.indigenous_missing_years, r.diversity_total, r.diversity_missing_years,
      r.online_credit, r.online_remaining, r.nonconform_count, r.as_of_date, r.audit_fail ? '未通過' : '通過']),
  ];
  const ncRows = [
    ['姓名', '身分證字號', '課程名稱', '課程日期', '課程屬性', '積分', '認可狀態'],
    ...items.flatMap((r) => (r.nonconform_courses || []).map((c) => [r.person_name, r.national_id, c.course_name, c.course_date, c.category, c.credit, c.status])),
  ];
  const wb = XLSX.utils.book_new();
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(mainRows), '積分稽核');
  XLSX.utils.book_append_sheet(wb, XLSX.utils.aoa_to_sheet(ncRows), '不符合明細');
  XLSX.writeFile(wb, `教育訓練積分稽核_${new Date().toISOString().slice(0, 10)}.xlsx`);
}
const eduCreditState = { q: '' };
async function drawEduCredit(box) {
  const canEdit = isDirector();
  let runInfo, allItems;
  try {
    const runRows = await db.all('edu_credit_runs', { order: 'id.desc' });
    runInfo = runRows[0] || null;
    allItems = runInfo ? await db.all('edu_credit_items', { run_id: `eq.${runInfo.id}`, order: 'person_name' }) : [];
    allItems = allItems.slice().sort((a, b) => (Number(b.audit_fail) - Number(a.audit_fail)));
  } catch (e) { box.innerHTML = `<div class="card"><p class="err-text">${esc(e.message)}</p></div>`; return; }
  render();
  function render() {
  const q = eduCreditState.q.trim().toLowerCase();
  const items = !q ? allItems : allItems.filter((r) => (r.person_name || '').toLowerCase().includes(q) || (r.staff_code || '').toLowerCase().includes(q));
  box.innerHTML = `
  <div class="filters" style="margin-bottom:16px">
    <input type="search" class="grow" id="ecQ" placeholder="搜尋員編、姓名" value="${esc(eduCreditState.q)}" aria-label="搜尋">
    ${allItems.length ? '<button type="button" class="btn" id="ecExport">匯出下載</button>' : ''}
  </div>
  ${canEdit ? `<div class="card stack" style="margin-bottom:16px">
    <h2 style="margin:0">上傳稽核名單</h2>
    <p class="small muted" style="margin:0">政府平台每次匯出通常只有當年度的課程，不是完整 6 年歷史，所以系統會把每次上傳的課程都疊加進一份持續累積的課程紀錄（同一門課重複上傳不會算兩次），再用累積到的全部課程去算 120 點／24~36 點上限／核心四項／網路課程 80 點上限；原住民族、多元文化課程只檢查效期內累計是否各滿 6 點，不分年度。6 年效期一律用「管理 → 居服員」裡維護的小卡效期，上傳前請先確認那邊的小卡效期、身分證字號都是最新的。</p>
    <label class="f">機構人員教育訓練積分表<input type="file" id="ecCourseLog2" accept=".xlsx,.xls"></label>
    <p class="err-text" id="ecErr2" hidden></p>
    <div id="ecPreview2"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button type="button" class="btn" id="ecAnalyze2">分析比對</button>
      <button type="button" class="btn primary" id="ecSave2" hidden>確認儲存</button>
    </div>
    <details style="margin-top:4px">
      <summary class="small muted" style="cursor:pointer">進階：改用積分統計追蹤表重新匯入（只有第一次建檔，或難得又拿到完整追蹤表時才需要）</summary>
      <div class="stack" style="margin-top:10px">
        <p class="small muted" style="margin:0">「積分統計追蹤表.xlsx」（積分追蹤分頁）已經依 120 點規則算好每人的稽核結果，連原民/多元逐年檢查、新舊制切換都包含在內；「機構人員教育訓練積分表」選填，只用來額外抓認可狀態「不符合」的紀錄做警示。</p>
        <label class="f">積分統計追蹤表.xlsx<input type="file" id="ecTracker" accept=".xlsx,.xls"></label>
        <label class="f">機構人員教育訓練積分表（選填）<input type="file" id="ecCourseLog" accept=".xlsx,.xls"></label>
        <p class="err-text" id="ecErr" hidden></p>
        <div id="ecPreview"></div>
        <div style="display:flex;gap:8px;justify-content:flex-end">
          <button type="button" class="btn" id="ecAnalyze">分析比對</button>
          <button type="button" class="btn primary" id="ecSave" hidden>確認儲存</button>
        </div>
      </div>
    </details>
  </div>` : ''}
  ${runInfo ? `<p class="small muted">最後更新時間：${fmtTime(runInfo.uploaded_at)}${runInfo.uploaded_by_staff_id ? `（${esc(L.staffById[runInfo.uploaded_by_staff_id]?.name || '')}）` : ''}，共 ${runInfo.employee_count} 人，${runInfo.audit_fail_count} 人未通過稽核${runInfo.nonconform_count ? `，${runInfo.nonconform_count} 筆不符合紀錄` : ''}。</p>` : ''}
  <div class="card">
    <h2 style="margin:0 0 10px">教育訓練積分稽核（120 點規則）</h2>
    <div class="tbox"><table class="t"><thead><tr>
      <th>姓名</th><th>職類</th><th>小卡效期</th><th>距到期</th>
      <th class="num">總積分(時數)</th><th>總積分檢核</th><th>品質+倫理+法規檢核</th><th>核心四項檢核</th>
      <th class="num">原民缺口</th><th class="num">多元缺口</th><th class="num">網路積分/剩餘</th><th class="num">不符合</th><th>查詢日期</th>
    </tr></thead>
    <tbody>${items.map((r) => `<tr${r.audit_fail ? ' style="background:var(--bad-bg)"' : ''}>
      <td class="nowrap">${esc(r.person_name)}</td><td class="nowrap">${esc(r.job_types || '')}</td>
      <td class="nowrap">${esc(r.card_valid_from || '')}~${esc(r.card_valid_to || '')}</td>
      <td class="nowrap">${esc(r.months_to_expiry || '')}</td>
      <td class="num">${r.total_credit_raw}（${r.total_hours} 時）</td>
      <td>${esc(r.total_check_text || '')}</td><td>${esc(r.qer_check_text || '')}</td><td>${esc(r.core4_check_text || '')}</td>
      <td class="num">${r.indigenous_missing_years}</td><td class="num">${r.diversity_missing_years}</td>
      <td class="num">${r.online_credit}/${r.online_remaining}</td>
      <td class="num">${r.nonconform_count ? `<strong style="color:var(--bad)">${r.nonconform_count}</strong>` : '0'}</td>
      <td class="nowrap">${esc(r.as_of_date || '')}</td>
    </tr>`).join('') || `<tr><td colspan="13" class="empty">${allItems.length ? '沒有符合條件的人員。' : '還沒有上傳稽核名單。'}</td></tr>`}</tbody>
    </table></div>
  </div>`;
  // 搜尋框跟問案/個案清單同樣的問題：每次輸入都整個重畫，框本身被換掉、焦點跟
  // 游標位置跟著不見，中文注音/拼音選字選到一半更會被直接打斷送出。比照同一套
  // 解法：組字期間不重畫，等組字結束才重畫；重畫完把焦點、游標位置還原回去。
  const ecQ = $('#ecQ');
  let ecQComposing = false;
  const scheduleEcQDraw = () => {
    clearTimeout(render._t);
    render._t = setTimeout(() => {
      const cursor = ecQ.selectionStart;
      render();
      const el = $('#ecQ');
      if (el) { el.focus(); el.setSelectionRange(cursor, cursor); }
    }, 250);
  };
  ecQ.addEventListener('compositionstart', () => { ecQComposing = true; });
  ecQ.addEventListener('compositionend', () => { ecQComposing = false; eduCreditState.q = ecQ.value; scheduleEcQDraw(); });
  ecQ.oninput = (e) => {
    eduCreditState.q = e.target.value;
    if (ecQComposing) return;
    scheduleEcQDraw();
  };
  $('#ecExport')?.addEventListener('click', () => exportEduCredit(items));
  if (!canEdit) return;

  let analyzed = null;
  $('#ecAnalyze').onclick = async () => {
    const er = $('#ecErr'); er.hidden = true; $('#ecSave').hidden = true;
    const fTracker = $('#ecTracker').files[0], fLog = $('#ecCourseLog').files[0];
    if (!fTracker) { er.textContent = '請選擇積分統計追蹤表.xlsx'; er.hidden = false; return; }
    const btn = $('#ecAnalyze'); btn.disabled = true;
    try {
      const tracker = await parseEduTrackerFile(fTracker);
      if (tracker.missingHeaders.length) { er.textContent = `找不到欄位：${tracker.missingHeaders.join('、')}，請確認匯出格式是否正確`; er.hidden = false; return; }
      let nonconform = { nonconformByNid: new Map(), total: 0, skipped: 0, missingHeaders: [] };
      if (fLog) {
        nonconform = await parseEduCourseLogFile(fLog);
        if (nonconform.missingHeaders.length) { er.textContent = `找不到欄位：${nonconform.missingHeaders.join('、')}，請確認匯出格式是否正確`; er.hidden = false; return; }
      }
      const items2 = buildEduCreditItems(tracker.items, nonconform.nonconformByNid);
      const failCount = items2.filter((it) => it.audit_fail).length;
      const ncCount = items2.reduce((a, it) => a + it.nonconform_count, 0);
      analyzed = { items: items2, fileNames: { tracker: fTracker.name, courseLog: fLog ? fLog.name : null } };
      $('#ecPreview').innerHTML = `<div class="card small" style="margin-top:8px">
        共 ${items2.length} 人（略過 ${tracker.skipped} 筆缺姓名/身分證字號的列）。
        其中 <strong style="color:var(--bad)">${failCount}</strong> 人未通過稽核。
        ${fLog ? `課程紀錄共 ${nonconform.total} 筆（略過 ${nonconform.skipped}），抓到 ${ncCount} 筆不符合紀錄。` : '（本次未上傳課程紀錄表，不會有不符合警示。）'}
      </div>`;
      $('#ecSave').hidden = false;
    } catch (e) { er.textContent = e.message; er.hidden = false; }
    finally { btn.disabled = false; }
  };
  $('#ecSave').onclick = async () => {
    if (!analyzed) return;
    const btn = $('#ecSave'); btn.disabled = true;
    if (!await confirmBox(`確認將這份稽核名單儲存？會覆蓋目前系統上的名單。`)) { btn.disabled = false; return; }
    try {
      await saveEduCredit(analyzed.items, analyzed.fileNames);
      toast('已儲存');
      drawEduCredit(box);
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };

  let analyzed2 = null;
  $('#ecAnalyze2').onclick = async () => {
    const er = $('#ecErr2'); er.hidden = true; $('#ecSave2').hidden = true;
    const fLog = $('#ecCourseLog2').files[0];
    if (!fLog) { er.textContent = '請選擇機構人員教育訓練積分表'; er.hidden = false; return; }
    const btn = $('#ecAnalyze2'); btn.disabled = true;
    try {
      const log = await parseEduCourseLogFull(fLog);
      if (log.missingHeaders.length) { er.textContent = `找不到欄位：${log.missingHeaders.join('、')}，請確認匯出格式是否正確`; er.hidden = false; return; }
      const [caregivers, existingByNid] = await Promise.all([db.all('caregivers', {}), fetchEduCourseMap()]);
      const mergedByNid = mergeEduCourseMap(existingByNid, log.rows);
      const { ready, needsSetup } = buildEduCreditItemsFromLog(caregivers, mergedByNid);
      const failCount = ready.filter((it) => it.audit_fail).length;
      const ncCount = ready.reduce((a, it) => a + it.nonconform_count, 0);
      const newCourseCount = log.rows.filter((r) => !(existingByNid.get(r.national_id) || []).some((c) => c.course_date_raw === r.course_date_raw && c.course_name === r.course_name)).length;
      analyzed2 = { items: ready, courseRows: log.rows, fileNames: { tracker: null, courseLog: fLog.name } };
      $('#ecPreview2').innerHTML = `<div class="card small" style="margin-top:8px">
        這次檔案共 ${log.total} 筆課程（略過 ${log.skipped} 筆缺身分證字號/課程名稱/積分的列），其中 ${newCourseCount} 筆是新的、會疊加進累積課程紀錄裡（跟已存的重複會覆蓋成這次的值，不會算兩次）。
        在職居服員共 ${ready.length} 人算出結果，其中 <strong style="color:var(--bad)">${failCount}</strong> 人未通過稽核；${ncCount} 筆不符合紀錄。
        ${needsSetup.length ? `<br><span style="color:var(--bad)">${needsSetup.length} 人因為「管理 → 居服員」還沒設定身分證字號或小卡效期起/迄，這次不會列入：${needsSetup.map((c) => esc(c.name)).join('、')}</span>` : ''}
      </div>`;
      $('#ecSave2').hidden = false;
    } catch (e) { er.textContent = e.message; er.hidden = false; }
    finally { btn.disabled = false; }
  };
  $('#ecSave2').onclick = async () => {
    if (!analyzed2) return;
    const btn = $('#ecSave2'); btn.disabled = true;
    if (!await confirmBox(`確認將這次課程疊加進累積紀錄，並更新稽核名單？`)) { btn.disabled = false; return; }
    try {
      await upsertEduCourseRows(analyzed2.courseRows);
      await saveEduCredit(analyzed2.items, analyzed2.fileNames);
      toast('已儲存');
      drawEduCredit(box);
    } catch (e) { toast(e.message, true); btn.disabled = false; }
  };
  }
}

/* ================= 個案比對（RK 匯入） ================= */
const RK_COLS = {
  case_no: '案號', welfare_case_no: '衛福案號', name: '姓名', national_id: '身分證字號',
  lead_supervisor: '主責督導', lead_caregiver: '主責居服員', status: '目前狀態',
  case_source: '個案來源', category: '分類',
  city: '個案居住縣市', district: '鄉鎮區__2', address: '個案居住地址',
  service_start_date: '服務開始時間',
};
// 選填欄位：缺少不擋匯入（優雅降級），只在預覽畫面提醒。
const RK_OPTIONAL_COLS = { pause_date: '暫停日期', end_date: '結案日期' };
function toISODate(v) {
  if (v instanceof Date && !isNaN(v)) return `${v.getFullYear()}-${String(v.getMonth() + 1).padStart(2, '0')}-${String(v.getDate()).padStart(2, '0')}`;
  if (typeof v === 'string') { const m = v.match(/(\d{4})[/\-.](\d{1,2})[/\-.](\d{1,2})/); if (m) return `${m[1]}-${m[2].padStart(2, '0')}-${m[3].padStart(2, '0')}`; }
  return null;
}

async function parseRkFile(file, cols = RK_COLS) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const ws = wb.Sheets[wb.SheetNames[0]];
  const aoa = XLSX.utils.sheet_to_json(ws, { header: 1 });
  const headerRow = aoa[2] || [];
  const seen = {};
  const headers = headerRow.map((h) => {
    const base = (h === undefined || h === null || h === '') ? '(空)' : String(h).trim();
    seen[base] = (seen[base] || 0) + 1;
    return seen[base] > 1 ? `${base}__${seen[base]}` : base;
  });
  const missingHeaders = Object.values(cols).filter((header) => !headers.includes(header));
  const foundOptional = Object.entries(RK_OPTIONAL_COLS).filter(([, h]) => headers.includes(h)).map(([k]) => k);
  const missingOptionalHeaders = Object.entries(RK_OPTIONAL_COLS).filter(([, h]) => !headers.includes(h)).map(([, h]) => h);
  const dataRows = aoa.slice(3).filter((row) => row.some((c) => c !== undefined && c !== '' && c !== null));
  const pickedHeaders = new Set([...Object.values(cols), ...foundOptional.map((k) => RK_OPTIONAL_COLS[k])]);
  const picked = dataRows.map((row) => {
    const obj = {}; headers.forEach((h, i) => { obj[h] = row[i]; });
    const out = {};
    for (const [key, header] of Object.entries(cols)) out[key] = obj[header] ?? null;
    for (const key of foundOptional) out[key] = toISODate(obj[RK_OPTIONAL_COLS[key]]);
    out.service_start_date = toISODate(out.service_start_date);
    out.name = out.name ? String(out.name).trim() : null;
    out.case_no = out.case_no ? String(out.case_no).trim() : null;
    const raw = {};
    headers.forEach((h) => { if (!pickedHeaders.has(h)) raw[h] = obj[h]; });
    out.raw = raw;
    return out;
  });
  const usable = picked.filter((r) => r.case_no);
  return { total: picked.length, usable, skipped: picked.length - usable.length, missingHeaders, missingOptionalHeaders };
}

/* ---- 個案清單（常態恆存的個案主檔，跟上面「個案比對」用的月快照欄位一樣，多一欄 A單位名稱） ---- */
const CASE_ROSTER_COLS = { ...RK_COLS, unit_name: 'A單位名稱' };
const parseCaseRosterFile = (file) => parseRkFile(file, CASE_ROSTER_COLS);

/* ---- 訪視紀錄總表（家電訪稽核用，跟個案總表是不同的匯出檔、不同的標頭列位置） ---- */
const RK_VISIT_COLS = {
  fill_date: '填表日期', visit_date: '訪視日期', name: '個案姓名',
  national_id: '身份證字號', // 注意：份，不是分（個案總表的欄位叫「身分證字號」，兩邊用字不同）
  visit_category: '訪視', service_staff: '服務員', location: '地點', mode: '方式',
  target: '對象', content: '訪視內容', follow_up: '追蹤處理', signer: '簽名',
  review_date: '核閱日期', reviewer: '核閱人', review_status: '核閱',
};

async function parseVisitLogFile(file) {
  const XLSX = await import('https://cdn.sheetjs.com/xlsx-0.20.3/package/xlsx.mjs');
  const buf = await file.arrayBuffer();
  const wb = XLSX.read(buf, { type: 'array', cellDates: true });
  const wsName = wb.SheetNames.includes('訪視總表') ? '訪視總表' : wb.SheetNames[0];
  const aoa = XLSX.utils.sheet_to_json(wb.Sheets[wsName], { header: 1 });
  const headerRow = aoa[1] || []; // 標頭在第 2 列（0-index row 1），比個案總表早一列
  const seen = {};
  const headers = headerRow.map((h) => {
    const base = (h === undefined || h === null || h === '') ? '(空)' : String(h).trim();
    seen[base] = (seen[base] || 0) + 1;
    return seen[base] > 1 ? `${base}__${seen[base]}` : base;
  });
  const missingHeaders = Object.values(RK_VISIT_COLS).filter((header) => !headers.includes(header));
  const dataRows = aoa.slice(2).filter((row) => row.some((c) => c !== undefined && c !== '' && c !== null));
  const pickedHeaders = new Set(Object.values(RK_VISIT_COLS));
  const picked = dataRows.map((row) => {
    const obj = {}; headers.forEach((h, i) => { obj[h] = row[i]; });
    const out = {};
    for (const [key, header] of Object.entries(RK_VISIT_COLS)) out[key] = obj[header] ?? null;
    out.fill_date = toISODate(out.fill_date);
    out.visit_date = toISODate(out.visit_date);
    out.review_date = toISODate(out.review_date);
    out.national_id = out.national_id ? String(out.national_id).trim() : null;
    out.name = out.name ? String(out.name).trim() : null;
    const modeStr = String(out.mode || '');
    out.is_home_visit = modeStr.includes('家訪');
    out.is_phone_visit = modeStr.includes('電訪');
    out.content = out.content ? String(out.content) : null;
    out.signer = out.signer ? String(out.signer).trim() : null;
    const raw = {};
    headers.forEach((h) => { if (!pickedHeaders.has(h)) raw[h] = obj[h]; });
    out.raw = raw;
    return out;
  });
  const usable = picked.filter((r) => r.national_id && r.visit_date);
  const monthsCovered = [...new Set(usable.map((r) => r.visit_date.slice(0, 7)))].sort();
  return { total: picked.length, usable, skipped: picked.length - usable.length, missingHeaders, monthsCovered };
}

/* ---- 家電訪稽核：月份小工具、匯入批次的「同月取最新一批」解析、稽核演算法 ---- */
const monthOf = (d) => (d ? String(d).slice(0, 7) : null);
function monthAdd(mkey, n) {
  const [y, m] = mkey.split('-').map(Number);
  const total = y * 12 + (m - 1) + n;
  const y2 = Math.floor(total / 12), m2 = total % 12;
  return `${String(y2).padStart(4, '0')}-${String(m2 + 1).padStart(2, '0')}`;
}
function monthRange(start, end) {
  const out = []; let cur = start;
  while (cur <= end) { out.push(cur); cur = monthAdd(cur, 1); }
  return out;
}

// resolveEffectiveVisitRecords／auditCases 只會用到這幾個欄位；content（內容全文）、
// service_staff、signer 等其他欄位完全沒用到，卻佔了 rk_visits 絕大部分的資料量
// （訪視內容常常上百字），抓取時用這份清單限制欄位，大幅縮小下載量。
const RK_VISITS_AUDIT_FIELDS = 'import_id,national_id,name,visit_date,visit_month,content_length,is_phone_visit,is_home_visit';

// 哪個月份該用哪一批匯入的訪視紀錄：依匯入時間排序，每個月份歸屬給涵蓋
// 該月份的「最新」一批（append-only 設計，不做刪除，見 sql/07_visit_audit.sql 說明）。
function resolveEffectiveVisitRecords(visits, batches) {
  const sorted = [...batches].sort((a, b) => new Date(b.imported_at) - new Date(a.imported_at));
  const monthOwner = new Map();
  for (const b of sorted) {
    for (const m of (b.months_covered || [])) {
      if (!monthOwner.has(m)) monthOwner.set(m, b.id);
    }
  }
  return visits.filter((v) => monthOwner.get(v.visit_month) === v.import_id);
}

// 家電訪稽核結果的共用快取（見 sql/25_visit_audit_cache.sql）：訪視紀錄一天只會
// 同步一次（或主任手動匯入時才變），同一天不管誰、開幾次頁面，算出來的結果都
// 一樣，不用每次都重抓全部 rk_visits、重算一次——改成先比對「這次的輸入特徵」
// 跟資料庫裡存的 signature 是否相同，一樣就直接用快取的算好結果，不一樣（有
// 新匯入訪視紀錄，或個案清單有異動——新增案件/案件結案等）才重算並寫回快取。
const VISIT_AUDIT_CACHE_ID = 1;
// signature 只需要「便宜就能算出來」的特徵，不需要完美：latestImport（最新一批
// 訪視紀錄匯入的 id+時間）涵蓋「有沒有新匯入訪視紀錄」；roster 筆數、結案筆數、
// 最大 id 涵蓋「個案清單有沒有新增/結案異動」。casesByNid 已經是個案清單本身
// 的資料，不用再額外查詢。
function computeAuditSignature(roster, visitBatches) {
  const latest = visitBatches[0];
  const closedCount = roster.filter((c) => c.status === '結案').length;
  const maxId = roster.reduce((m, c) => (c.id > m ? c.id : m), 0);
  return [latest?.id ?? 'none', latest?.imported_at ?? '', roster.length, closedCount, maxId].join('|');
}

async function getCachedOrComputeAudit(casesByNid, roster, visitBatches, todayMonth) {
  if (!visitBatches.length) return EMPTY_AUDIT;
  const signature = computeAuditSignature(roster, visitBatches);
  try {
    const rows = await db.all('visit_audit_cache', { id: `eq.${VISIT_AUDIT_CACHE_ID}`, select: 'signature,payload' });
    const cached = rows[0];
    if (cached && cached.signature === signature) {
      const p = cached.payload;
      return { results: new Map(p.results), logMinMonth: p.logMinMonth, logMaxMonth: p.logMaxMonth, excludedCount: p.excludedCount };
    }
  } catch { /* 快取表還沒建好，或讀取失敗，都直接往下重新計算，不擋畫面 */ }

  // 快取沒命中（第一次用、或輸入特徵變了）：照舊抓全部訪視紀錄、重算一次。
  const allVisits = await db.all('rk_visits', { select: RK_VISITS_AUDIT_FIELDS });
  const effective = resolveEffectiveVisitRecords(allVisits, visitBatches);
  const logMonths = effective.map((r) => r.visit_month);
  const asOfMonth = logMonths.length ? [...logMonths, todayMonth].reduce((a, b) => (a > b ? a : b)) : todayMonth;
  const audit = effective.length ? auditCases(casesByNid, effective, asOfMonth) : EMPTY_AUDIT;

  // 背景把算好的結果寫回共用快取，失敗也沒關係（下次還是會重算，不影響這次
  // 畫面顯示），不要讓寫入動作擋住使用者看結果。
  db.upsert('visit_audit_cache', {
    id: VISIT_AUDIT_CACHE_ID, signature,
    payload: { results: [...audit.results], logMinMonth: audit.logMinMonth, logMaxMonth: audit.logMaxMonth, excludedCount: audit.excludedCount },
    computed_at: new Date().toISOString(),
  }, 'id').catch(() => {});

  return audit;
}

// 忠實搬自 audit_engine.py 的 audit()：電訪每月、家訪每 3 個月（可提前、提前後
// 重新起算）各自獨立判定，內容需 >30 字才算合格，casesByNid（現在來自「個案清單」
// case_roster）是名單造冊標準。
//
// 同一人結案後重新開案（同一個身分證字號出現兩筆 case_roster，案號不同）時，
// 訪視紀錄（rk_visits）本身只有身分證字號、沒有案號，沒辦法直接知道一筆訪視
// 該算在哪一次服務期間名下。casesByNid 現在是「同一身分證字號底下的全部
// case_roster 列」陣列，這裡先依每一列的服務期間（service_start_date ~
// end_date，服務中/暫停視為持續到目前）切出時間窗，再把每一筆訪視紀錄依
// visit_month 分配到「服務期間包含這個月份」的那一列；找不到對應窗口的
// （理論上不該發生，資料缺漏或填錯時當保險）歸給服務期間起點離這個月份最近
// 的那一列。這樣舊的結案紀錄跟新開的案子才不會共用同一份「最近一次家訪/
// 電訪」，稽核結果依 case_roster 的列（c.id）分開計算、分開查詢，不再用身分
// 證字號去查（身分證字號在重新開案的情況下不是唯一的）。
function auditCases(rosterByNid, records, asOfMonth) {
  const logMonths = records.map((r) => r.visit_month);
  if (!logMonths.length) return { results: new Map(), logMinMonth: null, logMaxMonth: null, excludedCount: 0 };
  const logMinMonth = logMonths.reduce((a, b) => (a < b ? a : b));
  const logMaxRaw = logMonths.reduce((a, b) => (a > b ? a : b));
  const logMaxMonth = logMaxRaw < asOfMonth ? logMaxRaw : asOfMonth;

  const recordsByNid = new Map();
  for (const rec of records) {
    if (!recordsByNid.has(rec.national_id)) recordsByNid.set(rec.national_id, []);
    recordsByNid.get(rec.national_id).push(rec);
  }

  const rosterIds = new Set(rosterByNid.keys());
  const excludedCount = new Set(records.map((r) => r.national_id).filter((id) => !rosterIds.has(id))).size;

  // 單一（roster 列, 這一列分配到的訪視紀錄）配對，算出跟原本一模一樣的每月
  // 家訪/電訪狀態——這段邏輯完全沒改，只是從外層迴圈抽出來，每一筆 case_roster
  // 列各自呼叫一次，不再是整個身分證字號共用一份。
  const auditOneCase = (info, myRecords) => {
    // 結案當月不套用「內容字數要超過30字」的門檻：結案電訪/家訪本來就常常
    // 只是簡短寫「個案表示恢復良好，已無需居家服務，故予以結案」這類結案說明，
    // 字數門檻的設計初衷是過濾平時隨便填寫的訪視紀錄，不是要讓結案說明也被
    // 擋下來誤判成缺漏——只要結案當月確實有填寫紀錄，不論長短都算達標。
    const endMonth = info ? monthOf(info.end_date) : null;
    const statusNow = (info && info.status) || '';
    const isClosingMonth = statusNow === '結案' && endMonth;

    const phone = new Map(), home = new Map(), phoneBlank = new Set(), homeBlank = new Set();
    let recName = '';
    const trackLatest = (map, month, date) => {
      if (!date) { if (!map.has(month)) map.set(month, null); return; }
      const cur = map.get(month);
      if (cur == null || date > cur) map.set(month, date);
    };
    for (const rec of myRecords) {
      recName = rec.name || recName;
      const hasContent = (rec.content_length || 0) > 30 || (isClosingMonth && rec.visit_month === endMonth);
      if (rec.is_phone_visit) { if (hasContent) trackLatest(phone, rec.visit_month, rec.visit_date); else phoneBlank.add(rec.visit_month); }
      if (rec.is_home_visit) { if (hasContent) trackLatest(home, rec.visit_month, rec.visit_date); else homeBlank.add(rec.visit_month); }
    }

    const name = (info && info.name) || recName || '(未知姓名)';
    const owner = (info && info.lead_supervisor) || '⚠ 個案清單未列名';
    const caseStartMonth = info ? monthOf(info.service_start_date) : null;

    if (statusNow === '結案' && endMonth && endMonth < logMinMonth) return null;

    const preWindow = !!caseStartMonth && caseStartMonth < logMinMonth;
    const auditStart = caseStartMonth ? (caseStartMonth > logMinMonth ? caseStartMonth : logMinMonth) : logMinMonth;

    const caseEndMonth = (statusNow === '結案' && endMonth) ? (endMonth < logMaxMonth ? endMonth : logMaxMonth) : null;
    const effEnd = caseEndMonth || logMaxMonth;
    const months = effEnd < auditStart ? [] : monthRange(auditStart, effEnd);

    const monthStatus = {};
    let lastHomeMonth = null;
    for (const hm of home.keys()) { if (hm < auditStart && (lastHomeMonth === null || hm > lastHomeMonth)) lastHomeMonth = hm; }

    for (const m of months) {
      const homeDone = home.has(m);
      const phoneDone = phone.has(m);
      let homeState;
      if (homeDone) { homeState = '達標'; lastHomeMonth = m; }
      else if (lastHomeMonth === null) {
        homeState = preWindow ? '資料不足' : '缺漏(未收案家訪)';
      } else {
        // 到期當月先算「缺漏」（本月應辦但還沒做），要等到下個月還是沒紀錄才算
        // 「逾期」——跟 m >= dueMonth 直接判逾期不同，否則到期當月一到就立刻被
        // 算進逾期，跟「本月應辦」的認知對不起來（比照個督的 overdue/dueThisMonth 判法）。
        const dueMonth = monthAdd(lastHomeMonth, 3);
        homeState = m > dueMonth ? '逾期' : m === dueMonth ? '缺漏(待補家訪)' : '未到期';
      }
      const phoneState = phoneDone ? '達標' : '缺漏';
      monthStatus[m] = { 家訪: homeState, 電訪: phoneState, 家訪日期: home.get(m) || null, 電訪日期: phone.get(m) || null };
    }

    let nextDue;
    if (lastHomeMonth) nextDue = monthAdd(lastHomeMonth, 3);
    else if (preWindow) nextDue = '尚無訪視歷史';
    else nextDue = caseStartMonth || auditStart;

    const blankMonths = [
      ...months.filter((m) => phoneBlank.has(m) && !phone.has(m)),
      ...months.filter((m) => homeBlank.has(m) && !home.has(m)),
    ];

    const lastHomeDate = lastHomeMonth ? home.get(lastHomeMonth) : null;
    return {
      nationalId: info?.national_id, name, owner, caseNo: (info && info.case_no) || '',
      status: statusNow, inRoster: !!info,
      caseStartMonth: caseStartMonth || '未知', auditStart,
      preWindow, lastHomeMonth, lastHomeDate, nextDue,
      monthStatus, months, blankMonths, caseEndMonth,
    };
  };

  const results = new Map();
  for (const [nid, rows] of rosterByNid) {
    const myRecords = recordsByNid.get(nid) || [];
    if (rows.length === 1) {
      const r = auditOneCase(rows[0], myRecords);
      if (r) results.set(rows[0].id, r);
      continue;
    }
    // 同一人有多筆 case_roster（結案後重新開案）：先算出每一列的服務期間窗口，
    // 再把這個人的訪視紀錄依月份分配進對應的窗口，找不到窗口的就近分給服務
    // 起始月最接近的那一列（通常是還在服務中、最新的那筆）。
    const windows = rows.map((c) => {
      const start = monthOf(c.service_start_date) || logMinMonth;
      const end = (c.status === '結案' && c.end_date) ? monthOf(c.end_date) : logMaxMonth;
      return { c, start, end: end && end < start ? start : end };
    });
    // "YYYY-MM" 轉成總月數，方便算「離哪個窗口最近」的實際距離（localeCompare
    // 只會回傳 -1/0/1，不能拿來當距離用）。
    const monthNum = (mkey) => { const [y, m] = mkey.split('-').map(Number); return y * 12 + (m - 1); };
    const perRow = new Map(windows.map((w) => [w.c.id, []]));
    for (const rec of myRecords) {
      const inWindow = windows.find((w) => rec.visit_month >= w.start && rec.visit_month <= w.end);
      const chosen = inWindow || windows.reduce((best, w) => (!best || Math.abs(monthNum(w.start) - monthNum(rec.visit_month)) < Math.abs(monthNum(best.start) - monthNum(rec.visit_month)) ? w : best), null);
      if (chosen) perRow.get(chosen.c.id).push(rec);
    }
    for (const w of windows) {
      const r = auditOneCase(w.c, perRow.get(w.c.id) || []);
      if (r) results.set(w.c.id, r);
    }
  }
  return { results, logMinMonth, logMaxMonth, excludedCount };
}

let visitListState = { owner: '全部', month: '全部', type: '全部', sortDir: 'asc' };
const VISIT_DEFICIENCY_TYPES = ['電訪缺漏', '家訪缺漏', '家訪逾期'];

/* ================= 家電訪稽核（原本是「個案比對」裡的一個頁籤，拆成獨立頁面；
   「個案比對」其餘功能——手動上傳個案總表比對問案、疑似漏填/案號待確認——已經
   被每日自動同步＋「同步紀錄」頁面取代，見 sync/ 底下的自動化同步專案，故撤除，
   不用兩套機制同時維護。手動補上傳個案總表的功能仍保留在「個案清單」頁面。） ================= */
let visitAuditState = { sub: 'list' };
async function viewVisitAudit() {
  $('#main').innerHTML = `
  <div class="head"><div><h1>家電訪稽核</h1><div class="muted small" style="margin-top:4px">比對「個案清單」主檔與仁寶系統匯入的訪視紀錄，找出該家訪/電訪卻缺漏的個案。</div></div></div>
  <div class="filters">
    <div class="seg" role="group" aria-label="家電訪子頁籤">${[['list', '缺漏清單'], ['stats', '統計'], ['import', '匯入與批次']].map(([k, l]) => `<button type="button" data-ccvsub="${k}" class="${visitAuditState.sub === k ? 'on' : ''}">${l}</button>`).join('')}</div>
  </div>
  <div id="cc-visits-body"><p class="muted">載入中…</p></div>`;
  $$('[data-ccvsub]').forEach((b) => (b.onclick = () => {
    visitAuditState.sub = b.dataset.ccvsub;
    $$('[data-ccvsub]').forEach((x) => x.classList.toggle('on', x.dataset.ccvsub === visitAuditState.sub));
    drawCcVisits($('#cc-visits-body'));
  }));
  await drawCcVisits($('#cc-visits-body'));
}

// 稽核的個案名單改用「個案清單」（case_roster，常態恆存的主檔），不是每月快照——
// case_roster 現在由每日自動同步（sync/scripts/daily-sync-case-summary.js）持續
// 維護最新名單，不需要使用者再手動上傳。
// 「提前或延後辦理」說明不進 visit_audit_cache（會隨時被填寫更新，不像訪視紀錄
// 一天才變一次），任何頁面只要會顯示家電訪缺漏/逾期狀態，就都要呼叫這個函式重新
// 抓一份最新的蓋上去，不能只讀稽核快取——不然已說明的照樣會被當成還沒處理。
async function fetchVisitNotesMap() {
  try {
    const notes = await db.all('rk_visit_notes', {});
    return new Map(notes.map((n) => [visitExcuseKey(n.national_id, n.month, n.deficiency_type), n]));
  } catch { return new Map(); /* 說明表讀取失敗，視同沒有任何說明 */ }
}

async function loadVisitAudit() {
  const [roster, visitBatches] = await Promise.all([
    db.all('case_roster', {}),
    db.all('rk_visit_imports', { order: 'imported_at.desc' }),
  ]);
  if (!roster.length || !visitBatches.length) return null;
  // 同一身分證字號可能有多筆 case_roster（結案後重新開案），收集成陣列而不是
  // 直接覆蓋，不然舊案子會憑空消失、新舊案子的訪視紀錄也會混在一起算。
  const casesByNid = new Map();
  for (const c of roster) { if (!c.national_id) continue; if (!casesByNid.has(c.national_id)) casesByNid.set(c.national_id, []); casesByNid.get(c.national_id).push(c); }
  const todayMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  // 改用共用快取（見 sql/25_visit_audit_cache.sql）：同一天內大家開頁面看到的
  // 都是同一份算好的結果，不用每個人每次都重抓全部 rk_visits、重算一次。
  const [audit, notesMap] = await Promise.all([
    getCachedOrComputeAudit(casesByNid, roster, visitBatches, todayMonth),
    fetchVisitNotesMap(),
  ]);
  return { ...audit, notesMap };
}

// 比照個督的 off_schedule：缺漏/逾期那一筆如果填了原因並勾選「提前或延後辦理」，
// 就不列入缺漏/逾期統計，但畫面上仍標示說明（見 sql/28_rk_visit_notes_excused.sql）。
const VISIT_EXCUSE_PHRASES = [
  '個案/家屬要求改期', '個案臨時住院或外出就醫', '居服員排班調整順延',
  '督導排程／人力調整', '天候或交通因素延後', '提前訪視，提前完成',
];
// 缺漏清單「前次日期」：同一人、同一種類型（家訪／電訪）在這個缺漏月份之前
// 最近一次實際達標的訪視日期，方便居督一看就知道距離上次訪視多久，不用自己
// 再回頭翻逐月表格。r.months 由舊到新排序，往回找第一筆有日期的月份即可；
// 連 r.months 範圍內都沒有的話（缺漏剛好是稽核範圍最早幾個月），家訪再退回
// 稽核起點前的歷史基準 r.lastHomeDate（電訪沒有這種跨窗口基準可用，歷史上
// 本來就没有再往前一樣的資料）。
function prevVisitDateFor(r, m, type) {
  const kind = type === '電訪缺漏' ? '電訪日期' : '家訪日期';
  const idx = r.months.indexOf(m);
  for (let i = idx - 1; i >= 0; i--) {
    const d = r.monthStatus[r.months[i]]?.[kind];
    if (d) return d;
  }
  return kind === '家訪日期' ? (r.lastHomeDate || null) : null;
}
// 家訪「缺漏」有兩種來源（從沒收案家訪過 / 週期到期還沒補訪），畫面上都算「家訪缺漏」
// 這個類型，統一用這個判斷式，不要散落各處各寫一次條件式，以免漏改。
const isHomeDeficientState = (s) => s === '缺漏(未收案家訪)' || s === '缺漏(待補家訪)';
const visitExcuseKey = (nid, month, type) => `${nid}|${month}|${type}`;
function visitExcused(notesMap, nid, month, type) {
  const n = notesMap?.get(visitExcuseKey(nid, month, type));
  return n?.excused ? n : null;
}

async function drawCcVisits(box) {
  if (visitAuditState.sub === 'import') { drawVisitImport(box); return; }
  box.innerHTML = '<p class="muted">載入中…</p>';
  const audit = await loadVisitAudit();
  if (!audit) { box.innerHTML = '<div class="card empty">「個案清單」還沒有資料，或還沒有匯入過訪視紀錄總表。請先到「個案清單」頁面建立個案主檔，並在這裡的「匯入與批次」頁籤匯入訪視紀錄。</div>'; return; }
  if (!audit.results.size && !audit.logMinMonth) { box.innerHTML = '<div class="card empty">目前還沒有任何有效的訪視紀錄。</div>'; return; }
  const sub = box;
  if (visitAuditState.sub === 'stats') drawVisitStats(sub, audit);
  else await drawVisitList(sub, audit);
}

async function drawVisitList(box, audit) {
  const { results, notesMap } = audit;
  const allItems = [];
  for (const r of results.values()) {
    for (const m of r.months) {
      const st = r.monthStatus[m];
      if (st.電訪 === '缺漏') allItems.push({ r, m, type: '電訪缺漏' });
      if (isHomeDeficientState(st.家訪)) allItems.push({ r, m, type: '家訪缺漏' });
      else if (st.家訪 === '逾期') allItems.push({ r, m, type: '家訪逾期' });
    }
  }
  // 下拉選單改成直接帶入人員名單裡「實際會列管個案的人」，不要只從「目前有缺漏的
  // 項目」裡反推——不然剛好這個月沒有任何缺漏的督導會從選單裡消失，看起來像選單
  // 沒更新。用「有沒有設定區域」判斷，不是單純用 role：有些管理者（例如陳冠文、
  // 邱羿綺）身兼某個區域的督導工作、也會是案件的主責督導，role 是 admin 但一樣有
  // 列管個案；真正的總部主任/管理者（region 是空的）跟系統同步帳號、測試帳號則都
  // 沒有設定區域，正好排除掉。用 L.staff 本來就依角色/員編排好的順序，不用再額外排序。
  const owners = L.staff.filter((s) => s.active && s.role !== 'clerk' && s.region).map((s) => s.name);
  // 月份選單直接從目前有缺漏/逾期項目的月份反推即可——跟督導選單不同，這裡本來
  // 就只需要「有東西可以篩」的月份,不用擔心某個月沒資料就消失(消失正是對的)。
  const months = [...new Set(allItems.map((i) => i.m))].sort().reverse();
  const items = allItems
    .filter((i) => visitListState.owner === '全部' || i.r.owner === visitListState.owner)
    .filter((i) => visitListState.month === '全部' || i.m === visitListState.month)
    .filter((i) => visitListState.type === '全部' || i.type === visitListState.type);
  const dir = visitListState.sortDir === 'desc' ? -1 : 1;
  // 同類型（電訪缺漏／家訪缺漏／家訪逾期）放在一起，方便檢視；類型內部再依
  // 月份/督導/姓名排序，跟原本的排序邏輯一致。
  items.sort((a, b) => (VISIT_DEFICIENCY_TYPES.indexOf(a.type) - VISIT_DEFICIENCY_TYPES.indexOf(b.type))
    || dir * a.m.localeCompare(b.m) || a.r.owner.localeCompare(b.r.owner) || a.r.name.localeCompare(b.r.name));
  const sortArrow = visitListState.sortDir === 'desc' ? '▼' : '▲';
  // 標題上方的小計刻意排除已標記「提前或延後辦理」的筆數——這份清單仍保留每一筆
  // 曾經缺漏/逾期的歷史紀錄方便追蹤，但小計、各督導總覽、個案詳情、B7-2 報表都要
  // 一致地不把已說明的筆數算進「缺漏/逾期」。
  const activeCount = (t) => items.filter((i) => i.type === t && !visitExcused(notesMap, i.r.nationalId, i.m, i.type)).length;
  box.innerHTML = `
  <div class="muted small" style="margin-bottom:8px">電訪缺漏 ${activeCount('電訪缺漏')} 筆　家訪缺漏 ${activeCount('家訪缺漏')} 筆　家訪逾期 ${activeCount('家訪逾期')} 筆</div>
  <div class="card filters" style="margin-bottom:10px">
    <label class="inline-check">主責督導 <select id="vlOwner">${opt('全部', '全部', visitListState.owner)}${owners.map((o) => opt(o, o, visitListState.owner)).join('')}</select></label>
    <label class="inline-check">月份 <select id="vlMonth">${opt('全部', '全部', visitListState.month)}${months.map((m) => opt(m, fmtMonth(m), visitListState.month)).join('')}</select></label>
    <label class="inline-check">缺漏類型 <select id="vlType">${opt('全部', '全部', visitListState.type)}${VISIT_DEFICIENCY_TYPES.map((t) => opt(t, t, visitListState.type)).join('')}</select></label>
  </div>
  <div class="tbox"><table class="t"><thead><tr><th>主責督導</th><th>姓名</th><th id="th-vmonth" style="cursor:pointer;user-select:none" title="點擊排序">月份 <span class="small muted">${sortArrow}</span></th><th>缺漏類型</th><th>前次日期</th><th>原因說明／提前或延後辦理</th></tr></thead>
    <tbody>${items.map((it) => {
      const key = visitExcuseKey(it.r.nationalId, it.m, it.type);
      const n = notesMap.get(key);
      const excused = !!n?.excused;
      const prevDate = prevVisitDateFor(it.r, it.m, it.type);
      return `<tr${excused ? ' style="opacity:.7"' : ''}><td class="nowrap">${esc(it.r.owner)}</td><td class="nowrap">${esc(it.r.name)}</td><td class="nowrap">${fmtMonth(it.m)}</td>
        <td>${excused ? '<span class="chip">⇄ 已說明</span>' : `<span class="st ${it.type === '家訪逾期' ? 'r-拒絕' : 's-問案中'}">${it.type}</span>`}</td>
        <td class="nowrap">${prevDate ? fmtDate(prevDate) : '<span class="faint">無</span>'}</td>
        <td>
          <div style="display:flex;gap:4px;margin-bottom:4px">
            <input type="text" class="vnote" data-nid="${esc(it.r.nationalId)}" data-m="${it.m}" data-type="${esc(it.type)}" value="${esc(n?.note || '')}" placeholder="例：已電聯家屬確認" style="flex:1">
            <button type="button" class="btn small vsave">儲存</button>
          </div>
          <label class="inline-check small"${isAdmin() ? '' : ' title="僅管理者可以勾選"'}><input type="checkbox" class="vexcuse" data-nid="${esc(it.r.nationalId)}" data-m="${it.m}" data-type="${esc(it.type)}" ${excused ? 'checked' : ''} ${isAdmin() ? '' : 'disabled'}>提前或延後辦理（不列入缺漏/逾期，需填寫原因）</label>
          <div style="display:flex;flex-wrap:wrap;gap:4px;margin-top:4px">${VISIT_EXCUSE_PHRASES.map((p) => `<button type="button" class="btn small vphrase" data-phrase="${esc(p)}">${esc(p)}</button>`).join('')}</div>
        </td></tr>`;
    }).join('') || '<tr><td colspan="6" class="empty">目前沒有缺漏項目。</td></tr>'}</tbody></table></div>`;
  $('#vlOwner').onchange = (e) => { visitListState.owner = e.target.value; drawVisitList(box, audit); };
  $('#vlMonth').onchange = (e) => { visitListState.month = e.target.value; drawVisitList(box, audit); };
  $('#vlType').onchange = (e) => { visitListState.type = e.target.value; drawVisitList(box, audit); };
  $('#th-vmonth').onclick = () => { visitListState.sortDir = visitListState.sortDir === 'desc' ? 'asc' : 'desc'; drawVisitList(box, audit); };
  const saveNote = async (nid, m, type, patch) => {
    try {
      await db.upsert('rk_visit_notes', {
        national_id: nid, month: m, deficiency_type: type, updated_by_name: me.name, ...patch,
      }, 'national_id,month,deficiency_type');
      // 重畫清單用的是同一個 audit.notesMap，upsert 完要就地更新，不然畫面會用舊的
      // notesMap 重畫，看起來像沒存到勾選，要重新整理網頁才會顯示最新狀態。
      const key = visitExcuseKey(nid, m, type);
      notesMap.set(key, { ...(notesMap.get(key) || {}), national_id: nid, month: m, deficiency_type: type, updated_by_name: me.name, ...patch });
      toast('已儲存');
    } catch (e) { toast(e.message, true); }
  };
  // 原因說明改成按「儲存」才送出，不要用 blur 自動儲存——填寫時常會停頓一段
  // 時間才點別的地方觸發 blur，萬一這段閒置期間登入狀態已經逾時，自動儲存會
  // 無聲失敗，人員不會發現沒存到；改成明確按鈕，失敗也有 toast 提示。
  $$('.vnote').forEach((input) => {
    input.onkeydown = (e) => {
      if (e.key !== 'Enter') return;
      e.preventDefault();
      $('.vsave', input.closest('tr'))?.click();
    };
  });
  $$('.vsave').forEach((btn) => {
    btn.onclick = async () => {
      const input = $('.vnote', btn.closest('tr'));
      btn.disabled = true;
      await saveNote(input.dataset.nid, input.dataset.m, input.dataset.type, { note: input.value.trim() || null });
      btn.disabled = false;
    };
  });
  $$('.vexcuse').forEach((cb) => {
    cb.onchange = async () => {
      if (!isAdmin()) { cb.checked = !cb.checked; toast('僅管理者可以勾選「提前或延後辦理」', true); return; }
      const row = cb.closest('tr');
      const noteInput = $('.vnote', row);
      if (cb.checked && !noteInput.value.trim()) {
        cb.checked = false;
        toast('標記提前或延後辦理時，請先填寫原因', true);
        return;
      }
      await saveNote(cb.dataset.nid, cb.dataset.m, cb.dataset.type, { excused: cb.checked, note: noteInput.value.trim() || null });
      drawVisitList(box, audit);
    };
  });
  $$('.vphrase').forEach((btn) => {
    btn.onclick = async () => {
      const row = btn.closest('tr');
      const noteInput = $('.vnote', row);
      const cb = $('.vexcuse', row);
      noteInput.value = noteInput.value.trim() ? `${noteInput.value.trim()}；${btn.dataset.phrase}` : btn.dataset.phrase;
      if (isAdmin()) {
        cb.checked = true;
        await saveNote(cb.dataset.nid, cb.dataset.m, cb.dataset.type, { excused: true, note: noteInput.value.trim() });
      } else {
        await saveNote(cb.dataset.nid, cb.dataset.m, cb.dataset.type, { note: noteInput.value.trim() });
      }
      drawVisitList(box, audit);
    };
  });
}

let visitStatsState = { month: '全部' };
function drawVisitStats(box, audit) {
  const { results, notesMap } = audit;
  const agg = new Map();
  const allMonthsSet = new Set();
  for (const r of results.values()) {
    if (!agg.has(r.owner)) agg.set(r.owner, { cases: 0, phoneMissing: 0, homeMissing: 0, homeOverdue: 0, unlisted: 0, byMonth: new Map() });
    const a = agg.get(r.owner);
    a.cases++;
    if (!r.inRoster) a.unlisted++;
    for (const m of r.months) {
      allMonthsSet.add(m);
      const st = r.monthStatus[m];
      const cell = a.byMonth.get(m) || { home: 0, phone: 0, homeItems: [], phoneItems: [] };
      // homeItems/phoneItems：記住這一格是哪些個案造成的，點數字可以列出名單，不用再去
      // 「缺漏清單」頁籤自己找哪個督導哪個月份。家訪缺漏跟逾期都算進「家訪」這一欄（跟
      // 上面小計表的邏輯一致），但個別項目的 type 還是分開記，名單裡看得出是哪一種。已標記
      // 「提前或延後辦理」的筆數不計入（跟「缺漏清單」頁籤的小計邏輯一致）。
      if (st.電訪 === '缺漏' && !visitExcused(notesMap, r.nationalId, m, '電訪缺漏')) { a.phoneMissing++; cell.phone++; cell.phoneItems.push({ nid: r.nationalId, name: r.name, caseNo: r.caseNo, type: '電訪缺漏' }); }
      if (isHomeDeficientState(st.家訪) && !visitExcused(notesMap, r.nationalId, m, '家訪缺漏')) { a.homeMissing++; cell.home++; cell.homeItems.push({ nid: r.nationalId, name: r.name, caseNo: r.caseNo, type: '家訪缺漏' }); }
      else if (st.家訪 === '逾期' && !visitExcused(notesMap, r.nationalId, m, '家訪逾期')) { a.homeOverdue++; cell.home++; cell.homeItems.push({ nid: r.nationalId, name: r.name, caseNo: r.caseNo, type: '家訪逾期' }); }
      if (cell.home || cell.phone) a.byMonth.set(m, cell);
    }
  }
  const owners = [...agg.keys()].sort();
  // 每個居督每年每月的缺漏情形：每月初核對上個月的狀況時，直接從這張表看哪個督導哪個月家訪、電訪各缺漏幾筆。
  // 家訪、電訪分開呈現（不加總），跟個案詳情視窗的逐月表格邏輯一致。選定特定月份時只顯示
  // 那一個月，不用每次核對都要橫向捲動整年份。
  const allMonthsFull = [...allMonthsSet].sort();
  const allMonths = visitStatsState.month === '全部' ? allMonthsFull : allMonthsFull.filter((m) => m === visitStatsState.month);
  box.innerHTML = `
  <div class="tbox" style="margin-bottom:16px"><table class="t"><thead><tr><th>主責督導</th><th class="num">列管個案數</th><th class="num">電訪缺漏筆數</th><th class="num">家訪缺漏筆數</th><th class="num">家訪逾期筆數</th><th class="num">個案清單未列名</th></tr></thead>
    <tbody>${owners.map((o) => { const a = agg.get(o); return `<tr><td>${esc(o)}</td><td class="num">${a.cases}</td><td class="num">${a.phoneMissing}</td><td class="num">${a.homeMissing}</td><td class="num">${a.homeOverdue}</td><td class="num">${a.unlisted}</td></tr>`; }).join('') || '<tr><td colspan="6" class="empty">無資料</td></tr>'}</tbody></table></div>
  <div class="card filters" style="margin-bottom:0;border-bottom-left-radius:0;border-bottom-right-radius:0;justify-content:space-between">
    <span class="small muted">各督導每月缺漏情形（家訪缺漏／逾期、電訪缺漏分開呈現），方便每月初核對上個月狀況；點數字可以看名單</span>
    <label class="inline-check">月份 <select id="vsMonth">${opt('全部', '全部', visitStatsState.month)}${allMonthsFull.map((m) => opt(m, fmtMonth(m), visitStatsState.month)).join('')}</select></label>
  </div>
  <div class="tbox" style="border-top:none;border-top-left-radius:0;border-top-right-radius:0"><table class="t"><thead>
    <tr><th rowspan="2" style="vertical-align:bottom;font-size:14px">督導</th>${allMonths.map((m) => `<th colspan="2" class="num" style="text-align:center;font-size:14px">${fmtMonth(m)}</th>`).join('')}</tr>
    <tr>${allMonths.map(() => '<th class="num" style="text-align:center;font-size:14px">家訪</th><th class="num" style="text-align:center;font-size:14px">電訪</th>').join('')}</tr>
  </thead>
    <tbody>${owners.map((o) => {
      const a = agg.get(o);
      return `<tr><td class="nowrap" style="font-size:15px">${esc(o)}</td>${allMonths.map((m) => {
        const cell = a.byMonth.get(m);
        const home = cell?.home || 0, phone = cell?.phone || 0;
        const homeCell = home ? `<button type="button" class="link" data-vsowner="${esc(o)}" data-vsmonth="${m}" data-vskind="home" style="color:var(--bad);font-weight:700;font-size:15px">${home}</button>` : '0';
        const phoneCell = phone ? `<button type="button" class="link" data-vsowner="${esc(o)}" data-vsmonth="${m}" data-vskind="phone" style="color:var(--bad);font-weight:700;font-size:15px">${phone}</button>` : '0';
        return `<td class="num" style="text-align:center;font-size:15px;padding:14px 16px">${homeCell}</td><td class="num" style="text-align:center;font-size:15px;padding:14px 16px">${phoneCell}</td>`;
      }).join('')}</tr>`;
    }).join('') || `<tr><td colspan="${allMonths.length * 2 + 1}" class="empty">無資料</td></tr>`}</tbody></table></div>`;
  $('#vsMonth').onchange = (e) => { visitStatsState.month = e.target.value; drawVisitStats(box, audit); };
  $$('[data-vsowner]').forEach((btn) => (btn.onclick = async () => {
    const { vsowner, vsmonth, vskind } = btn.dataset;
    const cell = agg.get(vsowner)?.byMonth.get(vsmonth);
    const items = (vskind === 'home' ? cell?.homeItems : cell?.phoneItems) || [];
    let notes = [];
    try { notes = await db.all('rk_visit_notes', {}); } catch (e) { /* 名單本身還是看得到，原因說明載入失敗就先留空 */ }
    const noteMap = new Map(notes.map((n) => [`${n.national_id}|${n.month}|${n.deficiency_type}`, n]));
    modal(`<h2>${esc(vsowner)}　${fmtMonth(vsmonth)}　${vskind === 'home' ? '家訪缺漏／逾期' : '電訪缺漏'}名單（${items.length}）</h2>
      <div class="tbox" style="margin-top:10px"><table class="t"><thead><tr><th>姓名</th><th>案號</th><th>類型</th><th>原因說明</th></tr></thead>
      <tbody>${items.map((it) => {
        const n = noteMap.get(`${it.nid}|${vsmonth}|${it.type}`);
        return `<tr><td class="nowrap">${esc(it.name)}</td><td class="nowrap">${esc(it.caseNo || '')}</td><td><span class="st ${it.type === '家訪逾期' ? 'r-拒絕' : 's-問案中'}">${esc(it.type)}</span></td><td>${esc(n?.note || '')}</td></tr>`;
      }).join('') || '<tr><td colspan="4" class="empty">無資料</td></tr>'}</tbody></table></div>
      <div class="acts"><button type="button" class="btn" data-no>關閉</button></div>`,
    (m, close) => { $('[data-no]', m).onclick = close; });
  }));
}

function drawVisitImport(box) {
  box.innerHTML = `
  ${isDirector() ? `<div class="card stack" style="margin-bottom:16px">
    <label class="f">匯入標籤（例：115年10月）<input type="text" id="vPeriod" placeholder="115年10月"></label>
    <label class="f">選擇仁寶系統匯出的訪視紀錄總表<input type="file" id="vFile" accept=".xlsx,.xls"></label>
    <p class="small muted" style="margin:0">只有主任與管理者能匯入訪視紀錄總表；在職人員都能查看儀表板與統計。</p>
    <p class="err-text" id="verr" hidden></p>
    <div id="vPreview"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button type="button" class="btn" id="vAnalyze">分析檔案</button>
      <button type="button" class="btn primary" id="vImport" hidden>確認匯入</button>
    </div>
  </div>` : '<p class="muted small" style="margin-bottom:16px">匯入訪視紀錄總表限主任與管理者操作。</p>'}
  <div id="v-history"><p class="muted">載入中…</p></div>`;
  if (isDirector()) {
    let parsed = null;
    $('#vAnalyze').onclick = async () => {
      const f = $('#vFile').files[0];
      const er = $('#verr'); er.hidden = true; $('#vImport').hidden = true;
      if (!f) { er.textContent = '請先選擇檔案'; er.hidden = false; return; }
      const btn = $('#vAnalyze'); btn.disabled = true;
      try {
        parsed = await parseVisitLogFile(f);
        if (parsed.missingHeaders.length) {
          er.textContent = `找不到欄位：${parsed.missingHeaders.join('、')}，請確認匯出格式是否正確`;
          er.hidden = false;
        } else {
          $('#vPreview').innerHTML = `<div class="card small" style="margin-top:8px">
            共 ${parsed.total} 筆，可匯入 ${parsed.usable.length} 筆，略過 ${parsed.skipped} 筆（缺身分證字號或訪視日期）。涵蓋月份：${esc(parsed.monthsCovered.map(fmtMonth).join('、') || '—')}
          </div>`;
          $('#vImport').hidden = false;
        }
      } catch (e) { er.textContent = e.message; er.hidden = false; }
      btn.disabled = false;
    };
    $('#vImport').onclick = async () => {
      const period = $('#vPeriod').value.trim();
      const er = $('#verr'); er.hidden = true;
      if (!parsed) return;
      if (!period) { er.textContent = '請填寫匯入標籤'; er.hidden = false; return; }
      const btn = $('#vImport'); btn.disabled = true;
      try {
        const batch = await db.insert('rk_visit_imports', {
          imported_by_name: me.name, file_name: $('#vFile').files[0]?.name || null,
          period, months_covered: parsed.monthsCovered, row_count: parsed.usable.length, skipped_count: parsed.skipped,
        });
        const chunkSize = 400;
        for (let i = 0; i < parsed.usable.length; i += chunkSize) {
          const chunk = parsed.usable.slice(i, i + chunkSize).map((r) => ({ ...r, import_id: batch.id }));
          await db.insertMany('rk_visits', chunk);
          toast(`已匯入 ${Math.min(i + chunkSize, parsed.usable.length)} / ${parsed.usable.length} 筆`);
        }
        toast('匯入完成'); visitAuditState.sub = 'list'; viewVisitAudit();
      } catch (e) { er.textContent = e.message; er.hidden = false; btn.disabled = false; }
    };
  }
  drawVisitImportHistory($('#v-history'));
}

async function drawVisitImportHistory(box) {
  const rows = await db.all('rk_visit_imports', { order: 'imported_at.desc' });
  box.innerHTML = `<div class="tbox"><table class="t"><thead><tr><th>匯入時間</th><th>標籤</th><th>匯入者</th><th>檔名</th><th>涵蓋月份</th><th class="num">筆數</th><th class="num">略過</th><th></th></tr></thead>
    <tbody>${rows.map((r) => `<tr><td>${fmtTime(r.imported_at)}</td><td>${esc(r.period || '')}</td><td>${esc(r.imported_by_name || '')}</td><td class="small muted">${esc(r.file_name || '')}</td><td class="small">${esc((r.months_covered || []).map(fmtMonth).join('、'))}</td><td class="num">${r.row_count}</td><td class="num">${r.skipped_count}</td><td>${isDirector() ? `<button type="button" class="link" style="color:var(--bad)" data-vdel="${r.id}">刪除</button>` : ''}</td></tr>`).join('') || '<tr><td colspan="8" class="empty">還沒有匯入紀錄</td></tr>'}</tbody></table></div>`;
  $$('[data-vdel]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('確定要刪除這批訪視紀錄嗎？無法復原。', '刪除', true))) return;
    try { await db.remove('rk_visit_imports', Number(b.dataset.vdel)); toast('已刪除'); viewVisitAudit(); } catch (e) { toast(e.message, true); }
  }));
}

/* ================= 個案清單（常態恆存的個案主檔） ================= */
// 同一機構常常有好幾種全名寫法（例如多一個「(A)」），全名完全比對優先；比對不到的話，
// 看 A單位名稱裡有沒有包含「轉介單位」裡啟用中的某個名稱，有的話直接套用那個短名稱當
// 縮寫——不用另外維護一份關鍵字清單，轉介單位名稱本身就是短、乾淨的版本。比對依名稱字數
// 由長到短檢查，比較具體（字數多）的名稱優先命中，避免被字數少、涵蓋範圍太廣的名稱誤比對。
function makeUnitLabelResolver(abbrs, referralUnits) {
  const exact = new Map(abbrs.filter((a) => a.abbr).map((a) => [a.full_name, a.abbr]));
  const keywords = referralUnits.filter((u) => u.active && u.name).map((u) => u.name).sort((a, b) => b.length - a.length);
  return (unitName) => {
    if (!unitName) return unitName;
    if (exact.has(unitName)) return exact.get(unitName);
    const hit = keywords.find((k) => unitName.includes(k));
    return hit || unitName;
  };
}

// 拆成兩階段：base（個案清單本身＋小表，約1.5秒）先抓先畫，讓使用者不用等到全部訪視紀錄
// 抓完就能先看清單、搜尋、點案件；稽核結果（要抓全部 rk_visits，約5秒）在背景另外抓，
// 算完後才補上最近一次家訪/下次應家訪/缺漏等需要稽核才能算出來的欄位，不擋住第一次畫面。
const EMPTY_AUDIT = { results: new Map(), logMinMonth: null, logMaxMonth: null, excludedCount: 0, notesMap: new Map() };

// 「簽約數」統一來源：問案功能裡成案且已填簽約日的紀錄，依「主責督導姓名＋簽約月份」
// 分組（用姓名當 key 不是 staff_id，因為要涵蓋已離職、roster 裡已經找不到對應 staff_id
// 的督導姓名）。個案清單（當月簽約數 hover）跟統計／每月個案數統計（簽約數歷史表格）
// 共用這份資料，避免兩個頁面各自查一次 inquiries、邏輯分岔。
async function loadSignedHistory() {
  const rows = await db.all('inquiries', { status: 'eq.成案', select: 'lead_staff_id,contract_date,client_name,case_no' });
  const signedByNameMonth = new Map();
  // 姓名→staff 資料（含離職），拿到職/離職日跟區域用，判斷某督導在某個月份
  // 算不算在職、屬於哪個區域。同一個名字第一次出現的 staff 紀錄為準。
  const signedStaffInfo = {};
  for (const r of rows) {
    if (!r.lead_staff_id || !r.contract_date) continue;
    const s = L.staffById[r.lead_staff_id];
    const name = s?.name;
    if (!name) continue;
    if (!signedStaffInfo[name]) signedStaffInfo[name] = s;
    const key = `${name}|${r.contract_date.slice(0, 7)}`;
    if (!signedByNameMonth.has(key)) signedByNameMonth.set(key, []);
    signedByNameMonth.get(key).push(r);
  }
  const signedStaffNames = [...new Set([...signedByNameMonth.keys()].map((k) => k.slice(0, k.lastIndexOf('|'))))].sort();
  return { signedByNameMonth, signedStaffNames, signedStaffInfo };
}

async function loadCaseRosterBase() {
  const [roster, visitBatches, abbrs, signedHistory] = await Promise.all([
    db.all('case_roster', {}),
    db.all('rk_visit_imports', { order: 'imported_at.desc' }),
    db.all('unit_abbrs', {}),
    loadSignedHistory(),
  ]);
  // 同一身分證字號可能有多筆 case_roster（結案後重新開案），收集成陣列而不是
  // 直接覆蓋，見 auditCases() 開頭的說明。
  const casesByNid = new Map();
  for (const c of roster) { if (!c.national_id) continue; if (!casesByNid.has(c.national_id)) casesByNid.set(c.national_id, []); casesByNid.get(c.national_id).push(c); }
  const unitLabel = makeUnitLabelResolver(abbrs, L.units);
  const todayMonth = `${new Date().getFullYear()}-${String(new Date().getMonth() + 1).padStart(2, '0')}`;
  const latestVisitImportAt = visitBatches[0]?.imported_at || null;
  // 「當月簽約數」：從共用的簽約歷史資料裡只挑本月那幾筆，同時留著 client_name/case_no
  // 給數字 hover 顯示是哪幾案。
  const newCaseCountByName = {};
  const newCaseDetailsByName = {};
  for (const name of signedHistory.signedStaffNames) {
    const items = signedHistory.signedByNameMonth.get(`${name}|${todayMonth}`);
    if (items?.length) { newCaseCountByName[name] = items.length; newCaseDetailsByName[name] = items; }
  }
  return { roster, casesByNid, unitLabel, latestVisitImportAt, newCaseCountByName, newCaseDetailsByName, visitBatches, todayMonth };
}

async function loadCaseAudit(base) {
  const { casesByNid, roster, visitBatches, todayMonth } = base;
  // 改用共用快取（見 sql/25_visit_audit_cache.sql），理由同 loadVisitAudit()。
  // notesMap 一定要跟著補上，不然這個頁面的「家訪逾期／本月電訪缺漏」統計跟
  // 個案列表都不會排除已標記「提前或延後辦理」的筆數。
  const [audit, notesMap] = await Promise.all([
    getCachedOrComputeAudit(casesByNid, roster, visitBatches, todayMonth),
    fetchVisitNotesMap(),
  ]);
  return { ...audit, notesMap };
}

async function viewCases() {
  $('#main').innerHTML = `
  <div class="head"><div><h1>個案清單</h1><div class="muted small" style="margin-top:4px">全系統個案主檔，每日由仁寶系統自動同步更新（見「同步紀錄」頁面），是持續維護的單一份資料。</div></div></div>
  <div id="cases-body"><p class="muted">載入中…</p></div>`;
  const box = $('#cases-body');
  let base;
  try { base = await loadCaseRosterBase(); } catch (e) { box.innerHTML = `<div class="card"><p class="err-text">${esc(e.message)}</p></div>`; return; }
  const stillOnThisPage = () => location.hash === '#/cases' && document.body.contains(box);
  drawCaseRosterTable(box, { ...base, audit: EMPTY_AUDIT, auditLoading: true });
  try {
    const audit = await loadCaseAudit(base);
    if (stillOnThisPage()) redrawCaseRosterPreservingSearch(box, { ...base, audit, auditLoading: false });
  } catch (e) {
    if (stillOnThisPage()) toast('缺漏稽核資料載入失敗：' + e.message, true);
  }
}
// 背景稽核計算（約 5 秒）跑完後要整個重畫個案清單表格，這個時機點跟使用者有沒有在
// 打字完全無關——使用者往往早就在搜尋框打字找案子了。直接重畫會把 #rfQ 這個輸入框
// 節點整個換掉，打斷游標位置，如果剛好正在用注音/拼音選字，組字會被強制中斷、字直接
// 被送出去，就是「打字提前被終止」的成因。所以這個外部觸發的重畫也要做跟使用者自己
// 打字觸發的重畫（drawCaseRosterTable 內的 compositionstart/end）同樣的保護：組字中
// 就先不重畫、等組字結束再重畫；重畫完把焦點、游標位置還原回去。
function redrawCaseRosterPreservingSearch(box, data) {
  const rfQ = document.getElementById('rfQ');
  if (rfQ && rfQ.dataset.composing) {
    rfQ.addEventListener('compositionend', () => redrawCaseRosterPreservingSearch(box, data), { once: true });
    return;
  }
  const wasFocused = rfQ === document.activeElement;
  const cursor = wasFocused ? rfQ.selectionStart : null;
  drawCaseRosterTable(box, data);
  if (wasFocused) {
    const el = document.getElementById('rfQ');
    if (el) { el.focus(); el.setSelectionRange(cursor, cursor); }
  }
}

// 預設排序改成「案號遞減」（最新的案子排最前面）：之前沒指定排序時用的是
// 資料庫回傳的原始順序，剛好接近「依 id 遞增」，結果每次打開都固定從最舊
// 的案子開始列，看起來像卡住不動——督導實際上比較常需要看最新的案子。
const caseRosterState = { owner: '全部', unit: '全部', status: '全部', onlyIssues: false, q: '', sortBy: 'case_no', sortDir: 'desc', statsCollapsed: false };

// 個案清單欄位顯示設定：案號／姓名一定顯示，其他欄位可以勾選隱藏。設定記在這台電腦
// 的瀏覽器、依登入帳號分開（跟新北 A 個管系統那套邏輯一樣），不影響其他同仁、也不會
// 存進資料庫，預設全部顯示。
const ROSTER_COLUMNS = [
  { key: 'case_no', label: '案號', width: '90px', pinned: true },
  { key: 'name', label: '姓名', width: '80px', pinned: true },
  { key: 'national_id', label: '身分證字號', width: '110px' },
  { key: 'lead_supervisor', label: '督導員', width: '80px' },
  { key: 'unit_name', label: 'A單位名稱', width: '100px' },
  { key: 'service_start_date', label: '開始服務日', width: '100px' },
  { key: 'end_date', label: '結案日', width: '100px' },
  { key: 'status', label: '狀態', width: '70px' },
  { key: 'home_visit', label: '最近一次家訪', width: '130px' },
  { key: 'next_due', label: '下次應家訪日', width: '100px' },
  { key: 'phone_visit', label: '最近一次電訪', width: '120px' },
  { key: 'file_status', label: '案本', width: '90px' },
  { key: 'archive_box', label: '結案箱年度', width: '100px' },
];
const rosterColumnsKey = () => `bole.rosterColumns.${me?.id || 'anon'}`;
function loadRosterColumns() {
  const saved = store.get(rosterColumnsKey());
  const allKeys = ROSTER_COLUMNS.map((c) => c.key);
  if (!saved || !Array.isArray(saved)) return new Set(allKeys);
  const keep = new Set(saved.filter((k) => allKeys.includes(k)));
  ROSTER_COLUMNS.filter((c) => c.pinned).forEach((c) => keep.add(c.key));
  return keep;
}
function saveRosterColumns(visibleSet) {
  store.set(rosterColumnsKey(), [...visibleSet]);
}
function openRosterColumnPicker(visibleSet, onSave) {
  modal(`<h2>個案清單要顯示的欄位</h2>
    <p class="small muted" style="margin:4px 0 10px">勾選要在個案清單看到的欄位（姓名、案號一定會顯示），設定記在這台電腦的瀏覽器，依登入帳號分開，不影響其他同仁。</p>
    <div class="checks">${ROSTER_COLUMNS.map((c) => `<label${c.pinned ? ' title="一定會顯示"' : ''}><input type="checkbox" name="rc" value="${c.key}" ${visibleSet.has(c.key) ? 'checked' : ''} ${c.pinned ? 'checked disabled' : ''}>${esc(c.label)}</label>`).join('')}</div>
    <div class="acts" style="justify-content:space-between">
      <div><button type="button" class="link" data-all>全選</button> <button type="button" class="link" data-none>全不選</button> <button type="button" class="link" data-reset>恢復預設</button></div>
      <div><button type="button" class="btn" data-no>取消</button><button type="button" class="btn primary" data-yes>儲存</button></div>
    </div>`,
  (m, close) => {
    const boxes = () => $$('input[name=rc]', m);
    $('[data-all]', m).onclick = () => boxes().forEach((b) => { if (!b.disabled) b.checked = true; });
    $('[data-none]', m).onclick = () => boxes().forEach((b) => { if (!b.disabled) b.checked = false; });
    $('[data-reset]', m).onclick = () => boxes().forEach((b) => (b.checked = true));
    $('[data-no]', m).onclick = close;
    $('[data-yes]', m).onclick = () => {
      const next = new Set(boxes().filter((b) => b.checked).map((b) => b.value));
      saveRosterColumns(next);
      close();
      onSave(next);
    };
  });
}
function drawCaseRosterTable(box, data) {
  const { roster, casesByNid, audit, unitLabel, latestVisitImportAt, newCaseCountByName, newCaseDetailsByName, auditLoading } = data;
  // 簽約數字 hover 顯示是哪幾案：姓名＋（仁寶案號）用換行串起來，瀏覽器原生 title
  // 屬性就能顯示多行，不用另外做自訂的 tooltip 元件。
  const signedTitle = (items) => (items && items.length ? items.map((r) => `${r.client_name || '（未填姓名）'}${r.case_no ? `（${r.case_no}）` : ''}`).join('\n') : '');
  const activeStaffNames = new Set(L.staff.filter((s) => s.active).map((s) => s.name));
  // 督導下拉只留目前在職的人；已離職的督導要找，用搜尋框手動打名字（搜尋框有涵蓋督導員欄位，見下方 q 篩選）。
  const owners = [...new Set(roster.map((c) => c.lead_supervisor).filter(Boolean))].filter((o) => activeStaffNames.has(o)).sort();
  const units = [...new Set(roster.map((c) => c.unit_name).filter(Boolean))].sort();
  // 「提前或延後辦理」已說明的那一筆不算缺漏/逾期，跟「缺漏清單」頁籤的小計邏輯一致。
  const rowIssue = ({ r, m, st }) => !!st && (
    (st.家訪 === '逾期' && !visitExcused(audit.notesMap, r.nationalId, m, '家訪逾期'))
    || (isHomeDeficientState(st.家訪) && !visitExcused(audit.notesMap, r.nationalId, m, '家訪缺漏'))
    || (st.電訪 === '缺漏' && !visitExcused(audit.notesMap, r.nationalId, m, '電訪缺漏'))
  );
  const sortIcon = (field) => caseRosterState.sortBy === field ? `<span class="small muted">${caseRosterState.sortDir === 'asc' ? '▲' : '▼'}</span>` : '';
  // 頁面最上方的家電訪統計摘要：不受下方篩選影響，永遠是（全體／個人／各督導）總覽，三種互相獨立。
  const lastStatusOf = (c) => {
    const r = audit.results.get(c.id);
    const m = r ? r.months[r.months.length - 1] : null;
    return { r, m, st: m ? r.monthStatus[m] : null };
  };
  // 列管個案數（以及其他統計）只算服務中、暫停的案子，已結案的不列計——結案的個案不算「目前在管」。
  const computeStats = (cases) => {
    const active = cases.filter((c) => c.status === '服務中' || c.status === '暫停');
    return {
      total: active.length,
      homeOverdue: active.filter((c) => { const { r, m, st } = lastStatusOf(c); return st?.家訪 === '逾期' && !visitExcused(audit.notesMap, r.nationalId, m, '家訪逾期'); }).length,
      phoneMissing: active.filter((c) => { const { r, m, st } = lastStatusOf(c); return st?.電訪 === '缺漏' && !visitExcused(audit.notesMap, r.nationalId, m, '電訪缺漏'); }).length,
      fileMissing: active.filter((c) => !c.file_status).length,
    };
  };
  const myCases = roster.filter((c) => c.lead_supervisor === me.name);
  const myStats = computeStats(myCases);
  // 各督導總覽依缺漏數量（家訪逾期+本月電訪缺漏）由多到少排序，缺漏越多的排越上面。
  const bySupervisor = owners.map((o) => ({ owner: o, newThisMonth: newCaseCountByName[o] || 0, ...computeStats(roster.filter((c) => c.lead_supervisor === o)) }))
    .sort((a, b) => (b.homeOverdue + b.phoneMissing) - (a.homeOverdue + a.phoneMissing));
  const draw = () => {
    const visibleCols = loadRosterColumns();
    const colVisible = (key) => visibleCols.has(key);
    const q = caseRosterState.q.trim().toLowerCase();
    const filtered = roster.filter((c) => (caseRosterState.owner === '全部' || c.lead_supervisor === caseRosterState.owner)
      && (caseRosterState.unit === '全部' || c.unit_name === caseRosterState.unit)
      && (caseRosterState.status === '全部' || c.status === caseRosterState.status)
      && (!q || [c.name, c.national_id, c.case_no, c.lead_supervisor].some((x) => (x || '').toLowerCase().includes(q))));
    const rowsData = filtered.map((c) => {
      const r = audit.results.get(c.id);
      const m = r ? r.months[r.months.length - 1] : null;
      const st = m ? r.monthStatus[m] : null;
      return { c, r, m, st };
    });
    let shown = caseRosterState.onlyIssues ? rowsData.filter(rowIssue) : rowsData;
    if (caseRosterState.sortBy) {
      const field = caseRosterState.sortBy;
      shown = [...shown].sort((ra, rb) => {
        const av = ra.c[field], bv = rb.c[field];
        if (av == null && bv == null) return 0;
        if (av == null) return 1;  // 空值固定排最後，不受正逆排序影響
        if (bv == null) return -1;
        // 加 numeric:true，不然案號「VIP2」「VIP10」會被當成純文字排序，
        // 排出「VIP10」在「VIP2」前面這種反直覺的順序（字串比較逐字元比對，
        // '1' 小於 '2'）。
        const c = String(av).localeCompare(String(bv), undefined, { numeric: true });
        return caseRosterState.sortDir === 'desc' ? -c : c;
      });
    }
    box.innerHTML = `
    ${!roster.length ? '' : `
    <div class="card" style="margin-bottom:16px;background:var(--accent-l);border:1px solid var(--accent)">
      <div class="small" style="margin-bottom:8px;color:var(--accent-d);font-weight:500">我的個案（${esc(me.name)}）</div>
      <div style="display:flex;flex-wrap:wrap;gap:16px 40px">
        ${[['列管個案數', myStats.total], ['家訪逾期', auditLoading ? '…' : myStats.homeOverdue], ['本月電訪缺漏', auditLoading ? '…' : myStats.phoneMissing], ['案本未繳交', myStats.fileMissing]].map(([k, v]) => `<div><div class="small" style="color:var(--accent-d)">${k}</div><div style="font-size:26px;font-weight:700;font-variant-numeric:tabular-nums;color:var(--accent-d)">${v}</div></div>`).join('')}
      </div>
    </div>
    <div class="card" style="margin-bottom:16px">
      <div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:8px;margin-bottom:${caseRosterState.statsCollapsed ? '0' : '8px'}">
        <div class="small muted">各督導總覽</div>
        <div class="small muted" style="margin-left:auto">${auditLoading ? '缺漏稽核計算中…' : `訪視紀錄資料更新於 ${latestVisitImportAt ? fmtTime(latestVisitImportAt) : '尚無匯入紀錄'}`}</div>
        <button type="button" class="btn small" id="statsToggle" title="${caseRosterState.statsCollapsed ? '展開' : '縮小'}" style="min-height:auto;padding:2px 10px;font-size:16px;line-height:1">${caseRosterState.statsCollapsed ? '+' : '−'}</button>
      </div>
      ${caseRosterState.statsCollapsed ? '' : `<div class="tbox"><table class="t"><thead><tr><th>督導</th><th class="num">當月簽約數</th><th class="num">列管個案數</th><th class="num">家訪逾期</th><th class="num">本月電訪缺漏</th><th class="num">案本未繳交</th></tr></thead>
        <tbody>${bySupervisor.map((s) => `<tr${s.owner === me.name ? ' style="background:var(--accent-l)"' : ''}><td>${esc(s.owner)}</td><td class="num" title="${esc(signedTitle(newCaseDetailsByName[s.owner]))}" style="cursor:default">${s.newThisMonth}</td><td class="num">${s.total}</td><td class="num">${auditLoading ? '…' : s.homeOverdue}</td><td class="num">${auditLoading ? '…' : s.phoneMissing}</td><td class="num">${s.fileMissing}</td></tr>`).join('') || '<tr><td colspan="6" class="empty">無資料</td></tr>'}</tbody></table></div>`}
    </div>`}
    ${!roster.length ? '' : (auditLoading ? '<p class="small" style="color:var(--accent-d)">⏳ 缺漏稽核結果背景計算中…「最近一次家訪／電訪」等欄位會在算完後自動補上，不影響先搜尋、瀏覽個案清單。</p>'
      : !audit.logMinMonth ? '<p class="small muted">還沒有匯入過訪視紀錄總表，「最近一次家訪／電訪」欄位暫時顯示尚無資料。到「家電訪稽核」頁面的「匯入與批次」頁籤可以匯入。</p>'
      : `<p class="small muted">訪視紀錄自 <strong>${fmtMonth(audit.logMinMonth)}</strong> 起開始匯入；此前月份不列入缺漏統計。</p>`)}
    <div class="card filters" style="margin:10px 0 16px">
      <label class="inline-check">主責督導 <select id="rfOwner">${opt('全部', '全部', caseRosterState.owner)}${owners.map((o) => opt(o, o, caseRosterState.owner)).join('')}</select></label>
      <label class="inline-check">A單位 <select id="rfUnit">${opt('全部', '全部', caseRosterState.unit)}${units.map((u) => opt(u, unitLabel(u), caseRosterState.unit)).join('')}</select></label>
      <label class="inline-check">狀態 <select id="rfStatus">${['全部', '服務中', '暫停', '結案'].map((s) => opt(s, s, caseRosterState.status)).join('')}</select></label>
      <label class="inline-check"><input type="checkbox" id="rfIssue" ${caseRosterState.onlyIssues ? 'checked' : ''}>只顯示有缺漏/逾期</label>
      <input type="search" class="grow" id="rfQ" placeholder="搜尋案號、姓名、身分證字號、督導員（含已離職）" value="${esc(caseRosterState.q)}">
      <button type="button" class="btn small" id="rfColumns">⚙ 欄位</button>
      <button type="button" class="btn small" id="rfExportFile">⬇ 匯出案本審查狀況</button>
    </div>
    <div class="muted small" style="margin-bottom:8px">共 ${shown.length} 筆${roster.length ? '' : '（個案清單還沒有資料，請管理者到下方「重新整理個案清單」匯入）'}</div>
    <div class="tbox"><table class="t roster">
      <colgroup>${ROSTER_COLUMNS.filter((col) => colVisible(col.key)).map((col) => `<col style="width:${col.width}">`).join('')}</colgroup>
      <thead><tr>${ROSTER_COLUMNS.filter((col) => colVisible(col.key)).map((col) => {
        if (col.key === 'case_no') return `<th id="th-caseno" style="cursor:pointer;user-select:none" title="點擊排序">案號 ${sortIcon('case_no')}</th>`;
        if (col.key === 'service_start_date') return `<th id="th-startdate" style="cursor:pointer;user-select:none" title="點擊排序">開始服務日 ${sortIcon('service_start_date')}</th>`;
        return `<th>${esc(col.label)}</th>`;
      }).join('')}</tr></thead>
      <tbody>${shown.map(({ c, r, m, st }) => {
        // 「最近一次家訪」要顯示實際上一次合格家訪的日期（r.lastHomeMonth），不是目前月份的到期狀態
        // ——目前月份狀態（達標/未到期/逾期）另外用小標籤附加在日期後面，不能取代日期本身。
        // 逾期標籤用 position:absolute 靠右貼齊，脫離文字排版流程，讓日期本身不管有沒有標籤都維持置中。
        const homeMissingType = st?.家訪 === '逾期' ? '家訪逾期' : isHomeDeficientState(st?.家訪) ? '家訪缺漏' : null;
        const homeExc = homeMissingType && visitExcused(audit.notesMap, r?.nationalId, m, homeMissingType);
        const phoneExc = st?.電訪 === '缺漏' && visitExcused(audit.notesMap, r?.nationalId, m, '電訪缺漏');
        const homeTagHtml = homeExc ? '<span class="chip" style="position:absolute;right:8px;top:50%;transform:translateY(-50%)">⇄ 已說明</span>'
          : st?.家訪 === '逾期' ? '<span class="st r-拒絕" style="position:absolute;right:8px;top:50%;transform:translateY(-50%)">逾期</span>'
          : isHomeDeficientState(st?.家訪) ? '<span class="st s-問案中" style="position:absolute;right:8px;top:50%;transform:translateY(-50%)">本月應辦</span>'
          : '';
        const homeCell = auditLoading ? '<span class="faint">計算中…</span>'
          : !audit.logMinMonth ? '<span class="faint">尚無訪視紀錄</span>'
          : !r ? '<span class="faint">—</span>'
          : r.lastHomeDate ? `${fmtDate(r.lastHomeDate)}${homeTagHtml}`
          : st?.家訪 === '資料不足' ? '<span class="chip">尚無訪視歷史</span>'
          : homeExc ? '<span class="chip">⇄ 已說明</span>'
          : '<span class="st r-拒絕">未收案家訪</span>';
        const nextDueCell = auditLoading ? '<span class="faint">計算中…</span>' : (!audit.logMinMonth || !r ? '<span class="faint">—</span>' : esc(fmtMonth(r.nextDue)));
        const phoneCell = auditLoading ? '<span class="faint">計算中…</span>'
          : !audit.logMinMonth ? '<span class="faint">尚無訪視紀錄</span>'
          : !st ? '<span class="faint">—</span>'
          : st.電訪 === '達標' ? fmtDate(st.電訪日期)
          : phoneExc ? '<span class="chip">⇄ 已說明</span>'
          : '<span class="st s-問案中">本月電訪缺漏</span>';
        const fileCell = fileCellHtml(c, r);
        const cellByKey = {
          case_no: `<td class="nowrap">${esc(c.case_no)}</td>`,
          name: `<td class="nowrap">${esc(c.name)}</td>`,
          national_id: `<td class="nowrap">${esc(c.national_id)}</td>`,
          lead_supervisor: `<td class="nowrap">${esc(c.lead_supervisor)}</td>`,
          unit_name: `<td class="nowrap"><span class="ellip" title="${esc(c.unit_name)}">${esc(unitLabel(c.unit_name))}</span></td>`,
          service_start_date: `<td class="nowrap">${fmtDate(c.service_start_date)}</td>`,
          end_date: `<td class="nowrap">${fmtDate(c.end_date)}</td>`,
          status: `<td>${esc(c.status)}</td>`,
          home_visit: `<td class="nowrap" style="position:relative">${homeCell}</td>`,
          next_due: `<td class="nowrap small">${nextDueCell}</td>`,
          phone_visit: `<td class="nowrap">${phoneCell}</td>`,
          file_status: `<td class="nowrap">${fileCell}</td>`,
          archive_box: `<td class="nowrap">${archiveBoxCellHtml(c)}</td>`,
        };
        return `<tr class="click" data-crow="${esc(c.national_id || '')}" data-cid="${c.id}">${ROSTER_COLUMNS.filter((col) => colVisible(col.key)).map((col) => cellByKey[col.key]).join('')}</tr>`;
      }).join('') || `<tr><td colspan="${ROSTER_COLUMNS.filter((col) => colVisible(col.key)).length}" class="empty">沒有符合條件的個案</td></tr>`}</tbody></table></div>
    ${isDirector() ? `<details style="margin-top:20px"><summary class="btn" style="display:inline-flex;width:fit-content;cursor:pointer">重新整理個案清單（上傳最新個案總表）</summary><div id="cr-import" style="margin-top:12px"></div></details>` : ''}`;
    const toggleSort = (field) => {
      if (caseRosterState.sortBy === field) caseRosterState.sortDir = caseRosterState.sortDir === 'asc' ? 'desc' : 'asc';
      else { caseRosterState.sortBy = field; caseRosterState.sortDir = 'asc'; }
      draw();
    };
    $('#rfColumns').onclick = () => openRosterColumnPicker(visibleCols, () => draw());
    $('#rfExportFile').onclick = () => exportFileReviewStatus(shown, unitLabel);
    $('#th-caseno')?.addEventListener('click', () => toggleSort('case_no'));
    $('#th-startdate')?.addEventListener('click', () => toggleSort('service_start_date'));
    $('#statsToggle')?.addEventListener('click', () => { caseRosterState.statsCollapsed = !caseRosterState.statsCollapsed; draw(); });
    $('#rfOwner').onchange = (e) => { caseRosterState.owner = e.target.value; draw(); };
    $('#rfUnit').onchange = (e) => { caseRosterState.unit = e.target.value; draw(); };
    $('#rfStatus').onchange = (e) => { caseRosterState.status = e.target.value; draw(); };
    $('#rfIssue').onchange = (e) => { caseRosterState.onlyIssues = e.target.checked; draw(); };
    // 搜尋框每次輸入都用 draw() 整個重畫表格（含輸入框本身），框本身會被整個換掉、
    // 焦點跟游標位置也會不見——打字打到一半畫面重畫，游標跑掉就會感覺「打字被中斷」，
    // 中文注音/拼音輸入法選字選到一半被打斷更明顯（組字過程中如果重畫，整個選字直接
    // 消失）。修法：(1) 中文組字期間（compositionstart~compositionend）完全不重畫，
    // 等選字完成才重畫；(2) 重畫完後自動把焦點、游標位置還原回搜尋框，讓使用者感覺
    // 畫面有換但打字沒有被打斷。
    const rfQ = $('#rfQ');
    let qComposing = false;
    const scheduleDraw = () => {
      clearTimeout(draw._t);
      draw._t = setTimeout(() => {
        const cursor = rfQ.selectionStart;
        draw();
        const el = $('#rfQ');
        if (el) { el.focus(); el.setSelectionRange(cursor, cursor); }
      }, 250);
    };
    // dataset.composing 額外存一份組字狀態在 DOM 節點上（不只是這個 draw() closure
    // 內的區域變數），讓背景稽核算完之後那次「外部觸發」的重畫（見 viewCases()/
    // redrawCaseRosterPreservingSearch()）也查得到使用者正不正在組字。
    rfQ.addEventListener('compositionstart', () => { qComposing = true; rfQ.dataset.composing = '1'; });
    rfQ.addEventListener('compositionend', () => { qComposing = false; delete rfQ.dataset.composing; caseRosterState.q = rfQ.value; scheduleDraw(); });
    rfQ.oninput = (e) => {
      caseRosterState.q = e.target.value;
      if (qComposing) return; // 組字過程中先不重畫，等 compositionend 再重畫
      scheduleDraw();
    };
    $$('[data-crow]').forEach((tr) => (tr.onclick = (e) => {
      if (e.target.closest('[data-ftoggle], [data-freview], [data-fbox]')) return;
      // 同一身分證字號可能對應多筆 case_roster（結案後重新開案），不能再用身分
      // 證字號當查找捷徑（會對不到是哪一筆），改用每一列唯一的 id 直接找。
      const c = roster.find((x) => String(x.id) === tr.dataset.cid);
      openCaseDetailModal(c, audit.results.get(c.id), audit.notesMap);
    }));
    $$('[data-ftoggle]').forEach((b) => (b.onclick = async (e) => {
      e.stopPropagation();
      const c = roster.find((x) => String(x.id) === b.dataset.ftoggle);
      if (!c) return;
      try { await toggleFileStatus(c); viewCases(); } catch (err) { toast(err.message, true); }
    }));
    $$('[data-freview]').forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      const c = roster.find((x) => String(x.id) === b.dataset.freview);
      if (c) openFileReviewEditor(c);
    }));
    $$('[data-fbox]').forEach((b) => (b.onclick = (e) => {
      e.stopPropagation();
      const c = roster.find((x) => String(x.id) === b.dataset.fbox);
      if (c) openArchiveBoxEditor(c);
    }));
    if (isDirector() && $('#cr-import')) drawCaseRosterImport($('#cr-import'), roster);
  };
  draw();
}

async function toggleFileStatus(c) {
  const next = !c.file_status;
  await db.update('case_roster', c.id, {
    file_status: next, file_updated_at: new Date().toISOString(),
    file_updated_by: session.user.id, file_updated_by_name: me.name,
  });
  toast(next ? '已標記案本已繳交' : '已標記案本未繳交');
}

// 案本欄位分兩排：上排「有/無」（案本這份文件存不存在），下排「審至幾年幾月」（審查到哪個家訪週期，
// 兩者是獨立概念，分開記錄）。審至落後最近一次合格家訪的月份，代表有新一期案本還沒送審，用紅字警示。
function fileCellHtml(c, r) {
  const fileTitle = c.file_updated_by_name ? `最後更新：${esc(c.file_updated_by_name)} ${fmtTime(c.file_updated_at)}` : '尚未更新';
  const line1 = isDirector()
    ? `<button type="button" class="link" data-ftoggle="${c.id}" style="color:${c.file_status ? 'var(--ok)' : 'var(--ink2)'}" title="${fileTitle}">${c.file_status ? '✓ 已繳交' : '未繳交'}</button>`
    : `<span class="st ${c.file_status ? 's-成案' : 's-未成案'}" title="${fileTitle}">${c.file_status ? '✓ 已繳交' : '未繳交'}</span>`;

  const reviewBehind = !!(r && r.lastHomeMonth && (!c.file_reviewed_through || c.file_reviewed_through < r.lastHomeMonth));
  const reviewText = c.file_reviewed_through ? `審至 ${fmtMonth(c.file_reviewed_through)}` : '未填審查進度';
  const reviewTitle = c.file_reviewed_by_name ? `最後更新：${esc(c.file_reviewed_by_name)} ${fmtTime(c.file_reviewed_at)}` : '尚未設定';
  const reviewStyle = reviewBehind ? 'color:var(--bad);font-weight:600' : 'color:var(--ink2)';
  const line2 = isDirector()
    ? `<button type="button" class="link" data-freview="${c.id}" style="${reviewStyle}" title="${reviewTitle}">${esc(reviewText)}${reviewBehind ? ' ⚠' : ''}</button>`
    : `<span class="small" style="${reviewBehind ? 'color:var(--bad);font-weight:600' : 'color:var(--muted)'}" title="${reviewTitle}">${esc(reviewText)}${reviewBehind ? ' ⚠' : ''}</span>`;

  return `<div>${line1}</div><div class="small" style="margin-top:2px">${line2}</div>`;
}

// afterSave：儲存成功後要做的事，預設是重新整理個案清單；若是從「個案詳情」視窗內點編輯進來的，
// 因為 modal() 共用同一個 #modal-root（不是堆疊式的），開啟這個編輯視窗會把底下的詳情視窗直接蓋掉，
// 存檔後單純 close() 會變成什麼視窗都沒有——所以改由呼叫端傳入 afterSave 決定存檔後要回到哪裡
// （例如重新開啟個案詳情視窗），而不是在這裡寫死 viewCases()。
function openFileReviewEditor(c, afterSave) {
  modal(`<h2>更新案本審查進度</h2>
    <p class="small muted" style="margin:4px 0 10px">${esc(c.name)}（案號 ${esc(c.case_no)}）</p>
    <label class="f">審至（年/月）<input type="month" id="reviewMonth" value="${esc(c.file_reviewed_through || '')}"></label>
    <p class="err-text" id="reviewErr" hidden></p>
    <div class="acts"><button type="button" class="btn" data-no>取消</button><button type="button" class="btn primary" data-yes>儲存</button></div>`,
  (m, close) => {
    $('[data-no]', m).onclick = close;
    $('[data-yes]', m).onclick = async () => {
      const val = $('#reviewMonth', m).value;
      const er = $('#reviewErr', m);
      if (!val) { er.textContent = '請選擇年月'; er.hidden = false; return; }
      try {
        const now = new Date().toISOString();
        // 填了審至年月，等於勾稽過案本了，案本狀態直接一併改成已繳交——不用
        // 使用者自己先點「已繳交」再點「審至年月」分兩次操作。
        await db.update('case_roster', c.id, {
          file_reviewed_through: val, file_reviewed_at: now,
          file_reviewed_by: session.user.id, file_reviewed_by_name: me.name,
          file_status: true, file_updated_at: now,
          file_updated_by: session.user.id, file_updated_by_name: me.name,
        });
        c.file_reviewed_through = val; c.file_reviewed_at = now; c.file_reviewed_by_name = me.name;
        c.file_status = true; c.file_updated_at = now; c.file_updated_by_name = me.name;
        toast('已更新案本審查進度，案本狀態已同步標記為已繳交'); close();
        if (afterSave) afterSave(); else viewCases();
      } catch (e) { er.textContent = e.message; er.hidden = false; }
    };
  });
}

// 結案箱年度：個案結案後，紙本案本最後會歸檔到某一年度的結案箱（例如 115年），這個
// 欄位讓管理者登記歸檔到哪一箱，方便收到結案箱的同仁跟系統勾稽核對。只有「結案」的
// 案子還沒登記時才用紅字提醒（服務中/暫停的案子本來就還不會進結案箱，不用提醒）。
function archiveBoxCellHtml(c) {
  const title = c.archive_box_by_name ? `最後更新：${esc(c.archive_box_by_name)} ${fmtTime(c.archive_box_at)}` : '尚未設定';
  const needsArchive = c.status === '結案' && !c.archive_box_year;
  const text = c.archive_box_year ? `${c.archive_box_year}年結案箱` : (c.status === '結案' ? '未登記結案箱' : '—');
  const style = needsArchive ? 'color:var(--bad);font-weight:600' : 'color:var(--ink2)';
  return canEditArchiveBox()
    ? `<button type="button" class="link" data-fbox="${c.id}" style="${style}" title="${title}">${esc(text)}${needsArchive ? ' ⚠' : ''}</button>`
    : `<span class="small" style="${needsArchive ? 'color:var(--bad);font-weight:600' : 'color:var(--muted)'}" title="${title}">${esc(text)}${needsArchive ? ' ⚠' : ''}</span>`;
}

function openArchiveBoxEditor(c, afterSave) {
  // 這裡故意不用 <input type="number">：Chromium 的 number 輸入框在 Windows 中文輸入法
  // （尤其新注音）開啟的狀態下，瀏覽器原生的數字輸入攔截邏輯會把 Backspace 鍵吃掉、只剩
  // Delete 鍵能刪字，是已知相容性問題。改用 type="text" + inputmode="numeric" 並用 input
  // 事件把非數字字元過濾掉，繞開 number 輸入框的原生鍵盤處理，Backspace/Delete 都能正常用。
  modal(`<h2>登記結案箱年度</h2>
    <p class="small muted" style="margin:4px 0 10px">${esc(c.name)}（案號 ${esc(c.case_no)}）</p>
    <label class="f">結案箱年度（民國年，例如 115）<input type="text" inputmode="numeric" pattern="[0-9]*" maxlength="3" id="archiveYear" value="${c.archive_box_year || ''}"></label>
    <p class="err-text" id="archiveErr" hidden></p>
    <div class="acts"><button type="button" class="btn" data-no>取消</button><button type="button" class="btn primary" data-yes>儲存</button></div>`,
  (m, close) => {
    $('[data-no]', m).onclick = close;
    $('#archiveYear', m).addEventListener('input', (e) => { e.target.value = e.target.value.replace(/[^0-9]/g, ''); });
    $('[data-yes]', m).onclick = async () => {
      const raw = $('#archiveYear', m).value;
      const er = $('#archiveErr', m);
      const val = raw ? Number(raw) : null;
      if (raw && (!Number.isInteger(val) || val < 100 || val > 200)) { er.textContent = '請輸入正確的民國年（例如 115）'; er.hidden = false; return; }
      try {
        const now = new Date().toISOString();
        await db.update('case_roster', c.id, {
          archive_box_year: val, archive_box_at: now,
          archive_box_by: session.user.id, archive_box_by_name: me.name,
        });
        c.archive_box_year = val; c.archive_box_at = now; c.archive_box_by_name = me.name;
        toast('已更新結案箱年度'); close();
        if (afterSave) afterSave(); else viewCases();
      } catch (e) { er.textContent = e.message; er.hidden = false; }
    };
  });
}

// 匯出案本審查狀況：給管理者掌握「哪些個案案本還沒繳、哪些已經積欠很久」，用 CSV
// （UTF-8 BOM，Excel 可以直接開且中文不會亂碼）匯出目前畫面上篩選/搜尋後的清單，
// 讓管理者可以先用上面的篩選條件縮小範圍，再匯出，匯出後在 Excel 裡還能自由排序。
// 「未繳天數」只在案本未繳交時才算，用結案日（已結案）或開始服務日（服務中/暫停）
// 當起算點，天數越大代表這份案本積欠越久，方便管理者依此欄位排序找出最嚴重的案子。
function exportFileReviewStatus(shown, unitLabel) {
  // download() 只是靜默建立一個隱藏連結並自動點擊觸發瀏覽器下載，本身完全沒有任何畫面
  // 回饋（沒有 toast、畫面也不會變化）——檔案其實已經正常下載到「下載」資料夾，但使用者
  // 沒看到任何反應，很容易誤以為「按了沒反應」。這裡額外包一層 try/catch + toast，
  // 成功會明確提示「已匯出 N 筆」，萬一真的有例外（例如清單是空的、瀏覽器擋下載）也會
  // 跳出錯誤訊息，而不是整個無聲失敗。
  try {
    if (!shown.length) { toast('目前篩選條件下沒有可匯出的個案，請調整篩選條件'); return; }
    const today = new Date();
    const daysSince = (iso) => { if (!iso) return ''; const d = new Date(iso + 'T00:00:00'); const diff = Math.floor((today - d) / 86400000); return diff >= 0 ? diff : ''; };
    const header = ['案號', '姓名', '督導員', 'A單位', '狀態', '開始服務日', '結案日', '案本是否已繳交', '案本最後更新時間', '案本最後更新人', '審至（年/月）', '審至是否落後', '未繳天數', '結案箱年度'];
    const rows = shown.map(({ c, r }) => {
      const reviewBehind = !!(r && r.lastHomeMonth && (!c.file_reviewed_through || c.file_reviewed_through < r.lastHomeMonth));
      const refDate = c.status === '結案' ? c.end_date : c.service_start_date;
      return [
        c.case_no, c.name, c.lead_supervisor, unitLabel(c.unit_name), c.status,
        fmtDate(c.service_start_date), fmtDate(c.end_date),
        c.file_status ? '已繳交' : '未繳交',
        c.file_updated_at ? fmtTime(c.file_updated_at) : '',
        c.file_updated_by_name || '',
        c.file_reviewed_through ? fmtMonth(c.file_reviewed_through) : '',
        reviewBehind ? '是' : '否',
        c.file_status ? '' : daysSince(refDate),
        c.archive_box_year ? `${c.archive_box_year}年` : '',
      ];
    });
    download(`個案清單_案本審查狀況_${today.getFullYear() - 1911}年${String(today.getMonth() + 1).padStart(2, '0')}${String(today.getDate()).padStart(2, '0')}.csv`, [header, ...rows]);
    toast(`已匯出 ${rows.length} 筆，請到瀏覽器「下載」資料夾查看`);
  } catch (e) {
    toast('匯出失敗：' + e.message, true);
  }
}

function openCaseDetailModal(c, r, notesMap) {
  if (!c) return;
  // 警示：只要有任一個月家訪逾期/缺漏，或電訪缺漏，就在最上方用明顯的紅色提示條列出來，
  // 不用把整張逐月表格看完才發現有問題。已標記「提前或延後辦理」的月份不算進警示。
  const issueMonths = r ? r.months.filter((m) => {
    const st = r.monthStatus[m];
    return (st.家訪 === '逾期' && !visitExcused(notesMap, r.nationalId, m, '家訪逾期'))
      || (isHomeDeficientState(st.家訪) && !visitExcused(notesMap, r.nationalId, m, '家訪缺漏'))
      || (st.電訪 === '缺漏' && !visitExcused(notesMap, r.nationalId, m, '電訪缺漏'));
  }) : [];
  const warningHtml = issueMonths.length
    ? `<p class="small" style="color:var(--bad);background:var(--bad-bg);padding:8px 12px;border-radius:8px;margin:8px 0 0">⚠ 開始服務後共有 ${issueMonths.length} 個月家訪逾期／缺漏或電訪缺漏，詳見下方逐月狀態</p>`
    : (r ? `<p class="small" style="color:var(--ok);background:var(--ok-bg);padding:8px 12px;border-radius:8px;margin:8px 0 0">✓ 開始服務後的家訪／電訪紀錄目前沒有缺漏或逾期</p>` : '');
  const reviewBehind = !!(r && r.lastHomeMonth && (!c.file_reviewed_through || c.file_reviewed_through < r.lastHomeMonth));
  const reviewText = c.file_reviewed_through ? fmtMonth(c.file_reviewed_through) : '未填審查進度';
  const monthsHtml = r ? `<div class="tbox" style="max-height:50vh;overflow:auto;margin-top:10px"><table class="t"><thead><tr><th>月份</th><th>家訪</th><th>電訪</th></tr></thead>
      <tbody>${r.months.map((m) => {
        const st = r.monthStatus[m];
        const homeExcRow = (st.家訪 === '逾期' && visitExcused(notesMap, r.nationalId, m, '家訪逾期')) || (isHomeDeficientState(st.家訪) && visitExcused(notesMap, r.nationalId, m, '家訪缺漏')) || null;
        const phoneExcRow = st.電訪 === '缺漏' ? visitExcused(notesMap, r.nationalId, m, '電訪缺漏') : null;
        const homeIssue = (st.家訪 === '逾期' || isHomeDeficientState(st.家訪)) && !homeExcRow;
        const phoneIssue = st.電訪 === '缺漏' && !phoneExcRow;
        const homeText = st.家訪 === '達標' ? `達標（${fmtDate(st.家訪日期)}）` : homeExcRow ? `⇄ 提前或延後辦理${homeExcRow.note ? `：${homeExcRow.note}` : ''}` : st.家訪;
        const phoneText = st.電訪 === '達標' ? `達標（${fmtDate(st.電訪日期)}）` : phoneExcRow ? `⇄ 提前或延後辦理${phoneExcRow.note ? `：${phoneExcRow.note}` : ''}` : st.電訪;
        const homeCellHtml = homeIssue ? `<span style="color:var(--bad);font-weight:600">${esc(homeText)}</span>` : (homeExcRow ? `<span class="muted">${esc(homeText)}</span>` : esc(homeText));
        const phoneCellHtml = phoneIssue ? `<span style="color:var(--bad);font-weight:600">${esc(phoneText)}</span>` : (phoneExcRow ? `<span class="muted">${esc(phoneText)}</span>` : esc(phoneText));
        return `<tr><td>${fmtMonth(m)}</td><td>${homeCellHtml}</td><td>${phoneCellHtml}</td></tr>`;
      }).join('')}</tbody></table></div>${r.blankMonths.length ? `<p class="small" style="color:var(--warn);margin-top:10px">以下月份有紀錄但內容不足 30 字、未採計：${esc(r.blankMonths.map(fmtMonth).join('、'))}</p>` : ''}`
    : '<p class="small muted" style="margin-top:10px">還沒有訪視紀錄可供比對。</p>';
  modal(`<h2>${esc(c.name)}</h2>
    <p class="small muted" style="margin:4px 0 10px">案號 ${esc(c.case_no)}　身分證字號 ${esc(c.national_id)}　主責督導 ${esc(c.lead_supervisor)}　A單位 ${esc(c.unit_name)}　狀態 ${esc(c.status)}</p>
    <div class="inline-check">案本：<span id="cdFile">${c.file_status ? '✓ 已繳交' : '未繳交'}</span>${c.file_updated_by_name ? `<span class="small muted"> （${esc(c.file_updated_by_name)} ${fmtTime(c.file_updated_at)}）</span>` : ''}
      ${isDirector() ? '<button type="button" class="link" data-ftoggle2 style="margin-left:8px">切換</button>' : ''}</div>
    <div class="inline-check" style="margin-top:4px">審至：<span id="cdReview" style="${reviewBehind ? 'color:var(--bad);font-weight:600' : ''}">${reviewText}${reviewBehind ? ' ⚠' : ''}</span>${c.file_reviewed_by_name ? `<span class="small muted"> （${esc(c.file_reviewed_by_name)} ${fmtTime(c.file_reviewed_at)}）</span>` : ''}
      ${isDirector() ? '<button type="button" class="link" data-freview2 style="margin-left:8px">編輯</button>' : ''}</div>
    <div class="inline-check" style="margin-top:4px">結案箱：<span id="cdArchive" style="${(c.status === '結案' && !c.archive_box_year) ? 'color:var(--bad);font-weight:600' : ''}">${c.archive_box_year ? esc(`${c.archive_box_year}年結案箱`) : (c.status === '結案' ? '未登記結案箱 ⚠' : '—')}</span>${c.archive_box_by_name ? `<span class="small muted"> （${esc(c.archive_box_by_name)} ${fmtTime(c.archive_box_at)}）</span>` : ''}
      ${canEditArchiveBox() ? '<button type="button" class="link" data-fbox2 style="margin-left:8px">編輯</button>' : ''}</div>
    ${warningHtml}
    ${monthsHtml}
    <div class="acts">
      <button type="button" class="btn" data-decline style="margin-right:auto">拒絕紀錄</button>
      ${c.status !== '結案' && canRevertCase() ? '<button type="button" class="btn" data-revert style="color:var(--bad)">轉未成案</button>' : ''}
      <button type="button" class="btn" data-no>關閉</button>
    </div>`,
  (m, close) => {
    $('[data-no]', m).onclick = close;
    const tb = $('[data-ftoggle2]', m);
    if (tb) tb.onclick = async () => {
      tb.disabled = true;
      try { await toggleFileStatus(c); c.file_status = !c.file_status; $('#cdFile', m).textContent = c.file_status ? '✓ 已繳交' : '未繳交'; } catch (e) { toast(e.message, true); }
      tb.disabled = false;
    };
    const rb = $('[data-freview2]', m);
    if (rb) rb.onclick = () => openFileReviewEditor(c, () => { viewCases(); openCaseDetailModal(c, r, notesMap); });
    const xb = $('[data-fbox2]', m);
    if (xb) xb.onclick = () => openArchiveBoxEditor(c, () => { viewCases(); openCaseDetailModal(c, r, notesMap); });
    const vb = $('[data-revert]', m);
    if (vb) vb.onclick = () => openRevertToNoncaseModal(c, () => viewCases());
    const db2 = $('[data-decline]', m);
    if (db2) db2.onclick = () => openCaseDeclineModal(c);
  });
}

// 拒絕加派／代班紀錄：個案已經成案（地址、服務內容都已確定），要加派服務或找
// 代班時居服員拒絕——跟問案完全是不同情境，不需要走整張問案表單。直接存進
// matches（用 case_roster_id 掛這筆個案，inquiry_id 留空），沿用同一套拒絕
// 原因／主任拒案判定(V/X)／派案報表，算進居服員的拒案統計（見 matches_v 與
// matches_one_parent check：inquiry_id、case_roster_id 兩者恰好填一個）。
async function loadCaseDeclines(caseId) {
  return db.all('matches_v', { case_roster_id: `eq.${caseId}`, order: 'contact_date.desc,id.desc' });
}
function caseDeclineList(declines, canDelete) {
  if (!declines.length) return '<p class="small muted" style="margin-top:10px">目前沒有拒絕紀錄。</p>';
  return `<div class="stack" style="margin-top:10px">${declines.map((m) => `
    <article class="card small">
      <div style="display:flex;flex-wrap:wrap;align-items:baseline;gap:6px 10px">
        <strong>${esc(m.caregiver_name)}</strong><span class="tag">${esc(m.scenario)}</span>
        <span class="muted">${fmtDate(m.contact_date)}${m.staff_name ? ` · 記錄 ${esc(m.staff_name)}` : ''}</span>
        ${judgeBadge(m)}
      </div>
      ${(m.reject_reason_names || []).length ? `<div style="margin-top:4px">${m.reject_reason_names.map((x) => `<span class="tag">${esc(x)}</span>`).join('')}</div>` : ''}
      ${m.reject_note ? `<div class="small" style="color:var(--ink2);margin-top:4px">${esc(m.reject_note)}</div>` : ''}
      ${canDelete ? `<div class="acts" style="margin-top:6px"><button type="button" class="link" style="color:var(--bad)" data-del-decline="${m.id}">刪除</button></div>` : ''}
    </article>`).join('')}</div>`;
}
function openCaseDeclineModal(c) {
  const cgs = L.cg.filter((x) => x.active).sort((a, b) => (a.code || 'zz').localeCompare(b.code || 'zz'));
  const cgLabel = (x) => `${x.code ? `${x.code} ` : ''}${x.name}${x.region ? `（${x.region}）` : ''}`;
  modal(`<h2>拒絕紀錄：${esc(c.name)}</h2>
    <p class="small muted" style="margin:4px 0 10px">案號 ${esc(c.case_no)}。記錄「已成案個案要加派服務或找代班，但居服員拒絕」，不需要開新問案；會一併算進居服員拒案統計。</p>
    <form class="stack" id="dform" novalidate>
      <fieldset><legend>情境 <span class="req">*</span></legend><div class="radios">${['加派服務', '代班'].map((x) => `<label><input type="radio" name="scenario" value="${x}">${x}</label>`).join('')}</div></fieldset>
      <div class="grid2">
        <label class="f">居服員 <span class="req">*</span><input type="text" name="caregiver_name" list="dcglist" autocomplete="off" placeholder="輸入姓名或員編搜尋">
          <datalist id="dcglist">${cgs.map((x) => `<option value="${esc(cgLabel(x))}">`).join('')}</datalist></label>
        <label class="f">聯絡日期 <span class="req">*</span><input type="date" name="contact_date" value="${todayISO()}"></label>
      </div>
      <fieldset><legend>拒絕原因（可複選） <span style="color:var(--bad-strong)">*</span></legend><div class="checks">
        ${L.rj.filter((x) => x.active).map((x) => `<label><input type="checkbox" name="rj" value="${x.id}" data-other="${x.name === '其他' ? '1' : ''}">${esc(x.name)}</label>`).join('')}
      </div></fieldset>
      <label class="f">拒絕說明<span class="req" id="drjOtherReq" hidden> *</span><textarea name="reject_note" style="min-height:60px" placeholder="居服員原話或細節"></textarea></label>
      <p class="err-text" id="derr" hidden></p>
      <div class="acts"><button type="button" class="btn" data-no>關閉</button><button type="submit" class="btn primary">儲存紀錄</button></div>
    </form>
    <div id="dlist"></div>`,
  (box, close) => {
    $('[data-no]', box).onclick = close;
    const syncOther = () => { $('#drjOtherReq', box).hidden = !$('input[name=rj][data-other="1"]', box)?.checked; };
    $$('input[name=rj]', box).forEach((x) => (x.onchange = syncOther));
    let declines = [];
    const wireList = () => {
      $$('[data-del-decline]', box).forEach((btn) => {
        btn.onclick = async () => {
          const id = Number(btn.dataset.delDecline);
          close();
          const ok = await confirmBox('確定要刪除這筆拒絕紀錄嗎？', '刪除', true);
          if (ok) {
            try { await db.remove('matches', id); toast('已刪除'); } catch (e) { toast(e.message, true); }
          }
          openCaseDeclineModal(c);
        };
      });
    };
    const refreshList = async () => {
      declines = await loadCaseDeclines(c.id);
      $('#dlist', box).innerHTML = caseDeclineList(declines, isDirector());
      wireList();
    };
    const f = $('#dform', box);
    f.onsubmit = async (e) => {
      e.preventDefault();
      const er = $('#derr', box);
      const scenario = $('input[name=scenario]:checked', f)?.value;
      const cgByLabel = new Map(cgs.map((x) => [cgLabel(x), x.id]));
      const caregiverNameRaw = f.caregiver_name.value.trim();
      const caregiver_id = caregiverNameRaw ? (cgByLabel.get(caregiverNameRaw) ?? null) : null;
      const reject_reason_ids = $$('input[name=rj]:checked', f).map((x) => Number(x.value));
      const reject_note = f.reject_note.value.trim() || null;
      const otherChecked = $('input[name=rj][data-other="1"]', f)?.checked;
      const miss = [];
      if (!scenario) miss.push('情境');
      if (!caregiver_id) miss.push(caregiverNameRaw ? '居服員（輸入的名字不在清單裡，請從建議選單選擇）' : '居服員');
      if (!f.contact_date.value) miss.push('聯絡日期');
      if (!reject_reason_ids.length) miss.push('拒絕原因');
      if (otherChecked && !reject_note) miss.push('拒絕說明（勾選其他時必填）');
      if (miss.length) { er.textContent = `請填寫：${miss.join('、')}`; er.hidden = false; return; }
      const btn = $('button[type=submit]', f); btn.disabled = true;
      try {
        await db.insert('matches', {
          case_roster_id: c.id, scenario, caregiver_id, contact_date: f.contact_date.value,
          result: '拒絕', reject_reason_ids, reject_note, staff_id: me.id,
        });
        toast('已儲存拒絕紀錄'); refreshJudgeCount();
        f.reset(); f.contact_date.value = todayISO();
        er.hidden = true;
        await refreshList();
      } catch (e2) { er.textContent = e2.message; er.hidden = false; }
      btn.disabled = false;
    };
    refreshList();
  }, null, { lockClose: true });
}

// 轉未成案：案子其實根本沒有實際簽約服務（例如成案後隨即住院轉機構，仁寶資料
// 已整筆刪除），把這筆個案清單資料移除、不再追蹤家電訪，並把對應的問案（用仁寶
// 案號比對）改回未成案、記錄原因。實際的移除／回寫都在 case_roster_revert_to_noncase()
// 這支資料庫函式裡原子完成，這裡只負責收原因。
function openRevertToNoncaseModal(c, afterSave) {
  modal(`<h2>轉未成案</h2>
    <p class="small muted" style="margin:4px 0 10px">${esc(c.name)}（案號 ${esc(c.case_no)}）將從個案清單移除，不再列入家電訪稽核；如果找得到對應的問案紀錄，也會一併改回「未成案」。</p>
    <label class="f">未成案原因 <span class="req">*</span><select id="revReason">${opt('', '請選擇', '')}${activeOr(L.nc, null).map((x) => opt(x.id, x.name, '')).join('')}</select></label>
    <label class="f" style="margin-top:8px">未成案說明<textarea id="revNote" placeholder="（選填）"></textarea></label>
    <p class="err-text" id="revErr" hidden></p>
    <div class="acts"><button type="button" class="btn" data-no>取消</button><button type="button" class="btn primary" data-yes>確認轉未成案</button></div>`,
  (m, close) => {
    $('[data-no]', m).onclick = close;
    $('[data-yes]', m).onclick = async () => {
      const reasonId = $('#revReason', m).value ? Number($('#revReason', m).value) : null;
      const note = $('#revNote', m).value.trim() || null;
      const er = $('#revErr', m);
      if (!reasonId) { er.textContent = '請選擇未成案原因'; er.hidden = false; return; }
      const btn = $('[data-yes]', m); btn.disabled = true;
      try {
        await rest('POST', 'rpc/case_roster_revert_to_noncase', { body: { p_case_roster_id: c.id, p_nc_reason_id: reasonId, p_nc_note: note } });
        toast('已轉未成案，個案已從清單移除');
        close();
        if (afterSave) afterSave(); else viewCases();
      } catch (e) { er.textContent = e.message; er.hidden = false; btn.disabled = false; }
    };
  }, null, { lockClose: true });
}

function drawCaseRosterImport(box, roster) {
  const existingNos = new Set(roster.map((c) => c.case_no));
  box.innerHTML = `<div class="card stack">
    <p class="small muted" style="margin:0">上傳最新的個案總表，系統會用「案號」比對：既有案號會更新基本資料（不會動到「案本」勾選狀態），全新案號會新增。不會刪除既有名單裡的個案。</p>
    <label class="f">選擇個案總表 Excel 檔<input type="file" id="crFile" accept=".xlsx,.xls"></label>
    <p class="err-text" id="crerr" hidden></p>
    <div id="crPreview"></div>
    <div style="display:flex;gap:8px;justify-content:flex-end">
      <button type="button" class="btn" id="crAnalyze">分析檔案</button>
      <button type="button" class="btn primary" id="crImport" hidden>確認匯入</button>
    </div>
  </div>`;
  let parsed = null;
  $('#crAnalyze').onclick = async () => {
    const f = $('#crFile').files[0];
    const er = $('#crerr'); er.hidden = true; $('#crImport').hidden = true;
    if (!f) { er.textContent = '請先選擇檔案'; er.hidden = false; return; }
    const btn = $('#crAnalyze'); btn.disabled = true;
    try {
      parsed = await parseCaseRosterFile(f);
      if (parsed.missingHeaders.length) {
        er.textContent = `找不到欄位：${parsed.missingHeaders.join('、')}，請確認匯出格式是否正確`;
        er.hidden = false;
      } else {
        const newCount = parsed.usable.filter((r) => !existingNos.has(r.case_no)).length;
        const updateCount = parsed.usable.length - newCount;
        const uploadedNos = new Set(parsed.usable.map((r) => r.case_no));
        const untouched = roster.filter((c) => !uploadedNos.has(c.case_no));
        $('#crPreview').innerHTML = `<div class="card small" style="margin-top:8px">
          共 ${parsed.total} 筆，可匯入 ${parsed.usable.length} 筆，略過 ${parsed.skipped} 筆（無案號）。
          其中新增 ${newCount} 筆、更新 ${updateCount} 筆；本次未出現 ${untouched.length} 筆（保留不異動，清單裡的個案不會被刪除）。
          ${parsed.missingOptionalHeaders.length ? `<p class="small" style="color:var(--warn);margin:6px 0 0">此次匯出沒有「${parsed.missingOptionalHeaders.join('、')}」欄位，相關判斷會優雅降級，不會擋匯入。</p>` : ''}
          ${untouched.length ? `<details style="margin-top:8px"><summary style="cursor:pointer">看看是哪些個案本次未出現（可能已結案或轉出，案本/歸檔可以留意）</summary>
            <div class="tbox" style="margin-top:8px"><table class="t"><thead><tr><th>案號</th><th>姓名</th><th>原狀態</th></tr></thead>
              <tbody>${untouched.slice(0, 30).map((c) => `<tr><td>${esc(c.case_no)}</td><td>${esc(c.name)}</td><td>${esc(c.status)}</td></tr>`).join('')}</tbody></table></div>
            ${untouched.length > 30 ? `<p class="small muted" style="margin:6px 0 0">僅預覽前 30 筆，共 ${untouched.length} 筆</p>` : ''}
          </details>` : ''}
        </div>`;
        $('#crImport').hidden = false;
      }
    } catch (e) { er.textContent = e.message; er.hidden = false; }
    btn.disabled = false;
  };
  $('#crImport').onclick = async () => {
    const er = $('#crerr'); er.hidden = true;
    if (!parsed) return;
    const btn = $('#crImport'); btn.disabled = true;
    try {
      await upsertCaseRosterRows(parsed.usable, (done, total) => toast(`已更新 ${done} / ${total} 筆`));
      toast('匯入完成'); viewCases();
    } catch (e) { er.textContent = e.message; er.hidden = false; btn.disabled = false; }
  };
}

// 分批 upsert 進「個案清單」主檔；供「個案清單」頁面自己的匯入使用。
async function upsertCaseRosterRows(usableRows, onProgress) {
  const now = new Date().toISOString();
  const rows = usableRows.map((r) => ({ ...r, last_synced_at: now, last_synced_by_name: me.name }));
  const chunkSize = 400;
  for (let i = 0; i < rows.length; i += chunkSize) {
    await db.upsertMany('case_roster', rows.slice(i, i + chunkSize), 'case_no');
    onProgress?.(Math.min(i + chunkSize, rows.length), rows.length);
  }
  return rows.length;
}

/* ================= 同步紀錄（仁寶自動同步執行歷程） ================= */
// 對應 sync_runs 資料表（sql/18_sync_runs.sql），每次排程自動同步（個案總表／
// 督導訪視紀錄總表）都會在這裡留一筆記錄，讓主任/管理者不用跑去 Supabase
// 後台查，直接在系統裡看得到「跑了沒、成不成功、有沒有異常」。這張表的
// RLS 只開放主任/管理者讀取（is_director()），一般在職人員看不到，比照
// 其他系統維運性質的功能。
const SYNC_REPORT_TYPE_LABEL = { case_summary: '個案總表', supervisor_visit_record: '督導訪視紀錄總表' };
const SYNC_STATUS_LABEL = { running: '執行中', success: '成功', partial_failure: '部分成功（有異常）', failed: '失敗' };
const syncLogState = { reportType: '全部', status: '全部' };

async function viewSyncLog() {
  $('#main').innerHTML = `
  <div class="head"><div><h1>同步紀錄</h1><div class="muted small" style="margin-top:4px">仁寶系統自動同步（個案總表／督導訪視紀錄總表）的執行歷程，每天排程跑完都會留一筆紀錄。</div></div></div>
  <div id="synclog-body"><p class="muted">載入中…</p></div>`;
  const box = $('#synclog-body');
  let runs;
  try {
    runs = await db.all('sync_runs', { order: 'started_at.desc' });
  } catch (e) {
    box.innerHTML = `<div class="card"><p class="err-text">${esc(e.message)}</p></div>`;
    return;
  }

  const totalRuns = runs.length;
  const successCount = runs.filter((r) => r.status === 'success').length;
  const failedCount = runs.filter((r) => r.status === 'failed').length;
  const warningCount = runs.filter((r) => r.coverage_warning).length;
  const lastRun = runs[0];

  // 疑似漏填問案比對：個案總表每次自動同步時順便跑的比對結果（邏輯見
  // sync/shared/case-comparison.js），取「最近一次成功的個案總表同步」那筆的
  // 結果，因為這是快照式的比對（當下仁寶資料 vs 當下問案資料），不是累加的，
  // 只看最新一次就好，不用把歷史每一筆都疊加起來看。
  const latestCaseSummaryRun = runs.find((r) => r.report_type === 'case_summary' && r.status === 'success' && r.missing_inquiry_details != null);
  const missingList = latestCaseSummaryRun?.missing_inquiry_details || [];
  const needsReviewList = latestCaseSummaryRun?.needs_review_details || [];

  const draw = () => {
    const filtered = runs.filter((r) =>
      (syncLogState.reportType === '全部' || SYNC_REPORT_TYPE_LABEL[r.report_type] === syncLogState.reportType)
      && (syncLogState.status === '全部' || SYNC_STATUS_LABEL[r.status] === syncLogState.status));

    box.innerHTML = `
    <div class="card" style="margin-bottom:16px">
      <div style="display:flex;flex-wrap:wrap;gap:16px 40px">
        <div><div class="small muted">總執行次數</div><div style="font-size:26px;font-weight:700">${totalRuns}</div></div>
        <div><div class="small muted">成功</div><div style="font-size:26px;font-weight:700;color:var(--ok)">${successCount}</div></div>
        <div><div class="small muted">失敗</div><div style="font-size:26px;font-weight:700;color:${failedCount ? 'var(--bad)' : 'var(--ink2)'}">${failedCount}</div></div>
        <div><div class="small muted">涵蓋異常警告</div><div style="font-size:26px;font-weight:700;color:${warningCount ? 'var(--warn)' : 'var(--ink2)'}">${warningCount}</div></div>
        <div><div class="small muted">最近一次執行</div><div style="font-size:16px;font-weight:600;margin-top:4px">${lastRun ? `${fmtTime(lastRun.started_at)}　${esc(SYNC_REPORT_TYPE_LABEL[lastRun.report_type] || lastRun.report_type)}　${esc(SYNC_STATUS_LABEL[lastRun.status] || lastRun.status)}` : '尚無紀錄'}</div></div>
      </div>
    </div>
    <div class="card filters" style="margin-bottom:16px">
      <label class="inline-check">報表類型 <select id="slReportType">${['全部', ...Object.values(SYNC_REPORT_TYPE_LABEL)].map((v) => opt(v, v, syncLogState.reportType)).join('')}</select></label>
      <label class="inline-check">狀態 <select id="slStatus">${['全部', ...Object.values(SYNC_STATUS_LABEL)].map((v) => opt(v, v, syncLogState.status)).join('')}</select></label>
    </div>
    <div class="muted small" style="margin-bottom:8px">共 ${filtered.length} 筆</div>
    <div class="tbox"><table class="t">
      <thead><tr><th>執行時間</th><th>報表類型</th><th>狀態</th><th class="num">匯入筆數</th><th class="num">略過筆數</th><th>涵蓋異常</th><th>錯誤訊息</th><th>執行者</th></tr></thead>
      <tbody>${filtered.map((r) => {
        const statusColor = r.status === 'success' ? 'var(--ok)' : r.status === 'failed' ? 'var(--bad)' : r.status === 'partial_failure' ? 'var(--warn)' : 'var(--ink2)';
        return `<tr>
          <td class="nowrap">${fmtTime(r.started_at)}</td>
          <td class="nowrap">${esc(SYNC_REPORT_TYPE_LABEL[r.report_type] || r.report_type)}</td>
          <td><span style="color:${statusColor};font-weight:600">${esc(SYNC_STATUS_LABEL[r.status] || r.status)}</span></td>
          <td class="num">${r.rows_imported ?? '—'}</td>
          <td class="num">${r.rows_skipped ?? '—'}</td>
          <td>${r.coverage_warning ? '<span style="color:var(--warn);font-weight:600">⚠ 有異常</span>' : '—'}</td>
          <td class="small" style="max-width:320px">${r.error_detail ? `<span class="${r.status === 'failed' ? 'err-text' : 'muted'}">${esc(r.error_detail)}</span>` : '—'}</td>
          <td class="nowrap small muted">${esc(r.run_by_name || '')}</td>
        </tr>`;
      }).join('') || '<tr><td colspan="8" class="empty">沒有符合條件的紀錄</td></tr>'}</tbody>
    </table></div>

    <div class="card" style="margin:24px 0 16px">
      <h2 style="margin:0 0 4px">疑似督導漏填（${missingList.length}）</h2>
      <p class="small muted" style="margin:4px 0 10px">仁寶系統裡「服務中」或「暫停」的個案，但問案系統完全找不到對應的問案紀錄——代表督導忘記建立問案，需要盡快補登。${latestCaseSummaryRun ? `資料來自 ${fmtTime(latestCaseSummaryRun.started_at)} 的個案總表同步。` : ''}</p>
      ${missingList.length ? `<div class="tbox"><table class="t"><thead><tr><th>案號</th><th>姓名</th><th>狀態</th><th>主責督導</th><th>服務起始</th></tr></thead>
        <tbody>${missingList.map((r) => `<tr><td>${esc(r.case_no)}</td><td>${esc(r.name)}</td><td>${esc(r.status)}</td><td>${esc(r.lead_supervisor)}</td><td>${fmtDate(r.service_start_date)}</td></tr>`).join('')}</tbody></table></div>`
        : `<p class="muted small">${latestCaseSummaryRun ? '目前沒有發現疑似漏填的個案。' : '尚無個案總表同步紀錄，無法顯示比對結果。'}</p>`}
    </div>

    <div class="card" style="margin-bottom:16px">
      <h2 style="margin:0 0 4px">案號待確認（${needsReviewList.length}）</h2>
      <p class="small muted" style="margin:4px 0 10px">問案已成案、也填了仁寶案號，但這個案號在仁寶最新匯入資料裡找不到——原因較多（案號打錯、案號異動、仁寶狀態已不同等），需要人工個別確認，不是單純漏填。</p>
      ${needsReviewList.length ? `<div class="tbox"><table class="t"><thead><tr><th>博樂問案</th><th>仁寶案號</th><th>原因</th></tr></thead>
        <tbody>${needsReviewList.map((r) => `<tr><td><a href="#/i/${r.inquiry_id}">${esc(r.inquiry_code)}</a> ${esc(r.client_name || '')}</td><td>${esc(r.case_no)}</td><td class="small muted">${esc(r.reason)}</td></tr>`).join('')}</tbody></table></div>`
        : `<p class="muted small">${latestCaseSummaryRun ? '目前沒有需要確認的案號。' : '尚無個案總表同步紀錄，無法顯示比對結果。'}</p>`}
    </div>`;

    $('#slReportType').onchange = (e) => { syncLogState.reportType = e.target.value; draw(); };
    $('#slStatus').onchange = (e) => { syncLogState.status = e.target.value; draw(); };
  };
  draw();
}

/* ================= 管理 ================= */
const ADMIN_TABS = {
  staff: { label: '督導與帳號', table: 'staff' }, cg: { label: '居服員', table: 'caregivers' },
  perm: { label: '權限管理' },
  units: { label: '轉介單位', table: 'referral_units' }, nc: { label: '未成案原因', table: 'nc_reasons' },
  rj: { label: '拒絕原因', table: 'reject_reasons' }, cond: { label: '特殊條件', table: 'special_conditions' },
  sc: { label: '碼別', table: 'service_codes' },
};
// 管理頁面的分頁、以及頂部導覽列「管理」下拉選單，共用同一份分組設定：
// 帳號（督導/居服員帳號管理＋輪接設定）、權限（頁面權限＋業務權限，合併成
// 「權限管理」一頁，不要再分兩個分頁來回切換）、資料庫（各種下拉選項維護）。
// 輪接不在 ADMIN_TABS 裡（獨立一個頁面、不是通用選項表格），刻意維持只有
// 管理者看得到、不受頁面權限矩陣影響。
const ADMIN_GROUPS = [
  { label: '帳號', keys: ['staff', 'cg', 'rotation'] },
  { label: '權限', keys: ['perm'] },
  { label: '資料庫', keys: ['units', 'nc', 'rj', 'cond', 'sc'] },
];
function adminTabsHtml(activeKey) {
  return ADMIN_GROUPS.map((g) => {
    const keys = g.keys.filter((k) => k !== 'rotation' || isAdmin());
    if (!keys.length) return '';
    return `<span class="admin-tab-group"><span class="admin-tab-group-label">${esc(g.label)}</span>${keys.map((k) => {
      const label = k === 'rotation' ? '輪接' : ADMIN_TABS[k].label;
      const href = k === 'rotation' ? '#/admin/rotation' : `#/admin/${k}`;
      return `<a href="${href}" class="${k === activeKey ? 'on' : ''}">${esc(label)}</a>`;
    }).join('')}</span>`;
  }).join('');
}
// 員編排序方向，cg/staff 兩個分頁各自獨立記住（點表頭切換，不是伺服器端排序，
// 資料量小，前端重排即可）。
let adminCodeSortDir = { cg: 'asc', staff: 'asc' };
// 離職/停用人員預設隱藏，跟居服員稽核/個督檢核同一套規則，勾選後才展開顯示。
let adminShowInactive = { cg: false, staff: false };
// 搜尋姓名/員編，cg/staff 兩個分頁各自獨立記住。
let adminSearch = { cg: '', staff: '' };
// 證照篩選：快捷（點證照統計數字）跟進階（漏斗按鈕開的 popover）共用同一套
// conditions/noneAny 狀態，兩邊操作都是改同一個物件，才不會條件互相打架。
// quickMode 決定「已持有／未持有」切換目前顯示哪種人數、以及點擊快捷證照時
// 設成哪個方向；conditions[cert_key] = 'have'|'missing'，沒有該 key 就是不限；
// noneAny 是「任一張證照都沒有」。
let adminCertFilter = {
  cg: { quickMode: 'have', conditions: {}, noneAny: false },
  staff: { quickMode: 'have', conditions: {}, noneAny: false },
};
// 進階篩選 popover 用 document click 監聽器做「點外面關閉」，每次 viewAdmin
// 重畫前先把舊的拆掉，避免每次重畫就疊加一個監聽器造成洩漏。
let advFilterPopOutsideHandler = null;
async function viewAdmin(tab) {
  if (advFilterPopOutsideHandler) { document.removeEventListener('click', advFilterPopOutsideHandler); advFilterPopOutsideHandler = null; }
  if (tab === 'rotation' && isAdmin()) return viewRotationAdmin();
  if (tab === 'perm') return viewPermAdmin();
  if (!ADMIN_TABS[tab]) tab = 'units';
  const T = ADMIN_TABS[tab];
  const rows = await db.all(T.table, { order: tab === 'cg' || tab === 'staff' ? 'active.desc,code,name' : 'active.desc,sort,name' });
  if (tab === 'cg' || tab === 'staff') {
    const dir = adminCodeSortDir[tab] === 'asc' ? 1 : -1;
    rows.sort((a, b) => dir * (a.code || '').localeCompare(b.code || '', undefined, { numeric: true }));
  }
  // 特殊訓練證照：跟 cg/staff 一起撈，畫成 6 欄小 checkbox（見 certTh／certCells），
  // 勾了就直接存檔，一目了然不用點進去才看得到。
  const certMap = new Map();
  if (tab === 'cg' || tab === 'staff') {
    (await db.all('special_certificates')).forEach((r) => {
      const pk = r.staff_id ? `s${r.staff_id}` : `c${r.caregiver_id}`;
      if (!certMap.has(pk)) certMap.set(pk, new Set());
      certMap.get(pk).add(r.cert_key);
    });
  }
  // 排序／顯示離職／搜尋／證照篩選都只是換個方式呈現同一批已經撈回來的
  // rows/certMap，不需要重抓資料庫，所以全部包進 draw() 同步重畫；只有存檔／
  // 新增／刪除／帳號這些真的改了資料庫的動作才呼叫全域 render() 整頁重載。
  // 這樣搜尋欄打字每次都是同一個事件處理常式內同步重畫，不會因為等資料庫
  // 回應讓輸入框在使用者還在打字時被換成新節點、造成游標跑掉或字元遺漏。
  draw();
  function draw() {
  // 重畫前先記住搜尋欄游標位置，重畫後還原——innerHTML 整個換新，舊的輸入框
  // 節點會被整個丟掉換成新的，游標/焦點不會自動帶過去。
  const focusEl = document.activeElement;
  const focusSel = (focusEl && focusEl.id === 'adminSearchQ') ? { start: focusEl.selectionStart, end: focusEl.selectionEnd } : null;
  const certSetOf = (r) => certMap.get(`${tab === 'staff' ? 's' : 'c'}${r.id}`) || new Set();
  const certFilter = adminCertFilter[tab];
  const isOpt = !['cg', 'staff', 'sc'].includes(tab);
  const regionSel = (name, cur) => `<select name="${name}" style="width:100%">${opt('', '—', cur)}${REGIONS.map((r) => opt(r, r, cur)).join('')}</select>`;
  const employmentSel = (cur) => `<select name="employment_type" style="width:100%">${[['full', '全職'], ['part', '兼職']].map(([v, l]) => opt(v, l, cur || 'full')).join('')}</select>`;
  // 身分（可複選）：單一 checkbox 群組同時涵蓋登入權限（管理者/行政）跟報表
  // 分類（居督/業務負責人）兩種性質不同的標籤，UI 上合併成一欄方便勾選，但
  // 底層仍分別寫回兩個獨立欄位——「管理者」「行政」互斥，對應 staff.role 這個
  // 單一 enum（資料庫 RLS 權限規則直接比對這個欄位，不能拆成陣列），勾其中一個
  // 會自動取消另一個；「居督」「業務負責人」各自獨立寫回 duty_tags 陣列（見
  // hasDuty），彼此之間、以及跟管理者/行政之間都不互斥，可以任意並存
  // （例如一個人權限是「管理者」，同時也是報表上的「居督」跟「業務負責人」）。
  // 沒有勾管理者/行政的人，角色預設是 staff.role='supervisor'（底層權限最低限度，
  // 跟是否被勾選「居督」報表身分無關，兩者可能一致也可能不一致）。
  const identityCb = (r) => {
    const duty = r.duty_tags || [];
    const items = [
      ['dutySupervisor', '居督', duty.includes('supervisor')],
      ['roleAdmin', '管理者', r.role === 'admin'],
      ['dutyOwner', '業務負責人', duty.includes('owner')],
      ['roleClerk', '行政', r.role === 'clerk'],
    ];
    return `<div style="display:flex;flex-direction:column;gap:2px">${items.map(([k, l, c]) => `<label class="inline-check small" style="margin:0;white-space:nowrap"><input type="checkbox" data-idf="${k}" ${c ? 'checked' : ''} style="width:16px;height:16px;accent-color:var(--accent)">${esc(l)}</label>`).join('')}</div>`;
  };
  const resignReasonSel = (cur) => `<select name="resign_reason" style="width:100%">${opt('', '—', cur || '')}${['一般離職', '屆齡退休', '內部轉任個管人員', '其他'].map((l) => opt(l, l, cur || '')).join('')}</select>`;
  // 離職細項原因：跟 resign_reason（留任率剔除用的大分類）分開，純粹給「離職原因
  // 分析」累積統計用，不影響留任率計算。用 <optgroup> 分組對應報告裡的三大類
  // （個人生涯規劃／職涯轉換與薪資期待／勞動契約終止），詳見 RESIGN_DETAIL_GROUPS。
  const resignDetailSel = (cur) => `<select name="resign_detail" style="width:100%">${opt('', '—', cur || '')}${RESIGN_DETAIL_GROUPS.map(([g, items]) => `<optgroup label="${esc(g)}">${items.map((l) => opt(l, l, cur || '')).join('')}</optgroup>`).join('')}</select>`;
  // 主責居督下拉：列出在職、非行政角色的人員，跟家電訪稽核「主責督導」篩選
  // 用同一個條件（有設定區域的人，涵蓋兼任區域督導工作的管理者）。
  const leadSupSel = (cur) => `<select name="lead_supervisor_staff_id" style="width:100%">${opt('', '—', cur || '')}${L.staff.filter((s) => s.active && s.role !== 'clerk' && s.region).map((s) => opt(s.id, s.name, cur || '')).join('')}</select>`;
  // 特殊證照直接用一排小 checkbox 顯示、勾了就馬上存檔，不用另外點開視窗才看得到
  // 或才能改——跟 Excel 打勾表一樣一目了然（見 CERT_ABBR：欄位太窄放不下全名，
  // 表頭縮寫、滑鼠停留看全名）。
  const certTh = CERT_LIST.map(([k, l]) => `<th style="width:46px;text-align:center" title="${esc(l)}">${esc(CERT_ABBR[k])}</th>`).join('');
  const certCells = (r, ptype) => {
    if (!r.id) return CERT_LIST.map(() => '<td class="small muted" style="text-align:center">—</td>').join('');
    const pk = `${ptype === 'staff' ? 's' : 'c'}${r.id}`;
    const has = certMap.get(pk) || new Set();
    return CERT_LIST.map(([k, l]) => `<td style="text-align:center"><input type="checkbox" data-cert="${ptype}:${r.id}:${k}" title="${esc(l)}" ${has.has(k) ? 'checked' : ''} style="width:18px;height:18px;accent-color:var(--accent)"></td>`).join('');
  };
  const codeTh = (w) => `<th id="th-admincode" style="width:${w};cursor:pointer;user-select:none" title="點擊排序">員編 <span class="small muted">${adminCodeSortDir[tab] === 'asc' ? '▲' : '▼'}</span></th>`;
  const head = isOpt ? '<th>名稱</th><th style="width:110px">排序</th>'
    : tab === 'sc' ? '<th style="width:110px">代碼</th><th>名稱</th><th style="width:110px">排序</th>'
      : tab === 'cg' ? `${codeTh('100px')}<th style="width:94px">姓名</th><th style="width:140px">身分證字號</th><th style="width:110px">區域</th><th style="width:90px">全職/兼職</th><th style="width:124px">到職日</th><th style="width:124px">離職日</th><th style="width:130px">離職原因</th><th style="width:150px" title="純粹累積統計用，不影響留任率計算">離職細項原因</th><th style="width:130px">主責居督</th><th style="width:124px">小卡效期起</th><th style="width:124px">小卡效期迄</th>${certTh}`
        : `${codeTh('100px')}<th style="width:94px">姓名</th><th style="width:110px">區域</th><th style="width:150px" title="居督/業務負責人：統計報表分類，可跟其他標籤並存。管理者/行政：登入權限層級，兩者互斥">身分（可複選）</th><th style="width:90px">全職/兼職</th><th style="width:124px">到職日</th><th style="width:124px">離職日</th><th style="width:130px">離職原因</th><th style="width:150px" title="純粹累積統計用，不影響留任率計算">離職細項原因</th><th style="width:124px">小卡效期起</th><th style="width:124px">小卡效期迄</th>${certTh}<th>登入帳號</th>`;
  const cells = (r) => isOpt ? `<td><input type="text" name="name" value="${esc(r.name)}" aria-label="名稱"></td><td><input type="number" name="sort" value="${r.sort}" aria-label="排序"></td>`
    : tab === 'sc' ? `<td><input type="text" name="code" value="${esc(r.code || '')}" aria-label="代碼"></td><td><input type="text" name="name" value="${esc(r.name)}" aria-label="名稱"></td><td><input type="number" name="sort" value="${r.sort}" aria-label="排序"></td>`
      : tab === 'cg' ? `<td><input type="text" name="code" value="${esc(r.code || '')}" aria-label="員編" style="width:90px"></td><td><input type="text" name="name" value="${esc(r.name)}" aria-label="姓名" style="width:84px"></td><td><input type="text" name="national_id" value="${esc(r.national_id || '')}" aria-label="身分證字號"></td><td>${regionSel('region', r.region)}</td><td>${employmentSel(r.employment_type)}</td><td><input type="date" name="hire_date" value="${esc(r.hire_date || '')}" aria-label="到職日"></td><td><input type="date" name="resign_date" value="${esc(r.resign_date || '')}" aria-label="離職日"></td><td>${resignReasonSel(r.resign_reason)}</td><td>${resignDetailSel(r.resign_detail)}</td><td>${leadSupSel(r.lead_supervisor_staff_id)}</td><td><input type="date" name="card_valid_from" value="${esc(r.card_valid_from || '')}" aria-label="小卡效期起"></td><td><input type="date" name="card_valid_to" value="${esc(r.card_valid_to || '')}" aria-label="小卡效期迄"></td>${certCells(r, 'cg')}`
        : `<td><input type="text" name="code" value="${esc(r.code || '')}" aria-label="員編" style="width:90px"></td><td><input type="text" name="name" value="${esc(r.name)}" aria-label="姓名" style="width:84px"></td><td>${regionSel('region', r.region)}</td><td>${identityCb(r)}</td><td>${employmentSel(r.employment_type)}</td><td><input type="date" name="hire_date" value="${esc(r.hire_date || '')}" aria-label="到職日"></td><td><input type="date" name="resign_date" value="${esc(r.resign_date || '')}" aria-label="離職日"></td><td>${resignReasonSel(r.resign_reason)}</td><td>${resignDetailSel(r.resign_detail)}</td><td><input type="date" name="card_valid_from" value="${esc(r.card_valid_from || '')}" aria-label="小卡效期起"></td><td><input type="date" name="card_valid_to" value="${esc(r.card_valid_to || '')}" aria-label="小卡效期迄"></td>${certCells(r, 'staff')}<td class="small">${
            r.user_id
              ? `已連結${isDirector() ? ` <button type="button" class="link" data-acct="reset" data-id="${r.id}">重設密碼</button>` : ''}${isAdmin() ? ` <button type="button" class="link" style="color:var(--bad)" data-acct="delete" data-id="${r.id}">刪除帳號</button>` : ''}`
              : `<span class="faint">未連結</span>${isDirector() && r.id ? ` <button type="button" class="link" data-acct="create" data-id="${r.id}">建立帳號</button>` : ''}`
          }</td>`;
  // 居服員／督導帳號允許管理者（僅限 admin，不含主任）直接刪除——跟其他選項類表格
  // （轉介單位、未成案原因…）不一樣，那些刻意只能停用不能刪除，是因為舊紀錄會引用到。
  // 但居服員／督導如果是打錯名字（不是真的離職），留著停用只會一直卡在清單裡，應該要
  // 能真的刪掉。如果這個人其實已經被媒合紀錄/問案等資料引用，資料庫會因為外鍵限制擋下
  // 刪除、跳出錯誤訊息，不會真的刪出資料不一致。
  const canDelete = isAdmin() && (tab === 'cg' || tab === 'staff');
  // 人數動態儀表板：直接用這次已經撈回來的 rows 現場算，不用另外查資料庫或做
  // 快取——居服員＋督導加起來才一百人左右，這種分組計數本來就是毫秒等級的
  // 運算，開快取反而多一層要維護的架構，沒有實益。
  // 特殊證照統計跟人力統計分成左右兩個獨立分區（人力淺灰綠、證照淺灰），各自
  // 標題列＋等寬統計項目，視覺上明確分區但不占額外版面。一樣只算在職人員，
  // 不受「顯示離職/停用」勾選影響。每個證照數字本身就是快捷篩選按鈕：點一下＝
  // 用目前「已持有／未持有」的方向設定篩選條件，再點一次＝取消；跟進階篩選的
  // conditions 是同一份狀態，兩邊操作完全互通。
  const certTotalsItems = (tab === 'cg' || tab === 'staff') ? (() => {
    const activeRows = rows.filter((r) => r.active);
    return CERT_LIST.map(([k, l]) => {
      const n = activeRows.filter((r) => (certFilter.quickMode === 'have') === certSetOf(r).has(k)).length;
      const selected = certFilter.conditions[k] === certFilter.quickMode;
      // 未持有模式下，非零且沒被選取篩選的數字用低飽和度琥珀色提醒；選取狀態
      // （淺綠底、深綠字）優先權比琥珀色提醒高。
      const numColor = selected ? 'var(--accent-d)' : (certFilter.quickMode === 'missing' && n > 0) ? 'var(--warn)' : 'var(--ink)';
      return `<div data-quickcert="${k}" title="${esc(l)}" style="text-align:center;cursor:pointer;padding:6px 2px;border-radius:8px;${selected ? 'background:var(--accent-l)' : ''}">
        <div class="small" style="color:${selected ? 'var(--accent-d)' : 'var(--muted)'};white-space:nowrap">${esc(CERT_ABBR[k])}</div>
        <div id="certTot-${tab}-${k}" style="font-size:22px;font-weight:700;color:${numColor}">${n}</div>
      </div>`;
    }).join('');
  })() : '';
  const regionDashboard = (tab === 'cg' || tab === 'staff')
    ? `<div style="display:flex;flex-wrap:wrap;gap:12px;margin-bottom:16px;align-items:stretch">
        <div style="flex:1 1 200px;max-width:260px;background:var(--chip);border-radius:12px;padding:14px 16px">
          <div class="small muted" style="font-weight:500;margin-bottom:12px;height:28px;display:flex;align-items:center">人力統計</div>
          <div style="display:flex;gap:8px">
            <div style="flex:1;text-align:center;padding:6px 2px"><div class="small muted" style="white-space:nowrap">在職總人數</div><div style="font-size:22px;font-weight:700">${rows.filter((r) => r.active).length}</div></div>
            ${REGIONS.map((reg) => `<div style="flex:1;text-align:center;padding:6px 2px"><div class="small muted">${esc(reg)}</div><div style="font-size:22px;font-weight:700">${rows.filter((r) => r.active && r.region === reg).length}</div></div>`).join('')}
          </div>
        </div>
        <div style="flex:3 1 420px;background:#F2F2F1;border-radius:12px;padding:14px 16px">
          <div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:12px;height:28px">
            <div class="small muted" style="font-weight:500">證照統計</div>
            <div class="seg" role="group" aria-label="證照統計方式" style="padding:0;background:transparent">
              <button type="button" data-quickmode="have" class="${certFilter.quickMode === 'have' ? 'on' : ''}" style="min-height:0;padding:3px 10px;font-size:12px">已持有</button>
              <button type="button" data-quickmode="missing" class="${certFilter.quickMode === 'missing' ? 'on' : ''}" style="min-height:0;padding:3px 10px;font-size:12px">未持有</button>
            </div>
          </div>
          <div style="display:grid;grid-template-columns:repeat(6,1fr);gap:4px">${certTotalsItems}</div>
        </div>
      </div>` : '';
  // 離職/停用人員預設隱藏（跟居服員稽核/個督檢核一致），勾選「顯示離職」才展開；
  // 搜尋姓名/員編跟顯示離職是獨立條件，兩個同時套用。
  const searchQ = (tab === 'cg' || tab === 'staff') ? adminSearch[tab].trim().toLowerCase() : '';
  const rowMatchesSearch = (r) => !searchQ || r.name.toLowerCase().includes(searchQ) || (r.code || '').toLowerCase().includes(searchQ);
  const baseRows = (tab === 'cg' || tab === 'staff') ? rows.filter((r) => (adminShowInactive[tab] || r.active) && rowMatchesSearch(r)) : rows;
  // 快捷（conditions 裡設成跟目前 quickMode 同方向的那幾張）跟進階篩選共用同一組
  // conditions／noneAny；只看在職人員——已離職的人不用再追著補證照。
  const activeConditions = (tab === 'cg' || tab === 'staff') ? Object.entries(certFilter.conditions).filter(([, v]) => v === 'have' || v === 'missing') : [];
  const filterActive = (tab === 'cg' || tab === 'staff') && (certFilter.noneAny || activeConditions.length > 0);
  const rowMatchesFilter = (r) => {
    if (!r.active) return false;
    if (certFilter.noneAny && certSetOf(r).size > 0) return false;
    for (const [k, want] of activeConditions) {
      if ((want === 'have') !== certSetOf(r).has(k)) return false;
    }
    return true;
  };
  const displayRows = filterActive ? baseRows.filter(rowMatchesFilter) : baseRows;
  const inactiveCount = (tab === 'cg' || tab === 'staff') ? rows.filter((r) => !r.active).length : 0;
  $('#main').innerHTML = `
  <div class="head"><div><h1>管理</h1><div class="muted small" style="margin-top:4px">選項不刪除，不用的改成停用；停用後不會出現在下拉選單，但舊紀錄仍保留。${canDelete ? '居服員／督導如果是輸入錯誤（非離職），管理者可以直接刪除。' : ''}</div></div></div>
  <nav class="tabs admin-tabs" aria-label="管理項目">${adminTabsHtml(tab)}</nav>
  ${regionDashboard}
  ${tab === 'staff' ? '<div class="card small" style="margin-bottom:16px;color:var(--ink2)">先新增人員資料並填好員編、儲存後，再用「建立帳號」設定密碼即可（登入帳號＝員編）。主任與管理者可以判定拒案、刪除紀錄、管理選項；行政僅能編輯個案清單的「結案箱年度」。</div>' : ''}
  ${(tab === 'cg' || tab === 'staff') ? `<div style="display:flex;justify-content:space-between;align-items:center;flex-wrap:wrap;gap:8px 16px;margin-bottom:12px">
    <div style="display:flex;align-items:center;flex-wrap:wrap;gap:8px 16px">
      <input type="search" id="adminSearchQ" placeholder="搜尋姓名、員編" value="${esc(adminSearch[tab])}" style="width:160px" aria-label="搜尋">
      <label class="inline-check" style="margin:0"><input type="checkbox" id="adminShowInactive" ${adminShowInactive[tab] ? 'checked' : ''}>顯示離職/停用${inactiveCount ? ` <span class="small muted">（${inactiveCount}）</span>` : ''}</label>
      ${filterActive ? `<span class="small muted">符合篩選條件：<strong>${displayRows.length}</strong> 人　<button type="button" class="link" id="adminFilterClearInline">清除篩選</button></span>` : ''}
    </div>
    <div style="position:relative" id="advFilterWrap">
      <button type="button" class="btn small" id="advFilterBtn"><svg width="14" height="14" viewBox="0 0 16 16" style="vertical-align:-2px;margin-right:4px"><path d="M1 2h14l-5.5 6.5v4.5l-3 1.5v-6L1 2z" fill="currentColor"/></svg>進階篩選${activeConditions.length + (certFilter.noneAny ? 1 : 0) ? ` <span class="small">(${activeConditions.length + (certFilter.noneAny ? 1 : 0)})</span>` : ''}</button>
      <div id="advFilterPop" class="card" style="display:none;position:absolute;right:0;top:calc(100% + 6px);z-index:20;width:300px;box-shadow:0 4px 16px rgba(0,0,0,.14)">
        <label class="inline-check" style="margin-bottom:10px"><input type="checkbox" id="advNoneAny" ${certFilter.noneAny ? 'checked' : ''}>任一張證照都沒有</label>
        <div class="stack" style="gap:8px">
          ${CERT_LIST.map(([k, l]) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px">
            <span class="small" title="${esc(l)}">${esc(CERT_ABBR[k])}</span>
            <select data-advcond="${k}" style="width:130px">
              ${opt('any', '不限', certFilter.conditions[k] || 'any')}
              ${opt('have', '已持有', certFilter.conditions[k] || 'any')}
              ${opt('missing', '未持有', certFilter.conditions[k] || 'any')}
            </select>
          </div>`).join('')}
        </div>
        <div style="display:flex;justify-content:flex-end;gap:8px;margin-top:12px"><button type="button" class="btn small" id="advClearBtn">清除篩選</button><button type="button" class="btn small primary" id="advApplyBtn">套用篩選</button></div>
      </div>
    </div>
  </div>` : ''}
  <div class="tbox"><table class="t" style="min-width:640px">
    <thead><tr>${head}<th style="width:80px">啟用</th><th style="width:90px"></th>${canDelete ? '<th style="width:70px"></th>' : ''}</tr></thead>
    <tbody>${displayRows.map((r) => `<tr data-id="${r.id}"${(tab === 'cg' || tab === 'staff') && r.active && certSetOf(r).size === 0 ? ' style="background:var(--warn-bg)"' : ''}>${cells(r)}<td><input type="checkbox" name="active" ${r.active ? 'checked' : ''} aria-label="啟用" style="width:20px;height:20px;accent-color:var(--accent)"></td><td><button type="button" class="btn small" data-save>儲存</button></td>${canDelete ? `<td><button type="button" class="link" style="color:var(--bad)" data-del="${r.id}">刪除</button></td>` : ''}</tr>`).join('')}
      <tr data-new>${cells({ name: '', sort: (rows.length ? Math.max(...rows.map((r) => r.sort || 0)) + 1 : 1), role: 'supervisor', duty_tags: ['supervisor'], employment_type: 'full', region: tab === 'cg' || tab === 'staff' ? (me.region || '') : '' })}<td><input type="checkbox" name="active" checked aria-label="啟用" style="width:20px;height:20px;accent-color:var(--accent)"></td><td><button type="button" class="btn small primary" data-add>新增</button></td>${canDelete ? '<td></td>' : ''}</tr>
    </tbody></table></div>
  <div id="ua-extra"></div>`;
  const read = (tr) => {
    const b = { name: $('[name=name]', tr).value.trim(), active: $('[name=active]', tr).checked };
    if (isOpt || tab === 'sc') b.sort = Number($('[name=sort]', tr).value) || 0;
    if (tab === 'sc') b.code = $('[name=code]', tr).value.trim() || null;
    if (tab === 'cg') {
      b.code = $('[name=code]', tr).value.trim() || null; b.region = $('[name=region]', tr).value || null;
      b.national_id = $('[name=national_id]', tr).value.trim() || null;
      b.employment_type = $('[name=employment_type]', tr).value || 'full';
      b.hire_date = $('[name=hire_date]', tr).value || null; b.resign_date = $('[name=resign_date]', tr).value || null;
      b.resign_reason = $('[name=resign_reason]', tr).value || null;
      b.resign_detail = $('[name=resign_detail]', tr).value || null;
      b.lead_supervisor_staff_id = Number($('[name=lead_supervisor_staff_id]', tr).value) || null;
      b.card_valid_from = $('[name=card_valid_from]', tr).value || null; b.card_valid_to = $('[name=card_valid_to]', tr).value || null;
      // 填了離職日就自動連動停用，不用另外再去勾「啟用」——避免忘記同步兩個欄位，
      // 導致個督檢核等其他功能看到的在職狀態不一致。反過來（取消「啟用」）不會
      // 自動帶入離職日，因為停用常常是事後才補登，當下日期不一定是真正的離職日。
      if (b.resign_date) b.active = false;
    }
    if (tab === 'staff') {
      b.code = $('[name=code]', tr).value.trim() || null; b.region = $('[name=region]', tr).value || null;
      // 管理者/行政互斥，對應 staff.role 這個單一欄位；都沒勾就是預設最低權限
      // supervisor（跟有沒有勾「居督」報表標籤無關，兩者是獨立的兩回事）。
      b.role = $('[data-idf=roleAdmin]', tr).checked ? 'admin' : $('[data-idf=roleClerk]', tr).checked ? 'clerk' : 'supervisor';
      b.duty_tags = [
        $('[data-idf=dutySupervisor]', tr).checked ? 'supervisor' : null,
        $('[data-idf=dutyOwner]', tr).checked ? 'owner' : null,
      ].filter(Boolean);
      b.employment_type = $('[name=employment_type]', tr).value || 'full';
      b.hire_date = $('[name=hire_date]', tr).value || null; b.resign_date = $('[name=resign_date]', tr).value || null;
      b.resign_reason = $('[name=resign_reason]', tr).value || null;
      b.resign_detail = $('[name=resign_detail]', tr).value || null;
      b.card_valid_from = $('[name=card_valid_from]', tr).value || null; b.card_valid_to = $('[name=card_valid_to]', tr).value || null;
      if (b.resign_date) b.active = false;
    }
    return b;
  };
  if (tab === 'cg' || tab === 'staff') $$('[name=resign_date]').forEach((input) => (input.oninput = () => {
    if (input.value) { const tr = input.closest('tr'); const activeCb = $('[name=active]', tr); if (activeCb) activeCb.checked = false; }
  }));
  // 管理者／行政是同一個 staff.role 欄位的兩種取值，不能同時成立——勾其中一個
  // 自動取消另一個，避免存檔時使用者以為兩個權限都生效。
  if (tab === 'staff') $$('[data-idf=roleAdmin]').forEach((cb) => (cb.onchange = () => {
    if (cb.checked) { const clerkCb = $('[data-idf=roleClerk]', cb.closest('tr')); if (clerkCb) clerkCb.checked = false; }
  }));
  if (tab === 'staff') $$('[data-idf=roleClerk]').forEach((cb) => (cb.onchange = () => {
    if (cb.checked) { const adminCb = $('[data-idf=roleAdmin]', cb.closest('tr')); if (adminCb) adminCb.checked = false; }
  }));
  if (tab === 'cg' || tab === 'staff') $$('[data-cert]').forEach((cb) => (cb.onchange = async () => {
    const [ptype, idStr, key] = cb.dataset.cert.split(':');
    const id = Number(idStr);
    cb.disabled = true;
    try {
      if (cb.checked) {
        const patch = { cert_key: key, updated_by_name: me.name };
        if (ptype === 'staff') patch.staff_id = id; else patch.caregiver_id = id;
        await db.upsert('special_certificates', patch, 'person_key,cert_key');
      } else {
        const idField = ptype === 'staff' ? 'staff_id' : 'caregiver_id';
        const rows = await db.all('special_certificates', { cert_key: `eq.${key}`, [idField]: `eq.${id}` });
        for (const row of rows) await db.remove('special_certificates', row.id);
      }
      toast('已更新');
      // 動態儀表板卡片是畫面一開始就算好的靜態數字，勾／取消勾選不會自動跟著變，
      // 這裡直接把對應證照的計數 +1/-1（只有在職人員才計入，跟卡片本身算法一致；
      // 「未持有」模式下方向相反）；同步更新 certMap 跟整列的黃底提示，篩選中的話
      // 這個人不再符合條件就直接把列移除，不用整頁重畫。
      const pk = `${ptype === 'staff' ? 's' : 'c'}${id}`;
      if (!certMap.has(pk)) certMap.set(pk, new Set());
      if (cb.checked) certMap.get(pk).add(key); else certMap.get(pk).delete(key);
      const person = rows.find((r) => r.id === id);
      if (person?.active) {
        const el = $(`#certTot-${tab}-${key}`);
        if (el) { const delta = certFilter.quickMode === 'have' ? (cb.checked ? 1 : -1) : (cb.checked ? -1 : 1); el.textContent = Number(el.textContent) + delta; }
      }
      const tr = cb.closest('tr');
      if (tr && person) {
        if (filterActive && !rowMatchesFilter(person)) tr.remove();
        else tr.style.background = (person.active && certSetOf(person).size === 0) ? 'var(--warn-bg)' : '';
      }
    } catch (e) { toast(e.message, true); cb.checked = !cb.checked; }
    cb.disabled = false;
  }));
  if (tab === 'cg' || tab === 'staff') $('#th-admincode').onclick = () => {
    adminCodeSortDir[tab] = adminCodeSortDir[tab] === 'asc' ? 'desc' : 'asc';
    draw();
  };
  if (tab === 'cg' || tab === 'staff') $('#adminShowInactive').onchange = (e) => { adminShowInactive[tab] = e.target.checked; draw(); };
  // 注音/拼音等輸入法選字中（compositionstart~compositionend之間）如果重畫
  // 整頁、把輸入框整個換成新的 DOM 節點，會打斷組字，導致還沒選完字就被
  // 強制送出。選字中只更新狀態、不重畫；選字結束（compositionend）或非
  // 輸入法的一般輸入（英數、刪除、貼上）才真的觸發 draw()。
  if (tab === 'cg' || tab === 'staff') {
    const searchInput = $('#adminSearchQ');
    searchInput.addEventListener('compositionstart', () => { searchInput.dataset.composing = '1'; });
    searchInput.addEventListener('compositionend', (e) => { delete searchInput.dataset.composing; adminSearch[tab] = e.target.value; draw(); });
    searchInput.oninput = (e) => {
      adminSearch[tab] = e.target.value;
      if (e.isComposing || searchInput.dataset.composing) return;
      draw();
    };
  }
  // 搜尋欄重畫後把游標還原回去，不然每打一個字整張表重畫，輸入框會被換成
  // 新的 DOM 節點、焦點跟游標位置都會不見，打字變成要一直重新點回去。這裡
  // draw() 是純同步重畫（不用等資料庫），跟觸發它的那個 input 事件在同一輪
  // 執行完畢，所以不會有「使用者還在打字、畫面卻卡在舊的那次非同步結果」
  // 的競爭問題。
  if (focusSel) {
    const el = document.getElementById('adminSearchQ');
    if (el) { el.focus(); el.setSelectionRange(focusSel.start, focusSel.end); }
  }
  if (tab === 'cg' || tab === 'staff') {
    // 快捷證照統計：點一下＝用目前「已持有／未持有」方向設條件，再點一次＝取消。
    $$('[data-quickcert]').forEach((el) => (el.onclick = () => {
      const k = el.dataset.quickcert;
      if (certFilter.conditions[k] === certFilter.quickMode) delete certFilter.conditions[k];
      else certFilter.conditions[k] = certFilter.quickMode;
      draw();
    }));
    $$('[data-quickmode]').forEach((btn) => (btn.onclick = () => { certFilter.quickMode = btn.dataset.quickmode; draw(); }));
    if ($('#adminFilterClearInline')) $('#adminFilterClearInline').onclick = () => { certFilter.conditions = {}; certFilter.noneAny = false; draw(); };
    // 進階篩選 popover：選單/勾選只改本地 draft，按「套用篩選」才寫回 certFilter
    // 並重畫；「清除篩選」直接清空並重畫。點 popover 外面或按 Esc 單純關閉、不套用。
    const popWrap = $('#advFilterWrap'); const pop = $('#advFilterPop'); const btn = $('#advFilterBtn');
    const draft = { conditions: { ...certFilter.conditions }, noneAny: certFilter.noneAny };
    const closePop = () => {
      pop.style.display = 'none';
      if (advFilterPopOutsideHandler) { document.removeEventListener('click', advFilterPopOutsideHandler); advFilterPopOutsideHandler = null; }
    };
    btn.onclick = (e) => {
      e.stopPropagation();
      const willOpen = pop.style.display === 'none';
      closePop();
      if (willOpen) {
        pop.style.display = 'block';
        advFilterPopOutsideHandler = (ev) => { if (!popWrap.contains(ev.target)) closePop(); };
        setTimeout(() => document.addEventListener('click', advFilterPopOutsideHandler), 0);
      }
    };
    $('#advNoneAny').onchange = (e) => { draft.noneAny = e.target.checked; };
    $$('[data-advcond]').forEach((sel) => (sel.onchange = () => { draft.conditions[sel.dataset.advcond] = sel.value === 'any' ? undefined : sel.value; }));
    $('#advApplyBtn').onclick = () => { certFilter.conditions = draft.conditions; certFilter.noneAny = draft.noneAny; closePop(); draw(); };
    $('#advClearBtn').onclick = () => { certFilter.conditions = {}; certFilter.noneAny = false; closePop(); draw(); };
  }
  $$('[data-save]').forEach((btn) => (btn.onclick = async () => {
    const tr = btn.closest('tr'); const b = read(tr);
    if (!b.name) { toast('名稱不能空白', true); return; }
    try {
      await db.update(T.table, Number(tr.dataset.id), b); await loadLookups();
      if (tab === 'cg') await syncEduCreditCardDates(b.code, b.card_valid_from, b.card_valid_to);
      toast('已儲存'); render();
    } catch (e) { toast(e.message, true); }
  }));
  $('[data-add]').onclick = async () => {
    const b = read($('[data-new]'));
    if (!b.name) { toast('請輸入名稱', true); return; }
    try {
      await db.insert(T.table, b); await loadLookups();
      if (tab === 'cg') await syncEduCreditCardDates(b.code, b.card_valid_from, b.card_valid_to);
      toast('已新增'); render();
    } catch (e) { toast(/duplicate|unique/.test(e.message) ? '這個名稱已經存在' : e.message, true); }
  };
  if (canDelete) $$('[data-del]').forEach((btn) => (btn.onclick = async () => {
    const tr = btn.closest('tr');
    const name = $('[name=name]', tr).value.trim();
    const ok = await confirmBox(`確定要刪除「${name}」嗎？這個動作無法復原。如果這個人已經有媒合紀錄或問案等資料引用，系統會拒絕刪除。`, '刪除', true);
    if (!ok) return;
    try { await db.remove(T.table, Number(btn.dataset.del)); await loadLookups(); toast('已刪除'); render(); }
    catch (e) { toast(/foreign key|violates/.test(e.message) ? '這個人已經有媒合紀錄或問案等資料引用，無法刪除，請改成停用' : e.message, true); }
  }));
  if (tab === 'staff') $$('[data-acct]').forEach((btn) => (btn.onclick = async () => {
    const staffId = Number(btn.dataset.id);
    const tr = btn.closest('tr');
    const name = $('[name=name]', tr).value.trim();
    const act = btn.dataset.acct;
    if (act === 'create') {
      promptPassword(`建立「${name}」的登入帳號`, async (pw) => {
        const r = await callStaffAccount('create', staffId, { password: pw });
        toast(`已建立帳號（${r.email}）`); render();
      });
    } else if (act === 'reset') {
      promptPassword(`重設「${name}」的密碼`, async (pw) => {
        await callStaffAccount('reset_password', staffId, { password: pw });
        toast('已重設密碼');
      });
    } else if (act === 'delete') {
      const ok = await confirmBox(`確定要刪除「${name}」的登入帳號嗎？刪除後這個人需要重新建立帳號才能登入。`, '刪除帳號', true);
      if (!ok) return;
      try { await callStaffAccount('delete', staffId); toast('已刪除帳號'); render(); }
      catch (e) { toast(e.message, true); }
    }
  }));
  } // end draw()
  if (tab === 'units') await drawUnitAbbrSection($('#ua-extra'));
}

// 「頁面權限」：以角色為單位的頁面可見性矩陣（role_page_permissions），只控制
// 「這個角色看不看得到、進不進得去某個頁面」，不碰頁面裡面寫死的細部操作權限
// （只有管理者能刪帳號、只有主任能跨區編輯那些，繼續維持原樣，不受這裡影響）。
// PAGE_LIST 要跟 drawNav()／render() 路由裡用的 page_key 保持一致，新增頁面時
// 兩邊都要記得加。
// 「統計」的子頁籤（STATS_TABS）各自再用 stats_<key> 這個 page_key 獨立開關，跟
// 「統計」本身（整個導覽列看不看得到）分開控制——見 drawNav()／viewStats() 裡的
// canSeePage(`stats_${k}`)。STATS_TABS 新增子頁籤時這裡也要跟著加一行。
const PAGE_LIST = [
  { key: 'inquiries', label: '問案' }, { key: 'cases', label: '個案清單' }, { key: 'report', label: '派案紀錄' },
  { key: 'stats', label: '統計' },
  ...STATS_TABS.map(([k, l]) => ({ key: `stats_${k}`, label: `統計－${l}` })),
  { key: 'visitaudit', label: '家電訪稽核' }, { key: 'todos', label: '待辦事項' },
  { key: 'cgaudit', label: '居服員稽核' }, { key: 'cgsup', label: '個督檢核' }, { key: 'judge', label: '拒案判定' },
  { key: 'synclog', label: '同步紀錄' }, { key: 'admin', label: '管理' }, { key: 'reports', label: '報表中心' },
];
const PAGE_PERM_ROLES = [['supervisor', '督導'], ['director', '主任'], ['admin', '管理者'], ['clerk', '行政']];
// 「業務權限」：通用的業務授權表（staff_permission_grants），目前只有兩項，
// 之後若有其他業務也要分權限，直接在 BUSINESS_PERMISSIONS 這個清單加一筆即可，
// 不用動資料庫結構。只有管理者（isAdmin，不含主任）能勾選/取消——跟 RLS 的
// insert/delete 政策一致；主任看得到這頁但勾選框停用，方便知道目前授權狀況，
// 但不能自己改。
const BUSINESS_PERMISSIONS = [
  { key: 'cg_supervision_paper_check', label: '個督紙本勾稽' },
  { key: 'meeting_attendance_edit', label: '月會出席登錄' },
];
let businessPermCodeSort = 'asc';
// 權限管理：原本「頁面權限」（角色能不能看到/進入某個頁面）跟「業務權限」
// （個別同仁能不能操作特定業務）是兩個分頁，要來回切換才能看完整個權限設定，
// 使用者反應太繁瑣——合併成一頁，上半部角色×頁面矩陣、下半部同仁×業務矩陣，
// 一次呈現完，不用再切分頁；底層資料表／判斷邏輯（canSeePage／hasPerm）完全
// 沒變，純粹只是畫面合併。
async function viewPermAdmin() {
  $('#main').innerHTML = `
  <h1>管理</h1>
  <nav class="tabs admin-tabs" aria-label="管理項目">${adminTabsHtml('perm')}</nav>
  <div id="perm-pages"><p class="muted">載入中…</p></div>
  <div id="perm-business" style="margin-top:24px"><p class="muted">載入中…</p></div>`;
  await Promise.all([drawPagePermSection($('#perm-pages')), drawBusinessPermSection($('#perm-business'))]);
}
async function drawPagePermSection(box) {
  const rows = await db.all('role_page_permissions', { order: 'role' });
  const visMap = new Map(rows.map((r) => [`${r.role}:${r.page_key}`, r.visible]));
  const canEdit = isAdmin();
  box.innerHTML = `
  <h2 style="margin:0 0 8px">頁面權限</h2>
  <div class="muted small" style="margin-bottom:16px">設定每個角色在導覽列能不能看到、能不能進入某個頁面；頁面裡面原本的細部操作權限（例如只有管理者能刪帳號）不受這裡影響。${canEdit ? '' : '　<span style="color:var(--warn)">只有管理者能修改這份設定。</span>'}</div>
  <div class="tbox"><table class="t">
    <thead><tr><th>頁面</th>${PAGE_PERM_ROLES.map(([, l]) => `<th>${l}</th>`).join('')}</tr></thead>
    <tbody>${PAGE_LIST.map((p) => `<tr data-page="${p.key}">
      <td>${esc(p.label)}</td>
      ${PAGE_PERM_ROLES.map(([role]) => `<td><input type="checkbox" data-role="${role}" ${visMap.get(`${role}:${p.key}`) !== false ? 'checked' : ''} ${canEdit ? '' : 'disabled'}></td>`).join('')}
    </tr>`).join('')}</tbody>
  </table></div>`;
  if (canEdit) $$('[data-role]', box).forEach((cb) => (cb.onchange = async () => {
    const role = cb.dataset.role, pageKey = cb.closest('tr').dataset.page;
    cb.disabled = true;
    try {
      await db.upsert('role_page_permissions', { role, page_key: pageKey, visible: cb.checked }, 'role,page_key');
      await loadLookups(); toast('已更新');
    } catch (e) { toast(e.message, true); cb.checked = !cb.checked; }
    cb.disabled = false;
  }));
}
async function drawBusinessPermSection(box) {
  const [staff, grants] = await Promise.all([
    db.all('staff', { active: 'eq.true', order: 'code,name' }),
    db.all('staff_permission_grants', {}),
  ]);
  const dir = businessPermCodeSort === 'asc' ? 1 : -1;
  staff.sort((a, b) => dir * (a.code || '').localeCompare(b.code || '', undefined, { numeric: true }));
  const grantSet = new Set(grants.map((g) => `${g.staff_id}:${g.permission_key}`));
  const canEdit = isAdmin();
  box.innerHTML = `
  <h2 style="margin:0 0 8px">業務權限</h2>
  <div class="muted small" style="margin-bottom:16px">指派特定業務的管理權限給同仁，不分區域限制；主任與管理者不受此表限制，一律可操作全部業務。${canEdit ? '' : '　<span style="color:var(--warn)">只有管理者能修改這份授權清單。</span>'}</div>
  <div class="tbox"><table class="t">
    <thead><tr><th id="th-permcode" style="cursor:pointer;user-select:none" title="點擊排序">員編 <span class="small muted">${businessPermCodeSort === 'asc' ? '▲' : '▼'}</span></th><th>姓名</th><th>角色</th>${BUSINESS_PERMISSIONS.map((p) => `<th>${esc(p.label)}</th>`).join('')}</tr></thead>
    <tbody>${staff.map((s) => `<tr data-sid="${s.id}">
      <td class="nowrap">${esc(s.code || '')}</td><td>${esc(s.name)}</td><td>${esc({ supervisor: '督導', director: '主任', admin: '管理者', clerk: '行政' }[s.role] || s.role)}</td>
      ${BUSINESS_PERMISSIONS.map((p) => `<td><input type="checkbox" data-perm="${p.key}" ${grantSet.has(`${s.id}:${p.key}`) ? 'checked' : ''} ${canEdit ? '' : 'disabled'}></td>`).join('')}
    </tr>`).join('') || '<tr><td colspan="99" class="empty">沒有在職人員</td></tr>'}</tbody>
  </table></div>`;
  $('#th-permcode', box).onclick = () => { businessPermCodeSort = businessPermCodeSort === 'asc' ? 'desc' : 'asc'; drawBusinessPermSection(box); };
  if (canEdit) $$('[data-perm]', box).forEach((cb) => (cb.onchange = async () => {
    const staffId = Number(cb.closest('tr').dataset.sid);
    const key = cb.dataset.perm;
    cb.disabled = true;
    try {
      if (cb.checked) await db.insert('staff_permission_grants', { staff_id: staffId, permission_key: key, granted_by: me.id });
      else {
        // 不信任頁面載入當下那份舊的 grants 陣列（同一次頁面停留可能勾了又取消好幾次，
        // 陣列裡不會有剛剛才新增的那筆），改成即時查一次目前的實際 id 再刪除。
        const rows = await db.all('staff_permission_grants', { staff_id: `eq.${staffId}`, permission_key: `eq.${key}` });
        if (rows[0]) await db.remove('staff_permission_grants', rows[0].id);
      }
      await loadLookups(); toast('已更新');
    } catch (e) { toast(e.message, true); cb.checked = !cb.checked; }
    cb.disabled = false;
  }));
}

// 「轉介單位」管理頁的附加區塊：A單位縮寫（個案清單用）。轉介單位名稱本身就是短、
// 乾淨的單位名稱（佳耀、友福、博樂…），直接拿來當 A單位名稱的縮寫比對關鍵字，
// 不用另外維護一份關鍵字清單——新增/改轉介單位名稱，縮寫比對結果會自動跟著變。
async function drawUnitAbbrSection(box) {
  box.innerHTML = '<p class="muted">載入中…</p>';
  const [roster, abbrs] = await Promise.all([
    db.all('case_roster', { select: 'unit_name' }),
    db.all('unit_abbrs', { order: 'full_name' }),
  ]);
  const abbrByName = new Map(abbrs.map((a) => [a.full_name, a]));
  const unitLabel = makeUnitLabelResolver(abbrs, L.units);
  const names = new Set([...roster.map((r) => r.unit_name).filter(Boolean), ...abbrs.map((a) => a.full_name)]);
  const sorted = [...names].sort();

  box.innerHTML = `
  <div class="card stack" style="margin-top:16px">
    <div>
      <h2 style="margin:0">A單位縮寫（個案清單用）</h2>
      <p class="small muted" style="margin:4px 0 0">「個案清單」頁面的 A單位名稱常常是落落長的全名，且同一機構可能有好幾種寫法（例如多一個「(A)」）。系統會直接用上面「轉介單位」裡啟用中的名稱當關鍵字：A單位全名只要包含某個轉介單位名稱，就自動顯示那個短名稱；不用另外維護一份縮寫清單，新增/修改轉介單位就會同步生效。全名完全比對優先於關鍵字；比對不到的話，底下可以針對個別全名單獨設定。</p>
    </div>
    <div class="tbox"><table class="t"><thead><tr><th>A單位全名</th><th style="width:220px">縮寫</th><th style="width:70px"></th></tr></thead>
      <tbody>${sorted.map((n) => {
        const hasExact = abbrByName.has(n);
        const inherited = !hasExact ? unitLabel(n) : null;
        const inheritedHint = inherited && inherited !== n ? inherited : '例：佳耀';
        return `<tr><td>${esc(n)}</td><td><input type="text" class="uaInput" data-name="${esc(n)}" data-orig="${esc(abbrByName.get(n)?.abbr || '')}" value="${esc(abbrByName.get(n)?.abbr || '')}" placeholder="${esc(inheritedHint)}"></td>
        <td>${hasExact ? `<button type="button" class="link" style="color:var(--bad)" data-uadel="${abbrByName.get(n).id}">移除</button>` : ''}</td></tr>`;
      }).join('') || '<tr><td colspan="3" class="empty">「個案清單」目前還沒有資料，沒有 A單位可以設定</td></tr>'}</tbody></table></div>
    <p class="small muted" style="margin:0">「移除」只會從這份個別覆蓋清單刪除，不會動到個案清單本身的資料；如果來源檔案的 A單位名稱寫法沒改，下次重新整理個案清單後這個全名可能會再出現。</p>
  </div>`;

  $$('.uaInput').forEach((input) => {
    input.onblur = async () => {
      const abbr = input.value.trim();
      if (abbr === input.dataset.orig) return; // 沒改過（含「本來就空白、還是空白」），不用存
      if (!abbr) { toast('留白不會覆蓋，要清除已設定的縮寫請按「移除」', true); return; }
      try {
        await db.upsert('unit_abbrs', { full_name: input.dataset.name, abbr, updated_by_name: me.name }, 'full_name');
        input.dataset.orig = abbr; toast('已儲存');
      } catch (e) { toast(e.message, true); }
    };
  });
  $$('[data-uadel]').forEach((btn) => (btn.onclick = async () => {
    if (!(await confirmBox('確定要從縮寫設定清單移除這一列嗎？', '移除', true))) return;
    try { await db.remove('unit_abbrs', Number(btn.dataset.uadel)); toast('已移除'); drawUnitAbbrSection(box); } catch (e) { toast(e.message, true); }
  }));
}

/* ================= 待辦事項 ================= */
// 四象限（每月/臨時 × 主管交辦/自己建立）純粹是前端分類方式，資料庫只有一張
// todos 表：source_template_id 有值＝每月範本自動產生的實例；created_by_staff_id
// 是不是自己＝主管交辦 vs 自己建立。範本（is_monthly=true）本身不是任務，不進
// 四象限，另外收在「每月範本設定」區塊管理。見 sql/22_todos.sql 的完整設計說明。
const todoRpc = (name, args) => rest('POST', `rpc/${name}`, { body: args || {} });
let todoState = { showTemplates: false, viewStaffId: null, q: '', expandedDone: {} };

async function viewTodos() {
  // 管理者/主任可以切換「檢視某位督導」，看他身上被指派的所有待辦事項（不限
  // 是誰建立的）；一般督導看不到這個切換，只能看自己相關的（RLS 本來就擋住了，
  // 這裡只是不顯示切換選單，不是另一層安全機制）。
  const viewOptions = isDirector()
    ? `<label class="inline-check">檢視 <select id="todoViewStaff">${opt('', '我自己', todoState.viewStaffId)}${L.staff.filter((s) => s.active && s.role !== 'clerk').map((s) => opt(s.id, `${s.name}${s.region ? `（${s.region}）` : ''}`, todoState.viewStaffId)).join('')}</select></label>`
    : '';
  $('#main').innerHTML = `
  <div class="head"><div><h1>待辦事項</h1><div class="muted small" style="margin-top:4px">${todoState.viewStaffId ? `正在檢視 ${esc(L.staffById[todoState.viewStaffId]?.name || '')} 的待辦事項（他建立的或被指派給他的）。` : '每月交辦與臨時待辦，主管與督導可以互相指派，只看得到自己建立或被指派的項目。'}</div></div>
    <div class="right">${viewOptions}<button type="button" class="btn primary" id="todoNew">＋ 新增待辦事項</button></div></div>
  <div class="card filters" style="margin-bottom:16px"><input type="search" class="grow" id="todoQ" placeholder="搜尋標題、內容關鍵字" value="${esc(todoState.q)}" aria-label="搜尋"></div>
  <div id="todo-body"><p class="muted">載入中…</p></div>`;
  $('#todoNew').onclick = () => openTodoEditor(null, [], () => viewTodos());
  $('#todoViewStaff')?.addEventListener('change', (e) => { todoState.viewStaffId = e.target.value ? Number(e.target.value) : null; viewTodos(); });
  const box = $('#todo-body');
  // 每次打開頁面先確保這個月該產生的每月任務都產生了，任何人打開都可以觸發，
  // 用資料庫那邊的 unique index 擋重複，併發也安全，失敗不擋顯示。
  try { await todoRpc('generate_due_monthly_todos'); } catch { /* 忽略，資料仍會正常顯示，只是可能少這個月的新實例 */ }
  let todos, assignees;
  try {
    [todos, assignees] = await Promise.all([
      db.all('todos', { order: 'due_date.asc.nullslast,id.desc' }),
      // todo_assignees 是複合主鍵（todo_id, staff_id），沒有 id 欄位，db.all() 沒指定
      // order 時預設的「id 遊標分頁」用不了，這裡用 offset 分頁（表很小，不用擔心效能）。
      db.all('todo_assignees', { order: 'todo_id' }),
    ]);
  } catch (e) { box.innerHTML = `<div class="card"><p class="err-text">${esc(e.message)}</p></div>`; return; }
  const assigneesByTodo = {};
  const assigneeDoneByTodo = {}; // { todo_id: { staff_id: completed_at|null } }：每人獨立的完成狀態。
  assignees.forEach((a) => {
    (assigneesByTodo[a.todo_id] ||= []).push(a.staff_id);
    (assigneeDoneByTodo[a.todo_id] ||= {})[a.staff_id] = a.completed_at;
  });
  const namesOf = (id) => (assigneesByTodo[id] || []).map((sid) => L.staffById[sid]?.name).filter(Boolean).join('、') || '—';
  // 指派對象清單附上每人的完成狀態（✓），不是只看整筆任務的彙總狀態，
  // 這樣才看得出「誰做完了、誰還沒」。
  const namesWithStatusOf = (id) => (assigneesByTodo[id] || [])
    .map((sid) => `${esc(L.staffById[sid]?.name || '')}${assigneeDoneByTodo[id]?.[sid] ? ' <span style="color:var(--ok)">✓</span>' : ''}`)
    .join('、') || '—';

  // 完成通知：我是建立者、對方已經標記完成但我還沒讀過的，列出來提醒（站內通知，
  // 沒有 email/簡訊管道，讀過之後按「知道了」清掉，對應 completed_ack_at）。
  const unacked = todos.filter((t) => t.created_by_staff_id === me.id && t.status === '已完成' && !t.completed_ack_at);

  const templates = todos.filter((t) => t.is_monthly);
  const canVisit = (t) => isDirector() || t.created_by_staff_id === me.id || (assigneesByTodo[t.id] || []).includes(me.id);
  // 管理者選了「檢視某位督導」時，viewerId 換成那位督導，四象限的分類基準跟著換；
  // 同時只留下「跟那個人有關」的（他建立的，或指派給他的），不然會看到一堆完全
  // 不相干的任務。
  const viewerId = todoState.viewStaffId || me.id;
  const viewingOther = Boolean(todoState.viewStaffId);
  const viewerName = viewingOther ? (L.staffById[viewerId]?.name || '未知') : null;
  const isAssignedToViewer = (t) => (assigneesByTodo[t.id] || []).includes(viewerId);
  // 分類基準改成「有沒有指派給檢視對象自己」，不是單純看「誰建立的」：自己建立、
  // 但指派對象裡也包含自己（或檢視對象自己）的任務，算「被指派」，不算「派出去」——
  // 這種情況代表這件事也是他自己要做的，不是單純丟給別人。只有「自己建立、指派
  // 名單裡完全沒有自己」才算純粹派出去的事項。
  const relevantToViewer = (t) => t.created_by_staff_id === viewerId || isAssignedToViewer(t);

  const renderRow = (t) => {
    const overdue = t.status === '待處理' && t.due_date && t.due_date < todayISO();
    const total = (assigneesByTodo[t.id] || []).length;
    const doneCount = (assigneesByTodo[t.id] || []).filter((sid) => assigneeDoneByTodo[t.id]?.[sid]).length;
    // 整筆的「已完成」徽章＝所有指派對象都完成了；還沒全部完成但已經有人完成，
    // 用小字顯示進度（x/y），讓人看得出「做了一部分」跟「完全沒人做」的差別。
    const badge = t.status === '已完成'
      ? ' <span class="small" style="color:var(--ok)">✓ 已完成</span>'
      : (doneCount > 0 ? ` <span class="small muted">（已完成 ${doneCount}/${total}）</span>` : '');
    // 完成/取消完成按鈕只操作「檢視對象」自己的完成狀態：一般人只能是自己
    // （viewerId === me.id），主任/管理者用上方「檢視」切換時可以代那位督導標記。
    const canToggle = isAssignedToViewer(t) && (viewerId === me.id || isDirector());
    const viewerDone = Boolean(assigneeDoneByTodo[t.id]?.[viewerId]);
    return `<div class="card" style="margin-bottom:8px;padding:14px">
      <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap">
        <div>
          <div>${t.is_urgent ? '<span style="color:var(--bad);font-weight:700">急</span> ' : ''}<strong>${esc(t.title)}</strong>${badge}</div>
          <div class="small muted" style="margin-top:2px">指派給：${namesWithStatusOf(t.id)}　建立：${esc(L.staffById[t.created_by_staff_id]?.name || '')}${t.due_date ? `　截止：${fmtDate(t.due_date)}${overdue ? ' <span style="color:var(--bad)">（已逾期）</span>' : ''}` : ''}</div>
          ${t.content ? `<div class="small" style="margin-top:6px;white-space:pre-wrap">${esc(t.content)}</div>` : ''}
        </div>
        <div style="display:flex;gap:6px;flex-shrink:0">
          ${canToggle ? (viewerDone
            ? `<button type="button" class="btn small" data-treopen="${t.id}" data-target="${viewerId}">取消完成</button>`
            : `<button type="button" class="btn small" data-tcomplete="${t.id}" data-target="${viewerId}">完成</button>`) : ''}
          ${(isDirector() || t.created_by_staff_id === me.id) ? `<button type="button" class="btn small" data-tedit="${t.id}">編輯</button><button type="button" class="btn small" style="color:var(--bad)" data-tdel="${t.id}">刪除</button>` : ''}
        </div>
      </div>
    </div>`;
  };

  const DONE_COLLAPSED_COUNT = 5;
  const drawTodoBody = () => {
    const q = todoState.q.trim().toLowerCase();
    // 搜尋關鍵字比對標題跟內容，沒有做分數排名，單純子字串比對，跟系統裡其他
    // 搜尋框（問案列表、個案清單等）同一套簡單風格，不用額外猜排序邏輯。
    const matchesQ = (t) => !q || t.title.toLowerCase().includes(q) || (t.content || '').toLowerCase().includes(q);
    const actionable = todos.filter((t) => !t.is_monthly && matchesQ(t));
    const quadrant = (assignedBucket, monthly) => actionable.filter((t) =>
      Boolean(t.source_template_id) === monthly && canVisit(t) && relevantToViewer(t)
      && (assignedBucket ? isAssignedToViewer(t) : (t.created_by_staff_id === viewerId && !isAssignedToViewer(t))));
    // 「被指派」象限（assignedBucket=true）：待處理／已完成是看檢視對象自己的
    // 完成狀態（每人獨立，不受其他被指派人影響）。「指派出去」象限：檢視對象
    // 沒有被指派在裡面，看不到「自己有沒有做」，只能看整筆任務的彙總狀態
    // （t.status，所有指派對象都完成才算完成），當成進度追蹤用。
    const quads = [
      ['monthly-assigned', `每月交辦（${viewingOther ? `${esc(viewerName)}被指派` : '被指派'}）`, quadrant(true, true), true],
      ['monthly-out', `每月交辦（${viewingOther ? `${esc(viewerName)}指派出去` : '自己指派出去'}）`, quadrant(false, true), false],
      ['adhoc-assigned', `臨時待辦（${viewingOther ? `${esc(viewerName)}被指派` : '被指派'}）`, quadrant(true, false), true],
      ['adhoc-out', `臨時待辦（${viewingOther ? `${esc(viewerName)}指派出去` : '自己指派出去'}）`, quadrant(false, false), false],
    ];

    box.innerHTML = `
    ${unacked.length ? `<div class="card" style="margin-bottom:16px;border-color:var(--ok)">
      <h2 style="margin:0 0 8px">完成通知（${unacked.length}）</h2>
      ${unacked.map((t) => `<div class="small" style="margin-bottom:6px">${esc(L.staffById[t.completed_by_staff_id]?.name || '（不明人員）')} 已完成你指派的「${esc(t.title)}」（${fmtTime(t.completed_at)}） <button type="button" class="link" data-tack="${t.id}">知道了</button></div>`).join('')}
    </div>` : ''}
    <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
      ${quads.map(([key, label, rows, assignedQuadrant]) => {
        // 待處理跟已完成分開列，待處理永遠排前面，一眼就看得出還有什麼沒做完。
        // 已完成預設只顯示最近 5 筆（依完成時間新到舊排序），避免做完的事情越
        // 堆越多，把真正要看的待處理清單擠到畫面下面，有需要再展開看全部。
        const viewerDoneAt = (t) => assigneeDoneByTodo[t.id]?.[viewerId] || null;
        const isDone = assignedQuadrant ? (t) => Boolean(viewerDoneAt(t)) : (t) => t.status === '已完成';
        const doneAt = assignedQuadrant ? viewerDoneAt : (t) => t.completed_at;
        const pending = rows.filter((t) => !isDone(t));
        const done = rows.filter((t) => isDone(t)).sort((a, b) => (doneAt(b) || '').localeCompare(doneAt(a) || ''));
        const expanded = Boolean(todoState.expandedDone[key]);
        const doneShown = expanded ? done : done.slice(0, DONE_COLLAPSED_COUNT);
        return `<div class="card">
        <h2 style="margin:0 0 10px">${label}（${rows.length}）</h2>
        <h3 class="small muted" style="margin:0 0 8px">待處理（${pending.length}）</h3>
        ${pending.length ? pending.map(renderRow).join('') : '<p class="muted small">目前沒有待處理的任務。</p>'}
        <h3 class="small muted" style="margin:16px 0 8px">已完成（${done.length}）</h3>
        ${doneShown.length ? doneShown.map(renderRow).join('') : '<p class="muted small">目前沒有已完成的任務。</p>'}
        ${done.length > DONE_COLLAPSED_COUNT ? `<button type="button" class="btn small" data-tdonetoggle="${key}">${expanded ? '收合' : `展開全部（${done.length}）`}</button>` : ''}
      </div>`;
      }).join('')}
    </div>
    <div class="card" style="margin-top:16px">
      <div style="display:flex;justify-content:space-between;align-items:center">
        <h2 style="margin:0">每月範本設定（${templates.length}）</h2>
        <button type="button" class="btn small" id="todoTplToggle">${todoState.showTemplates ? '收合' : '展開'}</button>
      </div>
      ${todoState.showTemplates ? (templates.length ? templates.filter(canVisit).map((t) => `<div class="card" style="margin:10px 0 0">
        <div style="display:flex;justify-content:space-between;gap:8px;flex-wrap:wrap">
          <div><strong>${esc(t.title)}</strong>${t.active ? '' : ' <span class="small muted">（已停用，不再產生新實例）</span>'}
            <div class="small muted">每月 ${t.monthly_day ? `${t.monthly_day} 號` : '月底'} 到期；指派給：${esc(namesOf(t.id))}</div>
          </div>
          <div style="display:flex;gap:6px;flex-shrink:0">
            <button type="button" class="btn small" data-tpltoggle="${t.id}">${t.active ? '停用' : '啟用'}</button>
            <button type="button" class="btn small" data-tedit="${t.id}">編輯</button>
            <button type="button" class="btn small" style="color:var(--bad)" data-tdel="${t.id}">刪除</button>
          </div>
        </div>
      </div>`).join('') : '<p class="muted small" style="margin:10px 0 0">還沒有設定每月範本。</p>') : ''}
    </div>`;

    $('#todoTplToggle')?.addEventListener('click', () => { todoState.showTemplates = !todoState.showTemplates; drawTodoBody(); });
    $$('[data-tdonetoggle]').forEach((b) => (b.onclick = () => { todoState.expandedDone[b.dataset.tdonetoggle] = !todoState.expandedDone[b.dataset.tdonetoggle]; drawTodoBody(); }));
    $$('[data-tack]').forEach((b) => (b.onclick = async () => {
      try { await db.update('todos', Number(b.dataset.tack), { completed_ack_at: new Date().toISOString() }); viewTodos(); }
      catch (e) { toast(e.message, true); }
    }));
    $$('[data-tcomplete]').forEach((b) => (b.onclick = async () => {
      try { await todoRpc('complete_todo_assignee', { p_todo_id: Number(b.dataset.tcomplete), p_staff_id: Number(b.dataset.target) }); toast('已標記完成'); refreshMyTodoCount(); viewTodos(); }
      catch (e) { toast(e.message, true); }
    }));
    $$('[data-treopen]').forEach((b) => (b.onclick = async () => {
      try { await todoRpc('reopen_todo_assignee', { p_todo_id: Number(b.dataset.treopen), p_staff_id: Number(b.dataset.target) }); toast('已重新開啟'); refreshMyTodoCount(); viewTodos(); }
      catch (e) { toast(e.message, true); }
    }));
    $$('[data-tpltoggle]').forEach((b) => (b.onclick = async () => {
      const t = templates.find((x) => x.id === Number(b.dataset.tpltoggle));
      try { await db.update('todos', t.id, { active: !t.active }); viewTodos(); } catch (e) { toast(e.message, true); }
    }));
    $$('[data-tedit]').forEach((b) => (b.onclick = () => {
      const t = todos.find((x) => x.id === Number(b.dataset.tedit));
      openTodoEditor(t, assigneesByTodo[t.id] || [], () => viewTodos());
    }));
    $$('[data-tdel]').forEach((b) => (b.onclick = async () => {
      if (!(await confirmBox('確定要刪除這筆待辦事項嗎？無法復原（如果是每月範本，之後也不會再自動產生新的）。', '刪除', true))) return;
      try { await db.remove('todos', Number(b.dataset.tdel)); toast('已刪除'); refreshMyTodoCount(); viewTodos(); } catch (e) { toast(e.message, true); }
    }));
  };
  // 中文注音/拼音輸入法組字期間先不重畫（不然選字選到一半畫面被打斷），等選字
  // 完成才重畫；重畫完後把焦點、游標位置還原回搜尋框，跟「問案」「個案清單」
  // 列表同一套處理方式。
  const todoQ = $('#todoQ');
  let todoQComposing = false;
  const scheduleTodoQDraw = () => {
    clearTimeout(drawTodoBody._t);
    drawTodoBody._t = setTimeout(() => {
      const cursor = todoQ.selectionStart;
      drawTodoBody();
      const i = $('#todoQ');
      if (i) { i.focus(); i.setSelectionRange(cursor, cursor); }
    }, 250);
  };
  todoQ.addEventListener('compositionstart', () => { todoQComposing = true; });
  todoQ.addEventListener('compositionend', () => { todoQComposing = false; todoState.q = todoQ.value; scheduleTodoQDraw(); });
  todoQ.oninput = (e) => {
    todoState.q = e.target.value;
    if (todoQComposing) return;
    scheduleTodoQDraw();
  };
  drawTodoBody();
}

function openTodoEditor(t, currentAssigneeIds, afterDone) {
  const isEdit = Boolean(t);
  t = t || { title: '', content: '', is_urgent: false, is_monthly: false, monthly_day: null, due_date: '' };
  // 指派對象：在職、非行政角色（行政只負責結案箱年度，不參與待辦事項）。
  const pool = L.staff.filter((s) => s.active && s.role !== 'clerk');
  modal(`<h2>${isEdit ? '編輯待辦事項' : '新增待辦事項'}</h2>
    <div class="stack">
      <label class="f">標題 <span class="req">*</span><input type="text" name="title" value="${esc(t.title)}"></label>
      <label class="f spanall">內容<textarea name="content" style="min-height:70px">${esc(t.content || '')}</textarea></label>
      <label class="inline-check"><input type="checkbox" name="is_urgent" ${t.is_urgent ? 'checked' : ''}>緊急事項（標題旁會顯示紅色「急」）</label>
      <label class="inline-check"><input type="checkbox" name="is_monthly" ${t.is_monthly ? 'checked' : ''}>每月交辦事項（每月自動產生一筆新任務，不用每月重新指定）</label>
      <label class="f" id="todo-due-wrap">截止日期<input type="date" name="due_date" value="${esc(t.due_date || '')}"></label>
      <label class="f" id="todo-monthly-wrap" hidden>每月第幾號到期<input type="number" name="monthly_day" min="1" max="31" value="${t.monthly_day || ''}" placeholder="留空＝每月最後一天"></label>
      <div class="f spanall">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span>指派對象</span>
          <span style="display:flex;gap:6px">
            <button type="button" class="btn small" data-selregion="新莊">全選新莊</button>
            <button type="button" class="btn small" data-selregion="淡水">全選淡水</button>
          </span>
        </div>
        <div class="checks" style="margin-top:6px">${pool.map((s) => `<label><input type="checkbox" class="todo-assignee" value="${s.id}" data-region="${esc(s.region || '')}" ${currentAssigneeIds.includes(s.id) ? 'checked' : ''}>${esc(s.name)}${s.region ? `（${esc(s.region)}）` : ''}</label>`).join('')}</div>
      </div>
      <p class="err-text" id="todoerr" hidden></p>
    </div>
    <div class="acts"><button type="button" class="btn" data-no>取消</button><button type="button" class="btn primary" data-yes>${isEdit ? '儲存' : '建立'}</button></div>`,
  (m, close) => {
    const syncDueMode = () => {
      const monthly = $('[name=is_monthly]', m).checked;
      $('#todo-due-wrap', m).hidden = monthly;
      $('#todo-monthly-wrap', m).hidden = !monthly;
    };
    $('[name=is_monthly]', m).onchange = syncDueMode; syncDueMode();
    $$('[data-selregion]', m).forEach((b) => (b.onclick = () => {
      $$('.todo-assignee', m).forEach((cb) => { if (cb.dataset.region === b.dataset.selregion) cb.checked = true; });
    }));
    $('[data-no]', m).onclick = close;
    $('[data-yes]', m).onclick = async () => {
      const er = $('#todoerr', m); er.hidden = true;
      const title = $('[name=title]', m).value.trim();
      const content = $('[name=content]', m).value.trim() || null;
      const is_urgent = $('[name=is_urgent]', m).checked;
      const is_monthly = $('[name=is_monthly]', m).checked;
      const monthly_day = is_monthly ? (Number($('[name=monthly_day]', m).value) || null) : null;
      const due_date = is_monthly ? null : ($('[name=due_date]', m).value || null);
      const assigneeIds = $$('.todo-assignee:checked', m).map((cb) => Number(cb.value));
      const miss = [];
      if (!title) miss.push('標題');
      if (!assigneeIds.length) miss.push('指派對象');
      if (miss.length) { er.textContent = `請填寫：${miss.join('、')}`; er.hidden = false; return; }
      const btn = $('[data-yes]', m); btn.disabled = true;
      try {
        let id;
        if (isEdit) {
          id = t.id;
          await db.update('todos', id, { title, content, is_urgent, is_monthly, monthly_day, due_date });
          await rest('DELETE', 'todo_assignees', { params: { todo_id: `eq.${id}` } });
        } else {
          const saved = await db.insert('todos', { title, content, is_urgent, is_monthly, monthly_day, due_date, created_by_staff_id: me.id });
          id = saved.id;
        }
        await db.insertMany('todo_assignees', assigneeIds.map((staff_id) => ({ todo_id: id, staff_id })));
        // 指派名單換過（編輯時整批刪除重建），每人的完成狀態一定是乾淨的，
        // 整筆的彙總狀態要重新算一次，不然編輯前如果剛好全部完成過，會卡在
        // 「已完成」但實際上沒有任何一個新指派對象真正點過完成。
        if (isEdit) { try { await todoRpc('sync_todo_status', { p_todo_id: id }); } catch { /* 不擋儲存 */ } }
        toast(isEdit ? '已儲存' : '已建立待辦事項');
        refreshMyTodoCount();
        close(); afterDone?.();
      } catch (e) { er.textContent = e.message; er.hidden = false; btn.disabled = false; }
    };
  }, null, { lockClose: true });
}

/* ================= 居服員稽核 ================= */
// 紀錄每位居服員每年度的優良事項／改善事項（刻意不用「優/劣」這種評價字眼）。
// 督導只能編輯自己負責區域的居服員，管理者/主任不限區域；查看不限區域（跟
// 「問案」列表一樣，預設看自己的區域但可以切換看別區）。行政角色不開放使用。
// 見 sql/24_caregiver_audits.sql 的完整設計說明。
let cgAuditState = { region: null, q: '', showInactive: false, codeSort: 'asc' };
const canEditCgAudit = (cg) => isDirector() || (me.region && cg.region === me.region);

async function viewCaregiverAuditList() {
  if (cgAuditState.region === null) cgAuditState.region = me.region || '全部';
  // 每人優良/改善事項筆數：只抓兩個欄位做前端彙總，不用另外建彙總表/RPC，
  // 筆數規模（全體居服員的稽核紀錄）不大，一次抓完比較單純。只在進頁面時
  // 抓一次，篩選/排序只是重畫畫面，不用重抓。
  const auditCounts = {};
  try {
    (await db.all('caregiver_audits', { select: 'caregiver_id,category' })).forEach((r) => {
      const c = (auditCounts[r.caregiver_id] ||= { good: 0, bad: 0 });
      if (r.category === '優良事項') c.good++; else c.bad++;
    });
  } catch { /* 抓不到就不顯示數字，不擋列表 */ }
  const draw = () => {
    const q = cgAuditState.q.trim().toLowerCase();
    const dir = cgAuditState.codeSort === 'asc' ? 1 : -1;
    const rows = L.cg.filter((c) => (cgAuditState.region === '全部' || c.region === cgAuditState.region)
      && (cgAuditState.showInactive || c.active)
      && (!q || c.name.toLowerCase().includes(q) || (c.code || '').toLowerCase().includes(q)))
      // 照員編排序，點表頭可以切換遞增/遞減（不受 L.cg 原本的載入順序影響）。
      .sort((a, b) => dir * (a.code || '').localeCompare(b.code || '', undefined, { numeric: true }));
    const sortIcon = cgAuditState.codeSort === 'asc' ? '▲' : '▼';
    // 「新增紀錄」開放在列表頁直接點，不用先點進某個人的頁面——選單裡只列出
    // 自己有權限編輯的居服員（跟點進個人頁面後能不能新增的權限判斷一致），
    // 離職的也列進去（可能是要補記離職前的事項），不受上面「顯示離職」篩選器影響。
    const editableCgs = L.cg.filter(canEditCgAudit);
    $('#main').innerHTML = `
    <div class="head"><div><h1>居服員稽核</h1><div class="muted small" style="margin-top:4px">紀錄每位居服員每年度的優良事項／改善事項，督導只能編輯自己負責區域的居服員。</div></div>
      <div class="right">${editableCgs.length ? '<button type="button" class="btn primary" id="cgaListNew">＋ 新增紀錄</button>' : ''}</div></div>
    <div class="card filters">
      <div class="seg" role="group" aria-label="區域">${['全部', ...REGIONS].map((r) => `<button type="button" data-region="${r}" class="${cgAuditState.region === r ? 'on' : ''}">${r}</button>`).join('')}</div>
      <label class="inline-check"><input type="checkbox" id="cgaShowInactive" ${cgAuditState.showInactive ? 'checked' : ''}>顯示離職</label>
      <input type="search" class="grow" id="cgaQ" placeholder="搜尋居服員姓名、編號" value="${esc(cgAuditState.q)}" aria-label="搜尋">
    </div>
    <div class="tbox"><table class="t">
      <thead><tr><th id="th-cgacode" style="cursor:pointer;user-select:none" title="點擊排序">編號 <span class="small muted">${sortIcon}</span></th><th>姓名</th><th>區域</th><th>狀態</th><th>優良/改善事項</th><th></th></tr></thead>
      <tbody>${rows.map((c) => {
        const cnt = auditCounts[c.id];
        return `<tr class="click" data-id="${c.id}">
        <td class="nowrap">${esc(c.code || '')}</td>
        <td>${esc(c.name)}</td>
        <td>${esc(c.region || '')}</td>
        <td>${c.active ? '在職' : '<span class="muted small">離職</span>'}</td>
        <td class="small">${cnt ? `<span style="color:var(--ok)">優 ${cnt.good}</span>　<span style="color:var(--bad)">改 ${cnt.bad}</span>` : '<span class="muted">—</span>'}</td>
        <td class="small muted">${canEditCgAudit(c) ? '' : '唯讀（非本區）'}</td>
      </tr>`;
      }).join('') || '<tr><td colspan="6" class="empty">沒有符合條件的居服員</td></tr>'}</tbody>
    </table></div>`;
    $$('[data-region]').forEach((b) => (b.onclick = () => { cgAuditState.region = b.dataset.region; draw(); }));
    $('#cgaShowInactive').onchange = (e) => { cgAuditState.showInactive = e.target.checked; draw(); };
    // 搜尋框跟問案/個案清單同樣的問題：每次輸入都整個重畫，框本身被換掉、焦點跟
    // 游標位置跟著不見，中文注音/拼音選字選到一半更會被直接打斷送出。比照同一套
    // 解法：組字期間不重畫，等組字結束才重畫；重畫完把焦點、游標位置還原回去。
    const cgaQ = $('#cgaQ');
    let cgaQComposing = false;
    const scheduleCgaQDraw = () => {
      clearTimeout(draw._t);
      draw._t = setTimeout(() => {
        const cursor = cgaQ.selectionStart;
        draw();
        const el = $('#cgaQ');
        if (el) { el.focus(); el.setSelectionRange(cursor, cursor); }
      }, 250);
    };
    cgaQ.addEventListener('compositionstart', () => { cgaQComposing = true; });
    cgaQ.addEventListener('compositionend', () => { cgaQComposing = false; cgAuditState.q = cgaQ.value; scheduleCgaQDraw(); });
    cgaQ.oninput = (e) => {
      cgAuditState.q = e.target.value;
      if (cgaQComposing) return;
      scheduleCgaQDraw();
    };
    $('#th-cgacode').onclick = () => { cgAuditState.codeSort = cgAuditState.codeSort === 'asc' ? 'desc' : 'asc'; draw(); };
    $$('tr.click').forEach((tr) => (tr.onclick = () => { location.hash = `#/cgaudit/${tr.dataset.id}`; }));
    $('#cgaListNew')?.addEventListener('click', () => openCgAuditPicker(editableCgs));
  };
  draw();
}

// 列表頁的「新增紀錄」：先選居服員（文字輸入＋自動比對，跟媒合紀錄的居服員
// 欄位同一套模式），選定後開啟跟個人頁面一樣的 openCgAuditEditor()，新增完
// 直接導到那個人的頁面，方便接著看結果或繼續新增下一筆。
function openCgAuditPicker(editableCgs) {
  const cgLabel = (c) => `${c.code ? `${c.code} ` : ''}${c.name}${c.region ? `（${c.region}）` : ''}${c.active ? '' : '　離職'}`;
  modal(`<h2>新增紀錄：選擇居服員</h2>
    <div class="stack">
      <label class="f">居服員 <span class="req">*</span><input type="text" name="cg_name" list="cga-picklist" autocomplete="off" placeholder="輸入姓名或員編搜尋">
        <datalist id="cga-picklist">${editableCgs.map((c) => `<option value="${esc(cgLabel(c))}">`).join('')}</datalist></label>
      <p class="err-text" id="cgaperr" hidden></p>
    </div>
    <div class="acts"><button type="button" class="btn" data-no>取消</button><button type="button" class="btn primary" data-yes>下一步</button></div>`,
  (m, close) => {
    $('[data-no]', m).onclick = close;
    $('[data-yes]', m).onclick = () => {
      const byLabel = new Map(editableCgs.map((c) => [cgLabel(c), c]));
      const cg = byLabel.get($('[name=cg_name]', m).value.trim());
      const er = $('#cgaperr', m);
      if (!cg) { er.textContent = '請從建議選單選擇一位居服員'; er.hidden = false; return; }
      close();
      openCgAuditEditor(cg, null, () => { location.hash = `#/cgaudit/${cg.id}`; });
    };
  });
}

async function viewCaregiverAuditDetail(cgId) {
  const cg = L.cgById[cgId];
  if (!cg) { $('#main').innerHTML = '<div class="card empty">找不到這位居服員。</div>'; return; }
  const editable = canEditCgAudit(cg);
  $('#main').innerHTML = `
  <a href="#/cgaudit" class="small" style="text-decoration:none">← 回居服員稽核列表</a>
  <div class="head" style="margin-top:10px"><div><h1>${esc(cg.name)}</h1><div class="muted small" style="margin-top:4px">${esc(cg.code || '')}　${esc(cg.region || '')}${editable ? '' : '　<span style="color:var(--warn)">非本區，唯讀</span>'}</div></div>
    <div class="right">${editable ? '<button type="button" class="btn primary" id="cgaNew">＋ 新增紀錄</button>' : ''}</div></div>
  <div id="cga-body"><p class="muted">載入中…</p></div>`;
  $('#cgaNew')?.addEventListener('click', () => openCgAuditEditor(cg, null, () => viewCaregiverAuditDetail(cgId)));
  const box = $('#cga-body');
  let rows;
  try { rows = await db.all('caregiver_audits', { caregiver_id: `eq.${cgId}`, order: 'roc_year.desc,event_date.desc.nullslast' }); }
  catch (e) { box.innerHTML = `<div class="card"><p class="err-text">${esc(e.message)}</p></div>`; return; }
  if (!rows.length) { box.innerHTML = '<div class="card empty">還沒有任何紀錄。</div>'; return; }
  const byYear = {};
  rows.forEach((r) => { (byYear[r.roc_year] ||= []).push(r); });
  const years = Object.keys(byYear).map(Number).sort((a, b) => b - a);
  const renderEntry = (r) => `<div class="card" style="margin-bottom:8px;padding:14px">
    <div style="display:flex;justify-content:space-between;gap:8px;align-items:flex-start;flex-wrap:wrap">
      <div>
        <strong>${esc(r.title)}</strong>
        <div class="small muted" style="margin-top:2px">${r.event_date ? `事件日期：${fmtDate(r.event_date)}　` : ''}記錄：${esc(L.staffById[r.created_by_staff_id]?.name || '')}　${fmtTime(r.created_at)}</div>
        ${r.content ? `<div class="small" style="margin-top:6px;white-space:pre-wrap">${esc(r.content)}</div>` : ''}
      </div>
      ${editable ? `<div style="display:flex;gap:6px;flex-shrink:0"><button type="button" class="btn small" data-cgaedit="${r.id}">編輯</button><button type="button" class="btn small" style="color:var(--bad)" data-cgadel="${r.id}">刪除</button></div>` : ''}
    </div>
  </div>`;
  box.innerHTML = years.map((y) => {
    const good = byYear[y].filter((r) => r.category === '優良事項');
    const bad = byYear[y].filter((r) => r.category === '改善事項');
    return `<div class="card" style="margin-bottom:16px">
      <h2 style="margin:0 0 10px">${y} 年</h2>
      <div style="display:grid;grid-template-columns:1fr 1fr;gap:16px">
        <div><h3 class="small muted" style="margin:0 0 8px">優良事項（${good.length}）</h3>${good.length ? good.map(renderEntry).join('') : '<p class="muted small">無紀錄。</p>'}</div>
        <div><h3 class="small muted" style="margin:0 0 8px">改善事項（${bad.length}）</h3>${bad.length ? bad.map(renderEntry).join('') : '<p class="muted small">無紀錄。</p>'}</div>
      </div>
    </div>`;
  }).join('');
  $$('[data-cgaedit]').forEach((b) => (b.onclick = () => {
    const r = rows.find((x) => x.id === Number(b.dataset.cgaedit));
    openCgAuditEditor(cg, r, () => viewCaregiverAuditDetail(cgId));
  }));
  $$('[data-cgadel]').forEach((b) => (b.onclick = async () => {
    if (!(await confirmBox('確定要刪除這筆紀錄嗎？無法復原。', '刪除', true))) return;
    try { await db.remove('caregiver_audits', Number(b.dataset.cgadel)); toast('已刪除'); viewCaregiverAuditDetail(cgId); }
    catch (e) { toast(e.message, true); }
  }));
}

function openCgAuditEditor(cg, r, afterDone) {
  const isEdit = Boolean(r);
  r = r || { roc_year: new Date().getFullYear() - 1911, category: '優良事項', title: '', content: '', event_date: '' };
  const thisRocYear = new Date().getFullYear() - 1911;
  const years = []; for (let y = thisRocYear + 1; y >= 114; y--) years.push(y);
  modal(`<h2>${isEdit ? '編輯紀錄' : '新增紀錄'}：${esc(cg.name)}</h2>
    <div class="stack">
      <div class="grid3">
        <label class="f">年度 <span class="req">*</span><select name="roc_year">${years.map((y) => opt(y, `${y} 年`, r.roc_year)).join('')}</select></label>
        <label class="f">類別 <span class="req">*</span><select name="category">${opt('優良事項', '優良事項', r.category)}${opt('改善事項', '改善事項', r.category)}</select></label>
        <label class="f">事件日期<input type="date" name="event_date" value="${esc(r.event_date || '')}"></label>
      </div>
      <label class="f spanall">標題 <span class="req">*</span><input type="text" name="title" value="${esc(r.title)}"></label>
      <label class="f spanall">內容說明<textarea name="content" style="min-height:80px">${esc(r.content || '')}</textarea></label>
      <div class="f spanall">
        <div style="display:flex;justify-content:space-between;align-items:center">
          <span>附件（限圖片或 PDF，單檔上限 5MB）</span>
          ${isEdit ? '<button type="button" class="btn small" id="cgaFileBtn">＋ 上傳附件</button><input type="file" id="cgaFile" accept="image/jpeg,image/png,image/webp,image/heic,application/pdf" style="display:none">' : ''}
        </div>
        <div id="cga-attach-list" class="small" style="margin-top:6px">${isEdit ? '<span class="muted">載入中…</span>' : '<span class="muted">請先建立紀錄，儲存後再回來編輯即可上傳附件。</span>'}</div>
      </div>
      <p class="err-text" id="cgaerr" hidden></p>
    </div>
    <div class="acts"><button type="button" class="btn" data-no>取消</button><button type="button" class="btn primary" data-yes>${isEdit ? '儲存' : '建立'}</button></div>`,
  (m, close) => {
    $('[data-no]', m).onclick = close;
    $('[data-yes]', m).onclick = async () => {
      const er = $('#cgaerr', m); er.hidden = true;
      const title = $('[name=title]', m).value.trim();
      if (!title) { er.textContent = '請填寫：標題'; er.hidden = false; return; }
      const body = {
        roc_year: Number($('[name=roc_year]', m).value),
        category: $('[name=category]', m).value,
        title,
        content: $('[name=content]', m).value.trim() || null,
        event_date: $('[name=event_date]', m).value || null,
      };
      const btn = $('[data-yes]', m); btn.disabled = true;
      try {
        if (isEdit) await db.update('caregiver_audits', r.id, body);
        else await db.insert('caregiver_audits', { ...body, caregiver_id: cg.id, created_by_staff_id: me.id });
        toast(isEdit ? '已儲存' : '已建立');
        close(); afterDone?.();
      } catch (e) { er.textContent = e.message; er.hidden = false; btn.disabled = false; }
    };
    if (isEdit) wireCgAuditAttachments(m, cg, r);
  }, null, { lockClose: true });
}

// 附件管理：只在編輯既有紀錄時開放（新增當下還沒有 audit_id 可以掛），跟
// 稽核紀錄本身用同一套編輯權限（能開這個編輯器，就代表已經通過 canEditCgAudit）。
function wireCgAuditAttachments(m, cg, r) {
  const listEl = $('#cga-attach-list', m);
  let attachments = [];
  const renderList = () => {
    listEl.innerHTML = attachments.length ? attachments.map((a) => `<div style="display:flex;justify-content:space-between;align-items:center;gap:8px;padding:4px 0">
      <span>${esc(a.file_name)} <span class="muted">（${fmtBytes(a.file_size)}）</span></span>
      <span style="display:flex;gap:10px;flex-shrink:0"><button type="button" class="link" data-cgadl="${a.id}">下載</button><button type="button" class="link" style="color:var(--bad)" data-cgadrm="${a.id}">刪除</button></span>
    </div>`).join('') : '<span class="muted">尚無附件。</span>';
    $$('[data-cgadl]', listEl).forEach((b) => (b.onclick = async () => {
      const a = attachments.find((x) => x.id === Number(b.dataset.cgadl));
      try { window.open(await storageSignedUrl('cg-audit-attachments', a.storage_path), '_blank'); }
      catch (e) { toast(e.message, true); }
    }));
    $$('[data-cgadrm]', listEl).forEach((b) => (b.onclick = async () => {
      const a = attachments.find((x) => x.id === Number(b.dataset.cgadrm));
      if (!(await confirmBox(`確定要刪除附件「${a.file_name}」嗎？無法復原。`, '刪除', true))) return;
      try {
        await storageRemove('cg-audit-attachments', [a.storage_path]);
        await db.remove('caregiver_audit_attachments', a.id);
        attachments = attachments.filter((x) => x.id !== a.id);
        renderList();
      } catch (e) { toast(e.message, true); }
    }));
  };
  (async () => {
    try { attachments = await db.all('caregiver_audit_attachments', { audit_id: `eq.${r.id}`, order: 'created_at.desc' }); }
    catch (e) { listEl.innerHTML = `<span class="err-text">${esc(e.message)}</span>`; return; }
    renderList();
  })();
  $('#cgaFileBtn', m).onclick = () => $('#cgaFile', m).click();
  $('#cgaFile', m).onchange = async (e) => {
    const file = e.target.files[0]; e.target.value = '';
    if (!file) return;
    if (file.size > 5 * 1024 * 1024) { toast('檔案超過 5MB 上限', true); return; }
    try {
      const safeName = file.name.replace(/[^\w.\-一-鿿]/g, '_');
      const path = `${cg.id}/${randFileId()}-${safeName}`;
      await storageUpload('cg-audit-attachments', path, file);
      const saved = await db.insert('caregiver_audit_attachments', {
        audit_id: r.id, caregiver_id: cg.id, storage_path: path,
        file_name: file.name, file_size: file.size, mime_type: file.type || null, uploaded_by_staff_id: me.id,
      });
      attachments = [saved, ...attachments];
      renderList();
      toast('已上傳附件');
    } catch (err) { toast(err.message, true); }
  };
}

/* ================= 個督檢核 ================= */
// 取代原本單機作業的「個督檢核表.html」，排程演算法（新制/舊制、逐次個督的
// 應辦區間）直接照搬那份工具的邏輯，只是輸入來源換成資料庫（caregivers 的
// 到職日/離職日 + caregiver_supervisions 的個督完成紀錄），不是 localStorage。
//
// ROC（民國）月份用「總月數」（年*12+月）表示方便算區間，跟家電訪稽核的
// monthNum() 是同樣的手法。
const rocTotalMonth = (iso) => { if (!iso) return null; const y = rocYear(iso); const m = Number(iso.slice(5, 7)); return y * 12 + m; };
const rocMonthKeyOf = (total) => { const y = Math.floor((total - 1) / 12); const m = total - y * 12; return `${y}/${String(m).padStart(2, '0')}`; };
const CG_SUP_NEW_RULE_FROM = 115 * 12 + 6; // 115年6月起到職適用新制
const CG_SUP_NEWEST_RULE_FROM = 115 * 12 + 7; // 115年7月起到職適用最新制
const cgSupRuleOf = (hireTotal) => (hireTotal >= CG_SUP_NEWEST_RULE_FROM ? 'newest' : hireTotal >= CG_SUP_NEW_RULE_FROM ? 'new' : 'old');

// 舊制：到職後 1、2、3 個月各一次，接著第 6 個月一次，之後每半年一次。
// 新制（115/6～115/6 到職適用）：到職後次月一次，之後每半年一次。
// 最新制（115/7 起到職適用）：到職滿 3 個月第一次，滿 6 個月第二次，之後每半年一次。
function cgSupIntervals(rule) {
  return Array.from({ length: 50 }, (_, i) => {
    if (rule === 'newest') return i === 0 || i === 1 ? 3 : 6;
    if (rule === 'new') return i === 0 ? 1 : 6;
    return i === 0 ? 1 : i === 1 ? 1 : i === 2 ? 1 : i === 3 ? 3 : 6;
  });
}

// doneRows：這個人全部的 caregiver_supervisions 紀錄（含紙本勾稽狀態）。
function evaluateCgSupervisions(cg, doneRows) {
  const hireTotal = rocTotalMonth(cg.hire_date);
  if (!hireTotal) return { slots: [], extraDone: [], hireTotal: null };
  const rule = cgSupRuleOf(hireTotal);
  const intervals = cgSupIntervals(rule);

  const doneByMonth = new Map();
  for (const r of doneRows) doneByMonth.set(r.roc_year * 12 + r.roc_month, r);
  const doneMos = [...doneByMonth.keys()].sort((a, b) => a - b);

  const todayIso = todayISO();
  const nowTotal = rocYear(todayIso) * 12 + Number(todayIso.slice(5, 7));
  const resignTotal = rocTotalMonth(cg.resign_date);
  const effNowTotal = resignTotal ? Math.min(nowTotal, resignTotal) : nowTotal;
  const limitTotal = resignTotal || effNowTotal + 12; // 沒離職的話，最多預先列到一年後

  const slots = [];
  const usedDone = new Set();
  let prevTotal = hireTotal;
  for (let i = 0; i < intervals.length; i++) {
    const dueBy = prevTotal + intervals[i];
    if (dueBy > limitTotal) break;
    let found = null;
    for (const mo of doneMos) { if (!usedDone.has(mo) && mo > prevTotal && mo <= dueBy) { found = mo; usedDone.add(mo); break; } }
    if (!found) {
      // 標記「提前或延後辦理」的紀錄：完成月份即使超出這一格原本的應辦區間，
      // 仍然算是這一格的完成紀錄（依時間序往後抓最早一筆尚未配對、且有標記
      // 的紀錄），不讓它被下一格搶走、這一格也不會卡成永久逾期。
      for (const mo of doneMos) {
        if (!usedDone.has(mo) && mo > prevTotal && doneByMonth.get(mo).off_schedule) { found = mo; usedDone.add(mo); break; }
      }
    }
    // 應辦當月還沒過完，不算逾期——嚴格小於才算逾期，等於才算「本月應辦」，
    // 否則應辦月份一到就會立刻被算進逾期，跟上面統計「本月應辦」對不起來。
    const pastDue = dueBy < effNowTotal;
    slots.push({
      seq: i + 1, dueByTotal: dueBy, windowStartTotal: prevTotal + 1,
      doneTotal: found, doneRow: found ? doneByMonth.get(found) : null,
      done: Boolean(found), overdue: pastDue && !found, dueThisMonth: dueBy === effNowTotal && !found,
      future: dueBy > effNowTotal,
    });
    prevTotal = found || dueBy;
    if (prevTotal > limitTotal) break;
  }
  const extraDone = doneMos.filter((mo) => !usedDone.has(mo)).map((mo) => doneByMonth.get(mo));
  return { slots, extraDone, hireTotal, rule };
}

function cgSupStats(cg, doneRows) {
  const { slots } = evaluateCgSupervisions(cg, doneRows);
  let total = 0, completed = 0, overdue = 0, dueNow = 0;
  for (const s of slots) { if (s.future) continue; total++; if (s.done) completed++; else if (s.overdue) overdue++; else if (s.dueThisMonth) dueNow++; }
  const lastDone = [...doneRows].sort((a, b) => (b.roc_year * 12 + b.roc_month) - (a.roc_year * 12 + a.roc_month))[0] || null;
  const paperDue = doneRows.filter((r) => !r.paper_submitted).length;
  // total===0：到職還沒多久，連第一次個督的應辦期限都還沒到（slots 全部都是
  // future），這種情況不算「符合規定」（規定根本還沒輪到他要被檢核），要跟
  // 「已經有評估過、而且都沒逾期」的真正合規狀態分開，不然會跟剛到職的人
  // 混在一起變成假的合規數字。
  const notYetDue = total === 0;
  return { total, completed, overdue, dueNow, ok: overdue === 0 && !notYetDue, notYetDue, lastDone, paperDue };
}

let cgSupState = { region: null, status: 'all', supervisor: '全部', onlyPaperDue: false, showResigned: false, onlyMine: false, q: '', codeSort: 'asc', view: 'list', calYear: new Date().getFullYear() - 1911 };
const cgSupCalStatusText = (s) => s.done
  ? (s.doneRow.off_schedule ? `提前或延後辦理（${rocMonthKeyOf(s.doneTotal)}）` : `已於 ${rocMonthKeyOf(s.doneTotal)} 辦理`)
  : s.overdue ? '⚠ 逾期未辦' : s.dueThisMonth ? '📅 本月應辦' : '尚未到期';
// 「依月份總表」：把每位居服員的個督時間軸攤平，依「應辦月份」分組——不是
// 依完成月份，是因為這份總表要回答「這個月『應該』要辦誰」，不是「這個月
// 辦了誰」，兩者在提前/延後辦理、或逾期拖到下個月才補辦時會不一樣。
function cgSupCalendarGroups(cgs, byCg, rocYear) {
  const yFrom = rocYear * 12 + 1, yTo = rocYear * 12 + 12;
  const byMonth = Array.from({ length: 12 }, () => []);
  for (const c of cgs) {
    const { slots } = evaluateCgSupervisions(c, byCg.get(c.id) || []);
    for (const s of slots) {
      if (s.dueByTotal < yFrom || s.dueByTotal > yTo) continue;
      byMonth[s.dueByTotal - yFrom].push({ c, s });
    }
  }
  return byMonth;
}
const canRecordCgSup = (cg) => canEditCgAudit(cg);
const canCheckCgSupPaper = () => hasPerm('cg_supervision_paper_check');

async function viewCgSupervisionList() {
  if (cgSupState.region === null) cgSupState.region = me.region || '全部';
  $('#main').innerHTML = '<p class="muted">載入中…</p>';
  let allSup;
  try { allSup = await db.all('caregiver_supervisions', {}); }
  catch (e) { $('#main').innerHTML = `<div class="card"><p class="err-text">${esc(e.message)}</p></div>`; return; }
  const byCg = new Map();
  for (const r of allSup) { if (!byCg.has(r.caregiver_id)) byCg.set(r.caregiver_id, []); byCg.get(r.caregiver_id).push(r); }

  const draw = () => {
    const q = cgSupState.q.trim().toLowerCase();
    const rows = L.cg.filter((c) => (cgSupState.region === '全部' || c.region === cgSupState.region)
      && (cgSupState.showResigned || !c.resign_date)
      && (cgSupState.supervisor === '全部' || L.staffById[c.lead_supervisor_staff_id]?.name === cgSupState.supervisor)
      && (!cgSupState.onlyMine || c.lead_supervisor_staff_id === me.id)
      && (!q || c.name.toLowerCase().includes(q) || (c.code || '').toLowerCase().includes(q)))
      .map((c) => ({ c, stats: cgSupStats(c, byCg.get(c.id) || []) }))
      .filter(({ stats }) => {
        if (cgSupState.onlyPaperDue && stats.paperDue === 0) return false;
        if (cgSupState.status === 'overdue') return stats.overdue > 0;
        if (cgSupState.status === 'due') return stats.dueNow > 0;
        if (cgSupState.status === 'ok') return stats.ok;
        if (cgSupState.status === 'notyet') return stats.notYetDue;
        return true;
      });
    // 點表頭可以切換員編遞增/遞減排序，數值感知比對避免「VIP10」排到「VIP2」前面。
    const codeDir = cgSupState.codeSort === 'asc' ? 1 : -1;
    rows.sort((a, b) => codeDir * (a.c.code || '').localeCompare(b.c.code || '', undefined, { numeric: true }));
    const codeSortIcon = cgSupState.codeSort === 'asc' ? '▲' : '▼';

    const allRows = L.cg.filter((c) => !c.resign_date).map((c) => cgSupStats(c, byCg.get(c.id) || []));
    const totalPaperDue = allRows.reduce((s, x) => s + x.paperDue, 0);
    const supervisors = [...new Set(L.cg.map((c) => L.staffById[c.lead_supervisor_staff_id]?.name).filter(Boolean))].sort();
    // 列表頁直接開放「記錄個督」，不用先點進某個人的頁面——跟居服員稽核列表頁
    // 的「新增紀錄」同一套模式：先選居服員（限自己有權限編輯、且已設定到職日
    // 才能算排程的），再進實際的記錄表單。個人頁面原本的「＋ 記錄個督」維持
    // 不變，兩個入口共用同一個 openCgSupRecordModal()。
    const editableCgs = L.cg.filter((c) => canRecordCgSup(c) && c.hire_date);

    const headHtml = `<div class="head"><div><h1>個督檢核</h1><div class="muted small" style="margin-top:4px">追蹤每位居服員的個別督導辦理狀況，督導只能記錄自己負責區域的居服員。</div></div>
      <div class="right">${editableCgs.length ? '<button type="button" class="btn primary" id="cgsListNew">＋ 記錄個督</button>' : ''}</div></div>`;
    const viewTabsHtml = `<div class="seg" role="group" aria-label="檢視方式" style="margin-bottom:12px">
      <button type="button" data-cgsview="list" class="${cgSupState.view === 'list' ? 'on' : ''}">依人員清單</button>
      <button type="button" data-cgsview="calendar" class="${cgSupState.view === 'calendar' ? 'on' : ''}">依月份總表</button>
    </div>`;

    let bodyHtml;
    if (cgSupState.view === 'calendar') {
      const calCgs = L.cg.filter((c) => (cgSupState.region === '全部' || c.region === cgSupState.region) && (cgSupState.showResigned || !c.resign_date) && c.hire_date);
      const calGroups = cgSupCalendarGroups(calCgs, byCg, cgSupState.calYear);
      const calTotal = calGroups.reduce((s, g) => s + g.length, 0);
      const calYears = []; for (let k = new Date().getFullYear() - 1911 + 1; k >= 114; k--) calYears.push(k);
      bodyHtml = `
      <div class="card filters" style="margin-bottom:12px">
        <label class="inline-check">年度 <select id="cgsCalYear">${calYears.map((k) => opt(k, `${k} 年`, cgSupState.calYear)).join('')}</select></label>
        <div class="seg" role="group" aria-label="區域">${['全部', ...REGIONS].map((r) => `<button type="button" data-cgsregion="${r}" class="${cgSupState.region === r ? 'on' : ''}">${r}</button>`).join('')}</div>
        <label class="inline-check"><input type="checkbox" id="cgsShowResigned" ${cgSupState.showResigned ? 'checked' : ''}>顯示離職</label>
      </div>
      <div class="muted small" style="margin-bottom:8px">${cgSupState.calYear} 年共 ${calTotal} 人次應辦個督</div>
      ${calGroups.map((list, i) => {
        const m = i + 1;
        if (!list.length) return `<div class="card" style="margin-bottom:10px"><strong>${cgSupState.calYear}/${String(m).padStart(2, '0')}</strong><span class="muted small" style="margin-left:8px">0 人</span></div>`;
        list.sort((a, b) => (a.c.code || 'zz').localeCompare(b.c.code || 'zz', undefined, { numeric: true }));
        return `<div class="card" style="margin-bottom:10px">
          <div style="margin-bottom:8px"><strong>${cgSupState.calYear}/${String(m).padStart(2, '0')}</strong><span class="muted small" style="margin-left:8px">${list.length} 人</span></div>
          <div class="tbox"><table class="t">
            <thead><tr><th>員編</th><th>姓名</th><th>區域</th><th>主責居督</th><th>到職日</th><th>第幾次</th><th>狀態</th></tr></thead>
            <tbody>${list.map(({ c, s }) => `<tr${s.overdue ? ' style="background:var(--bad-bg)"' : ''}>
              <td class="nowrap">${esc(c.code || '')}</td><td>${esc(c.name)}</td><td>${esc(c.region || '')}</td>
              <td>${esc(L.staffById[c.lead_supervisor_staff_id]?.name || '')}</td>
              <td class="nowrap">${fmtDate(c.hire_date)}</td><td>第 ${s.seq} 次</td><td>${esc(cgSupCalStatusText(s))}</td></tr>`).join('')}</tbody>
          </table></div>
        </div>`;
      }).join('')}`;
    } else {
      bodyHtml = `
    <div class="card" style="margin-bottom:16px">
      <div style="display:flex;flex-wrap:wrap;gap:16px 40px">
        <div><div class="small muted">居服員人數</div><div style="font-size:26px;font-weight:700">${allRows.length}</div></div>
        <div><div class="small muted">符合規定</div><div style="font-size:26px;font-weight:700;color:var(--ok)">${allRows.filter((x) => x.ok).length}</div></div>
        <div><div class="small muted">有逾期未辦</div><div style="font-size:26px;font-weight:700;color:var(--bad)">${allRows.filter((x) => x.overdue > 0).length}</div></div>
        <div><div class="small muted">本月應辦</div><div style="font-size:26px;font-weight:700;color:var(--warn)">${allRows.filter((x) => x.dueNow > 0).length}</div></div>
        <div><div class="small muted">尚未到期</div><div style="font-size:26px;font-weight:700">${allRows.filter((x) => x.notYetDue).length}</div></div>
        <div><div class="small muted">紙本未繳</div><div style="font-size:26px;font-weight:700;color:var(--bad)">${totalPaperDue}</div></div>
      </div>
    </div>
    <div class="card filters">
      <div class="seg" role="group" aria-label="區域">${['全部', ...REGIONS].map((r) => `<button type="button" data-cgsregion="${r}" class="${cgSupState.region === r ? 'on' : ''}">${r}</button>`).join('')}</div>
      <div class="pills">
        ${[['all', '全部'], ['overdue', '⚠ 有逾期'], ['due', '📅 本月應辦'], ['ok', '✓ 符合規定'], ['notyet', '尚未到期']].map(([k, l]) => `<button type="button" data-cgsstatus="${k}" class="${cgSupState.status === k ? 'on' : ''}">${l}</button>`).join('')}
      </div>
      <select id="cgsSupSel"><option value="全部">全部主責居督</option>${supervisors.map((s) => opt(s, s, cgSupState.supervisor)).join('')}</select>
      <label class="inline-check"><input type="checkbox" id="cgsOnlyMine" ${cgSupState.onlyMine ? 'checked' : ''}>我主責的居服員</label>
      <label class="inline-check"><input type="checkbox" id="cgsShowResigned" ${cgSupState.showResigned ? 'checked' : ''}>顯示離職</label>
      <label class="inline-check"><input type="checkbox" id="cgsPaperDue" ${cgSupState.onlyPaperDue ? 'checked' : ''}>只顯示紙本未繳${totalPaperDue ? ` <span class="st" style="background:var(--bad-bg);color:var(--bad)">${totalPaperDue}</span>` : ''}</label>
      <input type="search" class="grow" id="cgsQ" placeholder="搜尋姓名、員編" value="${esc(cgSupState.q)}">
    </div>
    <div class="muted small" style="margin-bottom:8px">共 ${rows.length} 筆</div>
    <div class="tbox"><table class="t roster">
      <thead><tr><th id="th-cgscode" style="cursor:pointer;user-select:none" title="點擊排序">員編 <span class="small muted">${codeSortIcon}</span></th><th>姓名</th><th>區域</th><th>主責居督</th><th>到職日</th><th>狀態</th><th>已完成/應辦</th><th>最近一次個督</th><th>紙本未繳</th></tr></thead>
      <tbody>${rows.map(({ c, stats }) => {
        const badge = !c.hire_date ? '<span class="faint small">尚未設定到職日</span>'
          : stats.overdue > 0 ? `<span class="st r-拒絕">⚠ 逾期 ${stats.overdue} 次</span>`
          : stats.dueNow > 0 ? '<span class="st s-問案中">📅 本月應辦</span>'
          : stats.notYetDue ? '<span class="st s-未成案">尚未到期</span>'
          : '<span class="st s-成案">✓ 符合規定</span>';
        return `<tr class="click" data-id="${c.id}">
          <td class="nowrap">${esc(c.code || '')}</td><td>${esc(c.name)}</td><td>${esc(c.region || '')}</td>
          <td>${esc(L.staffById[c.lead_supervisor_staff_id]?.name || '')}</td>
          <td class="nowrap">${c.hire_date ? fmtDate(c.hire_date) : '<span class="faint">未設定</span>'}</td>
          <td>${c.resign_date ? '<span class="st" style="background:#ECEDEB;color:#4A524F">🚪 已離職</span>' : badge}</td>
          <td class="num">${stats.completed}／${stats.total}</td>
          <td class="nowrap">${stats.lastDone ? `${stats.lastDone.roc_year}/${String(stats.lastDone.roc_month).padStart(2, '0')}` : '<span class="faint">尚無紀錄</span>'}</td>
          <td class="num">${stats.paperDue ? `<span class="st" style="background:var(--bad-bg);color:var(--bad)">${stats.paperDue} 筆</span>` : '—'}</td>
        </tr>`;
      }).join('') || '<tr><td colspan="9" class="empty">沒有符合條件的居服員</td></tr>'}</tbody>
    </table></div>`;
    }

    $('#main').innerHTML = `${headHtml}${viewTabsHtml}${bodyHtml}`;

    $$('[data-cgsview]').forEach((b) => (b.onclick = () => { cgSupState.view = b.dataset.cgsview; draw(); }));
    if (cgSupState.view === 'calendar') {
      $('#cgsCalYear').onchange = (e) => { cgSupState.calYear = Number(e.target.value); draw(); };
      $$('[data-cgsregion]').forEach((b) => (b.onclick = () => { cgSupState.region = b.dataset.cgsregion; draw(); }));
      $('#cgsShowResigned').onchange = (e) => { cgSupState.showResigned = e.target.checked; draw(); };
      $('#cgsListNew')?.addEventListener('click', () => openCgSupPicker(editableCgs));
      return;
    }
    $$('[data-cgsregion]').forEach((b) => (b.onclick = () => { cgSupState.region = b.dataset.cgsregion; draw(); }));
    $$('[data-cgsstatus]').forEach((b) => (b.onclick = () => { cgSupState.status = b.dataset.cgsstatus; draw(); }));
    $('#cgsSupSel').onchange = (e) => { cgSupState.supervisor = e.target.value; draw(); };
    $('#cgsOnlyMine').onchange = (e) => { cgSupState.onlyMine = e.target.checked; draw(); };
    $('#cgsShowResigned').onchange = (e) => { cgSupState.showResigned = e.target.checked; draw(); };
    $('#cgsPaperDue').onchange = (e) => { cgSupState.onlyPaperDue = e.target.checked; draw(); };
    // 搜尋框跟個案清單那個搜尋框一樣的問題：每次輸入都整個重畫，框本身被換掉、
    // 焦點跟游標位置跟著不見，打字會像被中斷。比照個案清單的解法：中文組字期間
    // 不重畫，重畫完後把焦點跟游標位置還原。
    const cgsQ = $('#cgsQ');
    let cgsQComposing = false;
    const scheduleCgsDraw = () => {
      clearTimeout(draw._t);
      draw._t = setTimeout(() => {
        const cursor = cgsQ.selectionStart;
        draw();
        const el = $('#cgsQ');
        if (el) { el.focus(); el.setSelectionRange(cursor, cursor); }
      }, 250);
    };
    cgsQ.addEventListener('compositionstart', () => { cgsQComposing = true; });
    cgsQ.addEventListener('compositionend', () => { cgsQComposing = false; cgSupState.q = cgsQ.value; scheduleCgsDraw(); });
    cgsQ.oninput = (e) => {
      cgSupState.q = e.target.value;
      if (cgsQComposing) return;
      scheduleCgsDraw();
    };
    $('#th-cgscode').onclick = () => { cgSupState.codeSort = cgSupState.codeSort === 'asc' ? 'desc' : 'asc'; draw(); };
    $$('tr.click').forEach((tr) => (tr.onclick = () => { location.hash = `#/cgsup/${tr.dataset.id}`; }));
    $('#cgsListNew')?.addEventListener('click', () => openCgSupPicker(editableCgs));
  };
  draw();
}

// 列表頁的「記錄個督」：先選居服員（文字輸入＋自動比對，跟居服員稽核/媒合
// 紀錄的居服員欄位同一套模式），選定後開啟跟個人頁面一樣的
// openCgSupRecordModal()，記錄完直接導到那個人的個督檢核頁面。
function openCgSupPicker(editableCgs) {
  const cgLabel = (c) => `${c.code ? `${c.code} ` : ''}${c.name}${c.region ? `（${c.region}）` : ''}`;
  modal(`<h2>記錄個督：選擇居服員</h2>
    <div class="stack">
      <label class="f">居服員 <span class="req">*</span><input type="text" name="cgsup_name" list="cgsup-picklist" autocomplete="off" placeholder="輸入姓名或員編搜尋">
        <datalist id="cgsup-picklist">${editableCgs.map((c) => `<option value="${esc(cgLabel(c))}">`).join('')}</datalist></label>
      <p class="err-text" id="cgsuperr" hidden></p>
    </div>
    <div class="acts"><button type="button" class="btn" data-no>取消</button><button type="button" class="btn primary" data-yes>下一步</button></div>`,
  (m, close) => {
    $('[data-no]', m).onclick = close;
    $('[data-yes]', m).onclick = () => {
      const byLabel = new Map(editableCgs.map((c) => [cgLabel(c), c]));
      const cg = byLabel.get($('[name=cgsup_name]', m).value.trim());
      const er = $('#cgsuperr', m);
      if (!cg) { er.textContent = '請從建議選單選擇一位居服員'; er.hidden = false; return; }
      close();
      openCgSupRecordModal(cg, null, () => { location.hash = `#/cgsup/${cg.id}`; });
    };
  });
}

async function viewCgSupervisionDetail(cgId) {
  const cg = L.cgById[cgId];
  if (!cg) { $('#main').innerHTML = '<div class="card empty">找不到這位居服員。</div>'; return; }
  const canRecord = canRecordCgSup(cg);
  const canPaper = canCheckCgSupPaper();
  $('#main').innerHTML = `
  <a href="#/cgsup" class="small" style="text-decoration:none">← 回個督檢核列表</a>
  <div class="head" style="margin-top:10px"><div><h1>${esc(cg.name)}</h1><div class="muted small" style="margin-top:4px">${esc(cg.code || '')}　${esc(cg.region || '')}　主責居督：${esc(L.staffById[cg.lead_supervisor_staff_id]?.name || '—')}　到職：${cg.hire_date ? fmtDate(cg.hire_date) : '未設定'}${cg.resign_date ? `　<span style="color:var(--warn)">離職：${fmtDate(cg.resign_date)}</span>` : ''}${canRecord ? '' : '　<span style="color:var(--warn)">非本區，唯讀</span>'}</div></div>
    <div class="right">${canRecord ? '<button type="button" class="btn primary" id="cgsNew">＋ 記錄個督</button>' : ''}</div></div>
  <div id="cgs-body"><p class="muted">載入中…</p></div>`;
  const box = $('#cgs-body');
  if (!cg.hire_date) { box.innerHTML = '<div class="card empty">這位居服員還沒有設定到職日，無法計算個督排程。請到「管理 → 居服員」設定。</div>'; if (canRecord) $('#cgsNew').disabled = true; return; }
  let rows;
  try { rows = await db.all('caregiver_supervisions', { caregiver_id: `eq.${cgId}`, order: 'roc_year.desc,roc_month.desc' }); }
  catch (e) { box.innerHTML = `<div class="card"><p class="err-text">${esc(e.message)}</p></div>`; return; }

  const refresh = () => viewCgSupervisionDetail(cgId);
  $('#cgsNew')?.addEventListener('click', () => openCgSupRecordModal(cg, null, refresh));

  const { slots, extraDone } = evaluateCgSupervisions(cg, rows);
  // 紙本已繳交的按鈕外觀全站統一：未繳交＝紅色（跟逾期時間軸那顆一鍵按鈕同一個
  // 樣式），已繳交＝同樣大小外觀、顏色改綠色；再點一次綠色按鈕會跳確認視窗問是否
  // 取消勾稽，確定後變回紅色（紙本未繳）。沒有紙本勾稽權限的人看到的仍然是唯讀
  // 標籤，不能點擊切換。
  const paperChip = (r) => r.paper_submitted
    ? (canPaper
        ? `<button type="button" class="btn small ok" data-cgsunpaper="${r.id}" title="點擊取消紙本已繳交">紙本已繳交</button>`
        : `<span class="tag" style="background:var(--ok-bg);color:var(--ok)">紙本已繳交</span>`)
    : canPaper
      ? `<button type="button" class="btn small danger" data-cgspaper="${r.id}">紙本已繳交</button>`
      : `<span class="tag" style="background:var(--warn-bg);color:var(--warn)">紙本未繳</span>`;
  // 誤植的個督紀錄要能刪除——跟記錄個督同一個權限（canRecord：本區居督或管理者），
  // 點了會先跳確認視窗說明是哪一筆（年月），避免手滑誤刪。
  const delBtn = (r) => canRecord ? `<button type="button" class="btn small ghost-danger" data-cgsdel="${r.id}" data-cgsdelym="${r.roc_year}/${String(r.roc_month).padStart(2, '0')}" title="刪除這筆個督紀錄">刪除</button>` : '';
  // 標記「提前或延後辦理」的紀錄，連同備註一起顯示，讓看的人知道這一格完成
  // 得比較早/晚是有原因的，不是系統算錯。
  const noteTag = (r) => r?.off_schedule
    ? `<div class="small muted" style="flex-basis:100%">⇄ 提前或延後辦理${r.note ? `：${esc(r.note)}` : ''}</div>`
    : (r?.note ? `<div class="small muted" style="flex-basis:100%">${esc(r.note)}</div>` : '');
  const slotHtml = slots.map((s) => {
    let cls, result, action;
    if (s.done) {
      cls = 'done'; result = `✓ 已於 ${rocMonthKeyOf(s.doneTotal)} 辦理`;
      action = `${paperChip(s.doneRow)}${delBtn(s.doneRow)}${noteTag(s.doneRow)}`;
    } else if (s.overdue) {
      cls = 'overdue'; result = '⚠ 逾期未辦';
      action = canRecord ? `<button type="button" class="btn small ${canPaper ? 'danger' : ''}" data-cgsrecord="${s.dueByTotal}">${canPaper ? '紙本已繳交' : '記錄個督'}</button>` : '';
    } else if (s.dueThisMonth) {
      cls = 'due'; result = '📅 本月應辦';
      action = canRecord ? `<button type="button" class="btn small ${canPaper ? 'danger' : ''}" data-cgsrecord="${s.dueByTotal}">${canPaper ? '紙本已繳交' : '記錄個督'}</button>` : '';
    } else {
      cls = 'future'; result = `應於 ${rocMonthKeyOf(s.dueByTotal)} 前辦理`;
      action = '<button type="button" class="btn small" disabled>未到期</button>';
    }
    return `<div class="slot-row ${cls}" style="display:flex;align-items:center;gap:12px;padding:10px 14px;border-radius:8px;margin-bottom:6px;flex-wrap:wrap;background:${cls === 'done' ? 'var(--ok-bg)' : cls === 'overdue' ? 'var(--bad-bg)' : cls === 'due' ? 'var(--warn-bg)' : 'var(--chip)'}">
      <span style="font-weight:600;min-width:56px">第 ${s.seq} 次</span>
      <span class="muted" style="min-width:150px">應於 ${rocMonthKeyOf(s.dueByTotal)} 前</span>
      <span style="flex:1;font-weight:500">${result}</span>
      ${action}
    </div>`;
  }).join('');

  box.innerHTML = `
  <div class="card"><h2 style="margin:0 0 12px">個督時間軸</h2>
    ${slots.length ? slotHtml : '<p class="muted small">目前無應辦個督。</p>'}
  </div>
  ${extraDone.length ? `<div class="card" style="margin-top:16px"><h2 style="margin:0 0 10px">不定期個督</h2>
    ${extraDone.map((r) => `<div style="display:flex;align-items:center;gap:12px;margin-bottom:6px;flex-wrap:wrap"><span class="chip" style="margin:0">${r.roc_year}/${String(r.roc_month).padStart(2, '0')}</span>${paperChip(r)}${delBtn(r)}${noteTag(r)}</div>`).join('')}
  </div>` : ''}`;

  // 逾期/本月應辦的時間軸列表直接一鍵完成，不用再跳一次輸入年月的視窗——年月
  // 本來就是這一列自己的應辦區間，不需要使用者重新輸入；按下去當下就知道是在
  // 記錄「這一列」。有紙本勾稽權限的人，點了同時直接標記紙本已繳交（按鈕本身
  // 就寫著「紙本已繳交」，點了整列立刻變綠色），不用先記錄、再多點一次標記；
  // 沒有勾稽權限的人，點了只記錄完成、不動紙本狀態，紙本之後由有權限的人用
  // 「標記紙本已繳」另外確認。需要備註或指定非這一列日期時，還是用上面
  // 「＋ 記錄個督」開的那個輸入視窗。
  $$('[data-cgsrecord]').forEach((b) => (b.onclick = async () => {
    const total = Number(b.dataset.cgsrecord);
    const y = Math.floor((total - 1) / 12), m = total - y * 12;
    b.disabled = true;
    try {
      const body = { caregiver_id: cg.id, roc_year: y, roc_month: m, created_by_staff_id: me.id };
      if (canPaper) Object.assign(body, { paper_submitted: true, paper_submitted_at: new Date().toISOString(), paper_submitted_by_staff_id: me.id });
      await db.insert('caregiver_supervisions', body);
      toast(canPaper ? '已記錄個督，紙本已繳交' : '已記錄個督'); refresh();
    } catch (e) { toast(e.message, true); b.disabled = false; }
  }));
  $$('[data-cgspaper]').forEach((b) => (b.onclick = async () => {
    try { await db.update('caregiver_supervisions', Number(b.dataset.cgspaper), { paper_submitted: true, paper_submitted_at: new Date().toISOString(), paper_submitted_by_staff_id: me.id }); toast('已標記紙本已繳交'); refresh(); }
    catch (e) { toast(e.message, true); }
  }));
  $$('[data-cgsunpaper]').forEach((b) => (b.onclick = () => {
    modal(`<h2>取消紙本已繳交</h2><p>確定要取消這筆個督的「紙本已繳交」標記嗎？取消後會改回「紙本未繳」，個督紀錄本身不會被刪除。</p>
      <div class="acts"><button type="button" class="btn" data-cancel>取消</button><button type="button" class="btn ghost-danger" data-confirm>確認取消標記</button></div>`,
    (box, close) => {
      $('[data-cancel]', box).onclick = close;
      $('[data-confirm]', box).onclick = async () => {
        close();
        try {
          await db.update('caregiver_supervisions', Number(b.dataset.cgsunpaper), { paper_submitted: false, paper_submitted_at: null, paper_submitted_by_staff_id: null });
          toast('已取消紙本已繳交標記'); refresh();
        } catch (e) { toast(e.message, true); }
      };
    });
  }));
  $$('[data-cgsdel]').forEach((b) => (b.onclick = () => {
    modal(`<h2>刪除個督紀錄</h2><p>確定要刪除「${esc(b.dataset.cgsdelym)}」這筆個督紀錄嗎？刪除後無法復原，若紙本已繳交的標記也會一併刪除。</p>
      <div class="acts"><button type="button" class="btn" data-cancel>取消</button><button type="button" class="btn ghost-danger" data-confirm>確認刪除</button></div>`,
    (box, close) => {
      $('[data-cancel]', box).onclick = close;
      $('[data-confirm]', box).onclick = async () => {
        close();
        try { await db.remove('caregiver_supervisions', Number(b.dataset.cgsdel)); toast('已刪除這筆個督紀錄'); refresh(); }
        catch (e) { toast(e.message, true); }
      };
    });
  }));
}

// 「提前或延後辦理」常用原因罐頭片語，方便居督快速帶入備註，不用每次手打。
const CG_SUP_OFF_SCHEDULE_PHRASES = [
  '配合居服員班表調整', '配合個案/家屬時間調整', '居服員請假順延',
  '個案臨時住院或外出就醫', '居督排程/人力調整', '天候或交通因素延後',
];

function openCgSupRecordModal(cg, prefill, afterDone) {
  const thisRocYear = new Date().getFullYear() - 1911;
  const y0 = prefill?.roc_year || thisRocYear, m0 = prefill?.roc_month || (new Date().getMonth() + 1);
  modal(`<h2>記錄個督：${esc(cg.name)}</h2>
    <div class="stack">
      <div class="grid2">
        <label class="f">完成年度 <span class="req">*</span><input type="number" name="roc_year" value="${y0}" min="100" max="150"></label>
        <label class="f">完成月份 <span class="req">*</span><input type="number" name="roc_month" value="${m0}" min="1" max="12"></label>
      </div>
      <label class="f spanall">備註<textarea name="note" style="min-height:70px"></textarea></label>
      <label class="inline-check"><input type="checkbox" name="off_schedule">提前或延後辦理（不列入逾期，需填寫原因）</label>
      <div class="small muted spanall">常用原因：${CG_SUP_OFF_SCHEDULE_PHRASES.map((p) => `<button type="button" class="btn small" data-cgsphrase="${esc(p)}" style="margin:2px 4px 0 0">${esc(p)}</button>`).join('')}</div>
      ${canCheckCgSupPaper() ? '<label class="inline-check"><input type="checkbox" name="paper_submitted">紙本已繳交</label>' : ''}
      <p class="err-text" id="cgsmerr" hidden></p>
    </div>
    <div class="acts"><button type="button" class="btn" data-no>取消</button><button type="button" class="btn primary" data-yes>記錄</button></div>`,
  (m, close) => {
    $('[data-no]', m).onclick = close;
    $$('[data-cgsphrase]', m).forEach((b) => (b.onclick = () => {
      const ta = $('[name=note]', m);
      ta.value = ta.value.trim() ? `${ta.value.trim()}、${b.dataset.cgsphrase}` : b.dataset.cgsphrase;
      $('[name=off_schedule]', m).checked = true;
    }));
    $('[data-yes]', m).onclick = async () => {
      const er = $('#cgsmerr', m); er.hidden = true;
      const roc_year = Number($('[name=roc_year]', m).value), roc_month = Number($('[name=roc_month]', m).value);
      if (!roc_year || roc_year < 100 || roc_year > 150) { er.textContent = '請填寫正確的民國年份'; er.hidden = false; return; }
      if (!roc_month || roc_month < 1 || roc_month > 12) { er.textContent = '請填寫正確的月份（1–12）'; er.hidden = false; return; }
      const note = $('[name=note]', m).value.trim() || null;
      const offSchedule = $('[name=off_schedule]', m).checked;
      if (offSchedule && !note) { er.textContent = '標記提前或延後辦理時，請在備註填寫原因'; er.hidden = false; return; }
      const paperChecked = $('[name=paper_submitted]', m)?.checked;
      const body = {
        caregiver_id: cg.id, roc_year, roc_month, note, off_schedule: offSchedule,
        created_by_staff_id: me.id,
        ...(paperChecked ? { paper_submitted: true, paper_submitted_at: new Date().toISOString(), paper_submitted_by_staff_id: me.id } : {}),
      };
      const btn = $('[data-yes]', m); btn.disabled = true;
      try {
        await db.insert('caregiver_supervisions', body);
        toast('已記錄個督'); close(); afterDone?.();
      } catch (e) { er.textContent = /duplicate|unique/.test(e.message) ? '這個月份已經有個督紀錄了' : e.message; er.hidden = false; btn.disabled = false; }
    };
  }, null, { lockClose: true });
}

/* ================= 報表中心（評鑑報表彙總） =================
   每年準備政府評鑑資料要交三項報表：A3 個督檢核、A11 派案紀錄、B7-2 家電訪
   稽核總表。底層資料與計算邏輯都已經在別的頁面做好了（個督時間軸、派案紀錄、
   家電訪稽核），這裡只是依評鑑期間把它們彙總成可以匯出的總表，盡量重用既有
   函式，不重算一次。 */
let reportCenterState = { sub: 'a3' };
// 每個子報表原本各自在自己的區塊裡放「匯出 Excel」按鈕，位置跟著各報表的標題
// 高度跑，切換分頁時按鈕會跳來跳去。統一改成固定在「報表中心」頁首右上角一顆
// 按鈕，各子報表只負責把自己的匯出邏輯掛到這顆按鈕的 onclick 上（見 exportBtn
// 參數），不再各自畫一顆按鈕。
async function viewReportCenter(sub) {
  if (sub) reportCenterState.sub = sub;
  $('#main').innerHTML = `
  <div class="head"><div><h1>報表中心</h1><div class="muted small" style="margin-top:4px">彙總既有資料，產製評鑑用報表，可匯出 Excel（CSV）。</div></div>
    <div class="right"><button type="button" class="btn" id="rc-export">匯出 Excel（CSV）</button></div></div>
  <div class="filters">
    <div class="seg" role="group" aria-label="報表分頁">${REPORT_TABS.map(([k, l]) => `<button type="button" data-rcsub="${k}" class="${reportCenterState.sub === k ? 'on' : ''}">${l}</button>`).join('')}</div>
  </div>
  <div id="rc-body"><p class="muted">載入中…</p></div>`;
  $$('[data-rcsub]').forEach((b) => (b.onclick = () => { location.hash = `#/reports/${b.dataset.rcsub}`; }));
  await drawReportCenterBody($('#rc-body'));
}
async function drawReportCenterBody(box) {
  const exportBtn = $('#rc-export');
  if (reportCenterState.sub === 'a11') await renderDispatchReport(box, repState, () => drawReportCenterBody(box), exportBtn);
  else if (reportCenterState.sub === 'b72') await drawReportB72(box, exportBtn);
  else if (reportCenterState.sub === 'meeting') await drawReportMeetingAttendance(box, exportBtn);
  else if (reportCenterState.sub === 'turnover') await drawReportTurnover(box, exportBtn);
  else if (reportCenterState.sub === 'a12') await drawReportA12(box, exportBtn);
  else if (reportCenterState.sub === 'a7') await drawReportA7(box, exportBtn);
  else await drawReportA3(box, exportBtn);
}

/* ---- A3：個督檢核彙總報表 ---- */
const thisRocYearNow = new Date().getFullYear() - 1911;
let reportA3State = {
  region: '全部', showResigned: false,
  fromY: thisRocYearNow - 1, fromM: new Date().getMonth() + 1,
  toY: thisRocYearNow, toM: new Date().getMonth() + 1,
};
async function drawReportA3(box, exportBtn) {
  box.innerHTML = '<p class="muted">載入中…</p>';
  let allSup;
  try { allSup = await db.all('caregiver_supervisions', {}); }
  catch (e) { box.innerHTML = `<div class="card"><p class="err-text">${esc(e.message)}</p></div>`; return; }
  const byCg = new Map();
  for (const r of allSup) { if (!byCg.has(r.caregiver_id)) byCg.set(r.caregiver_id, []); byCg.get(r.caregiver_id).push(r); }

  const st = reportA3State;
  const fromTotal = st.fromY * 12 + st.fromM, toTotal = st.toY * 12 + st.toM;
  const cgs = L.cg.filter((c) => (st.region === '全部' || c.region === st.region) && (st.showResigned || !c.resign_date) && c.hire_date);

  const statusText = (s) => s.done
    ? (s.doneRow.off_schedule ? `提前或延後辦理（${rocMonthKeyOf(s.doneTotal)}）：${s.doneRow.note || ''}` : `已於 ${rocMonthKeyOf(s.doneTotal)} 辦理`)
    : s.overdue ? '逾期未辦'
    : s.dueThisMonth ? '本月應辦'
    : `應於 ${rocMonthKeyOf(s.dueByTotal)} 前辦理（尚未到期）`;

  const rows = [];
  for (const c of cgs) {
    const { slots } = evaluateCgSupervisions(c, byCg.get(c.id) || []);
    for (const s of slots) {
      if (s.dueByTotal < fromTotal || s.dueByTotal > toTotal) continue;
      rows.push({
        code: c.code || '', name: c.name, region: c.region || '', seq: s.seq,
        dueBy: rocMonthKeyOf(s.dueByTotal), status: statusText(s),
        overdue: s.overdue, offSchedule: s.done && s.doneRow.off_schedule,
        paperSubmitted: s.done ? s.doneRow.paper_submitted : null,
      });
    }
  }
  rows.sort((a, b) => a.code.localeCompare(b.code, undefined, { numeric: true }) || a.name.localeCompare(b.name) || a.seq - b.seq);
  const overdueCount = rows.filter((r) => r.overdue).length, offScheduleCount = rows.filter((r) => r.offSchedule).length;
  const years = []; for (let k = thisRocYearNow + 1; k >= 114; k--) years.push(k);
  const months = Array.from({ length: 12 }, (_, i) => i + 1);

  box.innerHTML = `
  <div class="head" style="margin-bottom:0"><div><h2 style="margin:0">A3 個督檢核彙總</h2><div class="muted small" style="margin-top:4px">依應辦月份列出期間內每一次個督的辦理狀況，確保有定期進行個督。</div></div></div>
  <div class="card filters" style="margin-bottom:16px">
    <div class="seg" role="group" aria-label="區域">${['全部', ...REGIONS].map((r) => `<button type="button" data-a3region="${r}" class="${st.region === r ? 'on' : ''}">${r}</button>`).join('')}</div>
    <label class="inline-check">自 <select id="a3fy">${years.map((k) => opt(k, `${k}年`, st.fromY)).join('')}</select><select id="a3fm">${months.map((k) => opt(k, `${k}月`, st.fromM)).join('')}</select></label>
    <label class="inline-check">至 <select id="a3ty">${years.map((k) => opt(k, `${k}年`, st.toY)).join('')}</select><select id="a3tm">${months.map((k) => opt(k, `${k}月`, st.toM)).join('')}</select></label>
    <label class="inline-check"><input type="checkbox" id="a3Resigned" ${st.showResigned ? 'checked' : ''}>顯示離職</label>
  </div>
  <div class="card" style="margin-bottom:16px"><div style="display:flex;flex-wrap:wrap;gap:16px 40px">
    <div><div class="small muted">應辦次數</div><div style="font-size:26px;font-weight:700">${rows.length}</div></div>
    <div><div class="small muted">逾期未辦</div><div style="font-size:26px;font-weight:700;color:var(--bad)">${overdueCount}</div></div>
    <div><div class="small muted">提前或延後辦理</div><div style="font-size:26px;font-weight:700;color:var(--warn)">${offScheduleCount}</div></div>
  </div></div>
  <div class="tbox"><table class="t">
    <thead><tr><th>員編</th><th>姓名</th><th>區域</th><th>第幾次</th><th>應辦月份</th><th>辦理狀況</th><th>紙本已繳交</th></tr></thead>
    <tbody>${rows.map((r) => `<tr${r.overdue ? ' style="background:var(--bad-bg)"' : r.offSchedule ? ' style="background:var(--warn-bg)"' : ''}>
      <td class="nowrap">${esc(r.code)}</td><td>${esc(r.name)}</td><td>${esc(r.region)}</td><td>第 ${r.seq} 次</td><td class="nowrap">${r.dueBy}</td><td>${esc(r.status)}</td>
      <td>${r.paperSubmitted === null ? '' : r.paperSubmitted ? '✓' : '✗'}</td></tr>`).join('') || '<tr><td colspan="7" class="empty">這個區域與期間沒有符合的個督紀錄</td></tr>'}</tbody>
  </table></div>`;
  $$('[data-a3region]', box).forEach((b) => (b.onclick = () => { st.region = b.dataset.a3region; drawReportA3(box, exportBtn); }));
  $('#a3Resigned', box).onchange = (e) => { st.showResigned = e.target.checked; drawReportA3(box, exportBtn); };
  $('#a3fy', box).onchange = (e) => { st.fromY = Number(e.target.value); drawReportA3(box, exportBtn); };
  $('#a3fm', box).onchange = (e) => { st.fromM = Number(e.target.value); drawReportA3(box, exportBtn); };
  $('#a3ty', box).onchange = (e) => { st.toY = Number(e.target.value); drawReportA3(box, exportBtn); };
  $('#a3tm', box).onchange = (e) => { st.toM = Number(e.target.value); drawReportA3(box, exportBtn); };
  exportBtn.onclick = () => {
    const lines = [['員編', '姓名', '區域', '第幾次', '應辦月份', '辦理狀況', '紙本已繳交']];
    rows.forEach((r) => lines.push([r.code, r.name, r.region, `第${r.seq}次`, r.dueBy, r.status, r.paperSubmitted === null ? '' : r.paperSubmitted ? '是' : '否']));
    download(`個督檢核彙總_${st.fromY}${String(st.fromM).padStart(2, '0')}-${st.toY}${String(st.toM).padStart(2, '0')}.csv`, lines);
  };
}

/* ---- B7-2：家訪／電訪簡表（逾期/缺漏標色） ---- */
let reportB72State = { owner: '全部', rocYear: thisRocYearNow };
async function drawReportB72(box, exportBtn) {
  box.innerHTML = '<p class="muted">載入中…</p>';
  const audit = await loadVisitAudit();
  if (!audit) { box.innerHTML = '<div class="card empty">「個案清單」還沒有資料，或還沒有匯入過訪視紀錄總表。請先到「家電訪稽核」頁面匯入訪視紀錄。</div>'; return; }
  const st = reportB72State;
  const y = st.rocYear + 1911;
  const monthKeys = Array.from({ length: 12 }, (_, i) => `${y}-${String(i + 1).padStart(2, '0')}`);
  const owners = L.staff.filter((s) => s.active && s.role !== 'clerk' && s.region).map((s) => s.name);
  const results = [...audit.results.values()].filter((r) => st.owner === '全部' || r.owner === st.owner)
    .sort((a, b) => a.owner.localeCompare(b.owner) || a.name.localeCompare(b.name));

  // phoneStateOf/homeStateOf：已標記「提前或延後辦理」的格子統一回報 '說明'（灰底 ⇄），
  // 不算進缺漏/逾期統計，跟「缺漏清單」頁籤、個案詳情的判定邏輯一致。
  const phoneStateOf = (r, m) => {
    if (!r.months.includes(m)) return null;
    if (r.monthStatus[m].電訪 === '達標') return '達標';
    return visitExcused(audit.notesMap, r.nationalId, m, '電訪缺漏') ? '說明' : '缺漏';
  };
  const homeStateOf = (r, m) => {
    if (!r.months.includes(m)) return null;
    const hs = r.monthStatus[m].家訪;
    if (hs === '未到期') return null;
    if (hs === '達標') return '達標';
    const type = isHomeDeficientState(hs) ? '家訪缺漏' : '家訪逾期';
    return visitExcused(audit.notesMap, r.nationalId, m, type) ? '說明' : '逾期';
  };
  const markCell = (state) => state === '達標' ? '<td style="background:var(--ok-bg);color:var(--ok);text-align:center">✓</td>'
    : state === '說明' ? '<td style="background:var(--warn-bg);color:var(--warn);text-align:center" title="提前或延後辦理">⇄</td>'
    : state == null ? '<td></td>'
    : '<td style="background:var(--bad-bg);color:var(--bad);text-align:center">✗</td>';
  const phoneMissing = results.reduce((s, r) => s + r.months.filter((m) => monthKeys.includes(m) && phoneStateOf(r, m) === '缺漏').length, 0);
  const homeOverdue = results.reduce((s, r) => s + r.months.filter((m) => monthKeys.includes(m) && homeStateOf(r, m) === '逾期').length, 0);

  box.innerHTML = `
  <div class="head" style="margin-bottom:0"><div><h2 style="margin:0">B7-2 家訪／電訪稽核總表</h2><div class="muted small" style="margin-top:4px">每月電訪、每三個月家訪是否如期，逾期/缺漏標紅。</div></div></div>
  <div class="card filters" style="margin-bottom:16px">
    <label class="inline-check">主責督導 <select id="b72Owner">${opt('全部', '全部', st.owner)}${owners.map((o) => opt(o, o, st.owner)).join('')}</select></label>
    <label class="inline-check">民國年度 <select id="b72Year">${Array.from({ length: 6 }, (_, i) => thisRocYearNow - i).map((k) => opt(k, `${k}年`, st.rocYear)).join('')}</select></label>
  </div>
  <div class="card" style="margin-bottom:16px"><div style="display:flex;flex-wrap:wrap;gap:16px 40px">
    <div><div class="small muted">案件數</div><div style="font-size:26px;font-weight:700">${results.length}</div></div>
    <div><div class="small muted">電訪缺漏（格數）</div><div style="font-size:26px;font-weight:700;color:var(--bad)">${phoneMissing}</div></div>
    <div><div class="small muted">家訪逾期（格數）</div><div style="font-size:26px;font-weight:700;color:var(--bad)">${homeOverdue}</div></div>
  </div></div>
  <div class="tbox"><table class="t" style="min-width:1200px">
    <thead><tr><th>督導</th><th>姓名</th><th>案號</th><th>類型</th>${monthKeys.map((m) => `<th>${Number(m.slice(5, 7))}月</th>`).join('')}</tr></thead>
    <tbody>${results.map((r) => `
      <tr><td class="nowrap" rowspan="2">${esc(r.owner)}</td><td rowspan="2">${esc(r.name)}</td><td rowspan="2" class="nowrap">${esc(r.caseNo)}</td><td>電訪</td>
        ${monthKeys.map((m) => markCell(phoneStateOf(r, m))).join('')}</tr>
      <tr><td>家訪</td>${monthKeys.map((m) => markCell(homeStateOf(r, m))).join('')}</tr>`).join('') || `<tr><td colspan="${4 + monthKeys.length}" class="empty">沒有符合的個案</td></tr>`}</tbody>
  </table></div>`;
  $('#b72Owner', box).onchange = (e) => { st.owner = e.target.value; drawReportB72(box, exportBtn); };
  $('#b72Year', box).onchange = (e) => { st.rocYear = Number(e.target.value); drawReportB72(box, exportBtn); };
  exportBtn.onclick = () => {
    const lines = [['督導', '姓名', '案號', '類型', ...monthKeys.map((m) => `${Number(m.slice(5, 7))}月`)]];
    const csvMark = (state) => state === '達標' ? '✓' : state === '說明' ? '⇄說明' : state == null ? '' : '✗';
    results.forEach((r) => {
      lines.push([r.owner, r.name, r.caseNo, '電訪', ...monthKeys.map((m) => csvMark(phoneStateOf(r, m)))]);
      lines.push([r.owner, r.name, r.caseNo, '家訪', ...monthKeys.map((m) => csvMark(homeStateOf(r, m)))]);
    });
    download(`家電訪稽核總表_${st.rocYear}年.csv`, lines);
  };
}

/* ================= 月會出席統計 =================
   員工名單不另外建表、即時從 caregivers + staff 兜出來（跟居服員/居督主檔同一份），
   這張表只存「某人某月的出席狀態」（meeting_attendance，見 sql/46_meeting_attendance.sql）；
   員工清單有誰，這裡就會有誰的一列，新進人員自動出現，不用額外維護名單。
   「居家服務督導員」用跟全站其他頁面一致的判定方式（role !== 'clerk' 且有設定 region），
   不是只看 role 字面值，兼職帶案的管理者（陳冠文、邱羿綺之類）也要算進去。 */
const MEETING_STATUSES = ['出席', '請假', '離職', '未到職', '留停', '其他'];
const meetingState = { rocYear: thisRocYearNow, type: '全部', status: '全部', q: '', region: '全部' };
function meetingRoster() {
  const cgRows = L.cg.map((c) => ({ ptype: 'cg', id: c.id, code: c.code, name: c.name, region: c.region, active: c.active, roleLabel: '照顧服務員' }));
  const supRows = L.staff.filter((s) => s.role !== 'clerk' && s.region)
    .map((s) => ({ ptype: 'staff', id: s.id, code: s.code, name: s.name, region: s.region, active: s.active, roleLabel: '居家服務督導員' }));
  return [...cgRows, ...supRows];
}
async function drawMeetingAttendance(box) {
  box.innerHTML = '<p class="muted">載入中…</p>';
  const roster = meetingRoster();
  const rows = await db.all('meeting_attendance', { roc_year: `eq.${meetingState.rocYear}` });
  const map = new Map(rows.map((r) => [`${r.staff_id ? `s${r.staff_id}` : `c${r.caregiver_id}`}|${r.roc_month}`, r]));
  drawMeetingAttendanceBody(box, roster, map);
}
const meetingStatusTag = (rec) => {
  if (!rec) return '<span class="faint">—</span>';
  const cls = rec.status === '出席' ? 's-問案中' : rec.status === '離職' ? 'r-拒絕' : '';
  return `<span class="st ${cls}">${esc(rec.status)}</span>`;
};
function drawMeetingAttendanceBody(box, roster, map) {
  // 登錄/編輯是獨立的業務權限（meeting_attendance_edit，跟個督紙本勾稽同一套機制），
  // 不是看「統計」子頁籤的頁面權限就能動手——主任/管理者不限，其餘角色要被個別
  // 授權才看得到可以點的格子，沒授權的人看到的是唯讀的狀態標籤。
  const canEdit = hasPerm('meeting_attendance_edit');
  const years = []; for (let y = thisRocYearNow + 1; y >= 114; y--) years.push(y);
  const q = meetingState.q.trim().toLowerCase();
  const shown = roster.filter((p) => (meetingState.type === '全部' || p.roleLabel === meetingState.type)
    && (meetingState.status === '全部' || (meetingState.status === '在職' ? p.active : !p.active))
    && (meetingState.region === '全部' || p.region === meetingState.region)
    && (!q || [p.name, p.code].some((x) => (x || '').toLowerCase().includes(q))))
    .sort((a, b) => (a.code || 'zz').localeCompare(b.code || 'zz', undefined, { numeric: true }));
  const monthCount = Array.from({ length: 12 }, () => 0);
  for (const p of roster) {
    for (let m = 1; m <= 12; m++) {
      if (map.get(`${p.ptype === 'staff' ? 's' : 'c'}${p.id}|${m}`)?.status === '出席') monthCount[m - 1]++;
    }
  }
  box.innerHTML = `
  <p class="muted small" style="margin:0 0 10px">${canEdit ? '點月份格子登錄居服員月會暨團督的出席狀況' : '目前帳號沒有登錄權限，以下僅供查看'}；名單跟著「居服員」「居督」主檔自動更新，新進人員會自動出現。</p>
  <div class="card filters" style="margin-bottom:10px">
    <div class="seg" role="group" aria-label="區域">${['全部', ...REGIONS].map((r) => `<button type="button" data-mtregion="${r}" class="${meetingState.region === r ? 'on' : ''}">${r}</button>`).join('')}</div>
    <label class="inline-check">民國年度 <select id="mtYear">${years.map((y) => opt(y, `${y}年`, meetingState.rocYear)).join('')}</select></label>
    <label class="inline-check">身分類別 <select id="mtType">${opt('全部', '全部', meetingState.type)}${opt('照顧服務員', '照顧服務員', meetingState.type)}${opt('居家服務督導員', '居家服務督導員', meetingState.type)}</select></label>
    <label class="inline-check">在職狀態 <select id="mtStatus">${opt('全部', '全部', meetingState.status)}${opt('在職', '在職', meetingState.status)}${opt('已離職', '已離職', meetingState.status)}</select></label>
    <input type="search" class="grow" id="mtQ" placeholder="搜尋姓名、員編" value="${esc(meetingState.q)}">
  </div>
  <div class="muted small" style="margin-bottom:8px">共 ${shown.length} 人</div>
  <div class="tbox"><table class="t" style="min-width:1100px">
    <thead><tr><th>員編</th><th>姓名</th><th>身分</th>${Array.from({ length: 12 }, (_, i) => `<th style="text-align:center">${i + 1}月</th>`).join('')}<th style="text-align:center">本年出席次數</th></tr></thead>
    <tbody>${shown.map((p) => {
      const total = Array.from({ length: 12 }, (_, i) => map.get(`${p.ptype === 'staff' ? 's' : 'c'}${p.id}|${i + 1}`)).filter((r) => r?.status === '出席').length;
      return `<tr${p.active ? '' : ' style="opacity:.6"'}>
        <td class="nowrap">${esc(p.code || '')}</td><td class="nowrap">${esc(p.name)}${p.active ? '' : '<span class="small muted">（離職）</span>'}</td><td class="nowrap">${esc(p.roleLabel)}</td>
        ${Array.from({ length: 12 }, (_, i) => {
          const m = i + 1;
          const rec = map.get(`${p.ptype === 'staff' ? 's' : 'c'}${p.id}|${m}`);
          return `<td style="text-align:center">${canEdit ? `<button type="button" class="link mtcell" data-ptype="${p.ptype}" data-id="${p.id}" data-m="${m}" style="text-decoration:none">${meetingStatusTag(rec)}</button>` : meetingStatusTag(rec)}</td>`;
        }).join('')}
        <td style="font-weight:700;text-align:center">${total}</td>
      </tr>`;
    }).join('') || `<tr><td colspan="16" class="empty">沒有符合的人員</td></tr>`}</tbody>
    <tfoot><tr><td class="nowrap"></td><td class="nowrap"></td><td class="small muted nowrap">合計(1)</td>${monthCount.map((n) => `<td class="small muted" style="text-align:center">${n}</td>`).join('')}<td></td></tr></tfoot>
  </table></div>
  <p class="small muted" style="margin:6px 0 0">(1) 每月出席人數：全體在職＋離職人員，不受上方篩選影響</p>`;
  $('#mtYear', box).onchange = (e) => { meetingState.rocYear = Number(e.target.value); drawMeetingAttendance(box); };
  $('#mtType', box).onchange = (e) => { meetingState.type = e.target.value; drawMeetingAttendanceBody(box, roster, map); };
  $('#mtStatus', box).onchange = (e) => { meetingState.status = e.target.value; drawMeetingAttendanceBody(box, roster, map); };
  // 搜尋框跟問案/個案清單同樣的問題：每次輸入都整個重畫，框本身被換掉、焦點跟
  // 游標位置跟著不見，中文注音/拼音選字選到一半更會被直接打斷送出。比照同一套
  // 解法：組字期間不重畫，等組字結束才重畫；重畫完把焦點、游標位置還原回去。
  const mtQ = $('#mtQ', box);
  let mtQComposing = false;
  const scheduleMtQDraw = () => {
    clearTimeout(drawMeetingAttendanceBody._t);
    drawMeetingAttendanceBody._t = setTimeout(() => {
      const cursor = mtQ.selectionStart;
      drawMeetingAttendanceBody(box, roster, map);
      const el = $('#mtQ', box);
      if (el) { el.focus(); el.setSelectionRange(cursor, cursor); }
    }, 250);
  };
  mtQ.addEventListener('compositionstart', () => { mtQComposing = true; });
  mtQ.addEventListener('compositionend', () => { mtQComposing = false; meetingState.q = mtQ.value; scheduleMtQDraw(); });
  mtQ.oninput = (e) => {
    meetingState.q = e.target.value;
    if (mtQComposing) return;
    scheduleMtQDraw();
  };
  $$('[data-mtregion]', box).forEach((el) => {
    el.onclick = () => { meetingState.region = el.dataset.mtregion; drawMeetingAttendanceBody(box, roster, map); };
  });
  $$('.mtcell', box).forEach((btn) => {
    btn.onclick = () => {
      const p = roster.find((x) => x.ptype === btn.dataset.ptype && String(x.id) === btn.dataset.id);
      const m = Number(btn.dataset.m);
      const key = `${p.ptype === 'staff' ? 's' : 'c'}${p.id}|${m}`;
      openMeetingCellModal(p, m, key, map, () => drawMeetingAttendanceBody(box, roster, map));
    };
  });
}
function openMeetingCellModal(p, month, key, map, onSaved) {
  const rec = map.get(key);
  modal(`<h2>${esc(p.name)}　${meetingState.rocYear}年${month}月</h2>
    <p class="small muted" style="margin:4px 0 10px">${esc(p.code || '')}　${esc(p.roleLabel)}</p>
    <form class="stack" id="mform">
      <label class="f">出席狀況 <select name="status">${opt('', '（尚未登錄）', rec?.status || '')}${MEETING_STATUSES.map((s) => opt(s, s, rec?.status || '')).join('')}</select></label>
      <label class="f">備註<textarea name="note" style="min-height:60px" placeholder="例：請假事由、離職日期">${esc(rec?.note || '')}</textarea></label>
      ${rec ? `<p class="small muted" style="margin:0">最後更新：${esc(rec.updated_by_name || '')} ${fmtTime(rec.updated_at)}</p>` : ''}
      <div class="acts">${rec ? '<button type="button" class="link" style="color:var(--bad);margin-right:auto" data-clear>清除紀錄</button>' : ''}<button type="button" class="btn" data-no>關閉</button><button type="submit" class="btn primary">儲存</button></div>
    </form>`,
    (m, close) => {
      $('[data-no]', m).onclick = close;
      if (rec) $('[data-clear]', m).onclick = async () => {
        close();
        const ok = await confirmBox('確定要清除這筆出席紀錄嗎？', '清除', true);
        if (ok) {
          try { await db.remove('meeting_attendance', rec.id); map.delete(key); toast('已清除'); onSaved(); } catch (e) { toast(e.message, true); openMeetingCellModal(p, month, key, map, onSaved); }
        } else openMeetingCellModal(p, month, key, map, onSaved);
      };
      $('#mform', m).onsubmit = async (e) => {
        e.preventDefault();
        const status = e.target.status.value;
        if (!status) { toast('請選擇出席狀況', true); return; }
        const note = e.target.note.value.trim() || null;
        const btn = $('button[type=submit]', m); btn.disabled = true;
        try {
          const patch = { roc_year: meetingState.rocYear, roc_month: month, status, note, updated_by_name: me.name };
          if (p.ptype === 'staff') patch.staff_id = p.id; else patch.caregiver_id = p.id;
          const saved = await db.upsert('meeting_attendance', patch, 'person_key,roc_year,roc_month');
          map.set(key, saved);
          toast('已儲存'); close(); onSaved();
        } catch (e2) { toast(e2.message, true); btn.disabled = false; }
      };
    }, null, { lockClose: true });
}

/* ---- 報表中心：A3 月會團督出席（依員工清單逐月造冊，唯讀＋匯出，跟「統計」
   裡那份可編輯的月會出席統計共用同一套資料與名單推導，不重複一份邏輯） ---- */
let reportMeetingState = { rocYear: thisRocYearNow };
async function drawReportMeetingAttendance(box, exportBtn) {
  box.innerHTML = '<p class="muted">載入中…</p>';
  const roster = meetingRoster().sort((a, b) => (a.code || 'zz').localeCompare(b.code || 'zz', undefined, { numeric: true }));
  const rows = await db.all('meeting_attendance', { roc_year: `eq.${reportMeetingState.rocYear}` });
  const map = new Map(rows.map((r) => [`${r.staff_id ? `s${r.staff_id}` : `c${r.caregiver_id}`}|${r.roc_month}`, r]));
  const years = []; for (let y = thisRocYearNow + 1; y >= 114; y--) years.push(y);
  box.innerHTML = `
  <div class="head" style="margin-bottom:0"><div><h2 style="margin:0">A3 月會團督出席</h2><div class="muted small" style="margin-top:4px">依員工清單逐月列出月會暨團督出席狀況，供造冊使用；名單自動跟著「居服員」「居督」主檔更新。</div></div></div>
  <div class="card filters" style="margin-bottom:16px">
    <label class="inline-check">民國年度 <select id="rcmtYear">${years.map((y) => opt(y, `${y}年`, reportMeetingState.rocYear)).join('')}</select></label>
  </div>
  <div class="tbox"><table class="t" style="min-width:1100px">
    <thead><tr><th>員編</th><th>姓名</th><th>身分</th>${Array.from({ length: 12 }, (_, i) => `<th style="text-align:center">${i + 1}月</th>`).join('')}<th style="text-align:center">本年出席次數</th></tr></thead>
    <tbody>${roster.map((p) => {
      const cells = Array.from({ length: 12 }, (_, i) => map.get(`${p.ptype === 'staff' ? 's' : 'c'}${p.id}|${i + 1}`));
      const total = cells.filter((r) => r?.status === '出席').length;
      return `<tr${p.active ? '' : ' style="opacity:.6"'}>
        <td class="nowrap">${esc(p.code || '')}</td><td class="nowrap">${esc(p.name)}${p.active ? '' : '<span class="small muted">（離職）</span>'}</td><td class="nowrap">${esc(p.roleLabel)}</td>
        ${cells.map((rec) => `<td style="text-align:center">${meetingStatusTag(rec)}</td>`).join('')}
        <td style="font-weight:700;text-align:center">${total}</td>
      </tr>`;
    }).join('') || `<tr><td colspan="16" class="empty">沒有人員</td></tr>`}</tbody>
  </table></div>`;
  $('#rcmtYear', box).onchange = (e) => { reportMeetingState.rocYear = Number(e.target.value); drawReportMeetingAttendance(box, exportBtn); };
  exportBtn.onclick = () => {
    const lines = [['員編', '姓名', '身分', ...Array.from({ length: 12 }, (_, i) => `${i + 1}月`), '本年出席次數']];
    roster.forEach((p) => {
      const cells = Array.from({ length: 12 }, (_, i) => map.get(`${p.ptype === 'staff' ? 's' : 'c'}${p.id}|${i + 1}`)?.status || '');
      lines.push([p.code || '', p.name, p.roleLabel, ...cells, cells.filter((s) => s === '出席').length]);
    });
    download(`A3月會團督出席_${reportMeetingState.rocYear}年.csv`, lines);
  };
}

/* ---- 報表中心：google月報（給新北市居服月回填表單〔Google 表單〕用：居服員/
   居督在職人數、本月新進／離職、在職年資分組、特殊訓練證照取得人數。到職/
   離職日是不會變動的歷史事實，用它逐月反推即可，不用額外存每月快照。
   特殊證照（CERT_LIST／special_certificates）沒有「當時」這個概念，只看
   目前勾了什麼，所以一律算「目前在職人員」的取得人數，不跟著年/月變動。 ---- */
let reportTurnoverState = { rocYear: thisRocYearNow, rocMonth: new Date().getMonth() + 1, region: '全部' };
function turnoverBucket(p, selTotal) {
  const hireTotal = rocTotalMonth(p.hire_date);
  const resignTotal = rocTotalMonth(p.resign_date);
  if (!hireTotal) return null;
  const activeAtEnd = hireTotal <= selTotal && (!resignTotal || resignTotal > selTotal);
  const activeLastMonthEnd = hireTotal <= selTotal - 1 && (!resignTotal || resignTotal > selTotal - 1);
  const isNew = hireTotal === selTotal;
  const isResigned = resignTotal === selTotal;
  let tenure = null;
  if (activeAtEnd) {
    const months = selTotal - hireTotal;
    tenure = months < 12 ? 'u1' : months < 24 ? 'y12' : months < 36 ? 'y23' : 'y3p';
  }
  return { activeAtEnd, activeLastMonthEnd, isNew, isResigned, tenure };
}
function turnoverRows(people, selTotal, missingLabel) {
  const buckets = people.map((p) => turnoverBucket(p, selTotal));
  const missing = buckets.filter((b) => !b).length;
  const have = buckets.filter(Boolean);
  const tenure = { u1: 0, y12: 0, y23: 0, y3p: 0 };
  have.forEach((b) => { if (b.tenure) tenure[b.tenure]++; });
  const note = missing ? `（另有 ${missing} 人${missingLabel}，未計入）` : '';
  return {
    end: have.filter((b) => b.activeAtEnd).length + note,
    lastEnd: have.filter((b) => b.activeLastMonthEnd).length + note,
    isNew: have.filter((b) => b.isNew).length,
    resigned: have.filter((b) => b.isResigned).length,
    tenure,
  };
}
async function drawReportTurnover(box, exportBtn) {
  const st = reportTurnoverState;
  const selTotal = st.rocYear * 12 + st.rocMonth;
  const cgs = L.cg.filter((c) => st.region === '全部' || c.region === st.region);
  const staffs = L.staff.filter((s) => st.region === '全部' || s.region === st.region);
  const cgT = turnoverRows(cgs, selTotal, '沒有到職日資料');
  const svT = turnoverRows(staffs, selTotal, '沒有到職日資料');
  const certMap = new Map();
  (await db.all('special_certificates')).forEach((r) => {
    const pk = r.staff_id ? `s${r.staff_id}` : `c${r.caregiver_id}`;
    if (!certMap.has(pk)) certMap.set(pk, new Set());
    certMap.get(pk).add(r.cert_key);
  });
  const certRows = CERT_LIST.map(([k, label]) => {
    const cgN = cgs.filter((c) => c.active && certMap.get(`c${c.id}`)?.has(k)).length;
    const svN = staffs.filter((s) => s.active && certMap.get(`s${s.id}`)?.has(k)).length;
    return [label, cgN, svN];
  });
  const years = []; for (let y = thisRocYearNow + 1; y >= 114; y--) years.push(y);
  const rows = [
    ['本月底在職人數', cgT.end, svT.end],
    ['上月底在職人數', cgT.lastEnd, svT.lastEnd],
    ['本月新進人數', cgT.isNew, svT.isNew],
    ['本月離職人數', cgT.resigned, svT.resigned],
    ['在職未滿1年人數', cgT.tenure.u1, svT.tenure.u1],
    ['在職1年(未達2年)人數', cgT.tenure.y12, svT.tenure.y12],
    ['在職2年(未滿3年)人數', cgT.tenure.y23, svT.tenure.y23],
    ['在職3年(含)以上人數', cgT.tenure.y3p, svT.tenure.y3p],
  ];
  box.innerHTML = `
  <div class="head" style="margin-bottom:0"><div><h2 style="margin:0">google月報</h2><div class="muted small" style="margin-top:4px">供新北市居服月回填表單（Google 表單）參考：人力異動依「管理→居服員／居督」的到職／離職日逐月反推；特殊證照取得人數是目前在職人員的即時統計，不分年/月。</div></div></div>
  <div class="card filters" style="margin-bottom:16px">
    <div class="seg" role="group" aria-label="區域">${['全部', ...REGIONS].map((r) => `<button type="button" data-tvregion="${r}" class="${st.region === r ? 'on' : ''}">${r}</button>`).join('')}</div>
    <label class="inline-check">民國年度 <select id="tvYear">${years.map((y) => opt(y, `${y}年`, st.rocYear)).join('')}</select></label>
    <label class="inline-check">月份 <select id="tvMonth">${Array.from({ length: 12 }, (_, i) => opt(i + 1, `${i + 1}月`, st.rocMonth)).join('')}</select></label>
  </div>
  <h3 class="small muted" style="margin:0 0 8px">人力異動</h3>
  <div class="tbox" style="margin-bottom:20px"><table class="t">
    <thead><tr><th>項目</th><th style="text-align:center">居服員(人)</th><th style="text-align:center">居督(人)</th></tr></thead>
    <tbody>${rows.map(([label, cg, sv]) => `<tr><td>${esc(label)}</td><td style="text-align:center">${cg}</td><td style="text-align:center">${sv}</td></tr>`).join('')}</tbody>
  </table></div>
  <h3 class="small muted" style="margin:0 0 8px">特殊訓練證照取得人數（目前在職人員）</h3>
  <div class="tbox"><table class="t">
    <thead><tr><th>證照／訓練</th><th style="text-align:center">居服員(人)</th><th style="text-align:center">居督(人)</th></tr></thead>
    <tbody>${certRows.map(([label, cg, sv]) => `<tr><td>${esc(label)}</td><td style="text-align:center">${cg}</td><td style="text-align:center">${sv}</td></tr>`).join('')}</tbody>
  </table></div>`;
  $$('[data-tvregion]', box).forEach((el) => (el.onclick = () => { st.region = el.dataset.tvregion; drawReportTurnover(box, exportBtn); }));
  $('#tvYear', box).onchange = (e) => { st.rocYear = Number(e.target.value); drawReportTurnover(box, exportBtn); };
  $('#tvMonth', box).onchange = (e) => { st.rocMonth = Number(e.target.value); drawReportTurnover(box, exportBtn); };
  exportBtn.onclick = () => {
    const lines = [['項目', '居服員(人)', '居督(人)'], ...rows.map(([label, cg, sv]) => [label, cg, sv]), [], ['特殊訓練證照（目前在職人員）'], ...certRows.map(([label, cg, sv]) => [label, cg, sv])];
    download(`google月報_${st.rocYear}年${st.rocMonth}月_${st.region}.csv`, lines);
  };
}

/* ---- A12：服務人員年度留任率（評鑑用），格式比照「XX年留任率」範本：
   職稱分類／年度總人數(A)／年度離職人數(B)／期末在職人數(C=A-B)／當年度留任率(C/A)，
   表格下方附一行剔除備註。計算邏輯跟「統計→留任率統計」共用 computeRetentionBreakdown，
   這裡只是換一種固定格式輸出，方便直接附進評鑑資料夾。 ---- */
let reportA12State = { year: currentRocYM().y };
async function drawReportA12(box, exportBtn) {
  const y = reportA12State.year;
  const bd = computeRetentionBreakdown(y);
  const pct = (v) => (v === null ? '—' : `${v.toFixed(2)}%`);
  const years = []; for (let k = currentRocYM().y + 1; k >= 113; k--) years.push(k);
  const note = retentionExclusionNote(bd);
  box.innerHTML = `
  <div class="head" style="margin-bottom:0"><div><h2 style="margin:0">A12 服務人員年度留任率</h2><div class="muted small" style="margin-top:4px">格式比照評鑑用「${y}年留任率」範本，計算邏輯跟「統計→留任率統計」頁面共用。</div></div></div>
  <div class="card filters" style="margin-bottom:16px">
    <label class="inline-check">民國年度 <select id="a12Year">${years.map((k) => opt(k, `${k}年`, y)).join('')}</select></label>
  </div>
  <div class="card">
    <h2 style="margin:0 0 14px;text-align:center">${y}年度人力資源留任率</h2>
    <div class="tbox"><table class="t">
      <thead><tr><th>職稱分類</th><th class="num">年度總人數(A)</th><th class="num">年度離職<br>人數(B)</th><th class="num">期末在職<br>人數(C=A-B)</th><th class="num">當年度<br>留任率(C/A)</th></tr></thead>
      <tbody>${bd.categories.map((c) => `<tr><td>${esc(c.label)}</td><td class="num">${c.A}</td><td class="num">${c.B}</td><td class="num">${c.C}</td><td class="num">${pct(c.rate)}</td></tr>`).join('')}
        <tr style="font-weight:700"><td>全機構總計</td><td class="num">${bd.total.A}</td><td class="num">${bd.total.B}</td><td class="num">${bd.total.C}</td><td class="num">${pct(bd.total.rate)}</td></tr></tbody>
    </table></div>
    <p class="small" style="margin:10px 0 0">${esc(note)}</p>
  </div>`;
  $('#a12Year').onchange = (e) => { reportA12State.year = Number(e.target.value); drawReportA12(box, exportBtn); };
  exportBtn.onclick = () => {
    const lines = [
      [`${y}年度人力資源留任率`],
      ['職稱分類', '年度總人數(A)', '年度離職人數(B)', '期末在職人數(C=A-B)', '當年度留任率(C/A)'],
      ...bd.categories.map((c) => [c.label, c.A, c.B, c.C, pct(c.rate)]),
      ['全機構總計', bd.total.A, bd.total.B, bd.total.C, pct(bd.total.rate)],
      [], [note],
    ];
    download(`A12留任率_${y}年.csv`, lines);
  };
}

/* ---- A7：居家服務人力設置情形（居督人力比），格式比照評鑑用「XX年度服務
   案量」範本：月份／當月在案人數／居督人數／平均服務量，表格下方附一行
   年度平均備註。
   當月在案人數＝case_roster 裡「服務已開始且尚未結案」的總人數（service_
   start_date 落在該月最後一天（含）以前，且 end_date 是空的或落在該月第一天
   （含）以後——即該月份期間有重疊的在案個案，不分區域/狀態），跟範本的
   備註定義逐字對應。
   居督人數＝「統計→留任率統計」「報表中心→A12」同一套「居家服務督導員」
   母體（staff.duty_tags 包含 supervisor），再加上業務負責人（duty_tags 包含
   owner，例如同時實際帶案的主任）——A12 把業務負責人獨立算一類，是因為
   評鑑留任率報表要求職稱分類分開列；這裡要算的是「這個月實際有幾位督導
   在提供服務」的人力配置，業務負責人如果本人也帶案，就該算進居督人力。
   只看到職日／離職日是否跟該月重疊，不受留任率的剔除原因（兼職/屆齡
   退休…）影響——那些是留任率「有效總人數」的算法，概念不同，不套用。
   平均服務量＝Math.floor(當月在案人數÷居督人數)，整數無條件捨去，跟範本
   數字逐月核對一致（例如 428÷10=42.8 範本顯示 42，不是四捨五入的 43）。 ---- */
const A7_MONTH_CN = ['一月', '二月', '三月', '四月', '五月', '六月', '七月', '八月', '九月', '十月', '十一月', '十二月'];
let reportA7State = { year: currentRocYM().y };
async function computeA7Breakdown(y) {
  const caseRows = await db.all('case_roster', { select: 'service_start_date,end_date' });
  const months = A7_MONTH_CN.map((label, i) => {
    const m = i + 1;
    const monthStart = `${y + 1911}-${String(m).padStart(2, '0')}-01`;
    const monthEnd = `${y + 1911}-${String(m).padStart(2, '0')}-${String(new Date(y + 1911, m, 0).getDate()).padStart(2, '0')}`;
    const inCase = caseRows.filter((r) => r.service_start_date && r.service_start_date <= monthEnd && (!r.end_date || r.end_date >= monthStart)).length;
    const supList = L.staff.filter((s) => (hasDuty(s, 'supervisor') || hasDuty(s, 'owner')) && s.hire_date && s.hire_date <= monthEnd && (!s.resign_date || s.resign_date >= monthStart))
      .sort((a, b) => (a.code || '').localeCompare(b.code || '', undefined, { numeric: true }));
    const supCount = supList.length;
    const avg = supCount ? Math.floor(inCase / supCount) : null;
    return { label, inCase, supList, supCount, avg };
  });
  const totalInCase = months.reduce((a, m) => a + m.inCase, 0);
  const totalSup = months.reduce((a, m) => a + m.supCount, 0);
  const totalAvg = totalSup ? Math.floor(totalInCase / totalSup) : null;
  return { y, months, totalInCase, totalSup, totalAvg };
}
async function drawReportA7(box, exportBtn) {
  box.innerHTML = '<p class="muted">載入中…</p>';
  const y = reportA7State.year;
  const bd = await computeA7Breakdown(y);
  const years = []; for (let k = currentRocYM().y + 1; k >= 113; k--) years.push(k);
  const noteText = `※${y}年度平均每位居家督導員每月服務量 ${bd.totalAvg === null ? '—' : bd.totalAvg} 人`;
  box.innerHTML = `
  <div class="head" style="margin-bottom:0"><div><h2 style="margin:0">A7 居家服務人力設置情形（居督人力比）</h2><div class="muted small" style="margin-top:4px">格式比照評鑑用「${y}年度服務案量」範本；當月在案人數＝案件管理「服務已開始且尚未結案」的總人數，居督人數＝「管理→督導」勾選「計入留任率」或「業務負責人」的人員當月是否在職。</div></div></div>
  <div class="card filters" style="margin-bottom:16px">
    <label class="inline-check">民國年度 <select id="a7Year">${years.map((k) => opt(k, `${k}年`, y)).join('')}</select></label>
  </div>
  <div class="card">
    <h2 style="margin:0 0 14px;text-align:center">${y}年度居家服務案量</h2>
    <div class="tbox"><table class="t">
      <thead><tr><th>月份</th><th class="num">當月在案<br>人數</th><th class="num">居督人數</th><th class="num">平均<br>服務量</th></tr></thead>
      <tbody>${bd.months.map((m) => `<tr><td>${esc(m.label)}</td><td class="num">${m.inCase}</td><td class="num" style="cursor:help" title="${esc(m.supList.map((s) => s.name).join('、') || '（無）')}">${m.supCount}</td><td class="num">${m.avg === null ? '—' : m.avg}</td></tr>`).join('')}
        <tr style="font-weight:700"><td>總計</td><td class="num">${bd.totalInCase.toLocaleString()}</td><td class="num">${bd.totalSup}</td><td class="num">${bd.totalAvg === null ? '—' : bd.totalAvg}</td></tr></tbody>
    </table></div>
    <p class="small" style="margin:10px 0 0">備註：每月在案人數：指該月份期間，服務已開始且尚未結案的總人數。</p>
    <p class="small" style="margin:4px 0 0">${esc(noteText)}</p>
  </div>`;
  $('#a7Year').onchange = (e) => { reportA7State.year = Number(e.target.value); drawReportA7(box, exportBtn); };
  exportBtn.onclick = () => {
    const lines = [
      [`${y}年度居家服務案量`],
      ['月份', '當月在案人數', '居督人數', '平均服務量'],
      ...bd.months.map((m) => [m.label, m.inCase, m.supCount, m.avg === null ? '' : m.avg]),
      ['總計', bd.totalInCase, bd.totalSup, bd.totalAvg === null ? '' : bd.totalAvg],
      [], ['備註：每月在案人數：指該月份期間，服務已開始且尚未結案的總人數。'], [noteText],
    ];
    download(`A7居督人力比_${y}年.csv`, lines);
  };
}

/* ================= 啟動 ================= */
$('#btn-logout').onclick = signOut;
$('#btn-pw').onclick = changePassword;
render();
