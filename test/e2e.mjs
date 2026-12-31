// 임시 프로필의 웨일에 확장 프로그램을 넣고, 가짜 티몰 주소에 실제 상품 이미지를 띄워 끝까지 돌려 본다.
// node test/e2e.mjs [claude|codex|gemini|fake] [브라우저 경로]   (openssl 필요)
// fake는 AI를 부르지 않고 누락, 중복 호출, 오류 처리를 확인한다.
import { execFileSync, spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import https from 'node:https';
import os from 'node:os';
import path from 'node:path';

const root = path.resolve(import.meta.dirname, '..');
const engine = process.argv[2] || 'claude';
const browserPath = process.argv[3] || 'C:/Program Files/Naver/Naver Whale/Application/whale.exe';
const PORT = 47832; // 평소 쓰는 도우미(47831)가 켜져 있어도 겹치지 않게 한다
const EXTENSION_ID = 'oemigkmheoaiembegbdgjdeomhgpidke';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'tit-e2e-'));
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
execFileSync('openssl', ['req', '-x509', '-newkey', 'rsa:2048', '-nodes', '-days', '1', '-subj', '/CN=localhost', '-keyout', `${tmp}/k.pem`, '-out', `${tmp}/c.pem`], { stdio: 'ignore' });

const pages = {
  1: ['tall.jpg_q50.jpg', '3.jpg', '7.jpg'],
  2: ['verytall.jpg', '3.jpg', '3.jpg', 'broken.jpg'],
  3: ['8.jpg'], 4: ['9.jpg'], 5: ['5.jpg'],
};
const textPage = `<nav><a href="#">我的淘宝</a></nav>
<h1 style="font-size:18px;height:26px;overflow:hidden;width:480px">【米哈游/崩坏3】POTEPOTTE-R系列 坐姿滴胶公仔盲盒</h1>
<div id="opt" style="display:flex;align-items:center;height:32px;overflow:hidden;white-space:nowrap;width:420px;border:1px solid #f50;cursor:pointer;user-select:none"><img width=20 height=20><span>单抽（随机1款）【预售，预计1月上旬入仓】</span></div>
<div id="dark" style="display:inline-block;background:#f50;color:#fff;padding:8px">立即购买</div>
<div>运费说明<p>不支持7天无理由退货退款</p>拍下后请联系客服补邮费</div>
<div id="addr">配送地址说明<textarea>秘密地址甲</textarea><a href="#">收件人张三</a><script>var x='脚本秘密'</script></div>
<div id="row" style="height:20px;overflow:hidden;width:600px"><div style="display:flex;align-items:center;height:20px"><div style="color:#f50"><span>可开专票</span></div><i style="width:1px;height:10px;background:#ccc;margin:0 9px"></i><div><span>超1千人加购</span></div></div></div>
<div id="way" style="position:relative;height:40px;width:500px"><div id="from" style="position:absolute;left:0;top:0">湖北武汉</div><div style="position:absolute;left:0;top:28px;width:500px;height:2px;background:#26f"></div></div>
<div id="swap">现货商品</div>
<div id="timer">距结束还剩 100 秒</div><div>已售 500+</div><div style="height:2500px"></div><div id="far">用户评价：很可爱，包装完好</div><script>let n=100;setInterval(()=>{timer.textContent='距结束还剩 '+(--n)+' 秒'},150)</script>`;
const shopHtml = `<form style="height:20px;overflow:hidden;margin:0"><input type="hidden" name="style"><input type="hidden" name="parentElement"><div>搜索本店</div></form><div id="banner" style="position:relative;width:100%;height:1800px;background:url(https://img.alicdn.com/shop.png) no-repeat center top"><a id="hot" href="#x" style="position:absolute;left:60px;top:100px;width:200px;height:200px"></a></div><div style="height:3000px"></div><div style="display:flex">${[1, 2, 3].map(() => '<img src="https://img.alicdn.com/7.jpg" width=260 height=250>').join('')}</div><div id="cart" style="position:fixed;right:0;top:0">收货地址北京</div><div id="late" style="width:790px;height:900px;background:url(https://img.alicdn.com/5.jpg) center/cover"></div>`;
const orderPage = `<div id="st">待收货</div><div id="tel">电话 010.1234.5678 ０１０１２３４５６７８ 010‑9876‑5432</div><div id="num">订单号 2839471029384756</div><div>您的包裹已到达集运仓库，请补差价</div>`;
const html = (id) => id === '8' ? `<!doctype html><meta charset=utf-8><title>스토어</title><body style="margin:0">${shopHtml}` : id === '6' || id === '7' ? `<!doctype html><meta charset=utf-8><title>测试</title>${id === '6' ? textPage : orderPage}` : `<!doctype html><meta charset=utf-8><title>【米哈游/崩坏3】POTEPOTTE-R系列 坐姿滴胶公仔盲盒</title>
<div style="height:3000px">top</div><div id="imageTextInfo-container" style="width:790px">
${pages[id].map((n) => `<img src="https://img.alicdn.com/${n}" style="width:100%">`).join('')}</div>`;
fs.cpSync(path.join(root, 'extension'), `${tmp}/extension`, { recursive: true });
fs.writeFileSync(`${tmp}/extension/background.js`, fs.readFileSync(`${tmp}/extension/background.js`, 'utf8').replace('127.0.0.1:47831', `127.0.0.1:${PORT}`));
const web = https.createServer({ key: fs.readFileSync(`${tmp}/k.pem`), cert: fs.readFileSync(`${tmp}/c.pem`) }, (req, res) => {
  // broken.jpg는 페이지에서는 보이지만 확장 프로그램이 받을 때는 실패한다.
  if (req.url === '/broken.jpg') {
    if (req.headers['sec-fetch-dest'] !== 'image') { res.statusCode = 404; return res.end(); }
    req.url = '/4.jpg'; res.setHeader('Cache-Control', 'no-store');
  }
  if (req.url === '/shop.png') req.url = '/10.jpg';
  const image = /^\/(verytall|tall|\d+)\.jpg/.exec(req.url);
  if (image) { res.setHeader('Content-Type', 'image/jpeg'); return res.end(fs.readFileSync(path.join(root, 'test-data', `${image[1]}.jpg`))); }
  res.setHeader('Content-Type', 'text/html'); res.end(html(new URL(req.url, 'https://x').searchParams.get('id') ?? 1));
}).listen(0, '127.0.0.1');
await new Promise((r) => web.once('listening', r));

let helper;
const fake = { calls: [], texts: [], delay: 0, reply: (parts) => ({ lines: [{ kind: 'text', zh: '中', ko: `조각${parts.length}` }] }) };
const startFake = () => {
  helper = http.createServer(async (req, res) => {
    let body = ''; for await (const d of req) body += d;
    if (req.url === '/engines') return res.end(JSON.stringify({ engines: [{ id: 'claude', label: 'Claude', installed: true }] }));
    const { images, texts } = JSON.parse(body);
    if (texts) { fake.texts.push(texts); await sleep(fake.textDelay ?? 0); return res.end(JSON.stringify({ results: texts.map((t) => `번역(${t})`) })); }
    fake.calls.push(images.map((i) => i.parts.length));
    await sleep(fake.delay);
    res.end(JSON.stringify(fake.error ? { error: fake.error } : { results: images.map((i) => fake.reply(i.parts).lines) }));
  }).listen(PORT, '127.0.0.1');
  helper.kill = () => { helper.closeAllConnections(); helper.close(); };
};
const startHelper = () => { helper = spawn(process.execPath, [path.join(root, 'helper/server.mjs')], { stdio: 'inherit', env: { ...process.env, TIT_PORT: PORT } }); };
const browser = spawn(browserPath, ['--headless=new', '--remote-debugging-port=0', `--user-data-dir=${tmp}/profile`, `--load-extension=${tmp}/extension`,
  '--disable-features=DisableLoadExtensionCommandLineSwitch', '--no-first-run', '--ignore-certificate-errors', '--window-size=1200,1400',
  `--host-resolver-rules=MAP detail.tmall.com 127.0.0.1:${web.address().port}, MAP mihoyo.tmall.com 127.0.0.1:${web.address().port}, MAP buyertrade.taobao.com 127.0.0.1:${web.address().port}, MAP img.alicdn.com 127.0.0.1:${web.address().port}`, 'about:blank'], { stdio: 'ignore' });

// 브라우저가 고른 빈 포트. 앞선 테스트의 브라우저에 잘못 붙지 않는다.
const debugPort = () => { try { return fs.readFileSync(`${tmp}/profile/DevToolsActivePort`, 'utf8').split('\n')[0]; } catch { return 1; } };
let closeBrowser = () => {};
let failed = 0;
const check = (name, ok, info = '') => { if (!ok) failed++; console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${info}`); };
try {
  let targets;
  for (let i = 0; i < 40 && !targets?.length; i++) { await sleep(500); targets = await fetch(`http://127.0.0.1:${debugPort()}/json`).then((r) => r.json()).catch(() => null); }
  const ws = new WebSocket(targets.find((t) => t.type === 'page').webSocketDebuggerUrl);
  await new Promise((r) => { ws.onopen = r; });
  let id = 0; const waiting = new Map(); let context;
  ws.onmessage = ({ data }) => {
    const m = JSON.parse(data);
    if (m.id) waiting.get(m.id)?.(m.result ?? m.error);
    if (m.method === 'Runtime.executionContextCreated' && m.params.context.origin === `chrome-extension://${EXTENSION_ID}`) context = m.params.context.id;
  };
  const cdp = (method, params = {}) => new Promise((r) => { waiting.set(++id, r); ws.send(JSON.stringify({ id, method, params })); });
  closeBrowser = () => Promise.race([cdp('Browser.close'), sleep(3000)]);
  await cdp('Runtime.enable'); await cdp('Page.enable');
  const open = async (item = 1, base = 'https://detail.tmall.com/item.htm') => { context = undefined; await cdp('Page.navigate', { url: `${base}?id=${item}` }); await sleep(3000); };
  const evaluate = async (expression) => (await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true })).result?.value;
  // 확장 프로그램 영역에서만 닫힌 shadow root를 볼 수 있다.
  const inside = async (expression) => (await cdp('Runtime.evaluate', { contextId: context, expression: `(() => { const root = (e) => chrome.dom.openOrClosedShadowRoot(e); const bar = () => root(document.querySelector('body > [data-tit]')); return ${expression}; })()`, awaitPromise: true, returnByValue: true }).then((r) => { if (r.exceptionDetails) console.log('EXC', r.exceptionDetails.exception?.description?.slice(0, 300)); return r; })).result?.value;
  const bar = () => inside(`bar().querySelector('.s').textContent`);
  const down = async () => { await evaluate('window.scrollTo(0, 2800)'); await sleep(300); await evaluate('window.scrollTo(0, document.body.scrollHeight)'); };
  // 사람이 하는 것과 같은 진짜 마우스 입력
  const mouse = async (x, y, click) => { for (const type of click ? ['mouseMoved', 'mousePressed', 'mouseReleased'] : ['mouseMoved']) await cdp('Input.dispatchMouseEvent', { type, x, y, button: type === 'mouseMoved' ? 'none' : 'left', clickCount: click ? 1 : 0 }); };
  const press = async (label) => { const p = await inside(`(() => { const b = [...bar().querySelectorAll('button')].find((b) => b.textContent === '${label}' && b.offsetWidth); const r = b.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]; })()`); await mouse(...p, true); };
  const lines = () => inside("[...document.querySelectorAll('[data-tit]')].filter((b) => b.parentElement !== document.body).map((b) => root(b).querySelector('span')?.textContent).filter(Boolean)");
  const panels = () => inside(`[...document.querySelectorAll('#imageTextInfo-container .notranslate')].map(b => root(b).querySelector('.p').innerText)`);
  const until = async (test, ms) => { const end = Date.now() + ms; while (Date.now() < end) { if (await test()) return true; await sleep(500); } return false; };
  const shot = async (name) => { const s = await cdp('Page.captureScreenshot', { captureBeyondViewport: true, clip: { x: 0, y: 0, width: 1000, height: await evaluate('document.body.scrollHeight'), scale: 0.6 } }); fs.writeFileSync(path.join(root, 'test-data', name), Buffer.from(s.data, 'base64')); };

  const view = async (name) => { const s = await cdp('Page.captureScreenshot'); fs.writeFileSync(path.join(root, 'test-data', name), Buffer.from(s.data, 'base64')); }; // 지금 보이는 화면

  await open();
  check('확장 프로그램이 붙음', Boolean(await bar()), await bar());
  check('도우미가 꺼지면 안내', /start\.bat/.test(await bar() ?? ''));
  if (engine === 'fake') {
    startFake();
    fake.delay = 1500;
    await open(2);
    check('페이지 스크립트는 조작부에 접근 못 함', await evaluate("document.querySelector('body > .notranslate').shadowRoot === null"));
    await inside("bar().querySelector('input').click()"); // 합성 클릭
    check('합성 이벤트로 설정이 바뀌지 않음', await inside("chrome.storage.local.get('settings').then((s) => !s.settings)"));
    await inside("chrome.storage.local.set({ settings: { place: 'below' } })"); await open(2);
    await down();
    await until(async () => /^3\/4장$/.test(await bar() ?? ''), 30000);
    const texts = await panels();
    console.log(await bar(), JSON.stringify(texts), JSON.stringify(fake.calls));
    const tiles = fake.calls.flat().reduce((a, b) => a + b, 0);
    check('아주 긴 이미지도 끝까지 보냄', texts[0].includes('조각12') && texts[0].includes('조각3'), `조각 ${tiles}개`);
    check('같은 이미지는 한 번만 보냄', tiles === 16);
    check('못 받은 이미지만 오류', /404/.test(texts[3]) && texts.slice(0, 3).every((t) => t.includes('조각')));
    const before = fake.calls.length;
    await evaluate("document.querySelector('#imageTextInfo-container .notranslate').remove()"); await sleep(1000);
    check('지워진 번역을 되살림', (await panels()).length === 4 && fake.calls.length === before);

    fake.delay = 4000;
    await open(3); await down(); await sleep(1500);
    await evaluate("document.querySelector('#imageTextInfo-container img').src = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='"); await sleep(5000);
    check('바뀐 이미지에 옛 번역이 안 붙음', (await panels()).length === 0 && /^0\/0장$/.test(await bar()), await bar());

    fake.delay = 0; fake.reply = () => ({ lines: [] });
    await open(5); await down();
    await until(async () => /^1\/1장$/.test(await bar() ?? ''), 8000);
    check('빈 결과도 표시하고 다시 번역 가능', /옮길 중국어가 없어요.*다시 번역/.test((await panels())[0] ?? ''));

    fake.error = '사용 한도 초과'; fake.calls.length = 0;
    await open(4); await down(); await sleep(3000); await view('ui-error.png');
    check('AI 오류면 알리고 멈춤', /한도/.test(await bar()) && fake.calls.length === 1, await bar());
    fake.error = '';
    await inside("chrome.storage.local.set({ settings: { place: 'side' } })");
    await open(1); await evaluate("document.querySelector('#imageTextInfo-container').scrollIntoView()");
    fake.reply = (parts) => ({ lines: [{ kind: 'title', zh: '中', ko: `조각${parts.length}` }, ...Array.from({ length: 40 }, (_, i) => ({ kind: i % 4 ? 'text' : 'warning', zh: '不支持7天无理由退换货', ko: `${i + 1}번째 줄. 낱개 랜덤 박스는 종류를 고를 수 없고, 7일 단순 변심 반품이 안 됩니다.`, x: 50, y: i * 2, part: 0 }))] });
    await until(async () => /^[1-3]\/3장$/.test(await bar() ?? ''), 8000);
    await mouse(400, 500); await sleep(300);
    const sideText = () => inside("[...document.querySelectorAll('body > [data-tit]')].map((b) => root(b).querySelector('.p')?.innerText).filter(Boolean).join()");
    check('이미지에 마우스를 올리면 옆에 번역', /조각3/.test(await sideText()), JSON.stringify(await sideText()));
    await mouse(1000, 480); await sleep(600);
    const pinAt = await inside("(() => { const b = [...document.querySelectorAll('body > [data-tit]')].map((b) => root(b).querySelector('.head button')).find(Boolean).getBoundingClientRect(); return [b.x + b.width / 2, b.y + b.height / 2]; })()");
    await mouse(...pinAt, true); await mouse(5, 5); await sleep(700); await view('ui-item.png');
    check('고정하면 마우스를 치워도 남음', /조각3/.test(await sideText()));
    const size = (width, height) => cdp('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile: false });
    const full = await evaluate('[innerWidth, innerHeight]');
    await size(390, 580); await sleep(400); await view('ui-small.png');
    check('작은 창에서도 번역창이 막대에 안 가림', await inside("[...document.querySelectorAll('body > [data-tit]')].find((b) => root(b).querySelector('.head')).getBoundingClientRect().bottom <= bar().querySelector('.main').getBoundingClientRect().top"));
    await size(...full); await sleep(400);
    await mouse(...pinAt, true); await sleep(200);
    check('번역으로 마우스를 옮겨도 유지', /조각3/.test(await sideText()));
    await evaluate("document.body.insertAdjacentHTML('beforeend', '<button id=buy style=\"position:fixed;left:300px;top:300px;width:200px;height:80px;z-index:9\" onclick=\"window.bought=1\">购买</button>')");
    await mouse(5, 5); await sleep(600); await mouse(400, 340); await sleep(400);
    check('이미지를 덮은 구매 버튼에는 안 띄움', !(await sideText()));
    await mouse(400, 340, true); check('구매 버튼이 눌림', await evaluate('window.bought === 1'));
    await evaluate('buy.remove()'); await mouse(400, 500); await sleep(400);
    await evaluate("[...document.querySelectorAll('#imageTextInfo-container img')].forEach((i) => { i.src = 'data:image/gif;base64,R0lGODlhAQABAAAAACH5BAEKAAEALAAAAAABAAEAAAICTAEAOw=='; })"); await sleep(900);
    check('이미지가 바뀌면 옆 번역도 닫힘', !(await sideText()));
    await mouse(5, 5); await sleep(600);
    check('마우스를 치우면 사라짐', !(await sideText()));

    await open(6); await until(async () => (await lines()).length >= 7, 8000); await sleep(2500);
    const got = await lines();
    console.log(JSON.stringify(got));
    for (const t of ['坐姿滴胶公仔盲盒', '单抽', '立即购买', '运费说明', '不支持7天', '补邮费', '已售']) check(`글자 번역: ${t}`, got.filter((g) => g.includes(t)).length === 1);
    check('메뉴와 먼 글은 자동 번역 안 함', !got.some((g) => /我的淘宝|用户评价/.test(g)));
    check('계속 바뀌는 글자로 한도를 쓰지 않음', fake.texts.flat().filter((t) => t.includes('还剩')).length <= 4, `${fake.texts.flat().filter((t) => t.includes('还剩')).length}번`);
    check('원문이 남아 있음', await evaluate("document.querySelector('h1').textContent.trim() === '【米哈游/崩坏3】POTEPOTTE-R系列 坐姿滴胶公仔盲盒'"));
    check('옵션 칸에서 번역이 안 잘림', await evaluate("[document.querySelector('h1'), opt].every((e) => e.scrollHeight <= e.clientHeight + 2)"));
    const tight = await evaluate("(() => { const c = row.getBoundingClientRect(); const r = document.createRange(); return [...row.querySelectorAll('span')].every((s) => { r.selectNodeContents(s.parentElement); const b = r.getBoundingClientRect(); return b.height > 25 && b.top >= c.top - 1 && b.bottom <= c.bottom + 1; }); })()");
    check('가운데 정렬된 좁은 줄도 위아래가 안 잘림', tight);
    check('선과 겹치는 글은 점선으로', await evaluate("!from.querySelector('[data-tit]') && from.style.textDecoration.includes('dotted')"));
    const f = await evaluate("(() => { const r = from.getBoundingClientRect(); return [r.x + 10, r.y + 8]; })()"); await mouse(...f); await sleep(300);
    const tips = () => inside("[...document.querySelectorAll('body > [data-tit]')].map((b) => root(b)).filter((r) => !r.querySelector('.b, .p')).map((r) => r.querySelector('span')?.textContent).join()");
    check('점선 글에 마우스를 올리면 번역', (await tips()).includes('湖北武汉'), await tips());
    await shot('text.png'); await mouse(900, 700); await sleep(500);
    check('마우스를 치우면 풍선이 사라짐', !(await tips()));
    check('입력칸, 링크, 스크립트의 글은 보내지 않음', fake.texts.flat().some((t) => t === '配送地址说明') && !/秘密|张三/.test(JSON.stringify(fake.texts)));
    await evaluate("swap.firstChild.data = 'A'"); await sleep(900);
    check('원문이 바뀌면 옛 번역을 지움', !(await lines()).some((g) => g.includes('现货商品')));
    await evaluate("far.scrollIntoView()");
    check('카운트다운이 돌아도 내리면 자동 번역', await until(async () => (await lines()).some((g) => g.includes('用户评价')), 5000));
    await evaluate("window.scrollTo(0, 0)");
    const tick = () => evaluate("[opt.style.height, opt.style.userSelect, document.querySelector('h1').style.height].join()");
    const styled = await tick();
    await press('설정'); await view('ui-settings.png');
    check('설정 옆 빈 곳의 클릭을 안 막음', await evaluate("document.elementFromPoint(420, innerHeight - 150)?.dataset.tit === undefined"));
    await size(320, 256); await sleep(400);
    check('아주 작은 창에서도 설정이 화면 안에 있음', await inside("bar().querySelector('.more').getBoundingClientRect().top >= 0 && bar().querySelector('.more').clientHeight >= 40"));
    await size(...full); await sleep(400);
    await inside("(() => { const t = [...bar().querySelectorAll('label')].find((l) => l.textContent.includes('상품 글자')).getBoundingClientRect(); return [t.x + t.width - 5, t.y + t.height / 2]; })()").then((p) => mouse(...p, true)); await sleep(600);
    check('끄면 원래 모양으로 돌아감', (await tick()) === '32px,none,26px' && (await evaluate("row.style.height + from.style.textDecoration")) === '20px' && (await lines()).length === 0, `${styled} → ${await tick()}`);
    await press('페이지 전체 번역'); await until(async () => (await lines()).some((g) => g.includes('我的淘宝')), 8000);
    check('전체 번역 버튼은 메뉴와 먼 글까지', (await lines()).some((g) => g.includes('用户评价')) && (await lines()).some((g) => g.includes('我的淘宝')));

    // 스토어 배너
    fake.calls.length = 0;
    fake.reply = () => ({ lines: [{ kind: 'title', zh: '甲', ko: '왼쪽 위', x: 10, y: 10, part: 0 }, { kind: 'warning', zh: '乙', ko: '오른쪽 아래', x: 90, y: 90, part: 0 }] });
    await open(8, 'https://mihoyo.tmall.com/p/rd493013.htm');
    check('스토어는 누르기 전에 보내지 않음', fake.calls.length === 0);
    await press('페이지 전체 번역');
    check('이름이 style인 입력칸이 있어도 번역 자리를 만듦', await until(() => evaluate("document.querySelector('form').getBoundingClientRect().height > 30"), 5000));
    check('배경 그림 배너도 번역', await until(async () => /^1\/2장$/.test(await bar() ?? ''), 8000), await bar());
    const at = await evaluate("(() => { const w = document.documentElement.clientWidth; return [w / 2 - 282 + 56, w / 2 + 282 - 56]; })()");
    await mouse(at[0], 110); await sleep(400);
    check('투명한 링크 위에서도 가리킨 곳의 번역', /왼쪽 위/.test(await sideText()) && !/오른쪽/.test(await sideText()), JSON.stringify(await sideText()));
    await mouse(at[1], 560); await sleep(400); await view('ui-banner.png');
    check('마우스를 옮기면 번역도 바뀜', /오른쪽 아래/.test(await sideText()) && !/왼쪽/.test(await sideText()), JSON.stringify(await sideText()));
    await press('배너 번역 목록'); await mouse(5, 1200); await sleep(700); await view('ui-list.png');
    check('목록은 마우스를 치워도 남음', /왼쪽 위[^]*오른쪽 아래/.test(await sideText()));
    check('떠 있는 장바구니의 글은 보내지 않음', !JSON.stringify(fake.texts).includes('收货地址北京'));
    fake.reply = () => ({ lines: [{ kind: 'title', zh: '丙', ko: '새 배너', x: 10, y: 10, part: 0 }] });
    await evaluate("banner.style.backgroundImage = 'url(https://img.alicdn.com/4.jpg)'"); await until(async () => fake.calls.length === 2, 8000); await sleep(800);
    await mouse(5, 1300); await inside("0"); await sleep(500);
    await evaluate("late.scrollIntoView()");
    check('회전 배너와 작은 상품 사진', fake.calls.length <= 3, JSON.stringify(fake.calls));
    check('내리면 다음 배너도 번역', await until(async () => /^2\/2장$/.test(await bar() ?? ''), 8000), await bar());

    fake.texts.length = 0;
    await open(7, 'https://buyertrade.taobao.com/trade/list.htm');
    check('주문 페이지는 누르기 전에 보내지 않음', fake.texts.length === 0);
    await press('페이지 전체 번역'); await sleep(800); await view('ui-ask.png');
    check('보내기 전에 한 번 더 물음', fake.texts.length === 0);
    await press('번역'); await until(async () => (await lines()).length === 4, 8000);
    console.log(JSON.stringify(await lines()), JSON.stringify(fake.texts));
    check('주문 페이지 번역', (await lines()).length === 4);
    check('주문번호는 가리고 보내고 화면에는 되돌림', !JSON.stringify(fake.texts).includes('2839471029384756') && (await lines()).some((g) => g.includes('2839471029384756')));
    check('여러 모양의 전화번호도 가림', !/1234|１２３４|9876/.test(JSON.stringify(fake.texts)), fake.texts.flat().find((t) => t.includes('电话')));
    await evaluate("st.firstChild.data = '已取消'"); await sleep(900);
    check('주문 상태가 바뀌면 옛 번역을 지움', !(await lines()).some((g) => g.includes('待收货')) && !fake.texts.flat().includes('已取消'));
    fake.texts.length = 0;
    await open(7, 'https://buyertrade.taobao.com/trade/item.htm');
    check('이름이 비슷한 주문 주소도 자동 전송 안 함', fake.texts.length === 0);
    fake.calls.length = 0;
    await open(4); await evaluate("document.querySelector('#imageTextInfo-container').scrollIntoView()"); await sleep(400); await evaluate("history.pushState({}, '', '/trade/confirm.htm')"); await sleep(1800);
    const sentImages = fake.calls.length;
    check('이미지 대기 중 주문 화면으로 바뀌어도 안 보냄', sentImages === 0, `${sentImages}번`);
    await open(6); await sleep(1500); fake.texts.length = 0;
    await evaluate("history.pushState({}, '', '/trade/confirm.htm'); document.body.insertAdjacentHTML('afterbegin', '<div>收货地址北京市某路</div>')"); await sleep(1800);
    check('상품에서 주문 화면으로 바뀌면 멈춤', fake.texts.length === 0 && (await lines()).length === 0);
    check('주문 내용은 저장하지 않음', await inside("chrome.storage.local.get().then((s) => !Object.keys(s).some((k) => k.includes('订单号')))"));
  } else {
    startHelper(); await sleep(1500);
    await open();
    await inside(`chrome.storage.local.set({ settings: { auto: true, place: 'below', engine: '${engine}' } })`);
    await open();
    check('고른 AI가 유지됨', await inside("bar().querySelector('select[title^=번역할]').value") === engine);
    const t0 = Date.now();
    await down();
    check('모두 번역됨', await until(async () => /^3\/3장$/.test(await bar() ?? ''), 240000), `${await bar()} ${Math.round((Date.now() - t0) / 1000)}초`);
    const texts = await panels();
    console.log(texts.join('\n-----\n'));
    const all = texts.join('\n');
    for (const word of ['6.9~8.1cm', '1/8', '15세', '7일', '엘리시아', '키아나']) check(`내용에 "${word}"`, all.includes(word));
    await shot('result.png');
    await open(6);
    check('글자 번역', await until(async () => (await lines()).length >= 7, 90000)); await sleep(1500);
    console.log((await lines()).join('\n'));
    await shot(`text-${engine}.png`);
    await open(1);
    await open(); await evaluate('window.scrollTo(0, document.body.scrollHeight)');
    check('다시 열면 저장된 번역 사용', await until(async () => /^3\/3장$/.test(await bar() ?? ''), 5000), await bar());
    const blocked = await fetch(`http://127.0.0.1:${PORT}/engines`, { method: 'POST', headers: { Origin: 'https://evil.example' } });
    check('다른 사이트 요청 거절', blocked.status === 403);
  }
} catch (e) { failed++; console.error(e); } finally {
  helper?.kill();
  await closeBrowser();
  spawnSync('taskkill', ['/PID', String(browser.pid), '/T', '/F'], { stdio: 'ignore' });
  web.closeAllConnections(); web.close(); await sleep(1500);
  try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5 }); } catch {}
}
console.log(failed ? `${failed}개 실패` : '모두 통과');
process.exit(failed ? 1 : 0);
