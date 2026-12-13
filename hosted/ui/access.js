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
  restricted: ['Create the owner account on the computer selected during setup. Then retry here to sign in.', '請先喺設定時揀選嘅電腦建立擁有人帳戶，再返嚟重試登入。'],
  connecting: ['Connecting…', '連接緊…'],
  setup: ['Create owner account', '建立擁有人帳戶'],
  login: ['Sign in', '登入'],
  welcome: ['The first account becomes the owner. Create it now before anyone else opens this address. Use 12 to 256 characters for the password.', '第一個帳戶會成為擁有人。請喺其他人開啟呢個網址前立即建立帳戶。密碼須有 12 至 256 個字元。'],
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
function render() {
  const t = key => language.value === 'both' ? words[key].join(' / ') : words[key][Number(language.value === 'zh-HK')];
  document.documentElement.lang = language.value === 'zh-HK' ? 'zh-HK' : 'en';
  byId('title').textContent = t(error === 'restricted' ? 'setup' : mode);
  document.title = t(mode) + ' · Bambu Studio Glass';
  byId('description').textContent = mode === 'connecting' ? '' : t(mode === 'setup' ? 'welcome' : 'returning');
  byId('status').textContent = error ? t(error) : '';
  byId('retryLabel').textContent = t('retry');
  byId('retry').hidden = mode !== 'connecting' || !error;
  byId('userLabel').textContent = t('user');
  byId('passLabel').textContent = t('pass');
  byId('action').textContent = t(busy ? 'busy' : mode);
  form.hidden = mode === 'connecting';
  form.querySelector('button').disabled = busy;
  username.maxLength = 128;
  password.autocomplete = mode === 'setup' ? 'new-password' : 'current-password';
  password.minLength = mode === 'setup' ? 12 : 1;
  password.maxLength = 256;
}
language.onchange = () => {
  try { localStorage.setItem('glass-access-language', language.value); } catch {}
  render();
};
async function checkSession() {
  error = '';
  render();
  try {
    const response = await fetch('/api/session', { cache: 'no-store', redirect: 'error', signal: AbortSignal.timeout(12000) });
    if (!response.ok) throw Error();
    const session = await response.json();
    if (session.authenticated) return location.replace('/');
    if (session.setupRestricted) {
      mode = 'connecting';
      error = 'restricted';
    } else mode = session.setupRequired ? 'setup' : 'login';
  } catch { error = 'unavailable'; }
  render();
}
byId('retry').onclick = checkSession;
form.onsubmit = async event => {
  event.preventDefault();
  if (busy) return;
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
    if (response.ok) return location.replace('/');
    if (response.status === 409) { mode = 'login'; error = 'taken'; }
    else error = response.status === 429 ? 'slow' : response.status >= 500 ? 'unavailable' : 'invalid';
  } catch { error = 'unavailable'; }
  finally { password.value = ''; busy = false; render(); }
  password.focus();
};
checkSession();
