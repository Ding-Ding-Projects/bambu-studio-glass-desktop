'use strict';
// Exercise the renderer's event handlers with a small in-memory DOM and a
// controlled IPC boundary. Real layout and platform acceptance are separate.
// SPDX-License-Identifier: AGPL-3.0-only
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const vm = require('node:vm');
const path = require('node:path');

function tree(tag, props = {}, ...kids) {
  return {tag,...props,dataset:{},children:kids.flat(),
    replaceChildren(...nodes) { this.children = nodes; },
    append(...nodes) { this.children.push(...nodes); },
    focus() {},scrollIntoView() {},remove() {}};
}
async function wizard() {
  const root = new Map();
  const byId = id => {
    if (!root.has(id)) root.set(id,tree(id));
    return root.get(id);
  };
  const calls = [];
  const context = vm.createContext({
    window:{},localStorage:{},matchMedia:()=>({matches:false}),
    document:{getElementById:byId,documentElement:{},body:tree('body'),querySelectorAll:()=>[],querySelector:byId},
    Kit:{el:tree,icon:key => tree('svg',{key}),search:()=>({el:tree('input')}),celebrate:()=>{}},
    deploy:{progress:()=>{},invoke:async (action,raw) => {
      calls.push(action);
      const values = {inventory:{version:'0.1.0',commit:'a'.repeat(40),instances:[],addresses:['10.0.0.2']},
        disks:[{name:'Test',id:'1'.repeat(64),bytes:512,number:3}],review:{...raw,id:'test'}};
      if (!Object.hasOwn(values,action)) throw Error('Unexpected deployment request');
      return {ok:true,result:values[action]};
    }}
  });
  for (const script of ['copy.js','app.js']) await vm.runInContext(fs.readFileSync(path.join(__dirname,'../ui',script),'utf8'),context);
  return {calls,byId,read:expr => vm.runInContext(expr,context)};
}
test('All destinations render in every language without starting provider operations', async () => {
  const {read,byId,calls} = await wizard();
  for (const lang of ['en','yue','both']) {
    byId('language').value = lang;
    byId('language').onchange();
    const destinations = byId('content').children[0].children;
    assert.equal(destinations.length,8);
    for (const item of destinations) {
      item.onclick();
      assert.equal(read('stage'),1);
      assert.ok(byId('title').textContent);
      assert.equal(byId('actions').children.length,2);
      await byId('actions').children[0].onclick();
      assert.equal(read('stage'),0);
    }
  }
  assert.deepEqual(calls,['inventory']);
});
test('Refreshing removable media cannot silently select a disk or start a write',async () => {
  const {read,byId,calls} = await wizard();
  byId('content').children[0].children[4].onclick();
  assert.equal(read('settings.target'),'usb');
  await byId('content').children[1].children[1].onclick();
  assert.equal(read('settings.disk'),undefined);
  assert.deepEqual(calls,['inventory','disks']);
});
test('Local and SSH review shows the first-owner address or trusted network warning in all languages',async () => {
  const {read,byId,calls} = await wizard();
  for (const language of ['en','yue','both']) {
    byId('language').value = language;
    byId('language').onchange();
    for (const target of ['local','ssh']) {
      read("settings = {...fresh(),target:'" + target + "'}; stage = 1; render()");
      const box = byId('content').children.find(c => c.children[0]?.children?.[0] === read("text('setupClient')"));
      const hint = box.children[1].text;
      if (language !== 'yue') assert.match(hint,/Anyone who can reach Glass/);
      if (language !== 'en') assert.match(hint,/任何連到 Glass 嘅人/);
      const input = box.children[0].children[1];
      assert.equal(input.value,'');
      const open = read('summary(settings)').children.map(child => child.text);
      assert.ok(open.includes(read("text('setupOpen')")));
      input.value = '192.168.42.10';
      input.oninput();
      await byId('actions').children[1].onclick();
      assert.equal(read('stage'),2);
      assert.ok(byId('content').children[1].children.some(child => child.text === input.value));
      read('start(review)');
      assert.equal(read('settings.setupClient'),undefined);
    }
  }
  for (const target of ['ecs','ami','virtualbox','vmware','usb','pi']) {
    read("settings = {...fresh(),target:'" + target + "',arn:'reviewed'}; stage = 1; render()");
    assert.ok(!JSON.stringify(byId('content')).includes(read("text('setupClient')")));
  }
  assert.deepEqual(calls,['inventory',...Array(6).fill('review')]);
});
test('Private ECS displays a separate device confirmation and clears approvals on exposure or duplication',async () => {
  const {read,byId,calls} = await wizard();
  read("settings = {...fresh(),target:'ecs',arn:'reviewed',allowOwnerTargets:true,printerHosts:'10.0.0.2'}; stage=1; render()");
  const section = byId('content').children.find(item => item.id === 'awsDetails');
  assert.ok(section);
  const approvals = read('approvals(settings,{})');
  assert.equal(approvals.children.filter(n => n.class === 'toggle').length,2);
  const exposure = section.children.find(n => n.class === 'toggle').children[0];
  exposure.checked = true;
  exposure.onchange();
  assert.equal(read('settings.public'),true);
  assert.equal(read('settings.allowOwnerTargets'),undefined);
  assert.equal(read('settings.printerHosts'),undefined);
  read("start({...settings,allowOwnerTargets:true,printerHosts:'10.0.0.2',monitorUrls:'https://10.0.0.5/'})");
  assert.equal(read('settings.allowOwnerTargets || settings.printerHosts || settings.monitorUrls'),undefined);
  read("settings = {...fresh(),target:'ecs',arn:'reviewed',allowOwnerTargets:true,printerHosts:'10.0.0.2'}; render()");
  const region = byId('content').children[1].children[1].children[1].children[1];
  region.value = 'ca-central-1';
  region.oninput();
  assert.equal(read('settings.region'),'ca-central-1');
  assert.equal(read('settings.arn || settings.allowOwnerTargets || settings.printerHosts'),undefined);
  assert.deepEqual(calls,['inventory']);
});
