// First start: the six steps, the answers they collect, and what the answers turn into.
// Shared by the page and the tests. Nothing here is saved until the person finishes.
// SPDX-License-Identifier: AGPL-3.0-only
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.BsgFirstStart = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const STEPS = [
    { id: 'welcome', title: 'Welcome', sub: 'What this app does' },
    { id: 'region', title: 'Region', sub: 'Which Bambu Lab servers' },
    { id: 'terms', title: 'Terms', sub: 'Read them, then accept' },
    { id: 'printers', title: 'Printers', sub: 'The ones you own' },
    { id: 'network', title: 'Network', sub: 'Plug-in or your network only' },
    { id: 'ready', title: 'Ready', sub: 'What you chose' },
  ];

  const REGIONS = [
    { value: 'US', label: 'Global', help: 'Bambu Lab\'s servers outside China mainland.' },
    { value: 'CN', label: 'China mainland', help: 'Bambu Lab\'s servers in China mainland.' },
  ];

  // bed is the value of the Bed size setting; null means the model does not decide it.
  const MODELS = [
    { id: 'x1c', name: 'X1 Carbon', bed: '256', bedText: '256 x 256 mm', kind: 'Enclosed' },
    { id: 'x1e', name: 'X1E', bed: '256', bedText: '256 x 256 mm', kind: 'Enclosed' },
    { id: 'p1s', name: 'P1S', bed: '256', bedText: '256 x 256 mm', kind: 'Enclosed' },
    { id: 'p1p', name: 'P1P', bed: '256', bedText: '256 x 256 mm', kind: 'Open frame' },
    { id: 'a1', name: 'A1', bed: '256', bedText: '256 x 256 mm', kind: 'Open bed' },
    { id: 'a1mini', name: 'A1 mini', bed: '180', bedText: '180 x 180 mm', kind: 'Open bed' },
    { id: 'h2c', name: 'H2C', bed: '330', bedText: '330 x 320 mm', kind: 'Enclosed, two nozzles' },
    { id: 'h2d', name: 'H2D', bed: '350', bedText: '350 x 320 mm', kind: 'Enclosed, two nozzles' },
    { id: 'other', name: 'Another printer', bed: null, bedText: 'Plate size set in Prepare', kind: 'Not in this list' },
  ];

  const NETWORK = [
    { value: 'plugin', label: 'Install the network plug-in' },
    { value: 'lan', label: 'Your network only, no plug-in' },
  ];

  const blank = () => ({ region: 'US', accepted: false, owned: [], network: null });

  // Answers carried over when first start is opened again from Preferences. The terms box is
  // never carried over: it is ticked by the person each time.
  function fromSaved({ region, owned, termsAccepted, termsDeclined } = {}) {
    const a = blank();
    if (REGIONS.some((r) => r.value === region)) a.region = region;
    a.owned = cleanOwned(owned);
    if (termsAccepted) a.network = 'plugin'; else if (termsDeclined) a.network = 'lan';
    return a;
  }

  function cleanOwned(list) {
    if (!Array.isArray(list)) return [];
    const known = new Set(MODELS.map((m) => m.id));
    return [...new Set(list.filter((id) => known.has(id)))];
  }

  function toggleOwned(owned, id) {
    const list = cleanOwned(owned);
    return list.includes(id) ? list.filter((x) => x !== id) : cleanOwned(list.concat(id));
  }

  // The first printer picked that has a known plate decides the starting plate.
  function bedFor(owned) {
    for (const id of cleanOwned(owned)) {
      const m = MODELS.find((x) => x.id === id);
      if (m && m.bed) return m.bed;
    }
    return null;
  }

  // Use an installed preset only. A setup rerun must not silently change an existing selection.
  function firstPreset(owned, printers) {
    const model = cleanOwned(owned).map((id) => MODELS.find((m) => m.id === id)).find((m) => m.bed);
    if (!model) return null;
    const name = 'Bambu Lab ' + model.name + ' 0.4 nozzle';
    return printers.some((p) => p.name === name) ? name : null;
  }

  // Why the person cannot go on from this step yet, or null when they can.
  function blocked(stepId, a) {
    if (stepId === 'region' && !REGIONS.some((r) => r.value === a.region)) return 'Pick a region to go on.';
    if (stepId === 'terms' && a.accepted !== true) return 'Tick the box to accept, or quit setup. Setup cannot go on without it.';
    if (stepId === 'network' && !NETWORK.some((n) => n.value === a.network)) return 'Pick one of the two to go on.';
    return null;
  }

  // The furthest step the person may jump to from the list at the side.
  function reachable(a) {
    let i = 0;
    while (i < STEPS.length - 1 && !blocked(STEPS[i].id, a)) i++;
    return i;
  }

  function summary(a) {
    const region = REGIONS.find((r) => r.value === a.region);
    const names = cleanOwned(a.owned).map((id) => MODELS.find((m) => m.id === id).name);
    const bed = bedFor(a.owned);
    const bedModel = bed && MODELS.find((m) => m.bed === bed && cleanOwned(a.owned).includes(m.id));
    return [
      { label: 'Region', text: region ? region.label : 'Not chosen' },
      { label: 'Terms', text: a.accepted ? 'Accepted by you' : 'Not accepted' },
      { label: 'Printers', text: names.length ? names.join(', ') : 'None yet. Add one on Device at any time.' },
      { label: 'Plate in Prepare', text: bedModel ? `${bedModel.bedText}, from the ${bedModel.name}` : 'Stays as it is' },
      { label: 'Network', text: a.network === 'plugin' ? 'Bambu Lab\'s network plug-in. Its terms are shown next, for you to accept.' : a.network === 'lan' ? 'Your network only. Nothing is downloaded.' : 'Not chosen' },
    ];
  }

  // What finishing saves. settings: [key, value] pairs for the settings file, in order.
  function outcome(a) {
    const owned = cleanOwned(a.owned);
    const bed = bedFor(owned);
    const settings = [['ownedPrinters', owned]];
    if (bed) settings.push(['bed', bed]);
    settings.push(['chosenAtFirstStart', bed ? ['bed'] : []], ['firstStartDone', true]);
    return { settings, region: a.region, network: a.network };
  }

  // The browser has no native account plug-in. Drafts describe setup progress only.
  // An acceptance is never restored from storage or interpreted from a completed step.
  const hostedIds = ['welcome', 'terms', 'printers', 'ready'];
  function hostedSteps(t) {
    return [
      { id: 'welcome', title: t('Welcome', '歡迎'), sub: t('Language and storage', '語言同儲存位置') },
      { id: 'terms', title: t('Terms', '條款'), sub: t('Review how Glass works', '了解 Glass 點樣運作') },
      { id: 'printers', title: t('Printers', '打印機'), sub: t('Optional model selection', '自選打印機型號') },
      { id: 'ready', title: t('Review', '核對'), sub: t('Save and start', '儲存並開始') }
    ];
  }
  function hostedDraft(value = {}) {
    return {
      step: hostedIds.includes(value?.step) ? value.step : 'welcome',
      language: ['en', 'yue', 'both'].includes(value?.language) ? value.language : 'en',
      owned: cleanOwned(value?.owned)
    };
  }
  function hostedStart(draft) {
    const safe = hostedDraft(draft);
    const resume = hostedIds.indexOf(safe.step);
    return { at: Math.min(1, resume), resume, language: safe.language,
      answers: { ...blank(), owned: safe.owned, network: 'lan' } };
  }
  function hostedSettings(answers, language) {
    if (answers.accepted !== true) return [];
    return [['language', hostedDraft({ language }).language], ...outcome(answers).settings];
  }
  return { STEPS, REGIONS, MODELS, NETWORK, blank, fromSaved, cleanOwned, toggleOwned, bedFor, firstPreset, blocked, reachable, summary, outcome,
    hostedSteps, hostedDraft, hostedStart, hostedSettings };
});
