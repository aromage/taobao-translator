(() => {
  // 상세 이미지가 들어 있는 영역. 페이지 개편으로 번역이 안 붙으면 여기를 먼저 확인한다.
  const AREAS = ['#imageTextInfo-container', '#description', '#J_DivItemDesc', '.desc-root'];
  const BATCH = 3, PARALLEL = 2;

  // 자동 번역은 상품 페이지에서만 한다. 주소가 새로고침 없이 바뀔 수 있어 매번 확인한다.
  const itemPage = () => (/^(?:chaoshi\.)?detail\.tmall\.(?:com|hk)$|^item\.taobao\.com$/.test(location.hostname) && /^\/(?:hk\/)?item\.htm$/.test(location.pathname))
    || (location.hostname === 'world.taobao.com' && location.pathname.startsWith('/item/'));
  // 스토어 페이지(배너 위주, 개인정보 없음). 주문, 장바구니처럼 개인정보가 있는 곳은 여기에 넣지 않는다.
  const PRIVATE = /^(?:buyertrade|trade|cart|order|buy|member|vip|refund|login|pass|i|rate|pay|address|wuliu|www|world|list|s|pages|member1|my|vipc?)\./;
  const shopPage = () => !itemPage() && !PRIVATE.test(location.hostname)
    && (/^[\w-]+\.(?:world\.)?tmall\.(?:com|hk)$/.test(location.hostname) || /^shop\d+\.(?:world\.)?taobao\.com$/.test(location.hostname))
    && /^\/(?:$|index\.htm|search\.htm|category[\w-]*\.htm|shop\/view_shop\.htm|p\/[\w-]+\.htm)/.test(location.pathname);
  let bannerPath = ''; // 사용자가 번역을 누른 스토어 페이지. 내리는 대로 이어서 번역한다.
  const bannerOn = () => shopPage() && bannerPath === location.pathname;
  const autoImage = () => (itemPage() ? settings.auto : bannerOn());
  let agreed = ''; // 사용자가 전송을 확인한 상품 외 페이지
  const mayText = () => itemPage() || bannerOn() || agreed === location.pathname;
  // auto: 이미지 자동 번역, text: 상품 글자 자동 번역, place: 이미지 번역 위치(side 옆, below 아래)
  const settings = { auto: true, text: true, place: 'side', engine: '' };
  const items = new Map(); // img -> { url, state: idle|queued|busy|done|error, lines, panel }
  let running = 0, halted = '', ready = false, seenArea = false, area = null;

  const el = (tag, props = {}, ...children) => {
    const node = Object.assign(document.createElement(tag), props);
    node.append(...children);
    return node;
  };

  // 페이지 스크립트가 버튼을 대신 눌러 AI 한도를 쓰지 못하게, 사람이 직접 한 조작만 받는다.
  const byUser = (fn) => (e) => { if (e.isTrusted) fn(e); };

  // 페이지 스타일과 브라우저 자동 번역이 섞이지 않게 분리한다.
  function host(css) {
    const box = el('div', { translate: false, className: 'notranslate' });
    box.dataset.tit = '';
    const root = box.attachShadow({ mode: 'closed' });
    root.append(el('style', { textContent: css }));
    return { box, root };
  }

  /* ---------- 이미지 아래 번역 ---------- */
  // 스토어 배너를 닮은 안내창: 크림색 바탕, 남색 테두리, 안쪽 금색 선.
  const FONT = '"Malgun Gothic", system-ui, sans-serif';
  const FRAME = 'color-scheme: light; background: #fffcf3; border: 2px solid #8ea6dc; outline: 1px solid #d9c48d; outline-offset: -6px; border-radius: 12px; box-sizing: border-box;';
  const BUTTON_CSS = `
    button { all: unset; box-sizing: border-box; cursor: pointer; white-space: nowrap; font: 13px/1.5 ${FONT}; color: #6b5320; background: #f6e9c6; border: 1px solid #d9c48d; border-radius: 99px; padding: 3px 12px; }
    button:hover { background: #efdca6; }
    button:focus-visible { outline: 2px solid #5f7fc4; outline-offset: 2px; }`;
  const PANEL_CSS = `
    :host { all: initial; display: block; }
    .p { ${FRAME} font: 15px/1.6 ${FONT}; color: #3e4a63; margin: 6px 0 14px; padding: 18px 20px; text-align: left; word-break: keep-all; overflow-wrap: anywhere; }
    .p.wait { color: #66708a; font-size: 13px; }
    .p.error { color: #a3271c; font-size: 13px; }
    p { margin: 0 0 8px; } p:last-of-type { margin: 0; }
    .title { font-weight: 700; font-size: 17px; color: #46597f; }
    .title::after { content: " ✦"; color: #cfae5c; }
    .warning { color: #9a3b1f; }
    .warning::before { content: "✦ "; color: #cfae5c; }
    .now { background: #e6ecfb; border-radius: 4px; box-shadow: 0 0 0 4px #e6ecfb; }
    .head { position: sticky; top: 0; display: flex; align-items: center; gap: 8px; background: linear-gradient(#d9c48d, #d9c48d) 0 3px / 100% 1px no-repeat #fffcf3; /* 창의 안쪽 금색 선을 가리지 않게 이어 그린다 */
            border-bottom: 1px solid #e2d3a8; margin: -18px 0 12px; padding: 14px 0 8px; }
    .head b { flex: 1; font-size: 14px; color: #5b6f9f; }
    small { display: none; color: #6f7890; font-size: 12px; }
    .zh small { display: block; }
    .tools { margin-top: 14px; display: flex; gap: 8px; }
    .bubble { padding: 12px 18px; }${BUTTON_CSS}`;

  function card(img, item) {
    const p = el('div', { className: 'p' });
    const again = () => el('button', { textContent: '다시 번역', onclick: byUser(() => enqueue(img, item, true)) });
    if (item.state === 'done' && !item.lines.length) {
      p.classList.add('wait');
      p.append('옮길 중국어가 없어요. ', again());
    } else if (item.state === 'done') {
      for (const l of item.lines) p.append(el('p', { className: l.kind }, l.ko, el('small', { textContent: l.zh })));
      p.append(el('div', { className: 'tools' },
        el('button', { textContent: '원문 보기', onclick: (e) => { e.target.textContent = p.classList.toggle('zh') ? '원문 숨기기' : '원문 보기'; } }),
        again()));
    } else if (item.state === 'error') {
      p.classList.add('error');
      p.append(`번역하지 못했어요: ${item.error} `, el('button', { textContent: '다시 시도', onclick: byUser(() => (halted ? resume() : enqueue(img, item))) }));
    } else {
      p.classList.add('wait');
      p.append(item.state === 'busy' ? '번역 중…' : '번역 대기 중');
    }
    return p;
  }

  function render(img, item) {
    item.panel?.remove();
    item.panel = null;
    if (side.img === img) showSide(img);
    if (item.state === 'idle') return;
    if (settings.place === 'side' || img.tagName !== 'IMG') return badge(img, item);
    const { box, root } = host(PANEL_CSS);
    root.append(card(img, item));
    img.after(box);
    item.panel = box;
  }

  // 옆에 띄우는 방식에서는 주의사항이 있는 이미지에만 작은 표시를 단다.
  function badge(img, item) {
    if (img.tagName !== 'IMG' || item.state !== 'done' || !item.lines.some((l) => l.kind === 'warning')) return;
    const { box, root } = host(`:host { all: initial; display: block; position: relative; height: 0; z-index: 1; pointer-events: none; }
      span { position: absolute; left: 8px; top: 8px; white-space: nowrap; font: 700 13px/1 ${FONT}; color: #9a3b1f; background: #fffcf3; border: 2px solid #d9a441; border-radius: 99px; padding: 6px 12px; box-shadow: 0 2px 8px #0003; }`);
    root.append(el('span', { textContent: '✦ 주의사항 있음' }));
    img.before(box);
    item.panel = box;
  }

  /* ---------- 이미지 옆 번역: 마우스를 올린 동안, 또는 고정한 동안 ---------- */
  const side = { ...host(PANEL_CSS + `
    :host { ${FRAME} position: fixed; z-index: 2147483646; overflow: auto; overscroll-behavior: contain; box-shadow: 0 6px 24px #26345a40; scrollbar-width: thin; scrollbar-color: #d9c48d transparent; }
    .p { margin: 0; border: 0; outline: 0; }`), img: null, timer: 0, y: 0, x: 0, pinned: false };

  function showSide(img, x, y) {
    const item = items.get(img);
    clearTimeout(side.timer);
    // 그림만 있는 이미지에는 빈 창을 띄우지 않는다.
    if (!item || item.state === 'idle' || (item.state === 'done' && !item.lines.length) || (settings.place !== 'side' && img.tagName === 'IMG' && !bannerOn())) return hideSide();
    side.box.style.display = 'block';
    side.img = img;
    side.x = x ?? side.x;
    side.y = y ?? side.y;
    side.root.querySelector('.p')?.remove();
    // 배너에 큰 창을 띄우면 다른 상품과 링크를 가린다. 가리킨 곳의 글만, 클릭을 막지 않게 띄운다.
    side.bubble = bannerOn() && !side.pinned;
    side.box.style.pointerEvents = side.bubble ? 'none' : 'auto';
    if (side.bubble) {
      if (item.state !== 'done') return side.box.remove();
      side.root.append(el('div', { className: 'p zh bubble' }));
      Object.assign(side.box.style, { width: 'max-content', maxWidth: '340px', maxHeight: 'none' });
      if (!side.box.isConnected) document.body.append(side.box);
      return pointAt(side.x, side.y);
    }
    side.box.style.maxWidth = 'none';
    const p = card(img, item);
    const pin = el('button', { textContent: side.pinned ? '고정 해제' : '고정', onclick: byUser(() => {
      side.pinned = !side.pinned;
      pin.textContent = side.pinned ? '고정 해제' : '고정';
    }) });
    p.prepend(el('div', { className: 'head' }, el('b', { textContent: bannerOn() ? '배너 번역' : '이미지 번역' }), pin, el('button', { textContent: '✕ 닫기', onclick: byUser(() => { closed = img; hideSide(); }) })));
    side.root.append(p);
    if (!side.box.isConnected) document.body.append(side.box);
    placeSide();
    pointAt(side.x, side.y);
  }

  // 이미지 오른쪽에 자리가 있으면 옆에, 없으면 화면 오른쪽 끝에 붙인다. 높이는 마우스에 맞추되 조작 막대에 가리지 않게 한다.
  function placeSide() {
    const r = side.img.getBoundingClientRect(), screen = document.documentElement.clientWidth || innerWidth, width = Math.min(440, screen - 24);
    const floor = main.getBoundingClientRect().top - 10, ceiling = Math.max(8, Math.min(80, floor - 300));
    Object.assign(side.box.style, { left: `${Math.min(r.right + 8, screen - width - 12)}px`, width: `${width}px`, maxHeight: `${Math.max(100, floor - ceiling)}px` });
    side.box.style.top = `${Math.max(ceiling, Math.min(side.y - 60, floor - side.box.offsetHeight))}px`;
  }
  addEventListener('resize', () => { if (side.img && !side.bubble) placeSide(); });

  let closed = null; // 닫기를 누른 이미지. 마우스가 벗어났다 돌아오면 다시 띄운다.
  function hideSide() {
    side.img = null;
    side.pinned = false;
    side.box.remove();
  }

  // 그림이 실제로 그려진 위치. 배경 그림은 칸보다 크거나 가운데만 보일 수 있다.
  function drawnRect(node, item) {
    const r = node.getBoundingClientRect();
    if (node.tagName === 'IMG' || !item.w) return r;
    const s = getComputedStyle(node), size = s.backgroundSize.split(',')[0].trim();
    let width = item.w, height = item.h;
    const px = (v, total) => (v.endsWith('%') ? (parseFloat(v) / 100) * total : parseFloat(v));
    if (size === 'cover' || size === 'contain') {
      const k = Math[size === 'cover' ? 'max' : 'min'](r.width / width, r.height / height);
      width *= k; height *= k;
    } else {
      const [a, b = 'auto'] = size.split(' ');
      const w = a === 'auto' ? 0 : px(a, r.width), h = b === 'auto' ? 0 : px(b, r.height);
      if (w || h) [width, height] = [w || (width * h) / height, h || (height * w) / width];
    }
    const [x = '0%', y = '0%'] = s.backgroundPosition.split(',')[0].trim().split(' ');
    const at = (v, free) => (v.endsWith('%') ? (parseFloat(v) / 100) * free : parseFloat(v)) || 0;
    return { left: r.left + at(x, r.width - width), top: r.top + at(y, r.height - height), width, height };
  }

  // 마우스가 가리키는 곳에서 가장 가까운 글을 강조한다. 상품이 많은 배너에서 무엇을 보는지 알 수 있게.
  function pointAt(x, y) {
    const item = items.get(side.img);
    if (item?.state !== 'done') return;
    const r = drawnRect(side.img, item), rows = [...side.root.querySelectorAll('.p > p')];
    if (side.bubble) return bubbleAt(x, y, item, r);
    let best = null, least = 260;
    item.lines.forEach((l, i) => {
      if (l.x === undefined) return;
      const d = Math.hypot((r.left + l.x * r.width - x) * 0.7, r.top + l.y * r.height - y);
      if (d < least) { least = d; best = rows[i]; }
    });
    if (best?.classList.contains('now')) return;
    for (const row of rows) row.classList.toggle('now', row === best);
    if (best && side.box.scrollHeight > side.box.clientHeight) side.box.scrollTop = best.offsetTop - side.box.clientHeight / 3;
  }

  function bubbleAt(x, y, item, r) {
    const nearby = item.lines.filter((l) => l.x !== undefined)
      .map((l) => ({ l, d: Math.hypot((r.left + l.x * r.width - x) * 0.7, r.top + l.y * r.height - y) }))
      .sort((a, b) => a.d - b.d).filter(({ d }, i) => d < (i ? 90 : 260)).slice(0, 3).map(({ l }) => l);
    side.box.style.display = nearby.length ? 'block' : 'none';
    const p = side.root.querySelector('.p'), key = nearby.map((l) => l.zh).join('|');
    if (p.dataset.key !== key) {
      p.dataset.key = key;
      p.replaceChildren(...nearby.map((l) => el('p', { className: l.kind }, l.ko, el('small', { textContent: l.zh }))));
    }
    const w = side.box.offsetWidth, h = side.box.offsetHeight;
    side.box.style.left = `${x + 20 + w > innerWidth ? x - w - 20 : x + 20}px`;
    side.box.style.top = `${y + 20 + h > innerHeight ? y - h - 20 : y + 20}px`;
  }

  // 지금 화면에 가장 크게 보이는 배너의 번역을 모두 펼친다. 원문을 복사하거나 천천히 읽을 때 쓴다.
  function showList() {
    const seen = (n) => { const r = n.getBoundingClientRect(); return Math.min(r.bottom, innerHeight) - Math.max(r.top, 0); };
    const [img] = [...items].filter(([n, i]) => i.state === 'done' && i.lines.length && seen(n) > 0).sort((a, b) => seen(b[0]) - seen(a[0]))[0] ?? [];
    if (!img) return;
    side.pinned = true;
    side.box.style.display = 'block';
    showSide(img, innerWidth, 140);
  }

  // 상세 이미지 영역이나 스토어 배너 위인지 본다. 떠 있는 구매 버튼이나 메뉴가 덮고 있으면 띄우지 않는다.
  function pictureAt(e) {
    const img = findPicture(e), item = items.get(img);
    // 회전 배너처럼 그림만 바뀐 경우 옛 번역을 보여 주지 않는다.
    if (item && original(sourceOf(img)) !== item.url) { forget(img, item); scanSoon(); return null; }
    return img;
  }

  function findPicture(e) {
    if (items.has(e.target)) return e.target;
    if (itemPage() && !area?.contains(e.target)) return null;
    for (let n = e.target; n && n !== document.body; n = n.parentElement) if (getComputedStyle(n).position === 'fixed') return null;
    const map = e.target.closest?.('map');
    if (map) return [...items.keys()].find((n) => n.useMap === `#${map.name}`);
    return document.elementsFromPoint(e.clientX, e.clientY).find((n) => items.has(n));
  }

  document.addEventListener('mouseover', (e) => {
    if (side.pinned) return;
    if (e.target === side.box) return clearTimeout(side.timer);
    const img = pictureAt(e);
    if (img !== closed) closed = null;
    if (img && img === closed) return;
    if (img) { if (img !== side.img) { side.box.scrollTop = 0; showSide(img, e.clientX, e.clientY); } else clearTimeout(side.timer); return; }
    clearTimeout(side.timer);
    side.timer = setTimeout(hideSide, 300); // 번역으로 마우스를 옮길 시간
  });
  let moving = 0;
  document.addEventListener('mousemove', (e) => {
    if (!side.img || e.target === side.box) return;
    side.x = e.clientX;
    side.y = e.clientY;
    moving ||= requestAnimationFrame(() => {
      moving = 0;
      const item = items.get(side.img);
      if (item && original(sourceOf(side.img)) !== item.url) { forget(side.img, item); scanSoon(); }
      if (side.img) pointAt(side.x, side.y);
    });
  }, { passive: true });

  function setState(img, item, state, extra = {}) {
    Object.assign(item, { state }, extra);
    render(img, item);
    updateBar();
  }

  /* ---------- 대기열 ---------- */
  function enqueue(img, item, force = false) {
    setState(img, item, 'queued', { force });
    pumpTimer ||= setTimeout(() => { pumpTimer = 0; pump(); }, 500); // 함께 보이는 이미지를 묶어 보내 AI 호출 횟수를 줄인다
  }

  let pumpTimer = 0;
  function pump() {
    if (!halted && ready && running < PARALLEL) {
      if (!mayText()) pageText.clear();
      const texts = pageText.take();
      if (texts.length) workText(texts);
    }
    // 기다리는 동안 주문 화면 등으로 넘어갔으면 이미지도 보내지 않는다.
    if (!itemPage() && !bannerOn()) for (const [img, item] of items) forget(img, item);
    while (!halted && ready && running < PARALLEL) {
      const queued = [...items].filter(([, i]) => i.state === 'queued');
      if (!queued.length) return;
      const force = queued[0][1].force;
      work(queued.filter(([, i]) => i.force === force).slice(0, BATCH), force);
    }
  }

  async function work(batch, force) {
    running++;
    batch.forEach(([img, item]) => setState(img, item, 'busy'));
    const engineUsed = settings.engine;
    const images = batch.map(([, { url, src }]) => ({ url, src }));
    let answer;
    try {
      answer = await chrome.runtime.sendMessage({ type: 'translate', images, engine: engineUsed, title: document.title, force });
    } catch {
      answer = { error: '확장 프로그램이 업데이트됐어요. 페이지를 새로고침해 주세요.' };
    }
    running--;
    const switched = engineUsed !== settings.engine;
    batch.forEach(([img, item], i) => {
      const result = answer.results?.[i] ?? { error: answer.error || '알 수 없는 오류', fatal: true };
      // AI 문제면 나머지도 멈춘다. 한도가 찬 AI를 계속 부르지 않기 위해서다. 그새 AI를 바꿨으면 새 AI로 다시 한다.
      if (result.fatal && !switched) halted = result.error;
      if (items.get(img) !== item) return; // 기다리는 동안 이미지가 바뀜
      if (result.lines) setState(img, item, 'done', { lines: result.lines, w: result.w, h: result.h });
      else if (result.fatal && switched) setState(img, item, autoImage() ? 'queued' : 'idle');
      else setState(img, item, 'error', { error: result.error });
    });
    updateBar();
    pump();
  }

  async function workText(texts) {
    running++;
    updateBar();
    const engineUsed = settings.engine;
    const answer = await chrome.runtime.sendMessage({ type: 'texts', texts, engine: engineUsed, title: document.title, keep: itemPage() || shopPage() })
      .catch(() => ({ error: '확장 프로그램이 업데이트됐어요. 페이지를 새로고침해 주세요.' }));
    running--;
    if (answer.results) pageText.apply(texts, answer.results);
    else {
      if (engineUsed === settings.engine) halted = answer.error;
      pageText.putBack(texts);
    }
    updateBar();
    pump();
  }

  const pageText = createPageText({ host, changed: () => updateBar() });
  let textTimer = 0;
  function scanText(full = false) {
    pageText.scan(full, shopPage());
    // 화면에 이어서 나타나는 글을 모아 한 번에 보낸다.
    textTimer ||= setTimeout(() => { textTimer = 0; pump(); }, full ? 0 : 700);
  }
  const autoText = () => itemPage() && settings.text;

  async function resume() {
    halted = '';
    if (!ready) await loadEngines();
    if (!ready) return updateBar();
    for (const [img, item] of items) if (item.state === 'error') setState(img, item, 'queued');
    updateBar();
    pump();
  }

  /* ---------- 이미지 찾기 ---------- */
  const near = new IntersectionObserver((entries) => {
    for (const { isIntersecting, target } of entries) {
      const item = items.get(target);
      if (!item) continue;
      item.near = isIntersecting;
      if (isIntersecting && autoImage() && item.state === 'idle') enqueue(target, item);
    }
  }, { rootMargin: '1000px 0px' });

  // 목록용으로 줄인 주소(…jpg_q50.jpg_.webp)를 원본 주소로 되돌린다.
  const original = (src) => src.replace(/[?#].*$/, '').replace(/(\.(?:jpe?g|png|webp|gif))_[^/]*$/i, '$1');

  function forget(img, item) {
    near.unobserve(img);
    item.panel?.remove();
    items.delete(img);
    if (side.img === img) hideSide();
  }

  const ON_CDN = /^https:\/\/[^/]+\.alicdn\.com\//;
  function sourceOf(node) {
    if (node.tagName === 'IMG') {
      const src = node.currentSrc || node.src;
      return ON_CDN.test(src) && node.naturalWidth >= 300 && node.naturalHeight >= 80 && node.clientWidth >= 200 ? src : '';
    }
    const src = /url\("?([^")]+)"?\)/.exec(getComputedStyle(node).backgroundImage)?.[1] ?? '';
    return ON_CDN.test(src) && node.clientWidth >= 300 && node.clientHeight >= 100 ? src : '';
  }

  // 스토어 배너는 배경 그림 위에 투명한 링크를 얹은 경우가 많아 배경까지 찾는다.
  // 너비 450px 미만은 상품 목록의 작은 사진이라 한도를 아끼려고 뺀다.
  function banners() {
    const found = [...items.keys()];
    for (const e of document.body.querySelectorAll('*')) {
      if (items.has(e) || e.dataset?.tit !== undefined || e.clientWidth < 450 || e.clientHeight < 100) continue;
      if (sourceOf(e) && !e.closest('[id^="J_SiteNav"], #J_Search')) found.push(e);
    }
    return found;
  }

  function scan() {
    for (const [img, item] of items) if (!img.isConnected) forget(img, item);
    area = itemPage() ? AREAS.map((s) => document.querySelector(s)).find(Boolean) : null;
    seenArea = Boolean(area);
    for (const img of itemPage() ? area?.querySelectorAll('img') ?? [] : banners()) {
      const src = sourceOf(img);
      const usable = Boolean(src);
      const url = usable ? original(src) : '';
      const known = items.get(img);
      if (known?.url === url) {
        // 페이지가 다시 그리면서 번역만 지운 경우 되살린다. 서로 끝없이 지우고 붙이지 않게 횟수를 제한한다.
        if (known.panel && !known.panel.isConnected && known.restored++ < 5) render(img, known);
        continue;
      }
      if (known) forget(img, known);
      if (!usable) continue;
      items.set(img, { url, src, state: 'idle', lines: [], restored: 0 });
      near.observe(img);
    }
    updateBar();
  }

  let timer = 0;
  function scanAll() {
    if (!mayText()) pageText.clear();
    if (itemPage() || bannerOn()) scan();
    else for (const [img, item] of items) forget(img, item);
    if (autoText()) scanText(); else pageText.refresh();
  }
  // 남은 시간처럼 계속 바뀌는 글자가 있어도 미뤄지지 않게, 먼저 잡힌 예약을 유지한다.
  const scanSoon = (wait = 300) => { timer ||= setTimeout(() => { timer = 0; scanAll(); }, wait); };

  /* ---------- 왼쪽 아래 조작 막대 ---------- */
  const bar = host(`
    :host { all: initial; position: fixed; left: 16px; bottom: 16px; z-index: 2147483647; pointer-events: none; }
    .b { font: 13px/1.5 ${FONT}; color: #3e4a63; display: flex; flex-direction: column; align-items: flex-start; gap: 10px; max-width: min(640px, calc(100vw - 32px)); max-height: calc(100vh - 32px); }
    .row { ${FRAME} box-shadow: 0 4px 18px #26345a40; pointer-events: auto; display: flex; }
    .main { flex: none; flex-wrap: wrap; gap: 6px 12px; align-items: center; border-radius: 26px; outline: 0; padding: 9px 14px; }
    .more { min-height: 0; overflow: auto; flex-direction: column; gap: 12px; width: 320px; max-width: 100%; padding: 18px 20px; }
    .more > label { justify-content: space-between; }
    [hidden], .s:empty { display: none !important; }
    label { display: flex; gap: 8px; align-items: center; cursor: pointer; white-space: nowrap; }
    input { appearance: none; order: 1; flex: none; box-sizing: border-box; width: 36px; height: 20px; margin: 0; border-radius: 20px; background: #a9afbd; cursor: pointer; }
    input::before { content: ""; display: block; width: 16px; height: 16px; margin: 2px; border-radius: 50%; background: #fff; transition: transform .15s; }
    input:checked { background: #5f7fc4; } input:checked::before { transform: translateX(16px); }
    @media (forced-colors: active) { input { appearance: auto; width: 16px; height: 16px; } input::before { display: none; } } /* 고대비 모드 */
    select { font: inherit; color: inherit; background: #fffcf3; border: 0; border-bottom: 1px solid #d9c48d; padding: 2px; cursor: pointer; }
    input:focus-visible, select:focus-visible { outline: 2px solid #5f7fc4; outline-offset: 2px; }
    .s { color: #56617c; } .s.error { color: #a3271c; }${BUTTON_CSS}
    .ask { display: flex; flex-wrap: wrap; align-items: center; gap: 6px 8px; }
    .go { font-weight: 700; padding: 5px 16px; }
    .go::before { content: "✦ "; color: #a8842f; } .go::after { content: " ✦"; color: #a8842f; }
    .gear { font-size: 0; padding: 3px 9px; } .gear::before { content: "⚙"; font-size: 17px; line-height: 22px; }`);
  // 가짜 클릭이 일으킨 change는 진짜로 표시되므로 click에서 확인한다.
  const auto = el('input', { type: 'checkbox', onclick: byUser(() => {
    settings.auto = auto.checked;
    chrome.storage.local.set({ settings });
    for (const [img, item] of items) {
      if (settings.auto && item.near && item.state === 'idle') enqueue(img, item);
      if (!settings.auto && item.state === 'queued') setState(img, item, 'idle');
    }
  }) });
  const engine = el('select', { title: '번역할 AI', onchange: byUser(() => {
    settings.engine = engine.value;
    chrome.storage.local.set({ settings });
    if (!autoImage()) for (const [img, item] of items) if (item.state === 'error') setState(img, item, 'idle');
    resume();
  }) });
  const text = el('input', { type: 'checkbox', onclick: byUser(() => {
    settings.text = text.checked;
    chrome.storage.local.set({ settings });
    if (settings.text) scanText(); else pageText.clear();
  }) });
  const place = el('select', { title: '이미지 번역 위치', onchange: byUser(() => {
    settings.place = place.value;
    chrome.storage.local.set({ settings });
    hideSide();
    for (const [img, item] of items) render(img, item);
  }) }, el('option', { value: 'side', textContent: '옆에 (마우스 올리면)' }), el('option', { value: 'below', textContent: '이미지 아래' }));
  const all = el('button', { className: 'go', textContent: '페이지 전체 번역', onclick: byUser(() => {
    // 주문과 배송 페이지에는 이름과 주소가 있을 수 있어 보내기 전에 한 번 더 묻는다.
    if (itemPage()) return scanText(true);
    if (shopPage()) return translateShop();
    ask.hidden = false;
    all.hidden = true;
  }) });
  async function translateShop() {
    bannerPath = location.pathname;
    halted = '';
    if (!ready) await loadEngines();
    scan();
    scanText(true);
  }
  const answerAsk = (yes) => byUser(async () => {
    ask.hidden = true;
    all.hidden = false;
    if (!yes) return;
    agreed = location.pathname;
    if (!ready) { halted = ''; await loadEngines(); }
    scanText(true);
  });
  const ask = el('span', { className: 'ask', hidden: true }, '이 페이지의 글자를 AI로 보냅니다. 이름과 주소가 있으면 함께 전송돼요. ',
    el('button', { textContent: '번역', onclick: answerAsk(true) }), el('button', { textContent: '취소', onclick: answerAsk(false) }));
  const status = el('span', { className: 's' });
  const retry = el('button', { textContent: '다시 시도', onclick: byUser(resume) });
  const itemOnly = [el('label', {}, auto, '상세 이미지 자동 번역'), el('label', {}, text, '상품 글자 자동 번역')];
  // 글자를 못 찾은 이미지는 창을 띄우지 않으므로 여기서 다시 시도한다.
  const redo = el('button', { onclick: byUser(() => {
    for (const [img, item] of items) if (item.state === 'done' && !item.lines.length) enqueue(img, item, true);
  }) });
  const list = el('button', { textContent: '배너 번역 목록', onclick: byUser(showList) });
  const engineRow = el('label', {}, '번역 AI', engine);
  const more = el('div', { className: 'row more', hidden: true }, ...itemOnly, el('label', {}, '이미지 번역', place), redo);
  const open = el('button', { className: 'gear', title: '설정', textContent: '설정', onclick: byUser(() => {
    more.hidden = !more.hidden;
    open.textContent = more.hidden ? '설정' : '설정 닫기';
  }) });
  const main = el('div', { className: 'row main' }, all, list, ask, status, retry, open);
  bar.root.append(el('div', { className: 'b' }, more, main));

  function updateBar() {
    const all = [...items.values()];
    const done = all.filter((i) => i.state === 'done').length;
    const busy = all.some((i) => i.state === 'busy' || i.state === 'queued');
    for (const e of itemOnly) e.hidden = !itemPage();
    const empty = [...items.values()].filter((i) => i.state === 'done' && !i.lines.length).length;
    list.hidden = !bannerOn() || ![...items.values()].some((i) => i.state === 'done' && i.lines.length);
    redo.hidden = !empty;
    redo.textContent = `글자를 못 찾은 이미지 ${empty}장 다시 보기`;
    // AI 오류가 나면 설정을 열지 않아도 바로 다른 AI로 바꿀 수 있게 한다.
    const home = halted && ready ? main : more;
    if (engineRow.parentElement !== home) home.append(engineRow);
    engineRow.hidden = engine.hidden;
    const waiting = pageText.waiting();
    const image = !itemPage() && !bannerOn() ? '' : itemPage() && !seenArea ? '상세 이미지를 기다리는 중' : `${done}/${all.length}장${busy ? ' 번역 중…' : ''}`;
    status.textContent = halted || [image, waiting && `글자 ${waiting}개 번역 중…`].filter(Boolean).join(' · ');
    status.classList.toggle('error', Boolean(halted));
    retry.hidden = !halted;
  }

  async function loadEngines() {
    const answer = await chrome.runtime.sendMessage({ type: 'engines' });
    if (answer.error) { halted = answer.error; engine.hidden = true; return; }
    engine.hidden = false;
    engine.replaceChildren(...answer.engines.filter((e) => e.installed).map((e) => el('option', { value: e.id, textContent: e.label })));
    const usable = answer.engines.filter((e) => e.installed);
    if (!usable.length) { halted = 'Claude, Codex, Gemini 중 하나를 설치하고 로그인해 주세요.'; return; }
    if (!usable.some((e) => e.id === settings.engine)) settings.engine = usable[0].id;
    engine.value = settings.engine;
    ready = true;
  }

  (async () => {
    Object.assign(settings, (await chrome.storage.local.get('settings')).settings);
    auto.checked = settings.auto;
    text.checked = settings.text;
    place.value = settings.place;
    document.body.append(bar.box);
    engine.hidden = true;
    scanAll();
    // 상품이 아닌 페이지에서는 버튼을 누르기 전까지 AI에 아무것도 보내지 않는다.
    if (itemPage()) await loadEngines();
    updateBar();
    pump();
    new MutationObserver((records) => {
      const page = records.filter((r) => r.target.dataset?.tit === undefined); // 우리 번역창의 움직임은 무시
      if (page.some((r) => r.type !== 'attributes' || r.attributeName === 'src')) scanSoon();
      else if (page.length && bannerOn()) scanSoon(1000); // 회전 배너는 style만 바뀐다
    }).observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['src', 'style', 'class'], characterData: true });
    document.addEventListener('load', () => scanSoon(), true);
    document.addEventListener('scroll', () => scanSoon(), { capture: true, passive: true });
  })();
})();
