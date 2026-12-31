const HELPER = 'http://127.0.0.1:47831';
const MAX_WIDTH = 1560, TILE = 1400, OVERLAP = 60, MAX_TILES = 60;
const TILES_PER_CALL = 12;

async function callHelper(path, body = {}) {
  let res;
  try {
    res = await fetch(HELPER + path, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) });
  } catch {
    throw Object.assign(new Error('도우미가 꺼져 있어요. start.bat이나 autostart-on.bat을 실행해 주세요.'), { offline: true });
  }
  // 확장 프로그램만 새 버전이고 도우미는 예전 것이 켜져 있는 경우
  if (res.status === 404) throw new Error('도우미가 예전 버전이에요. 껐다가 다시 켜 주세요.');
  const data = await res.json();
  if (data.error) throw new Error(data.error);
  return data;
}

async function toBase64(blob) {
  const bytes = new Uint8Array(await blob.arrayBuffer());
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s);
}

async function fetchImage(urls) {
  let status = '';
  for (const url of urls) {
    const res = await fetch(url).catch(() => null);
    if (res?.ok) return createImageBitmap(await res.blob());
    status = res ? ` (${res.status})` : '';
  }
  throw new Error(`이미지를 받지 못했어요${status}.`);
}

// 세로로 긴 상세 이미지를 통째로 보내면 AI가 줄여서 보느라 작은 글씨를 놓친다. 겹치게 잘라 보낸다.
async function imageParts({ url, src }) {
  const bitmap = await fetchImage([url, src]);
  const scale = Math.min(1, MAX_WIDTH / bitmap.width);
  const width = Math.round(bitmap.width * scale), height = Math.round(bitmap.height * scale);
  if (height > MAX_TILES * (TILE - OVERLAP)) throw new Error('이미지가 너무 길어 번역할 수 없어요.');
  const parts = [];
  for (let y = 0; ; y += TILE - OVERLAP) {
    const h = Math.min(TILE, height - y);
    const canvas = new OffscreenCanvas(width, h);
    const ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff';
    ctx.fillRect(0, 0, width, h);
    ctx.drawImage(bitmap, 0, y / scale, bitmap.width, h / scale, 0, 0, width, h);
    parts.push(await toBase64(await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.9 })));
    if (y + h >= height) break;
  }
  const size = { w: bitmap.width, h: bitmap.height };
  bitmap.close();
  // 조각 안의 위치(백분율)를 이미지 전체에서의 비율로 바꾼다.
  const place = ({ part, x, y, ...line }, base) => {
    const top = (base + part) * (TILE - OVERLAP);
    return x === undefined ? line : { ...line, x: x / 100, y: (top + (y / 100) * Math.min(TILE, height - top)) / height };
  };
  return { parts, size, place };
}

// 이미지마다 { lines } 또는 { error, fatal }을 돌려준다. fatal은 AI나 도우미 문제라 다음 이미지도 실패할 오류다.
async function translateBatch(images, engine, title, force) {
  const out = new Map(), jobs = [];
  async function finish(job) {
    const done = { lines: job.lines, ...job.size };
    out.set(job.url, done);
    await chrome.storage.local.set({ [cacheKey(job.url)]: done });
  }
  await Promise.all(images.map(async (image) => {
    try {
      const { parts, size, place } = await imageParts(image);
      const lines = [];
      for (let k = 0; k < parts.length; k += TILES_PER_CALL) jobs.push({ url: image.url, key: `part|${image.url}|${k}`, size, lines, place: (l) => place(l, k), parts: parts.slice(k, k + TILES_PER_CALL), last: k + TILES_PER_CALL >= parts.length });
    } catch (e) {
      out.set(image.url, { error: e.message });
    }
  }));
  // 아주 긴 이미지가 중간에 실패했으면 성공한 부분은 다시 보내지 않는다.
  const saved = force ? {} : await chrome.storage.session.get(jobs.map((j) => j.key));
  // 번역을 기다리는 동안 브라우저가 이 백그라운드 작업을 종료하지 않게 한다.
  const alive = setInterval(() => chrome.runtime.getPlatformInfo(), 20_000);
  try {
    while (jobs.length) {
      if (saved[jobs[0].key]) {
        const job = jobs.shift();
        job.lines.push(...saved[job.key]);
        if (job.last) await finish(job);
        continue;
      }
      const call = [jobs.shift()];
      let tiles = call[0].parts.length;
      while (jobs.length && !saved[jobs[0].key] && tiles + jobs[0].parts.length <= TILES_PER_CALL) { tiles += jobs[0].parts.length; call.push(jobs.shift()); }
      const { results } = await callHelper('/translate', { engine, title, images: call.map(({ parts }) => ({ parts })) });
      for (const [n, job] of call.entries()) {
        const lines = results[n].map(job.place);
        job.lines.push(...lines);
        if (job.last) await finish(job);
        else await chrome.storage.session.set({ [job.key]: lines });
      }
    }
  } catch (e) {
    for (const { url } of images) if (!out.has(url)) out.set(url, { error: e.message, fatal: true });
  } finally {
    clearInterval(alive);
  }
  return out;
}

const cacheKey = (url) => `v3|${url}`;
const inFlight = new Map(); // url -> 진행 중인 번역. 여러 탭에서 같은 이미지를 열어도 한 번만 부른다.

async function translate({ images, engine, title, force }) {
  const cached = force ? {} : await chrome.storage.local.get(images.map((i) => cacheKey(i.url)));
  // 위치 정보가 없던 예전 저장분도 다시 번역하지 않고 쓴다.
  if (!force) {
    const old = await chrome.storage.local.get(images.map((i) => `v2|${i.url}`));
    for (const { url } of images) if (!cached[cacheKey(url)] && old[`v2|${url}`]) cached[cacheKey(url)] = { lines: old[`v2|${url}`] };
  }
  const fresh = new Map(images.filter((i) => !cached[cacheKey(i.url)] && !inFlight.has(i.url)).map((i) => [i.url, i]));
  if (fresh.size) {
    const batch = translateBatch([...fresh.values()], engine, title, force);
    for (const url of fresh.keys()) inFlight.set(url, batch.then((out) => { inFlight.delete(url); return out.get(url); }));
  }
  return { results: await Promise.all(images.map((i) => cached[cacheKey(i.url)] ?? inFlight.get(i.url))) };
}

const textKey = (text) => `t1|${text}`;

// 전화번호, 주문번호, 송장번호 같은 긴 숫자는 AI에 보내지 않고 가렸다가 되돌린다.
// 전각 숫자, 점, 여러 종류의 하이픈, 보이지 않는 공백이 섞여도 찾는다.
const LONG_NUMBER = /\p{Nd}[\p{Nd}*＊.．()（）+_\/\s\-\u2010-\u2015\u2212\uff0d\u200b-\u200f\u2060\ufeff]{5,}\p{Nd}/gu;
function mask(text) {
  const hidden = [];
  return { hidden, masked: text.replace(LONG_NUMBER, (n) => (n.match(/\p{Nd}/gu).length < 7 ? n : `⟦${hidden.push(n)}⟧`)) };
}
const unmask = (ko, hidden) => ko.replace(/⟦(\d+)⟧/g, (all, n) => hidden[n - 1] ?? all);

const textInFlight = new Map(); // 글 -> 진행 중인 묶음

// keep이 false면(주문, 배송 페이지) 번역을 디스크에 남기지 않는다.
async function translatePageTexts({ texts, engine, title, keep }) {
  const cached = await chrome.storage.local.get(texts.map(textKey));
  // 다른 탭이 이미 보낸 글은 그 결과를 기다려 함께 쓴다.
  const shared = keep ? texts.filter((t) => !cached[textKey(t)] && textInFlight.has(t)) : [];
  const missing = texts.filter((t) => !cached[textKey(t)] && !shared.includes(t));
  const waits = shared.map((t) => textInFlight.get(t));
  if (missing.length) {
    let settle, fail;
    const batch = new Promise((ok, no) => { settle = ok; fail = no; });
    batch.catch(() => {});
    if (keep) for (const t of missing) textInFlight.set(t, batch);
    const masked = missing.map(mask);
    const alive = setInterval(() => chrome.runtime.getPlatformInfo(), 20_000);
    try {
      const { results } = await callHelper('/texts', { engine, title: keep ? title : '', texts: masked.map((m) => m.masked) });
      const fresh = Object.fromEntries(missing.map((t, i) => [textKey(t), unmask(results[i], masked[i].hidden)]));
      // 긴 숫자가 든 글은 주문번호일 수 있어 저장하지 않는다.
      const safe = missing.filter((_, i) => !masked[i].hidden.length).map(textKey);
      if (keep) await chrome.storage.local.set(Object.fromEntries(safe.map((k) => [k, fresh[k]])));
      Object.assign(cached, fresh);
      settle(fresh);
    } catch (e) {
      fail(e);
      throw e;
    } finally {
      clearInterval(alive);
      if (keep) for (const t of missing) textInFlight.delete(t);
    }
  }
  for (const fresh of await Promise.all(waits)) Object.assign(cached, fresh);
  return { results: texts.map((t) => cached[textKey(t)]) };
}

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  const job = msg.type === 'engines' ? callHelper('/engines') : msg.type === 'translate' ? translate(msg) : msg.type === 'texts' ? translatePageTexts(msg) : null;
  if (!job) return false;
  job.then(reply, (e) => reply({ error: e.message, offline: Boolean(e.offline) }));
  return true;
});
