// Tests for the employment resume wording rule and the scan (src/joblabel-core.js).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const J = require('../src/joblabel-core.js');

test('owned wording says employment resume, keeping case and plurals', () => {
  const o = J.apply(J.SAMPLE, true).map((x) => x.out);
  assert.equal(o[0], 'Hiring desk, employment resumes');
  assert.equal(o[1], 'Employment resume');
  assert.equal(o[3], 'Upload employment resume');
  assert.equal(o[4], 'Upload your employment resume as a PDF');
});

test('file names, technical names and the verb never change', () => {
  const o = J.apply(J.SAMPLE, true);
  assert.equal(o[5].out, 'Resume where you left off');
  assert.equal(o[6].out, 'Jordan_Lee_CV_2026.pdf');
  assert.equal(o[7].out, 'resume_id');
  assert.equal(o.filter((x) => x.changed).length, 5);
});

test('applying twice changes nothing, and off brings the plain word back', () => {
  const once = J.apply(J.SAMPLE, true).map((x) => ({ kind: x.kind, text: x.out }));
  assert.equal(J.apply(once, true).filter((x) => x.changed).length, 0);
  assert.deepEqual(J.apply(once, false).map((x) => x.out), J.SAMPLE.map((x) => x.text));
});

test('the scan tells the print verb from the job document', () => {
  assert.equal(J.classify("q.paused ? 'Resume' : 'Pause'"), 'verb');
  assert.equal(J.classify('>Resume selected</button>'), 'verb');
  assert.equal(J.classify('Upload your resume as a PDF'), 'job');
  assert.equal(J.classify('Attach your CV'), 'job');
  const r = J.scan([{ name: 'Device', files: [{ path: 'a.js', text: "paused ? 'Resume' : 'Pause'; command('resume')" }] }, { name: 'Jobs', files: [{ path: 'b.js', text: 'Upload resume' }] }]);
  assert.equal(r.carrying, 1);
  assert.equal(r.verbs, 2);
});

test('parse reads kind: text lines and defaults to a label', () => {
  assert.deepEqual(J.parse('file: cv.pdf\nUpload resume\naria: Your resume'), [{ kind: 'file', text: 'cv.pdf' }, { kind: 'label', text: 'Upload resume' }, { kind: 'aria', text: 'Your resume' }]);
});

test('a CV in owned wording becomes employment resume, and "Resume the upload" stays a verb', () => {
  assert.equal(J.label({ kind: 'aria', text: 'Attach your CV' }).out, 'Attach your employment resume');
  assert.equal(J.label({ kind: 'action', text: 'Resume the upload' }).out, 'Resume the upload');
  assert.equal(J.label({ kind: 'file', text: 'my_CV.pdf' }).out, 'my_CV.pdf');
});
