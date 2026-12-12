// A stand-in for the AWS CLI, S3 and Systems Manager, kept in a folder
// (FAKE_AWS_DIR). "Running" a command on the instance does what the real
// PowerShell does: fetch the job, run the stand-in engine, put the answer, the
// sliced file and its SHA-256 back. FAKE_AWS_TROUBLE picks a failure to play.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const { spawnSync } = require('node:child_process');

const dir = process.env.FAKE_AWS_DIR;
const trouble = process.env.FAKE_AWS_TROUBLE || '';
const args = process.argv.slice(2);
fs.appendFileSync(path.join(dir, 'calls.log'), `${args.join(' ')}\n`);
const fail = (t) => { process.stderr.write(`${t}\n`); process.exit(254); };
const flag = (n) => { const i = args.indexOf(n); return i < 0 ? null : args[i + 1]; };
const s3 = (uri) => path.join(dir, 's3', uri.replace(/^s3:\/\//, ''));
const cmds = path.join(dir, 'commands');
fs.mkdirSync(cmds, { recursive: true });

if (trouble === 'expired') fail('Error when retrieving token from sso: Token has expired and refresh failed');
const [svc, op] = args;
if (svc === 'sts') { process.stdout.write('{"Account":"111122223333"}'); process.exit(0); }
if (svc === 's3api' && op === 'head-bucket') process.exit(fs.existsSync(s3(`s3://${flag('--bucket')}`)) ? 0 : 254);
if (svc === 's3' && op === 'cp') {
  const [from, to] = args.slice(2, 4);
  if (from.startsWith('s3://')) {
    const src = s3(from);
    if (!fs.existsSync(src)) fail(`fatal error: An error occurred (404) when calling the HeadObject operation: Key "${from}" does not exist`);
    fs.copyFileSync(src, to);
    if (trouble === 'short-download' && /out\.gcode$/.test(from)) fs.writeFileSync(to, 'cut');
    process.exit(0);
  }
  const bucket = to.replace(/^s3:\/\//, '').split('/')[0];
  if (!fs.existsSync(s3(`s3://${bucket}`))) fail('upload failed: An error occurred (NoSuchBucket) when calling the PutObject operation');
  if (args.includes('--recursive')) {
    fs.mkdirSync(s3(to), { recursive: true });
    for (const f of fs.readdirSync(from)) fs.copyFileSync(path.join(from, f), path.join(s3(to), f));
  } else { fs.mkdirSync(path.dirname(s3(to)), { recursive: true }); fs.copyFileSync(from, s3(to)); }
  process.exit(0);
}
if (svc === 's3' && op === 'rm') { fs.rmSync(s3(args[2]), { recursive: true, force: true }); process.exit(0); }
if (svc === 'ssm' && op === 'describe-instance-information') {
  process.stdout.write(JSON.stringify({ InstanceInformationList: trouble === 'offline' ? [] : [{ PingStatus: 'Online', PlatformType: 'Windows' }] }));
  process.exit(0);
}
if (svc === 'ssm' && op === 'send-command') {
  if (trouble === 'offline') fail('An error occurred (InvalidInstanceId) when calling the SendCommand operation: Instances not in a valid state for account');
  const p = JSON.parse(flag('--parameters'));
  const id = crypto.randomBytes(4).toString('hex');
  fs.writeFileSync(path.join(cmds, `${id}.json`), JSON.stringify({ p, views: 0, status: 'Pending' }));
  process.stdout.write(JSON.stringify({ Command: { CommandId: id } }));
  process.exit(0);
}
if (svc === 'ssm' && op === 'cancel-command') {
  const f = path.join(cmds, `${flag('--command-id')}.json`);
  const c = JSON.parse(fs.readFileSync(f, 'utf8')); c.status = 'Cancelled'; c.cancelled = true; fs.writeFileSync(f, JSON.stringify(c));
  process.exit(0);
}
if (svc === 'ssm' && op === 'get-command-invocation') {
  const f = path.join(cmds, `${flag('--command-id')}.json`);
  const c = JSON.parse(fs.readFileSync(f, 'utf8'));
  c.views += 1;
  if (c.status !== 'Cancelled' && trouble !== 'hang') {
    if (c.views === 1) c.status = 'InProgress';
    else if (c.status === 'InProgress') {
      // What the PowerShell does on the instance.
      const text = c.p.commands.join('\n');
      const prefix = /aws s3 cp "(s3:\/\/[^"]+\/)" \$d --recursive/.exec(text)[1];
      const exe = /-FilePath '([^']+)'/.exec(text)[1];
      const work = fs.mkdtempSync(path.join(dir, 'instance-'));
      for (const x of fs.readdirSync(s3(prefix))) fs.copyFileSync(path.join(s3(prefix), x), path.join(work, x));
      if (exe === 'C:\\bsg\\bsg-slicer.exe' && trouble !== 'no-engine') {
        const words = fs.readFileSync(path.join(work, 'job.args'), 'utf8').split('\n').map((w) => (w === 'C:\\bsg\\resources' ? path.join(dir, 'resources') : w));
        fs.writeFileSync(path.join(work, 'job.args'), words.join('\n'));
        const r = spawnSync(process.execPath, [path.join(__dirname, 'fake-ssh.cjs'), 'engine', '--args-file', 'job.args'], { cwd: work, encoding: 'utf8' });
        fs.writeFileSync(path.join(s3(prefix), 'stdout.txt'), r.stdout);
        if (fs.existsSync(path.join(work, 'out.gcode'))) {
          fs.copyFileSync(path.join(work, 'out.gcode'), path.join(s3(prefix), 'out.gcode'));
          const sha = crypto.createHash('sha256').update(fs.readFileSync(path.join(work, 'out.gcode'))).digest('hex');
          fs.writeFileSync(path.join(s3(prefix), 'sha.txt'), `\uFEFF${sha}\r\n`);
        }
        c.status = 'Success';
      } else c.status = 'Failed';
      fs.rmSync(work, { recursive: true, force: true });
    }
  }
  fs.writeFileSync(f, JSON.stringify(c));
  process.stdout.write(JSON.stringify({ Status: c.status }));
  process.exit(0);
}
fail(`stand-in aws does not know: ${args.join(' ')}`);
