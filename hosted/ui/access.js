// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const byId = id => document.getElementById(id);
const form = document.querySelector('form');
const language = byId('language');
const password = form.elements.password;
const confirmation = byId('confirmPassword');
const username = form.elements.username;
const theme = matchMedia('(prefers-color-scheme: light)');
const motion = matchMedia('(prefers-reduced-motion: reduce)');
function appearance() {
  document.body.dataset.theme = theme.matches ? 'light' : 'dark';
  document.body.classList.toggle('bsg-anim', !motion.matches);
}
appearance();
theme.addEventListener('change', appearance);
motion.addEventListener('change', appearance);
language.value = navigator.language.startsWith('zh') ? 'zh-HK' : 'en';
try { language.value = localStorage.getItem('glass-access-language') || language.value; } catch {}
const words = {
  waiting: ['Waiting for owner setup', '等候擁有人完成設定'],
  restricted: ['Only the computer selected during setup can create the owner account. Register there first. This page checks automatically while open and visible, then shows sign-in here.', '只有設定時揀選嘅電腦先可以建立擁有人帳戶。請先喺嗰部電腦登記。呢頁顯示緊嘅時候會自動檢查，登記完成後就可以喺度登入。'],
  check: ['Check again', '再檢查'],
  checking: ['Checking…', '檢查緊…'],
  connecting: ['Connecting…', '連接緊…'],
  setup: ['Create owner account', '建立擁有人帳戶'],
  login: ['Sign in', '登入'],
  welcome: ['The first account becomes the owner. Choose a username and a password with 12 to 256 characters.', '第一個帳戶會成為擁有人。請自訂用戶名稱同 12 至 256 個字元嘅密碼。'],
  returning: ['Use the account for this Glass workspace. Your Bambu account is separate.', '請用呢個 Glass 工作區嘅帳戶登入。Bambu 帳戶係獨立嘅。'],
  user: ['Username', '用戶名稱'],
  pass: ['Password', '密碼'],
  confirm: ['Confirm password', '確認密碼'],
  show: ['Show', '顯示'],
  hide: ['Hide', '隱藏'],
  showPass: ['Show password', '顯示密碼'],
  hidePass: ['Hide password', '隱藏密碼'],
  showConfirm: ['Show confirmation password', '顯示確認密碼'],
  hideConfirm: ['Hide confirmation password', '隱藏確認密碼'],
  mismatch: ['Passwords do not match. Enter the same password again.', '兩次輸入嘅密碼唔一致。請再輸入相同嘅密碼。'],
  busy: ['Please wait…', '請稍候…'],
  retry: ['Try again', '再試'],
  unavailable: ['Cannot reach the workspace. Check the connection and try again.', '連接唔到工作區。請檢查網絡再試。'],
  taken: ['An owner already exists. Sign in to continue.', '已有擁有人，請登入繼續。'],
  invalid: ['Check the username and password and try again.', '請檢查用戶名稱同密碼再試。'],
  slow: ['Too many attempts. Wait before trying again.', '嘗試次數太多，請稍後再試。'],
  format: ['Start with a letter or number. Use letters, numbers or . _ @ + - only.', '請用英文字母、中文字或數字開頭。只可用文字、數字或 . _ @ + -。']
};
let mode = 'connecting', error = '', busy = false;
let timer, checking;
const retry = byId('retry');
const hasForm = () => mode === 'setup' || mode === 'login';
const t = key => language.value === 'both' ? words[key].join(' / ') : words[key][Number(language.value === 'zh-HK')];
const fields = [[password,'togglePassword','Pass'], [confirmation,'toggleConfirm','Confirm']];
function updateVisibility() {
  for (const [input,id,field] of fields) {
    const key = input.type === 'password' ? 'show' : 'hide';
    byId(id + 'Label').textContent = t(key);
    byId(id).setAttribute('aria-label', t(key + field));
    byId(id).disabled = busy || input.disabled;
  }
}
function mask(clear = false) {
  for (const [input] of fields) {
    if (clear) input.value = '';
    input.type = 'password';
  }
  updateVisibility();
}
for (const [input,id] of fields) {
  const toggle = byId(id);
  toggle.onmousedown = event => {
    if (document.activeElement === input) event.preventDefault();
  };
  toggle.onclick = () => {
    if (document.hidden || busy || input.disabled || !hasForm()) return;
    const {selectionStart,selectionEnd,selectionDirection} = input;
    input.type = input.type === 'password' ? 'text' : 'password';
    if (selectionStart !== null) input.setSelectionRange(selectionStart,selectionEnd,selectionDirection);
    updateVisibility();
  };
  input.oninput = () => {
    if (error === 'mismatch' && confirmation.value === password.value) { error = ''; render(); }
  };
}
function render() {
  document.documentElement.lang = language.value === 'zh-HK' ? 'zh-HK' : 'en';
  const title = byId('title');
  if (title.textContent !== t(mode)) title.textContent = t(mode);
  document.title = t(mode) + ' · Bambu Studio Glass';
  const description = { setup: 'welcome', login: 'returning', waiting: 'restricted' }[mode];
  byId('description').textContent = description ? t(description) : '';
  const mismatch = mode === 'setup' && error === 'mismatch';
  const status = error && !mismatch ? t(error) : '';
  if (byId('status').textContent !== status) byId('status').textContent = status;
  byId('retryLabel').textContent = t(checking ? 'checking' : mode === 'waiting' ? 'check' : 'retry');
  const moveFocus = hasForm() && document.activeElement === retry;
  retry.hidden = mode !== 'waiting' && !(mode === 'connecting' && error);
  retry.setAttribute('aria-disabled', String(!!checking));
  byId('userLabel').textContent = t('user');
  byId('passLabel').textContent = t('pass');
  byId('confirmLabel').textContent = t('confirm');
  byId('confirmField').hidden = confirmation.disabled = mode !== 'setup';
  confirmation.required = mode === 'setup';
  confirmation.setAttribute('aria-invalid',String(mismatch));
  byId('mismatch').textContent = mismatch ? t('mismatch') : '';
  byId('action').textContent = hasForm() ? t(busy ? 'busy' : mode) : '';
  form.hidden = !hasForm();
  username.disabled = password.disabled = form.hidden;
  if (form.hidden) username.value = '';
  if (confirmation.disabled) { confirmation.value = ''; confirmation.type = 'password'; }
  username.readOnly = password.readOnly = confirmation.readOnly = busy;
  byId('submit').disabled = busy || form.hidden;
  if (form.hidden || busy) mask(true);
  else updateVisibility();
  username.maxLength = 128;
  password.autocomplete = mode === 'setup' ? 'new-password' : 'current-password';
  password.minLength = mode === 'setup' ? 12 : 1;
  password.maxLength = 256;
  if (moveFocus) title.focus();
}
language.onchange = () => {
  try { localStorage.setItem('glass-access-language', language.value); } catch {}
  render();
};
async function checkSession() {
  if (document.hidden || checking || busy || hasForm()) return;
  clearTimeout(timer);
  const request = new AbortController();
  checking = request;
  const timeout = setTimeout(() => request.abort(), 12000);
  render();
  try {
    const response = await fetch('/api/session', { cache: 'no-store', redirect: 'error', signal: request.signal });
    if (!response.ok) throw Error();
    const session = await response.json();
    if (request.signal.aborted || document.hidden) throw Error();
    error = '';
    if (session.authenticated) {
      mode = 'connecting';
      return location.replace('/');
    }
    if (session.setupRestricted === true) mode = 'waiting';
    else if (typeof session.setupRequired === 'boolean') mode = session.setupRequired ? 'setup' : 'login';
    else throw Error();
  } catch {
    if (!request.stale) error = 'unavailable';
  } finally {
    clearTimeout(timeout);
    checking = null;
    if (!request.stale) render();
    if (!document.hidden && request.stale) checkSession();
    else if (!document.hidden && mode === 'waiting') timer = setTimeout(checkSession, 5000);
  }
}
retry.onclick = checkSession;
window.addEventListener('pagehide', () => mask());
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    if (mode === 'waiting' || (mode === 'connecting' && !error)) checkSession();
    return;
  }
  clearTimeout(timer);
  mask();
  if (checking) { checking.stale = true; checking.abort(); }
});
function showMismatch() {
  error = 'mismatch';
  render();
  confirmation.focus();
}
confirmation.oninvalid = event => {
  if (mode === 'setup' && password.value && !confirmation.value) {
    event.preventDefault();
    showMismatch();
  }
};
form.onsubmit = async event => {
  event.preventDefault();
  if (document.hidden || busy || checking || !hasForm()) return;
  const name = username.value.trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N}._@+\-]*$/u.test(name)) {
    error = 'format';
    render();
    return username.focus();
  }
  if (mode === 'setup' && (!confirmation.value || password.value !== confirmation.value)) return showMismatch();
  const body = JSON.stringify({ username: name, password: password.value });
  busy = true;
  error = '';
  render();
  try {
    const response = await fetch(mode === 'setup' ? '/api/register' : '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
      body, signal: AbortSignal.timeout(15000)
    });
    if (response.ok) return location.replace('/');
    if (mode === 'setup' && response.status === 403) mode = 'waiting';
    else if (response.status === 409) { mode = 'login'; error = 'taken'; }
    else error = response.status === 429 ? 'slow' : response.status >= 500 ? 'unavailable' : 'invalid';
  } catch { error = 'unavailable'; }
  finally { busy = false; render(); }
  if (mode === 'waiting') {
    byId('title').focus();
    if (!document.hidden) timer = setTimeout(checkSession, 5000);
  } else password.focus();
};
checkSession();
