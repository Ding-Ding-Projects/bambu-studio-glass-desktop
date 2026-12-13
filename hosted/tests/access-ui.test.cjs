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
  const calls = [], pending = [], redirects = [], timers = new Map();
  let sequence = 0;
  const element = () => ({
    textContent:'',value:'',focus(){document.activeElement=this;},
    setAttribute(name,value){this[name]=value;}
  });
  const controls = Object.fromEntries([...html.matchAll(/\bid="([^"]+)"/g)].map(m => [m[1],element()]));
  const username = element(), password = element(), button = element();
  const form = {elements:{username,password},querySelector:() => button};
  const document = {documentElement:{},body:{dataset:{},classList:{toggle(){}}},hidden:false,
    querySelector:() => form,getElementById:key => controls[key],
    addEventListener(name,fn){this[name]=fn;}};
  const fake = {
    document,localStorage:{getItem:()=>lang,setItem(){}},navigator:{language:lang},location:{replace:url=>redirects.push(url)},
    matchMedia:()=>({matches:false,addEventListener(){}}),AbortController,AbortSignal,
    setTimeout(fn,delay){timers.set(++sequence,{fn,delay});return sequence;},
    clearTimeout(id){timers.delete(id);},
    fetch(url,opts) {
      calls.push([opts.method || 'GET',url]);
      return new Promise(resolve => pending.push({resolve,signal:opts.signal}));
    }
  };
  vm.runInNewContext(js,fake);
  const scheduled = () => [...timers.values()].filter(t=>t.delay === 5000);
  return {calls,pending,redirects,form,password,username,button,controls,document,
    async reply(body,status=200) {
      pending.shift().resolve({ok:status>=200 && status<300,status,json:async()=>body});
      await flush();
    },
    poll() {assert.equal(scheduled().length,1); scheduled()[0].fn();},
    polling:()=>scheduled().length,
    visible(visible){document.hidden=!visible;document.visibilitychange();},
    fill(){username.value='example';password.value=randomUUID();},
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
test('Normal setup and sign-in keep drafts across language, visibility and connection changes',async () => {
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
    assert.ok(p.password.value === original && !p.password.readOnly);
    assert.equal(p.username.value,'example');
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
  for (const field of ['username','password']) assert.match(html,new RegExp('<label><span[^>]*></span><input[^>]*name="'+field+'"[^>]*required></label>'));
  assert.match(read('access.css'),/main \{[^}]*overflow: auto/);
  assert.match(read('access.css'),/@media \(max-width: 440px\)/);
});
