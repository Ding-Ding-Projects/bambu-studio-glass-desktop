// The page "Choosing a build machine": a runner list (sample, or what `gh api` printed for the
// person's repository), the choice for one trigger and job made live from it, and the workflow file
// that makes the same choice in a real run (rules in runners-core.js). Nothing is sent anywhere.
// SPDX-License-Identifier: AGPL-3.0-only
(() => {
  'use strict';
  const root = document.querySelector('[data-rn]');
  const B = window.BSG;
  const R = window.BSG_RUNNERS;
  if (!root || !B || !R) return;
  const { $, $$, icon, esc, toast } = B;
  const clock = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Toronto', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date()).replace(',', '');

  let runners = R.parse(R.SAMPLE);
  let sample = true;
  let readAt = R.READ_AT;
  let trigger = 'push';
  let job = 'build-installer';
  let sent = false;

  const capOf = (r) => (!r.online ? 'Last seen before the read' : r.busy ? '1 of 1 slot in use' : '0 of 1 slot in use');
  const draw = () => {
    const d = R.decide(runners, trigger, job);
    $('[data-rn-list]', root).innerHTML = runners.map((r, i) => {
      const st = R.stateOf(r);
      const cls = st === 'Idle' ? 'idle' : st === 'Busy' ? 'busy' : 'off';
      const chosen = d.runner === r;
      return `<li class="rnrow${chosen ? ' pick' : ''}" data-item data-text="${esc(`${r.name} ${r.plat} ${r.labels.join(' ')} ${st}`)}" style="--d:${(0.05 + i * 0.05).toFixed(2)}s"><span class="w"><strong>${esc(r.name)}</strong><span class="cap">${esc(r.plat)}, ${esc(r.access)}</span><span class="rnlabels">${r.labels.map((l) => `<span class="${d.need.some((n) => n.toLowerCase() === l.toLowerCase()) ? 'need' : ''}">${esc(l)}</span>`).join('')}</span></span><span class="rnst ${cls}"><i aria-hidden="true"></i>${st}</span><span class="rncap"><b aria-hidden="true"><i class="${r.busy && r.online ? 'busy' : ''}" style="width:${!r.online ? 0 : r.busy ? 100 : 8}%"></i></b>${capOf(r)}</span><button type="button" class="switch" role="switch" aria-checked="${r.online}" aria-label="${esc(`${r.name} online`)}" data-rn-on="${i}" data-no-info><span class="thumb">${icon('check', 's')}</span></button></li>`;
    }).join('');
    $('[data-rn-read]', root).textContent = `Read ${readAt} Eastern, ${runners.length} ${runners.length === 1 ? 'runner' : 'runners'}${sample ? ' (sample)' : ' from your list'}. Kept with the run as inventory evidence before dispatch.`;
    $('[data-rn-jobname]', root).textContent = d.job;
    $('[data-rn-runson]', root).textContent = `runs-on: ${d.need.slice(1).join(', ')}`;
    const self = $('[data-rn-self]', root);
    const hosted = $('[data-rn-hosted]', root);
    self.classList.toggle('on', d.where === 'self');
    hosted.classList.toggle('on', d.where === 'hosted');
    $('[data-rn-selfname]', root).textContent = d.runner ? d.runner.name : 'none free';
    $('[data-rn-selfcap]', root).textContent = d.runner ? 'Chosen from the live inventory' : 'Skipped for this job';
    const why = $('[data-rn-why]', root);
    why.className = `rnwhy${d.fork ? ' warn' : ''}`;
    why.textContent = d.reason;
    $('[data-rn-rules]', root).innerHTML = d.rules.map((r) => `<li class="${r.warn ? 'warn' : ''}">${icon(r.warn ? 'warn' : 'okcircle', 's')}<span>${esc(r.text)}</span></li>`).join('');
    $('[data-rn-yaml]', root).textContent = R.workflow(job);
    const res = $('[data-rn-sent]', root);
    if (sent) {
      res.hidden = false;
      res.className = 'mcres ok';
      res.innerHTML = `${icon('okcircle', 's')}<span></span>`;
      res.lastChild.textContent = `Sample dispatch to ${d.runner ? d.runner.name : R.HOSTED.name} at ${clock()} Eastern. Nothing was queued.`;
    } else res.hidden = true;
    document.dispatchEvent(new Event('bsg:lists'));
    return d;
  };

  $('[data-rn-list]', root).addEventListener('click', (e) => {
    const b = e.target.closest('[data-rn-on]');
    if (!b) return;
    const r = runners[Number(b.dataset.rnOn)];
    r.online = !r.online;
    sent = false;
    draw();
    const again = $(`[data-rn-on="${b.dataset.rnOn}"]`, root);
    if (again) again.focus();
  });
  B.wireCombo($('[data-rn-trig] .combo', root), (v) => { trigger = v; sent = false; draw(); });
  B.wireCombo($('[data-rn-job] .combo', root), (v) => { job = v; sent = false; draw(); });
  $('[data-rn-send]', root).addEventListener('click', () => {
    sent = true;
    const d = draw();
    const box = $(d.where === 'self' ? '[data-rn-self]' : '[data-rn-hosted]', root);
    box.classList.remove('sent');
    void box.offsetWidth;
    box.classList.add('sent');
  });

  const copy = async (text, done) => {
    try { await navigator.clipboard.writeText(text); toast(done); } catch { toast('The browser did not allow copying.', { kind: 'warn' }); }
  };
  $('[data-rn-copycmd]', root).addEventListener('click', () => copy(R.COMMAND, 'Command copied. Put your own owner and repository in it.'));
  $('[data-rn-copy]', root).addEventListener('click', () => copy(R.workflow(job), 'Workflow copied.'));
  $('[data-rn-save]', root).addEventListener('click', () => {
    const a = document.createElement('a');
    a.href = URL.createObjectURL(new Blob([R.workflow(job)], { type: 'text/yaml' }));
    a.download = 'runner-pick.yml';
    document.body.append(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 20000);
  });

  // The person's own runner list, pasted from `gh api`
  const paste = $('[data-rn-paste]', root);
  $('[data-rn-own]', root).addEventListener('click', () => { paste.hidden = false; $('[data-rn-text]', root).focus(); });
  $('[data-rn-read-own]', root).addEventListener('click', () => {
    const res = $('[data-rn-pasteres]', root);
    res.hidden = false;
    try {
      const list = R.parse($('[data-rn-text]', root).value);
      runners = list;
      sample = false;
      readAt = clock();
      sent = false;
      res.className = 'mcres ok';
      res.innerHTML = `${icon('okcircle', 's')}<span></span>`;
      res.lastChild.textContent = `Read ${list.length} ${list.length === 1 ? 'runner' : 'runners'}, ${list.filter((r) => r.online && !r.busy).length} free right now.`;
      $('[data-rn-src]', root).textContent = 'Your runner list, read in this tab. Switches simulate state.';
      draw();
    } catch (e) {
      res.className = 'mcres bad';
      res.innerHTML = `${icon('warn', 's')}<span></span>`;
      res.lastChild.textContent = e.message;
    }
  });
  $('[data-rn-sample]', root).addEventListener('click', () => {
    runners = R.parse(R.SAMPLE);
    sample = true;
    readAt = R.READ_AT;
    sent = false;
    paste.hidden = true;
    $('[data-rn-src]', root).textContent = 'Read with gh before dispatch. Switches simulate state.';
    draw();
  });
  draw();
})();
