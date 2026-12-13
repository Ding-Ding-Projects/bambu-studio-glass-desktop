// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');
const vm = require('node:vm');
const fs = require('node:fs');
const path = require('node:path');
const {randomUUID} = require('node:crypto');

const read = file => fs.readFileSync(path.join(__dirname,'../ui',file),'utf8');
const js = read('access.js');
const html = read('index.html');
const restricted = {authenticated:false,setupRequired:false,setupRestricted:true};
const signup = {authenticated:false,setupRequired:true};
const login = {authenticated:false,setupRequired:false};
const flush = () => new Promise(resolve => setImmediate(resolve));

// Run the actual access script against a controlled clock and pending responses.
// Only HTTP methods and paths enter the request history.
function page(lang = 'en') {
  const calls = [], pending = [], redirects = [], timers = new Map(), postedKeys = [];
  let sequence = 0;
  const element = () => ({
    textContent:'',value:'',focus(){document.activeElement=this;},
    selectionStart:0,selectionEnd:0,selectionDirection:'none',
    setSelectionRange(start,end,direction){this.selectionStart=start;this.selectionEnd=end;this.selectionDirection=direction;},
    setAttribute(name,value){this[name]=value;}
  });
  const controls = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(m => [m[1],element()]));
  const username = element(), password = controls.password, button = controls.submit;
  const confirmation = controls.confirmPassword;
  const form = {elements:{username,password}};
  const document = {documentElement:{},body:{dataset:{},classList:{toggle(){}}},hidden:false,
    querySelector:() => form,getElementById:key => controls[key],
    addEventListener(name,fn){this[name]=fn;}};
  const fake = {
    window:{addEventListener(name,fn){this[name]=fn;}},
    document,localStorage:{getItem:()=>lang,setItem(){}},navigator:{language:lang},location:{replace:url=>redirects.push(url)},
    matchMedia:()=>({matches:false,addEventListener(){}}),AbortController,AbortSignal,
    setTimeout(fn,delay){timers.set(++sequence,{fn,delay});return sequence;},
    clearTimeout(id){timers.delete(id);},
    fetch(url,opts) {
      calls.push([opts.method || 'GET',url]);
      if (opts.body) postedKeys.push(Object.keys(JSON.parse(opts.body)).sort());
      return new Promise(resolve => pending.push({resolve,signal:opts.signal}));
    }
  };
  vm.runInNewContext(js,fake);
  const scheduled = () => [...timers.values()].filter(t=>t.delay === 5000);
  return {calls,pending,redirects,form,password,confirmation,username,button,controls,document,postedKeys,
    async reply(body,status=200) {
      pending.shift().resolve({ok:status>=200 && status<300,status,json:async()=>body});
      await flush();
    },
    poll() {assert.equal(scheduled().length,1); scheduled()[0].fn();},
    polling:()=>scheduled().length,
    visible(visible){document.hidden=!visible;document.visibilitychange();},
    hidePage(){fake.window.pagehide();},
    fill(){username.value='example';password.value=randomUUID();if (confirmation.required) confirmation.value=password.value;},
    submit(){return form.onsubmit({preventDefault(){}});}
  };
}
test('Restricted clients see an honest waiting state, then sign in or register without an automatic post',async () => {
  for (const lang of ['en','zh-HK','both']) {
    for (const state of [signup,login]) {
      const p = page(lang);
      await p.reply(restricted);
      const {title,retry,retryLabel,description} = p.controls;
      assert.ok(p.form.hidden && p.username.disabled && p.password.disabled);
      assert.equal(retry.hidden,false);
      assert.ok(p.document.title.startsWith(title.textContent));
      if (lang !== 'zh-HK') {
        assert.match(title.textContent,/Waiting for owner setup/);
        assert.match(description.textContent,/computer selected/);
        assert.match(retryLabel.textContent,/Check again/);
      }
      if (lang !== 'en') {
        assert.match(title.textContent,/等候擁有人/);
        assert.match(description.textContent,/揀選嘅電腦/);
        assert.match(retryLabel.textContent,/再檢查/);
      }
      p.submit();
      retry.focus();
      retry.onclick();
      retry.onclick();
      assert.equal(p.pending.length,1);
      assert.equal(p.polling(),0);
      await p.reply(state);
      assert.ok(!p.form.hidden && !p.username.disabled && !p.password.disabled);
      assert.equal(p.password.autocomplete,state === signup ? 'new-password' : 'current-password');
      assert.equal(p.document.activeElement,title);
      assert.ok(retry.hidden);
      assert.equal(p.polling(),0);
      assert.deepEqual(p.calls,[['GET','/api/session'],['GET','/api/session']]);
    }
  }
});
test('Waiting checks stop in the background, discard stale responses and retry only while waiting',async () => {
  const p = page();
  await p.reply(restricted);
  p.visible(false);
  assert.equal(p.polling(),0);
  p.visible(true);
  p.visible(false);
  assert.equal(p.pending[0].signal.aborted,true);
  p.visible(true);
  assert.equal(p.pending.length,1);
  await p.reply(signup);
  assert.equal(p.form.hidden,true);
  assert.equal(p.pending.length,1);
  await p.reply({},503);
  assert.match(p.controls.status.textContent,/Cannot reach/);
  p.poll();
  await p.reply(restricted);
  assert.equal(p.controls.status.textContent,'');
  p.poll();
  await p.reply(login);
  assert.equal(p.controls.title.textContent,'Sign in');
  assert.equal(p.polling(),0);
});
test('Setup and sign-in preserve drafts until explicit submit and clear sensitive fields even after a network error',async () => {
  for (const state of [signup,login]) {
    const p = page();
    await p.reply(state);
    assert.equal(p.form.hidden,false);
    assert.equal(p.password.minLength,state === signup ? 12 : 1);
    p.fill();
    const original = p.password.value;
    p.controls.language.value='both';
    p.controls.language.onchange();
    p.visible(false); p.visible(true);
    p.controls.retry.onclick();
    assert.equal(p.calls.length,1);
    assert.equal(p.polling(),0);
    assert.ok(p.password.value === original);
    p.submit();p.submit();
    assert.equal(p.calls.length,2);
    assert.deepEqual(p.calls[1],['POST',state === signup ? '/api/register' : '/api/login']);
    await p.reply({},503);
    assert.ok(!p.password.value && !p.confirmation.value && !p.password.readOnly);
    assert.equal(p.username.value,'example');
    p.fill();
    p.submit();
    await p.reply({authenticated:true});
    assert.deepEqual(p.redirects,['/']);
  }
});
test('A competing registration winner sends the other form to explicit sign-in only',async () => {
  const a = page(), b = page();
  for (const p of [a,b]) { await p.reply(signup);p.fill();p.submit(); }
  await a.reply({authenticated:true});
  await b.reply({},409);
  assert.deepEqual(a.redirects,['/']);
  assert.equal(b.controls.title.textContent,'Sign in');
  assert.match(b.controls.status.textContent,/already exists/);
  assert.ok(!b.password.value);
  assert.ok(!b.confirmation.value && b.confirmation.disabled && !b.confirmation.required && b.controls.confirmField.hidden);
  assert.equal(b.username.value,'example');
  assert.equal(b.calls.length,2);
  assert.equal(b.polling(),0);
  assert.deepEqual(b.redirects,[]);
});
test('A new restriction after submit clears hidden inputs and returns to waiting',async () => {
  const p = page();
  await p.reply(signup);p.fill();p.submit();
  await p.reply({},403);
  assert.ok(p.form.hidden && !p.username.value && !p.password.value);
  assert.equal(p.controls.title.textContent,'Waiting for owner setup');
  p.poll();await p.reply(signup);
  assert.equal(p.controls.title.textContent,'Create owner account');
  assert.equal(p.calls.filter(call=>call[0]==='POST').length,1);
});
test('An authenticated response ends the waiting loop without submitting a form',async () => {
  const p = page();
  await p.reply(restricted);
  p.poll();
  await p.reply({authenticated:true,setupRequired:false});
  assert.deepEqual(p.redirects,['/']);
  assert.equal(p.polling(),0);
  assert.ok(p.calls.every(([method])=>method==='GET'));
});
test('The narrow layout retains accessible labels and scrollable content',() => {
  assert.match(html,/id="title"[^>]*aria-live="polite"/);
  assert.match(html,/<label><span[^>]*><\/span><input[^>]*name="username"[^>]*required><\/label>/);
  for (const field of ['password','confirmPassword']) {
    assert.ok(html.includes('<label for="' + field + '"'));
    assert.match(html,new RegExp('<button[^>]*type="button"[^>]*aria-controls="'+field+'"'));
  }
  assert.doesNotMatch(html.match(/<input[^>]*id="confirmPassword"[^>]*>/)[0],/name=/);
  assert.match(html,/id="mismatch" role="alert"/);
  assert.match(read('access.css'),/main \{[^}]*overflow: auto/);
  assert.match(read('access.css'),/@media \(max-width: 440px\)/);
  assert.match(read('access.css'),/\.secret-line \{[^}]*flex-wrap: wrap/);
  assert.match(read('access.css'),/\.secret-line input \{[^}]*min\(8em, 100%\)/);
  assert.match(read('access.css'),/min-height: max\(48px, 2\.6em\)/);
  assert.match(read('access.css'),/\.g-btn:focus-visible/);
});
test('Confirmation compares exact text, reports a localized inline mismatch, and never enters the request',async () => {
  for (const lang of ['en','zh-HK','both']) {
    const p = page(lang);
    await p.reply(signup);
    p.fill();
    assert.ok(!p.controls.confirmField.hidden && !p.confirmation.disabled && p.confirmation.required);
    p.confirmation.value = '';
    let prevented = false;
    p.confirmation.oninvalid({preventDefault(){prevented=true;}});
    assert.ok(prevented && p.document.activeElement === p.confirmation);
    assert.equal(p.confirmation['aria-invalid'],'true');
    p.confirmation.value = p.password.value;
    p.confirmation.oninput();
    p.confirmation.value += ' ';
    await p.submit();
    assert.equal(p.calls.length,1);
    assert.ok(p.document.activeElement === p.confirmation);
    assert.equal(p.confirmation['aria-invalid'],'true');
    if (lang !== 'zh-HK') assert.match(p.controls.mismatch.textContent,/do not match/);
    if (lang !== 'en') assert.match(p.controls.mismatch.textContent,/唔一致/);
    p.confirmation.value = p.password.value;
    p.confirmation.oninput();
    assert.equal(p.controls.mismatch.textContent,'');
    assert.equal(p.confirmation['aria-invalid'],'false');
    assert.equal(p.calls.length,1);
    p.submit();
    assert.deepEqual(p.postedKeys,[['password','username']]);
    assert.ok(!p.password.value && !p.confirmation.value);
    await p.reply({authenticated:true});
  }
});
test('Independent visibility controls retain keyboard focus, selection and values, then remask on hide and submit',async () => {
  for (const state of [signup,login]) {
    const p = page('both');
    await p.reply(state);
    p.fill();
    const value = p.password.value;
    const {togglePassword,toggleConfirm,confirmField} = p.controls;
    assert.equal(confirmField.hidden,state === login);
    assert.equal(toggleConfirm.disabled,state === login);
    assert.equal(p.confirmation.required,state === signup);
    togglePassword.focus();
    p.password.setSelectionRange(2,4,'forward');
    togglePassword.onclick();
    assert.ok(p.document.activeElement === togglePassword);
    assert.equal(p.password.type,'text');
    assert.equal(p.confirmation.type,'password');
    assert.equal(p.password.selectionStart,2);
    assert.match(togglePassword['aria-label'],/Hide password.*隱藏密碼/);
    toggleConfirm.onclick();
    assert.equal(p.confirmation.type,state === signup ? 'text' : 'password');
    p.hidePage();
    assert.equal(p.password.type,'password');
    assert.equal(p.confirmation.type,'password');
    togglePassword.onclick();
    toggleConfirm.onclick();
    p.visible(false);
    assert.equal(p.password.type,'password');
    assert.equal(p.confirmation.type,'password');
    assert.ok(p.password.value === value && (state === login || p.confirmation.value === value));
    p.visible(true);
    p.password.focus();
    let prevented = false;
    togglePassword.onmousedown({preventDefault(){prevented=true;}});
    togglePassword.onclick();
    assert.ok(prevented && p.document.activeElement === p.password);
    toggleConfirm.onclick();
    p.submit();
    assert.equal(p.password.type,'password');
    assert.equal(p.confirmation.type,'password');
    assert.ok(!p.password.value && !p.confirmation.value);
    assert.match(togglePassword['aria-label'],/Show password.*顯示密碼/);
    assert.deepEqual(p.postedKeys,[['password','username']]);
    assert.equal(p.calls[1][1],state === signup ? '/api/register' : '/api/login');
    await p.reply({authenticated:true});
  }
});
