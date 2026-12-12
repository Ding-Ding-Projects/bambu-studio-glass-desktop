// Public, anonymous catalogues only. Never forward account headers, tracking or signed URLs.
// SPDX-License-Identifier: AGPL-3.0-only
'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const { randomUUID } = require('node:crypto');

const TTL = 6 * 60 * 60 * 1000;
const sources = {
  staff: '/v1/design-service/design/staffpick/?offset=0&limit=20',
  labs: '/v1/operation-service/makerlabhomepage'
};
const regionHosts = region => region === 'cn'
  ? { api: 'api.bambulab.cn', web: 'makerworld.com.cn', media: 'bblmw.cn' }
  : { api: 'api.bambulab.com', web: 'makerworld.com', media: 'bblmw.com' };

function urlOf(value) {
  if (typeof value !== 'string' || value.length > 2048) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && !url.username && !url.password && !url.port ? url : null;
  } catch { return null; }
}
function isOfficial(value, region) {
  return urlOf(value)?.hostname === regionHosts(region).web;
}
function isMedia(value, region) {
  const { media } = regionHosts(region);
  return ['makerworld.' + media, 'public-cdn.' + media].includes(urlOf(value)?.hostname);
}
function imageUrl(value, region, width) {
  if (!isMedia(value, region)) return '';
  const url = urlOf(value);
  return url.origin + url.pathname + '?image_process=resize,w_' + width + '/format,webp';
}
function words(value) {
  return typeof value === 'string' ? value.replace(/[\x00-\x1f\u202a-\u202e\u2066-\u2069]/g, ' ').trim().slice(0, 240) : '';
}
function count(x) { return Number.isSafeInteger(x) && x >= 0 ? x : null; }
function parseCards(kind, data, region) {
  const rows = kind === 'staff' ? data?.hits : data?.list;
  if (!Array.isArray(rows)) throw new Error('No catalogue returned');
  const base = 'https://' + regionHosts(region).web + '/';
  const out = [];
  for (const row of rows.slice(0, 20)) {
    if (kind === 'staff') {
      const d = row?.design;
      if (!words(d?.title) || !/^[1-9]\d{0,15}$/.test(d.id) || !Number.isSafeInteger(Number(d.id))) continue;
      out.push({ title: words(d.title), author: words(d.designCreator?.name),
        url: base + (region === 'cn' ? 'zh' : 'en') + '/models/' + Number(d.id),
        image: imageUrl(d.cover, region, 360), avatar: imageUrl(d.designCreator?.avatar, region, 32),
        likes: count(d.likeCount), downloads: count(d.downloadCount) });
    } else {
      const info = row?.info?.en || row?.info?.zh_CN;
      if (!words(info?.name) || typeof row.jumpTo !== 'string' || !/^makerlab\/[a-zA-Z0-9_-]{1,90}$/.test(row.jumpTo)) continue;
      out.push({ title: words(info.name), description: words(info.description), author: words(info.author),
        titleZh: words(row.info.zh_CN?.name), descriptionZh: words(row.info.zh_CN?.description),
        image: imageUrl(row.thumbnail, region, 360), url: base + row.jumpTo + '?from=bambustudio' });
    }
  }
  if (rows.length && !out.length) throw new Error('No valid cards');
  return out;
}

async function bytes(fetcher, url, cap, timeout) {
  const res = await fetcher(url, { redirect: 'error', credentials: 'omit', signal: AbortSignal.timeout(timeout) });
  if (!res.ok || Number(res.headers.get('content-length')) > cap) { await res.body?.cancel(); throw new Error('Response unavailable'); }
  const chunks = [];
  let total = 0;
  for await (const chunk of res.body) {
    total += chunk.length;
    if (total > cap) throw new Error('Response too large');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks);
}
async function thumbnail(fetcher, url) {
  if (!url) return '';
  try {
    const data = await bytes(fetcher, url, 160 * 1024, 4000);
    if (data.toString('latin1', 0, 4) !== 'RIFF' || data.toString('latin1', 8, 12) !== 'WEBP') return '';
    return 'data:image/webp;base64,' + data.toString('base64');
  } catch { return ''; }
}
function createDiscover({ dataDir, fetcher = fetch, now = Date.now }) {
  const pending = new Map();
  const memory = new Map();
  async function load(region, kind, refresh) {
    const key = region + '-' + kind;
    if (pending.has(key)) return pending.get(key);
    const file = path.join(dataDir, 'discover', key + '.json');
    async function run() {
      let previous = memory.get(key);
      if (!previous) {
        try {
          if ((await fs.stat(file)).size < 10000000) {
            const read = JSON.parse(await fs.readFile(file, 'utf8'));
            if (Number.isFinite(read.at) && Array.isArray(read.cards) && read.cards.length <= 20 &&
                read.cards.every(c => isOfficial(c.url, region) && typeof c.title === 'string' &&
                  [c.image, c.avatar].every(v => !v || /^data:image\/webp;base64,[A-Za-z0-9+/]+=*$/.test(v)))) previous = read;
          }
        } catch { /* A missing or interrupted cache must never prevent a live request. */ }
      }
      if (!refresh && previous && now() >= previous.at && now() - previous.at < TTL) return previous;
      try {
        const raw = await bytes(fetcher, 'https://' + regionHosts(region).api + sources[kind], 2000000, 9000);
        const cards = parseCards(kind, JSON.parse(raw.toString('utf8')), region);
        const queue = cards.slice();
        async function worker() {
          while (queue.length) {
            const card = queue.shift();
            [card.image, card.avatar] = await Promise.all([thumbnail(fetcher, card.image), thumbnail(fetcher, card.avatar)]);
          }
        }
        await Promise.all(Array.from({ length: 5 }, worker));
        const result = { at: now(), cards };
        memory.set(key, result);
        const temp = file + '.' + randomUUID();
        try {
          await fs.mkdir(path.dirname(file), { recursive: true });
          await fs.writeFile(temp, JSON.stringify(result), { flag: 'wx', mode: 0o600 });
          await fs.rename(temp, file);
        } catch { await fs.unlink(temp).catch(() => {}); }
        return result;
      } catch { return previous ? { ...previous, stale: true } : { cards: [], missing: true }; }
    }
    const task = run().finally(() => pending.delete(key));
    pending.set(key, task);
    return task;
  }
  return {
    async list({ region = 'global', refresh = false, staff = true, labs = true } = {}) {
      region = region === 'cn' ? 'cn' : 'global';
      const parts = await Promise.all([staff && load(region, 'staff', refresh), labs && load(region, 'labs', refresh)]);
      const results = parts.filter(Boolean);
      const dates = results.filter(r => !r.missing).map(r => r.at);
      return { staff: parts[0]?.cards || [], labs: parts[1]?.cards || [],
        state: !results.length ? 'restricted' : !dates.length ? 'offline' : results.some(r => r.missing) ? 'partial'
          : results.some(r => r.stale) ? 'stale' : 'fresh',
        updatedAt: dates.length ? Math.min(...dates) : 0 };
    }
  };
}
module.exports = { createDiscover, isOfficial, isMedia, parseCards, regionHosts };
