// The employment resume wording rule, for apps that handle job applications: owned labels, actions and
// screen-reader names say "employment resume"; the person's own file names and technical names are never
// renamed; a toggle turns it back to plain wording. Also a scan that tells the job document apart from the
// verb "resume" (as in resume a paused print), which is what this slicer uses. Pure functions, no DOM.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  const api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.BSG_JOBLABEL = api;
})(typeof self !== 'undefined' ? self : this, () => {
  'use strict';

  const WORD = /(?<![\w-])([Rr][eé]sum[eé]s?|RÉSUMÉS?|RESUMES?|[Cc]urriculum [Vv]itae|CVs?)(?![\w-])/g;
  const VERB = /\b(pause[ds]?|paus|print(?:s|ing|er)?|queue|resumed|resuming|selected|nozzle|suspended|terms|step|plate|farm|command|continue|again|left off|playback|upload(?:s|ing)? (?:paused|stopped))\b|^\s*resume\s+(?:the|your|my|a|an|where|from|now|all|printing|playback|download|upload|sync|it|this|that)\b|\.resume\b|resume\(|['"]resume['"]|-resume\b|\bresume\s*=|\bresume\s*[<>]|\bresume\s*\?/i;
  const JOB = /\b(jobs? (?:app|application|seeker|post)|employ\w*|applicant|application|candidate|hiring|recruit\w*|career|cover letter|upload\w*|attach\w*|document|pdf|docx|work history|experience)\b/i;
  const OWNED = ['label', 'action', 'aria', 'title'];
  const KINDS = { label: 'Label', action: 'Action', aria: 'Screen-reader name', title: 'Window title', file: 'File name', id: 'Technical name' };

  // What one hit means, from the text around it: the verb, the job document, or unclear.
  const classify = (ctx) => {
    const c = String(ctx || '');
    if (/\b(curriculum vitae|cvs?)\b/i.test(c) && !VERB.test(c.replace(/\bcvs?\b/gi, ''))) return 'job';
    if (VERB.test(c)) return 'verb';
    if (JOB.test(c)) return 'job';
    return 'unclear';
  };

  const scanText = (text, span = 48) => {
    const t = String(text || '');
    const hits = [];
    for (const m of t.matchAll(WORD)) {
      const ctx = t.slice(Math.max(0, m.index - span), m.index + m[0].length + span).replace(/\s+/g, ' ');
      hits.push({ word: m[0], at: m.index, ctx, kind: classify(ctx) });
    }
    return hits;
  };

  // Workspaces: [{name, what, files:[{path,text}]}] -> each with its hits; carries = any job hit.
  const scan = (workspaces) => {
    const rows = (workspaces || []).map((w) => {
      const hits = (w.files || []).flatMap((f) => scanText(f.text).map((h) => ({ ...h, file: f.path })));
      return { name: w.name, what: w.what, files: (w.files || []).length, hits, job: hits.filter((h) => h.kind !== 'verb').length, verb: hits.filter((h) => h.kind === 'verb').length };
    });
    return { rows, carrying: rows.filter((r) => r.job > 0).length, total: rows.length, verbs: rows.reduce((n, r) => n + r.verb, 0) };
  };

  const caseLike = (src, out) => (/^[A-Z]/.test(src) ? out[0].toUpperCase() + out.slice(1) : out);
  const DOC = /(\bemployment\s+)?\b(r[eé]sum[eé])(s?)\b/gi;

  // One string: owned kinds get the employment wording when on, never for the verb sense;
  // file and technical names never change.
  const label = (entry, on = true) => {
    const e = entry || {};
    const text = String(e.text || '');
    if (!OWNED.includes(e.kind)) return { ...e, out: text, changed: false, why: e.kind === 'file' ? 'File names are the person\'s own and are never renamed.' : 'Technical names stay as they are.' };
    if (classify(text) === 'verb') return { ...e, out: text, changed: false, why: 'This is the verb, as in resume a paused task, not the job document.' };
    let out;
    if (on) {
      out = text.replace(DOC, (all, emp, w, s) => (emp ? all : caseLike(w, `employment resume${s}`)));
      out = out.replace(/(?<![\w-])(CVs?|[Cc]urriculum [Vv]itae)(?![\w-])/g, (w, off) => { const t = /s$/.test(w) ? 'employment resumes' : 'employment resume'; return off === 0 ? t[0].toUpperCase() + t.slice(1) : t; });
    } else {
      out = text.replace(/\b([Ee])mployment\s+(r[eé]sum[eé]s?)\b/g, (all, e1, w) => (e1 === 'E' ? w[0].toUpperCase() + w.slice(1) : w));
    }
    return { ...e, out, changed: out !== text, why: on ? 'Owned wording says employment resume.' : 'The toggle is off, so the plain word is back.' };
  };

  const apply = (entries, on = true) => (entries || []).map((e) => label(e, on));

  // "kind: text" lines, for checking any app's strings.
  const parse = (src) => String(src || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((l) => {
    const m = l.match(/^(label|action|aria|title|file|id)\s*:\s*(.+)$/i);
    return m ? { kind: m[1].toLowerCase(), text: m[2] } : { kind: 'label', text: l };
  });

  const SAMPLE = [
    { kind: 'title', text: 'Hiring desk, resumes' },
    { kind: 'label', text: 'Resume' },
    { kind: 'label', text: 'Your resume and cover letter' },
    { kind: 'action', text: 'Upload resume' },
    { kind: 'aria', text: 'Upload your resume as a PDF' },
    { kind: 'action', text: 'Resume where you left off' },
    { kind: 'file', text: 'Jordan_Lee_CV_2026.pdf' },
    { kind: 'id', text: 'resume_id' },
  ];

  return { WORD, classify, scanText, scan, label, apply, parse, OWNED, KINDS, SAMPLE };
});
