// 타오바오 이미지 번역 도우미: 확장 프로그램이 보낸 이미지를 이 PC에 로그인된 AI CLI로 번역한다.
import http from 'node:http';
import { pathToFileURL } from 'node:url';
import { ENGINES, availableEngines, translate, translateTexts } from './engines.mjs';

export const PORT = Number(process.env.TIT_PORT) || 47831;
// manifest.json의 key로 고정된 확장 프로그램 ID. 다른 웹페이지나 확장 프로그램의 요청은 거절한다.
export const EXTENSION_ORIGIN = 'chrome-extension://oemigkmheoaiembegbdgjdeomhgpidke';
const MAX_BODY = 40 * 1024 * 1024;

function send(res, status, body) {
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Access-Control-Allow-Origin': EXTENSION_ORIGIN,
    'Access-Control-Allow-Headers': 'Content-Type',
  });
  res.end(JSON.stringify(body));
}

async function readJson(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY) throw new Error('이미지가 너무 큽니다.');
    chunks.push(chunk);
  }
  return JSON.parse(Buffer.concat(chunks).toString('utf8'));
}

function checkImages(images) {
  if (!Array.isArray(images) || images.length < 1 || images.length > 8) return false;
  return images.every((i) => Array.isArray(i?.parts) && i.parts.length >= 1 && i.parts.length <= 12 &&
    i.parts.every((p) => typeof p === 'string' && /^[A-Za-z0-9+/]+=*$/.test(p)));
}

function checkTexts(texts) {
  return Array.isArray(texts) && texts.length >= 1 && texts.length <= 100 && texts.every((t) => typeof t === 'string' && t.length <= 2000);
}

export const server = http.createServer(async (req, res) => {
  const hostOk = [`127.0.0.1:${PORT}`, `localhost:${PORT}`].includes(req.headers.host);
  if (!hostOk || req.headers.origin !== EXTENSION_ORIGIN) return send(res, 403, { error: '허용되지 않은 요청입니다.' });
  if (req.method === 'OPTIONS') return send(res, 200, {});
  if (req.method !== 'POST') return send(res, 405, { error: 'POST만 됩니다.' });
  try {
    if (req.url === '/engines') return send(res, 200, { engines: availableEngines() });
    if (req.url === '/quit') { send(res, 200, {}); return setTimeout(() => process.exit(0), 100); }
    if (!['/translate', '/texts'].includes(req.url)) return send(res, 404, { error: '없는 주소입니다.' });
    const { engine, title = '', images, texts } = await readJson(req);
    const forText = req.url === '/texts';
    if (!Object.hasOwn(ENGINES, engine) || !(forText ? checkTexts(texts) : checkImages(images))) return send(res, 400, { error: '요청 형식이 잘못됐습니다.' });
    const started = Date.now();
    // 브라우저는 30초 동안 응답이 없으면 요청을 끊는다. 먼저 응답을 열고 JSON 앞 공백으로 연결을 유지한다.
    res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Access-Control-Allow-Origin': EXTENSION_ORIGIN });
    res.write(' ');
    const alive = setInterval(() => res.write(' '), 10_000);
    try {
      const name = String(title).slice(0, 300);
      const results = forText ? await translateTexts(engine, texts, name) : await translate(engine, images.map((i) => i.parts), name);
      console.log(`[${new Date().toLocaleTimeString('ko-KR')}] ${ENGINES[engine].label}: ${forText ? `글 ${texts.length}개` : `이미지 ${images.length}장`}, ${Math.round((Date.now() - started) / 1000)}초`);
      res.end(JSON.stringify({ results }));
    } catch (e) {
      console.error('번역 실패:', e.message);
      res.end(JSON.stringify({ error: e.message }));
    } finally {
      clearInterval(alive);
    }
  } catch (e) {
    console.error('번역 실패:', e.message);
    send(res, 500, { error: e.message });
  }
});

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  server.on('error', (e) => {
    console.error(e.code === 'EADDRINUSE' ? '도우미가 이미 켜져 있습니다.' : e.message);
    process.exit(1);
  });
  server.listen(PORT, '127.0.0.1', () => {
    console.log('타오바오 이미지 번역 도우미가 켜졌습니다. 번역하는 동안 이 창을 닫지 마세요.');
    for (const e of availableEngines()) console.log(` - ${e.label}: ${e.installed ? '사용 가능' : '설치 안 됨'}`);
  });
}
