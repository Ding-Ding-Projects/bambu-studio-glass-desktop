'use strict';
// SPDX-License-Identifier: AGPL-3.0-only
const {app,BrowserWindow,ipcMain,protocol,net,clipboard,shell} = require('electron');
const path = require('node:path');
const {pathToFileURL} = require('node:url');
const fs = require('node:fs');
const {setTimeout:pause} = require('node:timers/promises');
const {run,store} = require('./lib/runtime.cjs');
const {unpack} = require('./lib/source.cjs');
const {manager} = require('./lib/manager.cjs');
const {appliance} = require('./lib/appliance.cjs');
const manifest = require('./bundle/manifest.json');

const start = 'glass://deploy/index.html';
protocol.registerSchemesAsPrivileged([{scheme:'glass',privileges:{standard:true,secure:true,supportFetchAPI:true}}]);
let win;
let job;
function page(req) {
  const u = new URL(req.url);
  if (u.host !== 'deploy' || req.method !== 'GET') return new Response(null,{status:403});
  const file = u.pathname.slice(1);
  const kit = app.isPackaged ? path.join(process.resourcesPath,'kit') : path.resolve(__dirname,'../../app/ui');
  if (/^kit\/(?:kit\.(?:js|css)|lib\/match\.js|brand\/glass-256\.png|fonts\/[\w.-]+\.woff2)$/.test(file))
    return net.fetch(pathToFileURL(path.join(kit,file.slice(4))).href);
  if (!['index.html','app.js','app.css','copy.js'].includes(file)) return new Response(null,{status:404});
  return net.fetch(pathToFileURL(path.join(__dirname,'ui',file)).href);
}
function progress(step) {
  if (job && ['start','write','import','stack','foundation'].includes(step)) job.atomic = true;
  win.webContents.send('progress',{step,atomic:!!job?.atomic});
}
async function operation(execute,db,action,raw) {
  if (action === 'cancel') {
    if (!job?.atomic) job?.controller.abort();
    return;
  }
  if (job) throw Error('Another operation is in progress.');
  const controller = new AbortController();
  job = {controller,atomic:false};
  let temp;
  try {
    const home = app.getPath('userData');
    temp = fs.mkdtempSync(path.join(app.getPath('temp'),'glass-deploy-'));
    const source = path.join(temp,'src');
    const archive = app.isPackaged ? path.join(process.resourcesPath,'source.gz') : path.join(__dirname,'bundle/source.gz');
    const signal = controller.signal;
    const ctx = {
      home,temp,signal,version:app.getVersion(),commit:manifest.commit,step:progress,
      media:app.isPackaged ? path.join(process.resourcesPath,'media.ps1') : path.join(__dirname,'scripts/media.ps1'),
      run:(bin,args,opts) => run(bin,args,{...opts,signal}),
      atomic:run,save:p => db.save(p),
      pause:ms => pause(ms,undefined,{signal}),
      exportDraft({text,config,environment}) {
        const folder = fs.mkdtempSync(path.join(home,'review-' + environment + '-'));
        fs.writeFileSync(path.join(folder,'update-glass.yml.txt'),text,{mode:0o600,flag:'wx'});
        fs.writeFileSync(path.join(folder,'GLASS_UPDATE_CONFIG.json'),config,{mode:0o600,flag:'wx'});
        return folder;
      },
      source() {
        if (!fs.existsSync(source)) {
          progress('source');
          unpack(manifest,fs.readFileSync(archive),source);
        }
        return source;
      },
      share:(type,url) => type === 'copy' ? clipboard.writeText(url) : shell.openExternal(url)
    };
    ctx.appliance = p => appliance(p,ctx);
    if (action === 'installCli') {
      progress('start');
      const ps = '$ErrorActionPreference="Stop"; $c=(Get-Command choco.exe -ErrorAction Stop).Source; ' +
        '$p=Start-Process -FilePath $c -Verb RunAs -ArgumentList "install awscli -y" -Wait -PassThru; exit $p.ExitCode';
      await run('powershell.exe',['-NoProfile','-NonInteractive','-Command',ps],{timeout:900000});
      return await ctx.run('aws',['--version']);
    }
    if (['remove','update','restart','discardImport','purgeRetained','stop','start'].includes(action)) job.atomic = true;
    return await execute(action,raw,ctx);
  } finally {
    job = null;
    if (temp) fs.rmSync(temp,{recursive:true,force:true,maxRetries:3});
  }
}
function ready() {
  const db = store(path.join(app.getPath('userData'),'instances.json'));
  const execute = manager(db);
  protocol.handle('glass',page);
  ipcMain.handle('deploy',async (event,action,raw = {}) => {
    if (event.senderFrame !== win.webContents.mainFrame || event.senderFrame.url !== start) throw Error('Unexpected sender.');
    try { return {ok:true,result:await operation(execute,db,action,raw)}; }
    catch (e) { return {ok:false,reason:e.name === 'AbortError' ? 'Cancelled.' : String(e.message).slice(0,360)}; }
  });
  win = new BrowserWindow({
    icon:app.isPackaged ? path.join(process.resourcesPath,'kit/brand/glass-256.png') : path.resolve(__dirname,'../../app/ui/brand/glass-256.png'),
    title:'Bambu Studio Glass Deploy',width:1140,height:820,minWidth:360,minHeight:490,show:false,
    autoHideMenuBar:true,backgroundColor:'#090b11',
    webPreferences:{preload:path.join(__dirname,'preload.cjs'),sandbox:true,contextIsolation:true,nodeIntegration:false}
  });
  win.webContents.setWindowOpenHandler(() => ({action:'deny'}));
  win.webContents.on('will-navigate',e => e.preventDefault());
  win.webContents.session.setPermissionRequestHandler((_wc,_permission,reply) => reply(false));
  win.once('ready-to-show',() => win.show());
  win.on('close',e => {
    if (!job) return;
    e.preventDefault();
    if (job.atomic) progress('busy');
    else job.controller.abort();
  });
  win.loadURL(start);
}
app.on('window-all-closed',() => app.quit());
if (!app.requestSingleInstanceLock()) app.quit();
else app.whenReady().then(ready);
