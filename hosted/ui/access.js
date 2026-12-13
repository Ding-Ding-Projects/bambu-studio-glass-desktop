// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const byId = id => document.getElementById(id);
const form = document.querySelector('form');
const language = byId('language');
const password = form.elements.password;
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
function render() {
  const t = key => language.value === 'both' ? words[key].join(' / ') : words[key][Number(language.value === 'zh-HK')];
  document.documentElement.lang = language.value === 'zh-HK' ? 'zh-HK' : 'en';
  const title = byId('title');
  if (title.textContent !== t(mode)) title.textContent = t(mode);
  document.title = t(mode) + ' · Bambu Studio Glass';
  const description = { setup: 'welcome', login: 'returning', waiting: 'restricted' }[mode];
  byId('description').textContent = description ? t(description) : '';
  const status = error ? t(error) : '';
  if (byId('status').textContent !== status) byId('status').textContent = status;
  byId('retryLabel').textContent = t(checking ? 'checking' : mode === 'waiting' ? 'check' : 'retry');
  const moveFocus = hasForm() && document.activeElement === retry;
  retry.hidden = mode !== 'waiting' && !(mode === 'connecting' && error);
  retry.setAttribute('aria-disabled', String(!!checking));
  byId('userLabel').textContent = t('user');
  byId('passLabel').textContent = t('pass');
  byId('action').textContent = hasForm() ? t(busy ? 'busy' : mode) : '';
  form.hidden = !hasForm();
  username.disabled = password.disabled = form.hidden;
  if (form.hidden) username.value = password.value = '';
  username.readOnly = password.readOnly = busy;
  form.querySelector('button').disabled = busy || form.hidden;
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
document.addEventListener('visibilitychange', () => {
  if (!document.hidden) {
    if (mode === 'waiting' || (mode === 'connecting' && !error)) checkSession();
    return;
  }
  clearTimeout(timer);
  if (checking) { checking.stale = true; checking.abort(); }
});
form.onsubmit = async event => {
  event.preventDefault();
  if (busy || checking || !hasForm()) return;
  const name = username.value.trim();
  if (!/^[\p{L}\p{N}][\p{L}\p{N}._@+\-]*$/u.test(name)) {
    error = 'format';
    render();
    return username.focus();
  }
  busy = true;
  error = '';
  render();
  try {
    const response = await fetch(mode === 'setup' ? '/api/register' : '/api/login', {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, redirect: 'error',
      body: JSON.stringify({ username: name, password: password.value }), signal: AbortSignal.timeout(15000)
    });
    if (response.ok) { password.value = ''; return location.replace('/'); }
    if (mode === 'setup' && response.status === 403) mode = 'waiting';
    else if (response.status === 409) { mode = 'login'; error = 'taken'; password.value = ''; }
    else error = response.status === 429 ? 'slow' : response.status >= 500 ? 'unavailable' : 'invalid';
  } catch { error = 'unavailable'; }
  finally { busy = false; render(); }
  if (mode === 'waiting') {
    byId('title').focus();
    if (!document.hidden) timer = setTimeout(checkSession, 5000);
  } else password.focus();
};
checkSession();
