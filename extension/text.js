// 페이지 글자를 찾아 원문 아래에 번역을 붙인다. AI 호출은 content.js가 맡는다.
globalThis.createPageText = ({ host, changed }) => {
  const HAN = /[㐀-鿿]/g;
  const SKIP = 'script,style,noscript,textarea,input,select,option,svg,code,[contenteditable="true"],[data-tit]';
  // 자동 번역에서 빼는 곳: 메뉴, 다른 상품으로 가는 링크, 검색창, 꼬리말
  const NOT_AUTO = 'a[href]:not([href^="javascript"]),nav,header,footer,[id^="J_SiteNav"],#J_Search';
  // 구매 전에 꼭 봐야 하는 조건은 굵게 보여 준다.
  const KEY = /((?:랜덤|무작위) ?(?:발송|배송|1개|1종)|(?:종류|디자인)? ?지정(?:이|은)? ?불가[가-힣]*|(?:단순 변심 )?(?:교환|반품|환불)(?:[·\/,및과와 ]*(?:교환|반품|환불))*(?:이|은|은 |이 )? ?불가[가-힣]*|예약 ?판매|추가 ?결제|차액|계약금|잔금|관세)/;
  const BATCH = 50, BATCH_CHARS = 3500, NEAR = 500;

  const units = new Map(); // 기준 노드 -> { block, text, state: idle|queued|busy|done, box, restored }
  const memory = new Map(); // 원문 -> 번역
  const marked = new Set(); // 번역 금지 표시를 단 요소
  const changes = new WeakMap(); // 기준 노드 -> 글자가 바뀐 횟수
  const variants = new Map(); // 숫자를 뺀 글자 -> 나온 종류. 남은 시간처럼 계속 바뀌는 글자를 거른다.

  const pending = new Set(); // AI에 보낸 글. 같은 글을 두 번 보내지 않는다.
  const touched = new Map(); // 우리가 바꾼 요소 -> 원래 값. 끄면 되돌린다.

  // 입력칸, 스크립트, 숨은 글은 빼고 읽는다. 자동 번역일 때는 링크 같은 제외 대상도 뺀다.
  function textOf(key, full) {
    if (key.nodeType === Node.TEXT_NODE) return key.data.replace(/\s+/g, ' ').trim();
    const skip = full ? SKIP : `${SKIP},${NOT_AUTO}`;
    const walker = document.createTreeWalker(key, NodeFilter.SHOW_TEXT);
    let text = '';
    for (let node; (node = walker.nextNode());) {
      const hit = node.parentElement.closest(skip);
      if ((hit && key.contains(hit)) || !node.parentElement.checkVisibility({ visibilityProperty: true })) continue;
      text += node.data;
    }
    return text.replace(/\s+/g, ' ').trim();
  }

  function firstHan(key) {
    if (key.nodeType === Node.TEXT_NODE) return key;
    const walker = document.createTreeWalker(key, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) if (/[\u3400-\u9fff]/.test(node.data) && !node.parentElement.closest(SKIP)) return node;
    return null;
  }

  // 원문이 바뀌거나 문단 모양이 달라졌으면 옛 번역을 지운다. 주문 상태가 바뀌었는데 이전 번역이 남으면 안 된다.
  function prune() {
    for (const [key, unit] of units) {
      const first = key.isConnected && firstHan(key);
      if (first && textOf(key, unit.full) === unit.text && unitOf(first)?.key === key) continue;
      if (key.isConnected) changes.set(key, (changes.get(key) ?? 0) + 1);
      drop(key, unit);
    }
  }

  // form 안에 이름이 style이나 parentElement인 입력칸이 있으면 e.style이 그 입력칸을 가리킨다(티몰 검색창). 원래 속성을 직접 읽는다.
  const getter = (proto, name) => { const { get } = Object.getOwnPropertyDescriptor(proto, name); return (e) => get.call(e); };
  const styleOf = getter(HTMLElement.prototype, 'style'), parentOf = getter(Node.prototype, 'parentElement');

  function setStyle(e, name, value, priority = '') {
    if (!touched.has(e)) touched.set(e, new Map());
    const before = touched.get(e);
    if (!before.has(name)) before.set(name, [styleOf(e).getPropertyValue(name), styleOf(e).getPropertyPriority(name)]);
    styleOf(e).setProperty(name, value, priority);
  }
  const inline = (e) => getComputedStyle(e).display === 'inline';

  // 글자 노드가 속한 문단을 찾는다. 문단 안에 다른 블록이 섞여 있으면 그 글자 줄기만 따로 다룬다.
  function unitOf(node) {
    let key = node, block = node.parentElement;
    while (block && inline(block) && block !== document.body) { key = block; block = parentOf(block); }
    if (!block) return null;
    const mixed = [...block.querySelectorAll('*')].some((e) => !e.matches(SKIP) && !e.closest('[data-tit]') && !inline(e) && e.textContent.trim());
    return mixed ? { key, block, after: key } : { key: block, block, after: null };
  }

  function fixed(e, seen) {
    if (!e || e === document.body) return false;
    if (!seen.has(e)) seen.set(e, getComputedStyle(e).position === 'fixed' || fixed(parentOf(e), seen));
    return seen.get(e);
  }

  function flickers(text) {
    const shape = text.replace(/\d+/g, '#');
    if (!variants.has(shape)) variants.set(shape, new Set());
    return variants.get(shape).add(text).size > 15;
  }

  function drop(key, unit) {
    unit.box?.remove();
    if (unit.compact) { restore(unit.block, ['text-decoration', 'text-underline-offset']); tip.box.remove(); }
    units.delete(key);
  }

  // full이면 페이지 전체, 아니면 화면 근처의 상품 관련 글자만 대기열에 넣는다.
  // noFixed면 떠 있는 장바구니나 채팅창은 뺀다(스토어 페이지).
  function scan(full = false, noFixed = false) {
    prune();
    const seen = new Map(), visited = new Set();
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let node; (node = walker.nextNode());) {
      if ((node.data.match(HAN)?.length ?? 0) < 1) continue;
      const parent = node.parentElement;
      if (!parent || parent.closest(SKIP)) continue;
      if (!full && parent.closest(NOT_AUTO)) continue;
      if ((!full || noFixed) && fixed(parent, seen)) continue;
      if (!parent.checkVisibility({ visibilityProperty: true, opacityProperty: true })) continue;
      const found = unitOf(node);
      if (!found || visited.has(found.key)) continue;
      visited.add(found.key);
      let unit = units.get(found.key);
      const wide = full || Boolean(unit?.full);
      const text = textOf(found.key, wide);
      if ((text.match(HAN)?.length ?? 0) < 2 || text.length > 1500) continue;

      if (unit && unit.text !== text) {
        drop(found.key, unit); // 자동 번역한 글을 전체 번역으로 넓힌 경우
        unit = null;
      }
      if (!unit) {
        if (!full && ((changes.get(found.key) ?? 0) > 3 || flickers(text))) continue;
        unit = { ...found, text, full, state: 'idle', restored: 0 };
        units.set(found.key, unit);
        // 브라우저 자동 번역이 원문을 바꾸지 않게 한다.
        if (!found.block.classList.contains('notranslate')) {
          found.block.setAttribute('translate', 'no');
          found.block.classList.add('notranslate');
          marked.add(found.block);
        }
      }
      if (unit.state === 'done') {
        if (unit.box && !unit.box.isConnected && unit.restored++ < 5) show(unit);
      } else if (unit.state === 'idle') {
        const r = found.block.getBoundingClientRect();
        if (full || (r.bottom > -NEAR && r.top < innerHeight + NEAR)) unit.state = 'queued';
      }
    }
    for (const unit of units.values()) if (unit.state === 'queued' && memory.has(unit.text)) finish(unit);
    for (const unit of units.values()) settle(unit);
    changed();
  }

  function restore(e, names) {
    const before = touched.get(e);
    for (const name of names ?? [...(before?.keys() ?? [])]) {
      if (!before?.has(name)) continue;
      styleOf(e).setProperty(name, ...before.get(name));
      before.delete(name);
    }
  }

  // 원문과 번역을 합친 실제 위치
  function contentRect(unit) {
    const range = document.createRange();
    if (unit.after) { range.setStartBefore(unit.after); range.setEndAfter(unit.box); } else range.selectNodeContents(unit.block);
    return range.getBoundingClientRect();
  }

  // 고정된 높이를 풀어 번역이 들어갈 자리를 만든다. 그래도 잘리면 false.
  function makeRoom(unit) {
    for (let pass = 0; ; pass++) {
      const c = contentRect(unit);
      let clipped = false, over = false;
      for (let e = unit.block, i = 0; e && e !== document.body && i < 8; e = parentOf(e), i++) {
        const s = getComputedStyle(e), r = e.getBoundingClientRect();
        if (r.height > 300) break;
        // 가운데 정렬이면 위로도 넘치므로 위아래를 모두 본다.
        if (s.display === 'inline' || (c.top >= r.top - 1 && c.bottom <= r.bottom + 1)) continue;
        over = true;
        if (s.overflowY !== 'visible') clipped = true;
        if (pass === 3) continue;
        setStyle(e, 'min-height', `${r.height}px`, 'important');
        for (const [k, v] of [['height', 'auto'], ['max-height', 'none'], ['-webkit-line-clamp', 'unset']]) setStyle(e, k, v, 'important');
      }
      if (!over || pass === 3) return !clipped;
    }
  }

  // 번역이 옆의 선이나 다른 글자와 겹치는지 본다. 화면 밖이면 아직 알 수 없다(null).
  function overlaps(unit) {
    const r = unit.box.getBoundingClientRect();
    if (r.top < 0 || r.bottom > innerHeight || !r.width) return null;
    let area = unit.block;
    for (let i = 0; i < 5 && parentOf(area) && parentOf(area) !== document.body; i++) area = parentOf(area);
    const seen = new Set();
    for (const fx of [0.05, 0.25, 0.5, 0.75, 0.95]) for (let y = r.top + 2; y < r.bottom - 1; y += 3) {
      for (const e of document.elementsFromPoint(r.left + r.width * fx, y)) seen.add(e);
    }
    for (const e of seen) {
      if (e === unit.box || e.contains(unit.box) || !area.contains(e)) continue;
      if (e.matches('[data-tit]')) return true;
      const s = getComputedStyle(e);
      const painted = (color) => !/^transparent$|, 0\)$/.test(color);
      if (painted(s.backgroundColor) || s.backgroundImage !== 'none' || (parseFloat(s.borderTopWidth) && painted(s.borderTopColor)) || [...e.childNodes].some((n) => n.nodeType === Node.TEXT_NODE && n.data.trim())) return true;
    }
    return false;
  }

  function settle(unit) {
    if (unit.state !== 'done' || !unit.box?.isConnected || unit.settled) return;
    const fits = makeRoom(unit), hit = fits ? overlaps(unit) : true;
    if (hit === null) return;
    unit.settled = true;
    if (!hit) return;
    // 자리가 없으면 점선만 긋고, 마우스를 올렸을 때 번역을 띄운다.
    unit.box.remove();
    unit.box = null;
    unit.compact = true;
    restore(unit.block, ['min-height', 'height', 'max-height', '-webkit-line-clamp', 'flex-wrap']);
    for (const [k, v] of [['text-decoration', 'underline dotted #4a63a3'], ['text-underline-offset', '3px']]) setStyle(unit.block, k, v, 'important');
  }

  /* 자리가 없는 글의 번역 풍선 */
  const tip = { ...host(`:host { all: initial; position: fixed; z-index: 2147483646; max-width: 360px; pointer-events: none; }
    span { display: block; font: 15px/1.5 "Malgun Gothic", system-ui, sans-serif; color: #3e4a63; background: #fffcf3; border: 2px solid #8ea6dc;
           outline: 1px solid #d9c48d; outline-offset: -5px; border-radius: 10px; box-shadow: 0 4px 16px #26345a40; padding: 9px 14px; word-break: keep-all; }`) };
  const tipText = document.createElement('span');
  tip.root.append(tipText);
  document.addEventListener('mouseover', (e) => {
    const unit = [...units.values()].find((u) => u.compact && u.block.contains(e.target));
    if (!unit) return tip.box.remove();
    tipText.textContent = memory.get(unit.text);
    document.body.append(tip.box);
    const r = unit.block.getBoundingClientRect(), h = tip.box.offsetHeight;
    tip.box.style.left = `${Math.max(8, Math.min(r.left, innerWidth - tip.box.offsetWidth - 8))}px`;
    tip.box.style.top = `${r.bottom + 4 + h > innerHeight ? r.top - h - 4 : r.bottom + 4}px`;
  });

  function show(unit) {
    unit.box?.remove();
    const ko = memory.get(unit.text);
    if (!ko || ko === unit.text) return;
    const s = getComputedStyle(unit.block);
    const { box, root } = host(`:host { all: initial; display: block; flex: 0 0 100%; min-width: 0; max-width: 100%; }
      span { display: block; font: 400 ${Math.max(11, Math.round(parseFloat(s.fontSize) * 0.86))}px/1.4 "Malgun Gothic", system-ui, sans-serif;
             color: #4a63a3; text-align: ${s.textAlign}; white-space: normal; word-break: keep-all; overflow-wrap: anywhere; user-select: text; }
      b { color: #9a3b1f; font-weight: 700; }
      :host(.dark) span, :host(.dark) b { color: #cfe3ff; }`);
    const light = (s.color.match(/[\d.]+/g) ?? []).slice(0, 3).every((c) => Number(c) > 200);
    if (light) box.classList.add('dark'); // 어두운 버튼 위의 흰 글자
    const line = document.createElement('span');
    line.append(...ko.split(new RegExp(KEY, 'g')).map((s) => {
      if (!KEY.test(s)) return s;
      const b = document.createElement('b');
      b.textContent = s;
      return b;
    }));
    root.append(line);
    if (/flex/.test(s.display) && !s.flexDirection.startsWith('column')) setStyle(unit.block, 'flex-wrap', 'wrap');
    setStyle(unit.block, 'user-select', 'text'); // 옵션 버튼의 원문도 드래그해서 복사할 수 있게
    if (unit.after) unit.after.after(box); else unit.block.append(box);
    unit.box = box;
    unit.settled = false;
  }

  function finish(unit) {
    unit.state = 'done';
    show(unit);
  }

  return {
    scan,
    // 새로 보내지 않고, 바뀐 글의 옛 번역을 지우고 새로 화면에 들어온 번역의 자리를 맞춘다.
    refresh() {
      prune();
      for (const unit of units.values()) settle(unit);
      changed();
    },
    // 같은 글은 한 번만 보낸다.
    take() {
      const texts = new Set();
      let chars = 0;
      for (const unit of units.values()) {
        if (unit.state !== 'queued') continue;
        if (pending.has(unit.text)) { unit.state = 'busy'; continue; }
        if (!texts.has(unit.text)) {
          if (texts.size >= BATCH || (texts.size && chars + unit.text.length > BATCH_CHARS)) continue;
          texts.add(unit.text);
          chars += unit.text.length;
        }
        unit.state = 'busy';
      }
      for (const t of texts) pending.add(t);
      return [...texts];
    },
    apply(texts, results) {
      texts.forEach((t, i) => { memory.set(t, results[i]); pending.delete(t); });
      prune(); // 기다리는 동안 바뀐 글에는 붙이지 않는다
      for (const unit of units.values()) {
        if ((unit.state === 'busy' || unit.state === 'queued') && memory.has(unit.text)) finish(unit);
      }
      for (const unit of units.values()) settle(unit);
      changed();
    },
    // 실패한 글은 대기열로 되돌려 "다시 시도"에서 이어 간다.
    putBack(texts) {
      for (const t of texts) pending.delete(t);
      for (const unit of units.values()) if (unit.state === 'busy' && texts.includes(unit.text)) unit.state = 'queued';
      changed();
    },
    clear() {
      for (const [key, unit] of units) drop(key, unit);
      for (const e of marked) { e.removeAttribute('translate'); e.classList.remove('notranslate'); }
      marked.clear();
      for (const e of touched.keys()) restore(e);
      touched.clear();
      changed();
    },
    waiting: () => [...units.values()].filter((u) => u.state === 'queued' || u.state === 'busy').length,
  };
};
