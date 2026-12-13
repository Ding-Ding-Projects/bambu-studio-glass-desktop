'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const $ = id => document.getElementById(id);
const {el,icon} = Kit;
const labels = window.words;
const targets = {local:'home',ssh:'plug',virtualbox:'cube',vmware:'layers',usb:'plug',pi:'gear',ecs:'cloud',ami:'globe'};
const steps = ['target','configure','review'];
const lang = $('language');
lang.value = localStorage.language || 'en';
document.body.dataset.theme = localStorage.theme || 'dark';
const text = key => {
  const pair = labels[key];
  if (!pair) return key;
  if (lang.value === 'both') return pair[0] === pair[1] ? pair[0] : pair.join(' · ');
  return pair[lang.value === 'yue' ? 1 : 0];
};
const cloud = p => ['ecs','ami'].includes(p.target);
const media = p => ['usb','pi'].includes(p.target);
const vm = p => ['vmware','virtualbox'].includes(p.target);
const fresh = () => ({name:'Glass',target:'local',port:'8080',region:'us-east-1'});
function clearDeviceApproval(model) {
  delete model.allowOwnerTargets;
  delete model.printerHosts;
  delete model.monitorUrls;
}
let settings = fresh(), stage = 0, inventory, selected, review, busy = false, filter, profiles = [], adapters = [], disks = [];
const main = $('content');
const actions = $('actions');
const row = (...kids) => el('div',{class:'row'},...kids);
const card = (...kids) => el('div',{class:'g-card'},...kids);
const fields = (...kids) => el('div',{class:'fields'},...kids);
const note = (key,warning = false) => el('p',{text:text(key),class:warning ? 'warning' : ''});
function button(key,symbol,fn,style = '') {
  const b = el('button',{type:'button',class:'g-btn ' + style},icon(symbol,18),text(key));
  b.onclick = async () => {
    if (busy && key !== 'cancel') return;
    try { await fn(); } catch (e) { status(e.message,'error'); }
  };
  return b;
}
function field(key,choices,model = settings,placeholder = '') {
  const input = choices ? el('select') : el('input',{type:'text',autocomplete:'off',placeholder,
    maxlength:['printerHosts','monitorUrls'].includes(key) ? '1024' : '256'});
  if (choices) {
    input.append(el('option',{value:'',text:text('choose')}));
    for (const item of choices) input.append(el('option',{value:item.id ?? item,text:item.label ?? item}));
  }
  input.value = model[key] ?? '';
  input.oninput = () => {
    model[key] = input.value.trim();
    if (key === 'profile' || key === 'region') {
      delete model.account; delete model.arn;
      clearDeviceApproval(model);
      $('awsDetails')?.remove();
    }
  };
  return el('label',{},text(key),input);
}
function toggle(key,model = settings,changed) {
  const input = el('input',{type:'checkbox'});
  input.checked = !!model[key];
  input.onchange = () => { model[key] = input.checked; changed?.(input.checked); };
  return el('label',{class:'toggle'},input,text(key));
}
function details(entries) {
  return el('dl',{class:'g-card'},Object.entries(entries).filter(([,v]) => v !== undefined && v !== '').flatMap(([k,v]) =>
    [el('dt',{text:text(k)}),el('dd',{text:String(v)})]));
}
function status(message = '',state = '') {
  $('result').textContent = message;
  $('result').dataset.state = state;
  if (message) $('activity').scrollIntoView({block:'nearest'});
}
async function invoke(action,raw = {}) {
  const reply = await deploy.invoke(action,raw);
  if (!reply.ok) throw Error(reply.reason);
  return reply.result;
}
deploy.progress(({step,atomic}) => {
  if (atomic) $('cancel').replaceChildren();
  status(text(step),'busy');
});
async function request(action,raw = {},cancellable = false) {
  if (busy) throw Error(text('busy'));
  busy = true;
  status(text('working'),'busy');
  for (const element of document.querySelectorAll('main > :not(#activity),aside,header')) element.inert = true;
  if (cancellable) $('cancel').replaceChildren(button('cancel','x',() => invoke('cancel')));
  try {
    const result = await invoke(action,raw);
    status();
    return result;
  } finally {
    busy = false;
    $('cancel').replaceChildren();
    for (const element of document.querySelectorAll('[inert]')) element.inert = false;
  }
}
async function refresh() {
  inventory = await invoke('inventory');
  $('version').textContent = 'v' + inventory.version + ' · ' + inventory.commit.slice(0,8);
  if (selected) selected = inventory.instances.find(x => x.id === selected.id);
  list();
}
function list() {
  $('instances').replaceChildren();
  for (const p of inventory.instances) {
    if (filter && !filter.test(p.name + ' ' + p.target)) continue;
    const item = el('button',{type:'button','aria-current':String(p.id === selected?.id)},
      icon(targets[p.target]),el('span',{},p.name,el('small',{text:p.retired ? text('retained') : text(p.target) + ' · v' + p.version + ' · ' + p.commit.slice(0,8)})));
    item.onclick = () => { selected = p; render(); };
    $('instances').append(item);
  }
  if (!$('instances').children.length) $('instances').append(note('empty'));
}
function start(copy) {
  settings = fresh();
  if (copy) {
    for (const key of ['target','user','bridge','build','profile','region','vpc','zone','cert','client'])
      if (copy[key] != null) settings[key] = copy[key];
    settings.name = copy.name.slice(0,38) + ' 2';
    if (copy.port) settings.port = String(copy.port < 65535 ? copy.port + 1 : 8080);
    if (copy.subnets) [settings.subnetA,settings.subnetB,settings.privateA,settings.privateB] = copy.subnets;
    if (!vm(copy)) settings.ip = copy.ip;
  }
  review = selected = null; stage = copy ? 1 : 0; render();
}
function destinations() {
  $('title').textContent = text('where');
  const grid = el('div',{class:'targets'});
  for (const [key,symbol] of Object.entries(targets)) {
    const hint = vm({target:key}) ? 'vmHint' : key + 'Hint';
    const b = el('button',{type:'button',class:'g-card','aria-pressed':String(settings.target === key)},
      icon(symbol,26),el('span',{},text(key),el('small',{text:text(hint)})));
    b.onclick = () => { if (key !== settings.target) settings = {...fresh(),target:key}; stage = 1; render(); };
    grid.append(b);
  }
  main.append(grid);
  actions.append(button('next','check',() => { stage = 1; render(); },'is-filled'));
}
async function awsAction(action) {
  if (['logout','installCli'].includes(action) && !await confirmAction(action,text(action))) return;
  const result = await request(action,{profile:settings.profile,region:settings.region},action !== 'installCli');
  if (action === 'profiles') profiles = result;
  if (['login','identity'].includes(action)) {
    if (settings.arn !== result.arn || settings.account !== result.account) clearDeviceApproval(settings);
    Object.assign(settings,result);
  }
  if (action === 'logout') { delete settings.account; delete settings.arn; clearDeviceApproval(settings); }
  render();
  if (action === 'installCli') status(result,'ok');
}
function awsSettings() {
  main.append(card(note('signHint'),fields(field('profile',profiles.length ? profiles : null),field('region')),
    row(...['profiles','login','identity','logout','installCli'].map(key =>
      button(key,key === 'login' ? 'plug' : 'gear',() => awsAction(key),key === 'login' ? 'is-filled' : '')))));
  if (!settings.arn) return;
  const section = card(details({account:settings.account,arn:settings.arn,region:settings.region}),
    note('cloudHint'),fields(...['vpc','zone','subnetA','subnetB','privateA','privateB','domain','cert','client'].map(k => field(k))),
    toggle('public',settings,isPublic => {
      if (isPublic) clearDeviceApproval(settings);
      render();
    }));
  if (settings.target === 'ecs' && !settings.public) {
    section.append(note('deviceNetwork'),note('devicesHint'),
      fields(field('printerHosts',null,settings,'192.168.1.20'),field('monitorUrls',null,settings,'https://192.168.1.21:8790')),
      toggle('allowOwnerTargets'));
  }
  section.id = 'awsDetails';
  main.append(section);
}
function configure() {
  const p = settings;
  $('title').textContent = text(p.target);
  main.append(fields(field('name')));
  if (cloud(p)) awsSettings();
  else if (media(p)) {
    main.append(row(field('disk',disks.map(d => ({id:d.id,label:'#' + d.number + ' · ' + d.name + ' · ' + d.bytes + ' B'}))),
      button('scan','search',async () => { delete p.disk; disks = await request('disks'); render(); })),note('warning',true));
  } else if (vm(p)) {
    main.append(note('pairHint'));
    if (p.target === 'virtualbox') main.append(row(field('bridge',adapters),
      button('scan','search',async () => { adapters = await request('bridges'); render(); })));
  } else {
    main.append(note('network'),fields(field('ip',p.target === 'local' ? inventory.addresses : null),field('port')));
    if (p.target === 'ssh') main.append(fields(field('user')));
    main.append(card(field('setupClient',null,p,'192.168.1.10'),note('setupHint')));
    main.append(card(note('devicesHint'),fields(field('printerHosts',null,p,'192.168.1.20'),
      field('monitorUrls',null,p,'https://192.168.1.21:8790'))));
  }
  const source = card(toggle('build'),note(media(p) || vm(p) || p.target === 'ami' ? 'buildHint' : 'release'));
  if (['local','ssh','ecs'].includes(p.target)) source.append(field('digest'));
  main.append(source);
  actions.append(button('back','x',() => { stage = 0; render(); }),button('review','check',async () => {
    review = await request('review',settings); stage = 2; render();
  },'is-filled'));
}
function summary(p) {
  return details({name:p.name,selected:text(p.target),revision:'v' + p.version + ' · ' + p.commit,
    software:p.build ? text('build') : p.digest || text('release'),
    ip:p.ip,port:p.port,user:p.user,printerHosts:p.printerHosts,monitorUrls:p.monitorUrls,
    setupClient:['local','ssh'].includes(p.target) ? p.setupClient || text('setupOpen') : undefined,
    allowOwnerTargets:p.target === 'ecs' ? text(p.allowOwnerTargets ? 'enabled' : 'disabled') : undefined,
    bridge:p.bridge,disk:p.diskName && '#' + p.diskNumber + ' · ' + p.diskName + ' · ' + p.bytes + ' B',
    account:p.account,arn:p.arn,region:p.region,vpc:p.vpc,zone:p.zone,
    destination:p.subnets?.join(' · '),cert:p.cert,domain:p.domain,client:p.client,
    S3:p.target === 'ami' ? p.id + '-import/' + p.id + '/' + p.commit + '.img' : undefined,
    exposureMode:cloud(p) ? text(p.public ? 'public' : 'internal') : undefined,pin:p.pin});
}
function approvals(p,input) {
  const box = card(note(p.target + 'Cost',true),toggle('cost',input));
  if (p.public) box.append(toggle('exposure',input));
  if (p.target === 'ecs' && (p.allowOwnerTargets || p.printerHosts || p.monitorUrls))
    box.append(note('deviceNetwork'),toggle('deviceConsent',input));
  return box;
}
function reviewPage() {
  const p = review;
  const input = {id:p.id,account:p.account};
  $('title').textContent = text('review');
  main.append(note('reviewHint'),summary(p));
  if (cloud(p)) main.append(approvals(p,input));
  if (media(p)) main.append(card(note('warning',true),el('strong',{text:p.erase}),field('erase',null,input)));
  actions.append(button('back','x',() => { stage = 1; render(); }),
    button(media(p) ? 'erase' : 'deploy',media(p) ? 'warn' : 'plug',async () => {
      try {
        const r = await request('deploy',input,true);
        await refresh();
        if (media(p)) { start(); status(text('written') + '\nSHA-256 ' + r.digest,'ok'); }
        else {
          selected = inventory.instances.find(x => x.id === p.id);
          render();
          status(r.needsPair ? text('pairHint') : text('ready') + ' · ' + r.url,r.needsPair ? '' : 'ok');
        }
        if (!r.needsPair) Kit.celebrate();
      } catch (e) {
        stage = 1;
        await refresh();
        selected = inventory.instances.find(x => x.id === p.id);
        render();
        throw e;
      }
    },media(p) ? 'danger' : 'is-filled'));
}
const confirmAction = (key,body) => Kit.confirm({title:text(key),body,confirmLabel:text('confirm'),cancelLabel:text('cancel'),danger:true});
function manage(p) {
  $('title').textContent = p.name;
  const options = {id:p.id,account:p.account};
  if (p.retired) main.append(note('retained',true));
  main.append(summary(p));
  if (cloud(p)) {
    main.append(details({Stack:p.stack,AMI:p.ami,Snapshot:p.snapshot,Import:p.task,EFS:p.outputs?.Data,ECR:p.outputs?.Registry}));
    if (!p.retired) main.append(approvals(p,options));
  }
  if (p.target === 'ecs' && p.outputs?.Service) {
    const draft = {id:p.id,project:'Ding-Ding-Projects/bambu-studio-glass-desktop',role:'arn:aws:iam::' + p.account + ':role/' + p.id + '-update'};
    main.append(card(note('workflowHint'),details({Project:draft.project,Role:draft.role,Cluster:p.outputs.Cluster,
      Service:p.outputs.Service,Balancer:p.outputs.Balancer,Group:p.outputs.Group}),
      toggle('optIn',draft),button('workflow','layers',async () => {
        if (!draft.optIn) throw Error(text('optIn'));
        if (!await confirmAction('workflow',[p.name,p.stack,p.outputs.Registry,p.outputs.Service,draft.role].join('\n'))) return;
        const result = await request('workflow',{...draft,confirm:p.id});
        status([text('draftReady'),result.environment,result.workflow].join('\n'),'ok');
      })));
  }
  const action = async key => {
    if (key === 'duplicate') return start(p);
    if (key === 'pair' || key === 'pairTailnet') {
      const lan = key === 'pair';
      const addr = lan ? options.ip : options.peerIp;
      const pin = lan ? options.pin : options.peerPin;
      if (!addr || !pin) throw Error(text(lan ? 'pairHint' : 'tailnetHint'));
      if (!await confirmAction(key,[p.name,p.uuid,addr,pin,text('compareGuest')].join('\n'))) return;
      options.pairConsent = true;
    }
    if (['remove','discardImport','stop','restart','update','purgeRetained'].includes(key)) {
      const label = key === 'remove' ? cloud(p) ? 'removeCloud' : 'removeLocal' : key === 'update' ? 'updateHint' : key;
      const subject = key === 'discardImport' ? p.upload.bucket + '/' + p.upload.key :
        p.target === 'ami' ? [p.id,p.ami || '-',p.snapshot || '-'].join(' / ') : p.id;
      if (!await confirmAction(key,[p.name,subject,text(label)].join('\n'))) return;
      options.confirm = key === 'purgeRetained' ? subject : p.id;
    }
    const r = await request(key,options);
    await refresh();
    if ((key === 'remove' && !r.retired) || key === 'purgeRetained') start();
    else render();
    status('logs' in r ? r.logs || text('noLogs') : r.retained || (r.url ? text('ready') + ' · ' + r.url : text('done')),'ok');
  };
  const keys = p.retired ? ['verifyRetained','purgeRetained'] : ['check','open','copy','start','stop','restart','logs','duplicate','remove'];
  if (vm(p)) {
    main.append(card(note('pairHint'),fields(field('ip',null,options),field('pin',null,options)),
      button('pair','check',() => action('pair'),p.pin ? '' : 'is-filled')));
    if (p.pin) {
      const network = card(note('tailnetHint'),button('openLogin','plug',() => action('openLogin')),
        fields(field('peerIp',null,options),field('peerPin',null,options)),
        button('pairTailnet','check',() => action('pairTailnet')));
      if (p.tailnet) network.append(details({peerIp:p.tailnet.ip,peerPin:p.tailnet.pin}),
        button('openTailnet','globe',() => action('openTailnet')));
      main.append(network);
    } else keys.splice(0,3);
  }
  if (p.upload) keys.push('discardImport');
  if (p.canUpdate) keys.push('update');
  for (const key of keys) actions.append(button(key,({remove:'x',open:'globe',check:'check',duplicate:'plus',logs:'layers'})[key] || 'gear',
    () => action(key),key === 'check' ? 'is-filled' : ['discardImport','remove','purgeRetained'].includes(key) ? 'danger' : ''));
}
function render() {
  main.replaceChildren(); actions.replaceChildren(); status(); list();
  $('progress').replaceChildren();
  if (selected) manage(selected);
  else {
    steps.forEach((key,i) => {
      if (i) $('progress').append(el('i'));
      $('progress').append(el(i === stage ? 'strong' : 'span',{text:(i+1) + ' · ' + text(key)}));
    });
    [destinations,configure,reviewPage][stage]();
  }
  $('title').focus({preventScroll:true});
  document.querySelector('main').scrollTop = 0;
  if (matchMedia('(max-width:760px)').matches) $('title').scrollIntoView({block:'start'});
}
function chrome() {
  document.documentElement.lang = lang.value === 'yue' ? 'yue-HK' : 'en';
  $('theme').replaceChildren(button('theme','auto',() => {
    document.body.dataset.theme = localStorage.theme = document.body.dataset.theme === 'dark' ? 'light' : 'dark';
  }));
  $('new').replaceChildren(button('new','plus',() => start(),'is-filled'));
  $('listTitle').textContent = text('instances');
  filter = null;
  $('search').replaceChildren(Kit.search({label:text('search'),placeholder:text('search'),onChange:m => { filter=m;list(); }}).el);
  render();
}
lang.onchange = () => { localStorage.language = lang.value; chrome(); };
refresh().then(chrome).catch(e => status(e.message,'error'));
