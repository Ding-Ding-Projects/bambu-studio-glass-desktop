// Model file studio for the Tools page: an Ollama Modelfile planned as fields, checked, and written
// out as text; a Modelfile you open is read back into the same fields. Nothing here talks to a model
// server: the website makes no network calls, so creating and running the model stays with you.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BSG_MODELFILE = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const KIND = 'bambu-studio-glass-modelfile/1';

  // Parameters Ollama reads from a Modelfile. "start" is the value a switched-on parameter begins
  // with; the model keeps its own setting for any parameter left off.
  const PARAMS = [
    { key: 'temperature', label: 'Temperature', type: 'float', min: 0, max: 2, start: 0.8, group: 'Sampling', help: 'Higher gives more varied answers, lower more focused ones.' },
    { key: 'top_k', label: 'Top K', type: 'int', min: 1, max: 1000, start: 40, group: 'Sampling', help: 'Only the K most likely next words are considered.' },
    { key: 'top_p', label: 'Top P', type: 'float', min: 0, max: 1, start: 0.9, group: 'Sampling', help: 'Only the most likely words that add up to this share are considered.' },
    { key: 'min_p', label: 'Min P', type: 'float', min: 0, max: 1, start: 0.05, group: 'Sampling', help: 'Words less likely than this share of the top word are dropped.' },
    { key: 'repeat_penalty', label: 'Repeat penalty', type: 'float', min: 0, max: 5, start: 1.1, group: 'Repeats', help: 'Above 1 makes the model repeat itself less.' },
    { key: 'repeat_last_n', label: 'Repeat window', type: 'int', min: -1, max: 1048576, start: 64, group: 'Repeats', help: 'How far back the repeat penalty looks. 0 turns it off, -1 uses the whole context.' },
    { key: 'num_ctx', label: 'Context length', type: 'int', min: 1, max: 1048576, start: 8192, group: 'Length', help: 'How many tokens the model keeps in mind. More uses more memory.' },
    { key: 'num_predict', label: 'Most tokens in an answer', type: 'int', min: -1, max: 1048576, start: 512, group: 'Length', help: 'The longest answer, in tokens. -1 means no limit.' },
    { key: 'stop', label: 'Stop text', type: 'string', many: true, start: '', group: 'Length', help: 'The answer ends when the model writes this. Add one line for each.' },
    { key: 'seed', label: 'Seed', type: 'int', min: -2147483648, max: 2147483647, start: 42, group: 'Repeatable', help: 'The same seed and prompt give the same answer.' },
    { key: 'mirostat', label: 'Mirostat', type: 'int', min: 0, max: 2, start: 0, group: 'Mirostat', help: '0 is off, 1 is Mirostat, 2 is Mirostat 2.0. It steers how surprising the text is.' },
    { key: 'mirostat_eta', label: 'Mirostat learning rate', type: 'float', min: 0, max: 1, start: 0.1, group: 'Mirostat', help: 'How fast Mirostat reacts to the text so far.' },
    { key: 'mirostat_tau', label: 'Mirostat target', type: 'float', min: 0, max: 20, start: 5, group: 'Mirostat', help: 'Lower gives more focused, coherent text.' },
  ];
  const PARAM = Object.fromEntries(PARAMS.map((p) => [p.key, p]));
  const ROLES = ['system', 'user', 'assistant'];
  const INSTRUCTIONS = ['FROM', 'PARAMETER', 'TEMPLATE', 'SYSTEM', 'ADAPTER', 'LICENSE', 'MESSAGE'];

  class ModelfileError extends Error {}

  const defaults = (over = {}) => {
    const params = {};
    for (const p of PARAMS) params[p.key] = { on: false, value: p.many ? [] : p.start };
    return {
      name: over.name ?? 'my-helper',
      from: over.from ?? '',
      adapter: over.adapter ?? '',
      system: over.system ?? '',
      template: over.template ?? '',
      licence: over.licence ?? '',
      messages: Array.isArray(over.messages) ? over.messages.map((x) => ({ role: x.role, content: x.content })) : [],
      params,
    };
  };

  // The example "Start from an example" fills in: a short, safe assistant for slicing questions.
  const example = () => {
    const m = defaults({
      name: 'slicing-helper',
      from: 'llama3.2',
      system: 'You answer questions about 3D printing and slicing in plain words. Say when you are not sure.',
      messages: [
        { role: 'user', content: 'Why does my first layer not stick?' },
        { role: 'assistant', content: 'Most often the bed is too far from the nozzle or not clean. Wash the plate, then level it and try again.' },
      ],
    });
    m.params.temperature = { on: true, value: 0.6 };
    m.params.num_ctx = { on: true, value: 8192 };
    m.params.stop = { on: true, value: ['<|eot_id|>'] };
    return m;
  };

  const NAME_RX = /^(?:[a-z0-9][a-z0-9._-]{0,79}\/)?[a-z0-9][a-z0-9._-]{0,79}(?::[A-Za-z0-9_][A-Za-z0-9._-]{0,127})?$/;

  // Long text sits between triple quotes, so it cannot hold them or end with a quote of its own.
  const badLong = (t) => t.includes('"""') || /"\s*$/.test(t);

  const numberOk = (p, v) => {
    const n = typeof v === 'number' ? v : Number(String(v).trim());
    if (String(v).trim() === '' || !Number.isFinite(n)) return `${p.label} needs a number.`;
    if (p.type === 'int' && !Number.isInteger(n)) return `${p.label} needs a whole number.`;
    if (n < p.min || n > p.max) return `${p.label} goes from ${p.min} to ${p.max}.`;
    return '';
  };

  const check = (m) => {
    const out = [];
    const add = (field, text, level = 'error') => out.push({ field, text, level });
    if (!m.name.trim()) add('name', 'Give the model a name for ollama create.');
    else if (!NAME_RX.test(m.name.trim())) add('name', 'A model name uses small letters, numbers, dots, dashes and underscores, with an optional owner/ in front and :tag after.');
    if (!m.from.trim()) add('from', 'Say which model to start from, such as llama3.2, or the path of a GGUF file.');
    else if (/[\r\n]/.test(m.from)) add('from', 'The base model is one line.');
    if (/[\r\n]/.test(m.adapter)) add('adapter', 'The adapter path is one line.');
    for (const [field, label] of [['system', 'system message'], ['template', 'template'], ['licence', 'licence']]) {
      if (badLong(m[field])) add(field, `The ${label} cannot hold three double quotes in a row or end with a double quote: a Modelfile uses three of them to start and end long text.`);
    }
    if (m.template.trim() && !/\{\{/.test(m.template)) add('template', 'The template has no {{ }} parts, so the prompt and answer would never reach it.', 'warn');
    m.messages.forEach((x, n) => {
      if (!ROLES.includes(x.role)) add(`message-${n}`, `Message ${n + 1} needs the role system, user or assistant.`);
      if (!String(x.content).trim()) add(`message-${n}`, `Message ${n + 1} is empty.`);
      else if (badLong(String(x.content))) add(`message-${n}`, `Message ${n + 1} cannot hold three double quotes in a row or end with a double quote.`);
    });
    if (m.messages.length && m.messages[m.messages.length - 1].role === 'user') add(`message-${m.messages.length - 1}`, 'The example conversation ends with the user, so the model will answer it before your first question.', 'warn');
    for (const p of PARAMS) {
      const v = m.params[p.key];
      if (!v || !v.on) continue;
      if (p.many) {
        const list = v.value.filter((s) => s !== '');
        if (!list.length) add(`param-${p.key}`, `${p.label} is on but has no text. Add one or turn it off.`);
        if (list.some((s) => /[\r\n]/.test(s))) add(`param-${p.key}`, `Each ${p.label.toLowerCase()} is one line.`);
        else if (list.some(badLong)) add(`param-${p.key}`, `A ${p.label.toLowerCase()} cannot hold three double quotes in a row or end with a double quote.`);
      } else {
        const why = numberOk(p, v.value);
        if (why) add(`param-${p.key}`, why);
      }
    }
    if (m.params.mirostat.on && Number(m.params.mirostat.value) > 0 && (m.params.top_k.on || m.params.top_p.on)) add('param-mirostat', 'With Mirostat on, Top K and Top P are not used.', 'warn');
    if (m.params.num_ctx.on && Number(m.params.num_ctx.value) > 131072) add('param-num_ctx', 'A context this long needs a lot of memory, and few models are trained for it.', 'warn');
    return out;
  };

  // Text goes in plain when it is one simple line, in "quotes" when it has spaces at its ends, and in
  // """triple quotes""" when it spans lines or holds a quote.
  const quote = (text) => {
    const t = String(text);
    if (/[\r\n"\\]/.test(t)) return `"""${t}"""`;
    if (t !== t.trim() || t === '') return `"${t}"`;
    return t;
  };
  const numText = (v) => String(typeof v === 'number' ? v : Number(String(v).trim()));

  const write = (m) => {
    const problems = check(m).filter((p) => p.level === 'error');
    if (problems.length) return { ok: false, problems, text: '' };
    const L = [];
    L.push(`# Modelfile for ${m.name.trim()}, written by the Tools page of the Bambu Studio Glass website.`);
    L.push(`# Make the model with: ollama create ${m.name.trim()} -f Modelfile`);
    L.push('');
    L.push(`FROM ${m.from.trim()}`);
    if (m.adapter.trim()) L.push(`ADAPTER ${m.adapter.trim()}`);
    const params = PARAMS.filter((p) => m.params[p.key].on);
    if (params.length) L.push('');
    for (const p of params) {
      const v = m.params[p.key].value;
      if (p.many) for (const s of v.filter((x) => x !== '')) L.push(`PARAMETER ${p.key} ${quote(s)}`);
      else L.push(`PARAMETER ${p.key} ${numText(v)}`);
    }
    if (m.template.trim()) L.push('', `TEMPLATE """${m.template}"""`);
    if (m.system.trim()) L.push('', `SYSTEM """${m.system}"""`);
    if (m.messages.length) L.push('');
    for (const x of m.messages) L.push(`MESSAGE ${x.role} ${quote(x.content)}`);
    if (m.licence.trim()) L.push('', `LICENSE """${m.licence}"""`);
    return { ok: true, problems: [], text: L.join('\n') + '\n', file: 'Modelfile' };
  };

  const commands = (m) => {
    const n = m.name.trim() || 'my-helper';
    return [
      { id: 'create', label: 'Make the model', text: `ollama create ${n} -f Modelfile` },
      { id: 'run', label: 'Talk to it', text: `ollama run ${n}` },
      { id: 'show', label: 'See what it was made from', text: `ollama show ${n} --modelfile` },
      { id: 'rm', label: 'Remove it again', text: `ollama rm ${n}` },
    ];
  };

  // ---------- reading a Modelfile
  // Splits the text into instructions. A value runs to the end of its line, or across lines inside
  // """triple quotes""", or inside "quotes" with \" for a quote. Lines starting with # are comments.
  const tokens = (text) => {
    const out = [];
    const s = String(text).replace(/\r\n?/g, '\n');
    let i = 0;
    let line = 1;
    const ws = () => { while (i < s.length && (s[i] === ' ' || s[i] === '\t')) i++; };
    while (i < s.length) {
      ws();
      if (s[i] === '\n') { i++; line++; continue; }
      if (i >= s.length) break;
      if (s[i] === '#') { while (i < s.length && s[i] !== '\n') i++; continue; }
      const at = line;
      let word = '';
      while (i < s.length && /[A-Za-z_]/.test(s[i])) word += s[i++];
      if (!word) {
        let rest = '';
        while (i < s.length && s[i] !== '\n') rest += s[i++];
        out.push({ line: at, bad: `Line ${at} does not start with an instruction: ${rest.slice(0, 40)}` });
        continue;
      }
      ws();
      const parts = [];
      // PARAMETER and MESSAGE take one bare word before their value.
      const up = word.toUpperCase();
      if (up === 'PARAMETER' || up === 'MESSAGE') {
        let w = '';
        while (i < s.length && !/[\s]/.test(s[i])) w += s[i++];
        parts.push(w);
        ws();
      }
      let value = '';
      if (s.startsWith('"""', i)) {
        const end = s.indexOf('"""', i + 3);
        if (end < 0) { out.push({ line: at, bad: `Line ${at}: the long text that starts here never ends with """.` }); break; }
        value = s.slice(i + 3, end);
        line += (value.match(/\n/g) || []).length;
        i = end + 3;
      } else if (s[i] === '"') {
        i++;
        let done = false;
        while (i < s.length) {
          if (s[i] === '\\' && i + 1 < s.length) { value += s[i + 1]; i += 2; continue; }
          if (s[i] === '"') { i++; done = true; break; }
          if (s[i] === '\n') break;
          value += s[i++];
        }
        if (!done) { out.push({ line: at, bad: `Line ${at}: a quote is not closed.` }); while (i < s.length && s[i] !== '\n') i++; continue; }
      } else {
        while (i < s.length && s[i] !== '\n') value += s[i++];
        value = value.replace(/\s+$/, '');
      }
      while (i < s.length && s[i] !== '\n') {
        if (!/\s/.test(s[i])) { out.push({ line: at, bad: `Line ${at}: there is more text after the closing quote.` }); while (i < s.length && s[i] !== '\n') i++; break; }
        i++;
      }
      parts.push(value);
      out.push({ line: at, word: up, parts });
    }
    return out;
  };

  const read = (text) => {
    const m = defaults({ name: '' });
    const problems = [];
    let sawFrom = false;
    for (const t of tokens(text)) {
      if (t.bad) { problems.push({ line: t.line, text: t.bad }); continue; }
      const [a, b] = t.parts;
      switch (t.word) {
        case 'FROM': if (sawFrom) problems.push({ line: t.line, text: `Line ${t.line}: a second FROM. The last one is kept.` }); m.from = a; sawFrom = true; break;
        case 'ADAPTER': m.adapter = a; break;
        case 'SYSTEM': m.system = a; break;
        case 'TEMPLATE': m.template = a; break;
        case 'LICENSE': m.licence = m.licence ? `${m.licence}\n\n${a}` : a; break;
        case 'MESSAGE': {
          const role = a.toLowerCase();
          if (!ROLES.includes(role)) { problems.push({ line: t.line, text: `Line ${t.line}: the message role ${a} is not system, user or assistant. It was left out.` }); break; }
          m.messages.push({ role, content: b });
          break;
        }
        case 'PARAMETER': {
          const p = PARAM[a.toLowerCase()];
          if (!p) { problems.push({ line: t.line, text: `Line ${t.line}: this page does not know the parameter ${a}. It was left out.` }); break; }
          if (p.many) { const v = m.params[p.key]; v.on = true; v.value.push(b); break; }
          const why = numberOk(p, b);
          if (why) { problems.push({ line: t.line, text: `Line ${t.line}: ${why}` }); break; }
          m.params[p.key] = { on: true, value: Number(b) };
          break;
        }
        default: problems.push({ line: t.line, text: `Line ${t.line}: ${t.word} is not a Modelfile instruction. It was left out.` });
      }
    }
    if (!sawFrom) problems.push({ line: 0, text: 'This file has no FROM line, so it does not say which model to start from.' });
    return { model: m, problems };
  };

  // ---------- projects saved by the page
  const str = (v, max) => (typeof v === 'string' ? v.slice(0, max) : '');
  const save = (m) => JSON.stringify({ kind: KIND, model: m }, null, 2);
  const open = (text) => {
    let data;
    try { data = JSON.parse(text); } catch { throw new ModelfileError('That file is not a saved model file project.'); }
    if (!data || data.kind !== KIND || typeof data.model !== 'object') throw new ModelfileError('That file is not a saved model file project from this page.');
    const src = data.model;
    const m = defaults({
      name: str(src.name, 200), from: str(src.from, 2000), adapter: str(src.adapter, 2000),
      system: str(src.system, 100000), template: str(src.template, 100000), licence: str(src.licence, 200000),
      messages: (Array.isArray(src.messages) ? src.messages : []).slice(0, 200)
        .filter((x) => x && ROLES.includes(x.role)).map((x) => ({ role: x.role, content: str(x.content, 100000) })),
    });
    for (const p of PARAMS) {
      const v = src.params && src.params[p.key];
      if (!v || typeof v !== 'object') continue;
      if (p.many) m.params[p.key] = { on: !!v.on, value: (Array.isArray(v.value) ? v.value : []).slice(0, 50).map((s) => str(s, 400)) };
      else m.params[p.key] = { on: !!v.on, value: typeof v.value === 'number' && Number.isFinite(v.value) ? v.value : typeof v.value === 'string' ? v.value.slice(0, 40) : p.start };
    }
    return m;
  };

  return { KIND, PARAMS, ROLES, INSTRUCTIONS, ModelfileError, defaults, example, check, write, commands, read, save, open, quote };
});
