(() => {
  'use strict';
  if (window.__pinguGame) return;
  window.__pinguGame = true;

  const CONFIG = {
    pinguImage: 'pingu.png',
    exhibitSel: '.piece',
    exhibitCount: 8,
    yearStart: 2006,
    yearEnd: 2046,
    night: true,
    fishCount: 6,
    enemyCount: 3,
    lives: 3,
    gravity: 0.95,
    maxFall: 24,
    speed: 7,
    jump: 17.5,
    spring: 25,
    climb: 5.5,
    doubleJump: true,
    slideSpeed: 1.9,
    revealClass: 'in',
    snowballSpeed: 14,
  };

  const SEL = {
    platform: 'h1,h2,h3,h4,h5,h6,p,li,a,button,label,blockquote,pre,th,td,img,svg,input,textarea,select,video,canvas,hr,.pg-platform',
    spring: 'button,input[type="submit"],input[type="button"],input[type="reset"],.pg-spring',
    solid: 'img,video,canvas,input:not([type="range"]):not([type="checkbox"]):not([type="radio"]),textarea,select,.pg-wall',
    ladder: 'ul,ol,.pg-ladder',
  };

  const PW = 66, PH = 88;
  const FW = 54, FH = 46;
  const EW = 58, EH = 50;
  const BS = 20;
  const GAME_KEYS = new Set(['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown', 'Space',
    'KeyA', 'KeyD', 'KeyW', 'KeyS', 'KeyX', 'KeyF', 'KeyC', 'ShiftLeft', 'ShiftRight']);

  const S = {
    running: false, paused: false,
    ui: null, root: null, pingu: null, hud: null, hint: null, overlay: null, startBtn: null,
    offX: 0, offY: 0, pageW: 0, pageH: 0,
    elements: [], ladderEls: [], objects: [], ladders: [], lastCollect: 0,
    p: null, fish: [], enemies: [], balls: [], ballCd: 0,
    exhibits: [], floorY: 0, night: null, ice: null, toast: null, toastTimer: 0,
    parts: [], combo: 0, comboT: 0, arrow: null, arrowHtml: '', topBar: 0, reach: null,
    keys: {}, jumpBuffer: 0, dropBuffer: 0,
    score: 0, lives: 0, startTime: 0,
    stepped: null, raf: 0, last: 0, audio: null,
  };

  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const overlap = (ax, ay, aw, ah, bx, by, bw, bh) => ax < bx + bw && ax + aw > bx && ay < by + bh && ay + ah > by;
  const shuffle = (arr) => { for (let i = arr.length - 1; i > 0; i--) { const j = Math.random() * (i + 1) | 0; [arr[i], arr[j]] = [arr[j], arr[i]]; } return arr; };

  function mk(tag, cls, html) {
    const n = document.createElement(tag);
    if (cls) n.className = cls;
    if (html) n.innerHTML = html;
    return n;
  }

  function pageRect(el) {
    const r = el.getBoundingClientRect();
    return { left: r.left + scrollX, top: r.top + scrollY, right: r.right + scrollX, bottom: r.bottom + scrollY, w: r.width, h: r.height };
  }

  function place(node, x, y, flip) {
    node.style.transform = `translate(${x - S.offX}px, ${y - S.offY}px)` + (flip ? ' scaleX(-1)' : '');
  }

  function isVisible(el) {
    const cs = getComputedStyle(el);
    return cs.display !== 'none' && cs.visibility !== 'hidden';
  }

  const isGameNode = (el) => !!el.closest('#pg-root, #pg-ui');

  function sfx(name) {
    const ctx = S.audio;
    if (!ctx) return;
    const presets = {
      jump: [520, 0.08, 'square', 760], jump2: [700, 0.12, 'square', 1200], spring: [300, 0.25, 'sine', 900],
      fish: [880, 0.12, 'triangle', 1320], hurt: [220, 0.3, 'sawtooth', 70],
      throw: [700, 0.06, 'triangle', 400], stomp: [420, 0.12, 'square', 120],
      win: [523, 0.5, 'triangle', 1046], lose: [300, 0.6, 'sawtooth', 60],
    };
    const [f1, d, type, f2] = presets[name];
    try {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime;
      o.type = type;
      o.frequency.setValueAtTime(f1, t);
      o.frequency.exponentialRampToValueAtTime(f2, t + d);
      g.gain.setValueAtTime(0.07, t);
      g.gain.exponentialRampToValueAtTime(0.001, t + d);
      o.connect(g).connect(ctx.destination);
      o.start(t); o.stop(t + d);
    } catch (_) {}
  }

  function isAnchored(el, cache) {
    const chain = [];
    let res = false;
    for (let n = el; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      if (cache.has(n)) { res = cache.get(n); break; }
      chain.push(n);
      const pos = getComputedStyle(n).position;
      if (pos === 'fixed' || pos === 'sticky') { res = true; break; }
    }
    chain.forEach((n) => cache.set(n, res));
    return res;
  }

  function clipAncestor(el, cache) {
    const chain = [];
    let res = null;
    for (let n = el.parentElement; n && n !== document.body && n !== document.documentElement; n = n.parentElement) {
      if (cache.has(n)) { res = cache.get(n); break; }
      chain.push(n);
      const cs = getComputedStyle(n);
      if (cs.overflowX !== 'visible' || cs.overflowY !== 'visible') { res = n; break; }
    }
    chain.forEach((n) => cache.set(n, res));
    return res;
  }

  function collectElements() {
    S.elements = [];
    const cache = new Map(), clipCache = new Map();
    document.querySelectorAll(SEL.platform).forEach((el) => {
      if (isGameNode(el) || !isVisible(el) || isAnchored(el, cache)) return;
      const type = el.matches(SEL.spring) ? 'spring' : el.matches(SEL.solid) ? 'solid' : 'platform';
      S.elements.push({ el, type, clip: clipAncestor(el, clipCache) });
    });
    S.ladderEls = [...document.querySelectorAll(SEL.ladder)].filter((el) => !isGameNode(el) && isVisible(el) && !isAnchored(el, cache));
    S.lastCollect = performance.now();
  }

  function updateRects() {
    S.objects = [];
    S.rectOf = new Map();
    const clips = new Map();
    for (const o of S.elements) {
      if (!o.el.isConnected) continue;
      let r = pageRect(o.el);
      if (o.clip) {
        if (!clips.has(o.clip)) clips.set(o.clip, pageRect(o.clip));
        const c = clips.get(o.clip);
        const left = Math.max(r.left, c.left), right = Math.min(r.right, c.right);
        const top = Math.max(r.top, c.top), bottom = Math.min(r.bottom, c.bottom);
        if (right - left < 12 || bottom - top < 2) continue;
        r = { left, right, top, bottom, w: right - left, h: bottom - top };
      }
      S.rectOf.set(o.el, r);
      if (r.w < 12 || r.h < 2 || r.h > 500) continue;
      S.objects.push({ el: o.el, type: o.type, r, clip: o.clip });
    }
    S.ladders = [];
    for (const el of S.ladderEls) {
      if (!el.isConnected) continue;
      const r = pageRect(el);
      if (r.h >= 50 && r.w >= 12) S.ladders.push({ el, r });
    }
    const de = document.documentElement;
    S.pageW = Math.max(de.scrollWidth, document.body.scrollWidth, innerWidth);
    S.pageH = Math.max(de.scrollHeight, document.body.scrollHeight, innerHeight);

    let maxBottom = 0;
    for (const o of S.objects) maxBottom = Math.max(maxBottom, o.r.bottom);
    S.floorY = Math.min(S.pageH, maxBottom + 60);
    const rr = S.root.getBoundingClientRect();
    S.offX = rr.left + scrollX;
    S.offY = rr.top + scrollY;
  }

  function pinguHTML() {
    const inner = CONFIG.pinguImage
      ? `<img src="${CONFIG.pinguImage}" alt="Pingu" draggable="false">`
      : `<div class="pg-wing pg-wing-back"></div>
         <div class="pg-body"></div><div class="pg-belly"></div>
         <div class="pg-eye pg-eye-l"></div><div class="pg-eye pg-eye-r"></div>
         <div class="pg-beak"></div>
         <div class="pg-wing pg-wing-front"></div>
         <div class="pg-foot pg-foot-l"></div><div class="pg-foot pg-foot-r"></div>`;
    return `<div class="pg-flip"><div class="pg-pingu-inner">${inner}</div></div>`;
  }

  function updatePingu(dt) {
    const p = S.p, k = S.keys;
    const left = k.ArrowLeft || k.KeyA;
    const right = k.ArrowRight || k.KeyD;
    const up = k.ArrowUp || k.KeyW;
    const down = k.ArrowDown || k.KeyS;
    const dir = (right ? 1 : 0) - (left ? 1 : 0);
    if (dir) p.facing = dir;

    const cx = p.x + PW / 2;
    const ladder = S.ladders.find((l) => cx > l.r.left && cx < l.r.right && p.y + PH > l.r.top && p.y < l.r.bottom);
    p.onLadder = !!ladder;
    if (ladder && (up || down)) p.climbing = true;
    if (!ladder) p.climbing = false;

    if (p.climbing) {
      p.airJumps = 1;
      p.sliding = false;
      p.vx = dir * CONFIG.speed * 0.6;
      p.vy = up ? -CONFIG.climb : down ? CONFIG.climb : 0;
      if (S.jumpBuffer > 0) {
        p.climbing = false;
        p.vy = -CONFIG.jump * 0.8;
        S.jumpBuffer = 0;
        sfx('jump');
      }
    } else {

      const slideKey = k.ShiftLeft || k.ShiftRight || k.KeyC;
      p.sliding = !!(slideKey && p.onGround && dir);
      p.vx = dir * CONFIG.speed * (p.sliding ? CONFIG.slideSpeed : 1);
      if (p.sliding && (S.slideFx = (S.slideFx || 0) + dt) > 3) {
        S.slideFx = 0;
        burst(p.x + PW / 2 - p.facing * 24, p.y + PH - 6, 2, 'snow');
      }
      p.vy = Math.min(p.vy + CONFIG.gravity * dt, CONFIG.maxFall);
      if (S.jumpBuffer > 0 && p.coyote > 0) {
        p.vy = -CONFIG.jump;
        p.coyote = 0;
        S.jumpBuffer = 0;
        p.airJumps = 1;
        sfx('jump');
        burst(p.x + PW / 2, p.y + PH, 5, 'puff');
      } else if (S.jumpBuffer > 0 && CONFIG.doubleJump && p.airJumps > 0) {

        p.vy = -CONFIG.jump * 0.92;
        p.airJumps = 0;
        S.jumpBuffer = 0;
        p.spin = 22;
        sfx('jump2');
        burst(p.x + PW / 2, p.y + PH - 10, 10, 'puff');
      }

      if ((down || S.dropBuffer > 0) && p.onGround && p.standOn && p.standOn.type === 'platform') { p.dropTimer = 12; S.dropBuffer = 0; }
    }
    S.jumpBuffer = Math.max(0, S.jumpBuffer - dt);
    S.dropBuffer = Math.max(0, S.dropBuffer - dt);
    p.dropTimer = Math.max(0, p.dropTimer - dt);
    p.invuln = Math.max(0, p.invuln - dt);
    p.spin = Math.max(0, (p.spin || 0) - dt);
    p.squash = Math.max(0, (p.squash || 0) - dt);

    p.x += p.vx * dt;
    for (const o of S.objects) {
      if (o.type !== 'solid') continue;
      const r = o.r;
      if (p.y + PH > r.top + 1 && p.y < r.bottom - 1 && p.x + PW > r.left && p.x < r.right) {
        if (p.vx > 0) p.x = r.left - PW;
        else if (p.vx < 0) p.x = r.right;
        else p.x = (p.x + PW / 2 < (r.left + r.right) / 2) ? r.left - PW : r.right;
      }
    }
    p.x = clamp(p.x, 0, S.pageW - PW);

    const prevBottom = p.y + PH, prevTop = p.y, fallSpeed = p.vy;
    p.y += p.vy * dt;
    p.onGround = false;
    p.standOn = null;

    if (p.vy >= 0) {
      let best = null;
      for (const o of S.objects) {
        const oneWay = o.type !== 'solid';
        if (oneWay && (p.climbing || p.dropTimer > 0)) continue;
        const r = o.r;
        if (p.x + PW - 6 <= r.left || p.x + 6 >= r.right) continue;
        if (prevBottom <= r.top + 1 && p.y + PH >= r.top) {

          if (!best || r.top < best.r.top - 1 || (Math.abs(r.top - best.r.top) <= 1 && o.type === 'spring')) best = o;
        }
      }
      if (best) {
        p.y = best.r.top - PH;
        if (best.type === 'spring' && !p.climbing) {
          p.vy = -CONFIG.spring;
          p.airJumps = 1;
          boing(best.el);
          sfx('spring');
          burst(p.x + PW / 2, best.r.top, 6, 'spark');
          const ex = S.exhibits.find((x) => x.el === best.el);
          if (ex && !ex.restored) restoreExhibit(ex);
        } else {
          if (fallSpeed > 13) { p.squash = 8; burst(p.x + PW / 2, best.r.top, 6, 'puff'); }
          p.vy = 0;
          p.onGround = true;
          p.standOn = best;
        }
      }
    } else {

      for (const o of S.objects) {
        if (o.type !== 'solid') continue;
        const r = o.r;
        if (p.x + PW - 6 <= r.left || p.x + 6 >= r.right) continue;
        if (prevTop >= r.bottom - 1 && p.y <= r.bottom) { p.y = r.bottom; p.vy = 0; }
      }
    }

    if (p.y + PH >= S.floorY) { p.y = S.floorY - PH; p.vy = 0; p.onGround = true; }
    if (p.y < 0) { p.y = 0; if (p.vy < 0) p.vy = 0; }
    p.coyote = p.onGround ? 6 : Math.max(0, p.coyote - dt);
    if (p.onGround) p.airJumps = 1;

    const el = p.standOn ? p.standOn.el : null;
    if (el !== S.stepped) {
      if (S.stepped) S.stepped.classList.remove('pg-stepped');
      if (el) el.classList.add('pg-stepped');
      S.stepped = el;
    }
  }

  function boing(el) {
    el.classList.remove('pg-boing');
    void el.offsetWidth;
    el.classList.add('pg-boing');
    setTimeout(() => el.classList.remove('pg-boing'), 400);
  }

  function freeze(el) {
    el.classList.add('pg-frozen');
    clearTimeout(el.__pgFreeze);
    el.__pgFreeze = setTimeout(() => el.classList.remove('pg-frozen'), 2500);
  }

  function hurt() {
    const p = S.p;
    if (p.invuln > 0) return;
    S.lives--;
    p.invuln = 90;
    p.vy = -8;
    sfx('hurt');
    if (S.lives <= 0) gameOver();
  }

  const GLITCH = '▓▒░#@%&?¤§';
  const scramble = (t) => t.replace(/\S/g, () => GLITCH[Math.random() * GLITCH.length | 0]);

  function museumData() {
    try {

      if (typeof salles !== 'undefined' && Array.isArray(salles)) {
        return salles.flatMap((s) => (s.pieces || []).map((p) => ({ ...p, salle: s.nom })));
      }
    } catch (_) {}
    return [];
  }

  function exhibitInfo(el, data) {
    try {

      if (el.dataset.piece != null && typeof toutes !== 'undefined' && toutes[+el.dataset.piece]) {
        const p = toutes[+el.dataset.piece];
        return { id: +el.dataset.piece, titre: p.titre, annee: p.annee, desc: p.desc };
      }
    } catch (_) {}
    const text = el.textContent;
    return data.find((d) => text.includes(d.titre)) ||
      { titre: text.replace(/^\s*\d{4}\s*-?\s*/, '').trim(), annee: parseInt(text.trim(), 10) || '', desc: '' };
  }

  function textNodes(el) {
    const out = [];
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    while (walker.nextNode()) if (walker.currentNode.nodeValue.trim()) out.push(walker.currentNode);
    return out;
  }

  function setupExhibits() {
    const data = museumData();
    let all = [...document.querySelectorAll(CONFIG.exhibitSel)]
      .filter((el) => !isGameNode(el) && el.getClientRects().length);
    const ok = all.filter((el) => !S.reach || S.reach.has(el));
    if (ok.length >= Math.min(CONFIG.exhibitCount, all.length)) all = ok;

    const groups = new Map();
    for (const el of shuffle(all)) {
      const key = el.closest('section, .salle, ul, ol') || document.body;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(el);
    }
    const lists = [...groups.values()];
    const picked = [];
    while (picked.length < CONFIG.exhibitCount && lists.some((l) => l.length)) {
      for (const l of lists) if (l.length && picked.length < CONFIG.exhibitCount) picked.push(l.shift());
    }
    S.exhibits = picked.map((el) => {
      const info = exhibitInfo(el, data);

      const rich = el.children.length > 0;
      const nodes = rich ? [] : textNodes(el).map((n) => ({ n, v: n.nodeValue }));
      nodes.forEach((t) => { t.n.nodeValue = scramble(t.v); });
      el.classList.add('pg-scrambled', rich ? 'pg-rich' : 'pg-plain');
      return { el, nodes, info, restored: false };
    });
  }

  function unscramble(ex) {
    ex.nodes.forEach((t) => { t.n.nodeValue = t.v; });
  }

  function restoreExhibit(ex) {
    ex.restored = true;
    unscramble(ex);

    try { if (ex.info.id != null && typeof marquerVue === 'function') marquerVue(ex.info.id); } catch (_) {}
    ex.el.classList.remove('pg-scrambled', 'pg-rich', 'pg-plain');
    ex.el.classList.add('pg-restored');
    const r = pageRect(ex.el);
    addScore(200, r.left + r.w / 2, r.top - 20);
    sfx('win');
    showToast(`🏛️ <b>${ex.info.annee}</b> · ${ex.info.titre}` + (ex.info.desc ? `<small>${ex.info.desc}</small>` : ''));
    checkWin();
  }

  function teardownExhibits() {
    for (const ex of S.exhibits) {
      unscramble(ex);
      ex.el.classList.remove('pg-scrambled', 'pg-restored', 'pg-rich', 'pg-plain');
    }
    S.exhibits = [];
  }

  function showToast(html) {
    if (!S.toast) { S.toast = mk('div', 'pg-toast'); S.ui.appendChild(S.toast); }
    S.toast.innerHTML = html;
    S.toast.classList.add('pg-show');
    clearTimeout(S.toastTimer);
    S.toastTimer = setTimeout(() => S.toast && S.toast.classList.remove('pg-show'), 3500);
  }

  function checkWin() {
    const done = S.exhibits.length ? S.exhibits.every((x) => x.restored) : S.fish.every((x) => x.taken);
    if (done) win();
  }

  function computeReachable() {
    const g = CONFIG.gravity;
    const jumpH = (CONFIG.jump ** 2) / (2 * g);
    const up = (CONFIG.doubleJump ? jumpH * 1.75 : jumpH) * 0.85;
    const springUp = ((CONFIG.spring ** 2) / (2 * g) + (CONFIG.doubleJump ? jumpH * 0.8 : 0)) * 0.85;
    const reachX = 240;
    const floor = { type: 'floor', r: { left: 0, right: S.pageW, top: S.floorY, bottom: S.floorY } };
    const nodes = [...S.objects, floor];
    const sx = S.p.x + PW / 2;
    let start = floor;
    for (const o of nodes) {
      if (o.r.left < sx && o.r.right > sx && o.r.top >= S.p.y + PH - 2 && o.r.top < start.r.top) start = o;
    }
    const seen = new Set([start]);
    const queue = [start];
    while (queue.length) {
      const a = queue.shift();
      const lift = a.type === 'spring' ? springUp : up;
      for (const b of nodes) {
        if (seen.has(b)) continue;
        const gap = Math.max(0, b.r.left - a.r.right, a.r.left - b.r.right);
        if (gap > reachX) continue;
        if (a.r.top - b.r.top > lift) continue;
        seen.add(b);
        queue.push(b);
      }
    }
    S.reach = new Set([...seen].map((o) => o.el).filter(Boolean));

    const climb = jumpH * (CONFIG.doubleJump ? 1.6 : 0.9);
    S.supported = new Set();
    for (const b of nodes) {
      if (!b.el) continue;
      const ok = nodes.some((a) => a !== b && a.r.top > b.r.top + 20 &&
        a.r.top - b.r.top <= (a.type === 'spring' ? springUp : climb) &&
        Math.max(0, b.r.left - a.r.right, a.r.left - b.r.right) <= 140);
      if (ok) S.supported.add(b.el);
    }
  }

  const reachable = (o) => !S.reach || S.reach.has(o.el);

  function pickSpread(list, n, minDx, minDy) {
    const chosen = [];
    for (const o of list) {
      if (chosen.length >= n) break;
      const ocx = (o.r.left + o.r.right) / 2;
      if (chosen.some((c) => Math.abs(c.r.top - o.r.top) < minDy && Math.abs((c.r.left + c.r.right) / 2 - ocx) < minDx)) continue;
      chosen.push(o);
    }
    for (const o of list) { if (chosen.length >= n) break; if (!chosen.includes(o)) chosen.push(o); }
    return chosen;
  }

  function spawnFish() {
    const candidates = shuffle(S.objects.filter((o) => o.r.w >= 60 && o.r.top > S.topBar + 70 && reachable(o) &&
      !o.clip && (!S.supported || S.supported.has(o.el))));
    S.fish = pickSpread(candidates, CONFIG.fishCount, 260, 90).map((o, i) => {
      const gold = i === 0;
      const node = mk('div', 'pg-fish' + (gold ? ' pg-gold' : ''), '<span>🐟</span>');
      S.root.appendChild(node);
      return { el: o.el, ratio: 0.2 + Math.random() * 0.6, node, x: 0, y: 0, taken: false, gold, phase: Math.random() * 6.28, flip: false };
    });
  }

  function updateFish() {
    const p = S.p, now = performance.now();
    for (const f of S.fish) {
      if (f.taken) continue;
      const r = (S.rectOf && S.rectOf.get(f.el)) || pageRect(f.el);

      const swim = Math.sin(now / 700 + f.phase);
      f.flip = Math.cos(now / 700 + f.phase) > 0;
      f.x = clamp(r.left + f.ratio * r.w + swim * 26, r.left, r.right - FW);
      f.y = r.top - FH - 8;
      if (!S.waiting && overlap(p.x, p.y, PW, PH, f.x, f.y, FW, FH)) {
        f.taken = true;
        f.node.classList.add('pg-taken');
        setTimeout(() => f.node.remove(), 400);
        burst(f.x + FW / 2, f.y + FH / 2, f.gold ? 18 : 10, f.gold ? 'gold' : 'spark');
        if (f.gold) {
          S.lives = Math.min(CONFIG.lives, S.lives + 1);
          showToast('🐟✨ <b>Poisson doré !</b> +1 vie');
        }
        addScore(f.gold ? 300 : 100, f.x, f.y);
        sfx('fish');
        checkWin();
      }
    }
  }

  function spawnEnemies() {
    const p = S.p;
    const candidates = shuffle(S.objects.filter((o) => o.type === 'platform' && o.r.w >= 160 && Math.abs(o.r.top - p.y) > 300 && reachable(o)));
    const n = CONFIG.night && S.floorY < S.pageH ? CONFIG.enemyCount - 1 : CONFIG.enemyCount;
    const spots = pickSpread(candidates, n, 300, 150);
    if (spots.length < CONFIG.enemyCount) spots.push({ el: null });
    S.enemies = spots.map((o) => {
      const node = mk('div', 'pg-enemy', '<span>🐞</span>');
      S.root.appendChild(node);
      return { el: o.el, t: Math.random(), dir: Math.random() < 0.5 ? -1 : 1, speed: 1.3 + Math.random() * 1.4, alive: true, node, x: 0, y: 0, phase: Math.random() * 6.28 };
    });
  }

  function killEnemy(e) {
    e.alive = false;
    burst(e.x + EW / 2, e.y + EH / 2, 12, 'bug');
    e.node.classList.add('pg-dead');
    setTimeout(() => e.node.remove(), 400);
    addScore(50, e.x, e.y);
    sfx('stomp');
  }

  function updateEnemies(dt) {
    const p = S.p;
    for (const e of S.enemies) {
      if (!e.alive) continue;
      const r = e.el ? ((S.rectOf && S.rectOf.get(e.el)) || pageRect(e.el)) : { left: 0, top: S.floorY, w: S.pageW };
      const span = Math.max(1, r.w - EW);
      e.t += (e.dir * e.speed * dt) / span;
      if (e.t > 1) { e.t = 1; e.dir = -1; }
      if (e.t < 0) { e.t = 0; e.dir = 1; }
      e.x = r.left + e.t * span;

      e.y = r.top - EH - Math.max(0, Math.sin(performance.now() / 180 + e.phase)) * 10;
      if (!S.waiting && overlap(p.x + 8, p.y + 6, PW - 16, PH - 6, e.x, e.y, EW, EH)) {
        if (p.sliding) {
          killEnemy(e);
        } else if (p.vy > 0 && p.y + PH - e.y < 30) {
          killEnemy(e);
          p.vy = -11;
          p.airJumps = 1;
        } else {
          hurt();
        }
      }
    }
  }

  function throwBall() {
    if (S.ballCd > 0 || S.paused) return;
    S.ballCd = 12;
    const p = S.p;
    const node = mk('div', 'pg-ball');
    S.root.appendChild(node);
    S.balls.push({
      x: p.x + PW / 2 + p.facing * 26 - BS / 2, y: p.y + 30,
      vx: p.facing * CONFIG.snowballSpeed + p.vx * 0.3, vy: -2,
      life: 80, age: 0, node,
    });
    sfx('throw');
  }

  function updateBalls(dt) {
    S.ballCd = Math.max(0, S.ballCd - dt);
    for (const b of S.balls) {
      b.x += b.vx * dt;
      b.vy += 0.25 * dt;
      b.y += b.vy * dt;
      b.life -= dt;
      b.age += dt;
      for (const e of S.enemies) {
        if (e.alive && overlap(b.x, b.y, BS, BS, e.x, e.y, EW, EH)) { killEnemy(e); b.life = 0; break; }
      }
      if (b.life > 0 && b.age > 6) {
        const cx = b.x + BS / 2, cy = b.y + BS / 2;
        const hit = S.objects.find((o) => cx > o.r.left && cx < o.r.right && cy > o.r.top && cy < o.r.bottom);
        if (hit) { freeze(hit.el); b.life = 0; burst(cx, cy, 6, 'snow'); }
      }
      if (b.x < -20 || b.x > S.pageW || b.y > S.floorY) b.life = 0;
      if (b.life <= 0) b.node.remove();
    }
    S.balls = S.balls.filter((b) => b.life > 0);
  }

  function addScore(n, x, y) {
    S.combo = S.comboT > 0 ? S.combo + 1 : 1;
    S.comboT = 150;
    const mult = Math.min(S.combo, 5);
    S.maxCombo = Math.max(S.maxCombo || 1, S.combo);
    const pts = n * mult;
    S.score += pts;
    const node = mk('div', 'pg-pop' + (mult > 1 ? ' pg-pop-combo' : ''), `<span>+${pts}${mult > 1 ? ` <b>x${mult}</b>` : ''}</span>`);
    S.root.appendChild(node);
    place(node, x, y);
    setTimeout(() => node.remove(), 900);
  }

  function burst(x, y, n, kind) {
    for (let i = 0; i < n && S.parts.length < 160; i++) {
      const node = mk('div', 'pg-part pg-part-' + kind);
      S.root.appendChild(node);
      const a = Math.random() * Math.PI * 2, sp = (kind === 'puff' ? 1.5 : 3) + Math.random() * 4;
      const life = 28 + Math.random() * 24;
      S.parts.push({
        node, x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp - (kind === 'gold' ? 4 : 1.5),
        g: kind === 'puff' ? 0.03 : 0.25, life, max: life,
      });
    }
  }

  function updateParts(dt) {
    for (const q of S.parts) {
      q.x += q.vx * dt; q.y += q.vy * dt;
      q.vy += q.g * dt; q.vx *= 0.97;
      q.life -= dt;
      if (q.life <= 0) q.node.remove();
    }
    S.parts = S.parts.filter((q) => q.life > 0);
  }

  function updateArrow() {
    if (!S.arrow) return;
    const p = S.p;
    let best = null, bestD = Infinity;
    for (const ex of S.exhibits) {
      if (ex.restored) continue;
      const r = (S.rectOf && S.rectOf.get(ex.el)) || pageRect(ex.el);
      const d = Math.abs(r.top + r.h / 2 - (p.y + PH / 2)) + Math.abs(r.left + r.w / 2 - (p.x + PW / 2)) * 0.3;
      if (d < bestD) { bestD = d; best = r; }
    }
    let html = '', x = 0, y = 0;
    if (best) {
      const top = best.top - scrollY, bottom = best.bottom - scrollY;
      const meters = Math.max(1, Math.round(Math.abs(best.top - p.y) / 100));
      x = clamp(best.left + best.w / 2 - scrollX, 140, innerWidth - 140);
      if (bottom < S.topBar + 20) { html = `⬆ Pièce corrompue · ${meters} m`; y = S.topBar + 70; }
      else if (top > innerHeight) { html = `⬇ Pièce corrompue · ${meters} m`; y = innerHeight - 110; }
    }
    if (html !== S.arrowHtml) {
      S.arrow.innerHTML = html;
      S.arrow.style.display = html ? '' : 'none';
      S.arrowHtml = html;
    }
    if (html) S.arrow.style.transform = `translate(${x}px, ${y}px) translateX(-50%)`;
  }

  function elapsed() {
    const s = Math.floor((performance.now() - S.startTime) / 1000);
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  }

  function updateHud() {
    const got = S.fish.filter((f) => f.taken).length;
    let museum = '';
    if (S.exhibits.length) {
      const done = S.exhibits.filter((x) => x.restored).length;
      const ratio = done / S.exhibits.length;
      const year = Math.round(CONFIG.yearStart + ratio * (CONFIG.yearEnd - CONFIG.yearStart));
      museum = `<span>🏛️ ${done}/${S.exhibits.length}</span>` +
        `<span class="pg-timeline"><i style="width:${ratio * 100}%"></i><em>${year}</em></span>`;
    }
    const html = museum +
      `<span>🐟 ${got}/${S.fish.length}</span>` +
      `<span>${'❤️'.repeat(Math.max(0, S.lives))}${'🖤'.repeat(Math.max(0, CONFIG.lives - S.lives))}</span>` +
      `<span>⏱ ${elapsed()}</span>` +
      `<span>⭐ ${S.score}</span>` +
      (S.combo > 1 && S.comboT > 0 ? `<span class="pg-combo">🔥 x${Math.min(S.combo, 5)}</span>` : '');
    if (html !== S.hudHtml) { S.hud.innerHTML = html; S.hudHtml = html; }
  }

  function updateCamera() {
    const p = S.p;
    const my = innerHeight * 0.3, mx = innerWidth * 0.3;
    let tx = scrollX, ty = scrollY;
    if (p.y - scrollY < my) ty = p.y - my;
    else if (p.y + PH - scrollY > innerHeight - my) ty = p.y + PH - innerHeight + my;
    if (p.x - scrollX < mx) tx = p.x - mx;
    else if (p.x + PW - scrollX > innerWidth - mx) tx = p.x + PW - innerWidth + mx;
    if (Math.abs(tx - scrollX) > 0.5 || Math.abs(ty - scrollY) > 0.5) {
      window.scrollTo({ left: scrollX + (tx - scrollX) * 0.25, top: scrollY + (ty - scrollY) * 0.25, behavior: 'instant' });
    }
  }

  function render() {
    const p = S.p;
    place(S.pingu, p.x, p.y);
    const c = S.pingu.classList;
    c.toggle('pg-left', p.facing < 0);
    c.toggle('pg-walking', p.onGround && Math.abs(p.vx) > 0.1);
    c.toggle('pg-air', !p.onGround && !p.climbing);
    c.toggle('pg-climb', p.climbing);
    c.toggle('pg-hurt', p.invuln > 0);
    c.toggle('pg-slide', !!p.sliding);
    c.toggle('pg-spin', p.spin > 0);
    c.toggle('pg-squash', p.squash > 0);
    c.toggle('pg-idle', p.onGround && Math.abs(p.vx) < 0.1);
    for (const f of S.fish) if (!f.taken) place(f.node, f.x, f.y, f.flip);
    for (const q of S.parts) {
      q.node.style.transform = `translate(${q.x - S.offX}px, ${q.y - S.offY}px) scale(${Math.max(0.1, q.life / q.max)})`;
    }
    updateArrow();
    for (const e of S.enemies) if (e.alive) place(e.node, e.x, e.y, e.dir > 0);
    for (const b of S.balls) place(b.node, b.x, b.y);
    place(S.ice, 0, S.floorY);
    S.ice.style.width = S.pageW + 'px';
    S.ice.style.display = S.floorY < S.pageH ? '' : 'none';
    if (S.night) {
      const lx = p.x + PW / 2 - scrollX, ly = p.y + PH / 2 - scrollY;
      S.night.style.transform = `translate3d(${lx}px, ${ly}px, 0)`;
    }
  }

  function loop(now) {
    if (!S.running) return;

    const dt = Math.min((now - S.last) / 16.667, 4);
    S.last = now;
    if (!S.paused) {
      if (now - S.lastCollect > 2500) { collectElements(); S.frame = 0; }
      if ((S.frame = (S.frame || 0) + 1) % 3 === 1) updateRects();
      if (S.waiting) {

        const p = S.p, r = p.standOn && S.rectOf && S.rectOf.get(p.standOn.el);
        if (r) p.y = r.top - PH;
        S.startTime = now;
        updateEnemies(dt);
        updateFish();
        updateCamera();
        render();
        place(S.ready, p.x + PW / 2, p.y - 18);
        updateHud();
        S.raf = requestAnimationFrame(loop);
        return;
      }

      const steps = Math.ceil(dt / 1.25);
      for (let i = 0; i < steps; i++) {
        updatePingu(dt / steps);
        updateEnemies(dt / steps);
        updateBalls(dt / steps);
        if (!S.running || S.paused) break;
      }
      updateParts(dt);
      S.comboT = Math.max(0, S.comboT - dt);
      updateFish();
      updateCamera();
      render();
      updateHud();
    }
    S.raf = requestAnimationFrame(loop);
  }

  function onKeyDown(e) {
    if (!S.running) return;
    const t = e.target;
    if (t && t !== document.body && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
    if (e.code === 'Escape') { stopGame(); return; }
    if (S.paused) return;
    if (GAME_KEYS.has(e.code)) {
      e.preventDefault();
      if (S.waiting) {
        S.waiting = false;
        S.startTime = performance.now();
        if (S.ready) { S.ready.remove(); S.ready = null; }
      }
    }
    if (!e.repeat) {
      const isUp = e.code === 'ArrowUp' || e.code === 'KeyW';
      if (e.code === 'Space' || (isUp && !S.p.onLadder)) S.jumpBuffer = 8;
      if (e.code === 'KeyX' || e.code === 'KeyF') throwBall();
      if (e.code === 'ArrowDown' || e.code === 'KeyS') S.dropBuffer = 8;
    }
    S.keys[e.code] = true;
  }

  function onKeyUp(e) {
    S.keys[e.code] = false;

    if (S.running && S.p && (e.code === 'Space' || e.code === 'ArrowUp' || e.code === 'KeyW') && !S.p.climbing && S.p.vy < -4) {
      S.p.vy *= 0.5;
    }
  }

  function showOverlay(html, buttons, cls = '') {
    hideOverlay();
    const ov = mk('div', 'pg-overlay');
    const card = mk('div', 'pg-card ' + cls, html);
    const row = mk('div', 'pg-actions');
    buttons.forEach((b, i) => {
      const btn = mk('button', i === 0 ? 'pg-btn' : 'pg-btn pg-btn-ghost', b.label);
      btn.addEventListener('click', b.action);
      row.appendChild(btn);
    });
    card.appendChild(row);
    ov.appendChild(card);
    S.ui.appendChild(ov);
    S.overlay = ov;
    setTimeout(() => row.firstChild && row.firstChild.focus(), 30);
  }

  function hideOverlay() {
    if (S.overlay) { S.overlay.remove(); S.overlay = null; }
  }

  function getRecord() {
    try { return JSON.parse(localStorage.getItem('pingu-record')) || null; } catch (_) { return null; }
  }
  function saveRecord(score, time) {
    const old = getRecord();
    if (old && old.score >= score) return false;
    try { localStorage.setItem('pingu-record', JSON.stringify({ score, time })); } catch (_) {}
    return true;
  }
  const mascotImg = (cls) => (CONFIG.pinguImage ? `<img class="${cls}" src="${CONFIG.pinguImage}" alt="Pingu, mascotte KPS" draggable="false">` : `<span class="${cls} pg-emoji-mascot">🐧</span>`);

  function showIntro() {
    const museum = museumMode();
    const rec = getRecord();
    const nEx = Math.min(CONFIG.exhibitCount, document.querySelectorAll(CONFIG.exhibitSel).length);
    showOverlay(`
      <div class="pg-hero">
        <div class="pg-sky"></div>
        <div class="pg-beam"></div>
        <span class="pg-floater pg-f1">🐞</span><span class="pg-floater pg-f2">🐟</span><span class="pg-floater pg-f3">🐞</span><span class="pg-floater pg-f4">❄️</span>
        ${mascotImg('pg-hero-mascot')}
        <div class="pg-hero-shadow"></div>
      </div>
      <p class="pg-kicker">${museum ? 'Mission de nuit · Musée 2046' : 'Mini-jeu · Défi KPS'}</p>
      <h2 class="pg-title">${museum ? 'Une nuit au musée' : 'Pingu prend la page !'}</h2>
      <p class="pg-pitch">${museum
        ? `Minuit. Des <b>bugs temporels</b> ont corrompu <b>${nEx} pièces</b> de l'exposition.
           Aide Pingu à sauver la chronologie <b>${CONFIG.yearStart} → ${CONFIG.yearEnd}</b> avant qu'il ne soit trop tard !`
        : `Une tempête de bugs a dispersé les <b>${CONFIG.fishCount} poissons</b> de Pingu dans la page. À toi de jouer !`}</p>
      <div class="pg-tiles">
        ${museum ? '<div class="pg-tile" style="--d:0"><i>🏛️</i><b>Rebondis</b><span>sur les pièces corrompues pour les restaurer</span></div>' : ''}
        <div class="pg-tile" style="--d:1"><i>🐞</i><b>Écrase</b><span>les bugs : saut, glissade ou boule de neige</span></div>
        <div class="pg-tile" style="--d:2"><i>🐟</i><b>Croque</b><span>les poissons · le doré rend une vie</span></div>
        <div class="pg-tile" style="--d:3"><i>🔥</i><b>Enchaîne</b><span>pour un combo jusqu'à ×5</span></div>
      </div>
      <p class="pg-htmlline">Ici, <b>la page est le niveau</b> : <code>&lt;p&gt;</code> <code>&lt;h1&gt;</code> plateformes ·
        <code>&lt;button&gt;</code> trampolines${pageHas(SEL.ladder) ? ' · <code>&lt;ul&gt;</code> échelles' : ''}${pageHas(SEL.solid) ? ' · <code>&lt;img&gt;</code> murs' : ''}</p>
      <div class="pg-keysrow">
        <span><kbd>←</kbd><kbd>→</kbd> bouger</span>
        <span><kbd>Espace</kbd> sauter ×2</span>
        <span><kbd>Maj</kbd> glisser</span>
        <span><kbd>↓</kbd> descendre</span>
        <span><kbd>X</kbd> neige</span>
      </div>
      <p class="pg-record">${rec
        ? `🏆 Record à battre : <b>${rec.score} pts</b> en ${rec.time}`
        : '🏆 Aucun record pour l\'instant — sois le premier !'}</p>`,
    [{ label: '▶ Commencer la mission', action: beginGame }, { label: 'Plus tard', action: hideOverlay }], 'pg-card-intro');
  }

  function win() {
    S.paused = true;
    const time = elapsed();
    const fishGot = S.fish.filter((f) => f.taken).length;
    const total = S.score + S.lives * 200;
    const stars = 1 + (fishGot >= Math.ceil(S.fish.length / 2) ? 1 : 0) + (fishGot === S.fish.length && S.lives === CONFIG.lives ? 1 : 0);
    const record = saveRecord(total, time);
    fanfare();
    showOverlay(`
      <div class="pg-win-hero">
        <div class="pg-rays"></div>
        <div class="pg-halo"></div>
        ${mascotImg('pg-dance')}
        <span class="pg-spark pg-s1">✨</span><span class="pg-spark pg-s2">⭐</span><span class="pg-spark pg-s3">✨</span>
      </div>
      <div class="pg-stars">${[0, 1, 2].map((i) => `<span class="${i < stars ? 'on' : ''}" style="--i:${i}">★</span>`).join('')}</div>
      <h2 class="pg-title pg-gold-text">${S.exhibits.length ? 'Chronologie restaurée !' : 'Bravo !'}</h2>
      <p class="pg-pitch">${S.exhibits.length ? 'Pingu a sauvé le musée' : 'Pingu a retrouvé ses poissons'} en <b>${time}</b></p>
      <div class="pg-bigscore"><span class="pg-count" data-to="${total}">0</span><small>pts</small></div>
      ${record ? '<div class="pg-newrecord">🏆 Nouveau record !</div>' : ''}
      ${S.exhibits.length ? `<ol class="pg-chrono">${[...S.exhibits].sort((a, b) => a.info.annee - b.info.annee)
        .map((x, i) => `<li style="--i:${i}"><b>${x.info.annee}</b> ${x.info.titre}</li>`).join('')}</ol>` : ''}
      <div class="pg-statrow">
        <span>🐟 <b>${fishGot}/${S.fish.length}</b></span>
        <span>❤️ <b>${S.lives}/${CONFIG.lives}</b></span>
        <span>🔥 combo max <b>×${Math.min(S.maxCombo || 1, 5)}</b></span>
      </div>`,
    [{ label: '↻ Rejouer', action: restart }, { label: 'Quitter', action: stopGame }], 'pg-card-win');
    const ov = S.overlay;
    const cv = mk('canvas', 'pg-confetti');
    ov.appendChild(cv);
    confetti(cv);
    countUp(ov.querySelector('.pg-count'));
  }

  const TIPS = [
    '💡 Astuce : la <b>glissade</b> (Maj) écrase les bugs sans risque.',
    '💡 Astuce : saute <b>sur</b> un bug pour l\'écraser et regagner ton double saut.',
    '💡 Astuce : le <b>poisson doré</b> te rend une vie.',
    '💡 Astuce : <b>X</b> lance une boule de neige, parfait pour les bugs en hauteur.',
    '💡 Astuce : suis la <b>flèche violette</b> pour trouver la pièce corrompue la plus proche.',
  ];
  function gameOver() {
    S.paused = true;
    const done = S.exhibits.filter((x) => x.restored).length;
    const fishGot = S.fish.filter((f) => f.taken).length;
    saveRecord(S.score, elapsed());
    sadTrombone();
    showOverlay(`
      <div class="pg-sad">
        <div class="pg-sad-mascot">
          ${mascotImg('pg-sad-img')}
          <span class="pg-brow pg-brow-l"></span><span class="pg-brow pg-brow-r"></span>
          <span class="pg-tear pg-tear-l"></span><span class="pg-tear pg-tear-r"></span>
          <span class="pg-tear pg-tear-l pg-late"></span><span class="pg-tear pg-tear-r pg-late"></span>
          <span class="pg-tissue"></span>
        </div>
        <div class="pg-puddle"></div>
      </div>
      <h2 class="pg-title pg-sad-title">Les bugs ont eu Pingu…</h2>
      <p class="pg-pitch">Il sèche ses larmes… et il est prêt à y retourner avec toi !</p>
      ${S.exhibits.length ? `
      <div class="pg-progress">
        <div class="pg-progress-label"><span>🏛️ Pièces restaurées</span><b>${done}/${S.exhibits.length}</b></div>
        <div class="pg-bar"><i style="width:${(done / S.exhibits.length) * 100}%"></i></div>
      </div>` : ''}
      <div class="pg-statrow">
        <span>🐟 <b>${fishGot}/${S.fish.length}</b></span>
        <span>⭐ <b>${S.score}</b> pts</span>
        <span>⏱ <b>${elapsed()}</b></span>
      </div>
      <p class="pg-tip">${TIPS[Math.random() * TIPS.length | 0]}</p>`,
    [{ label: '↻ Réessayer', action: restart }, { label: 'Quitter', action: stopGame }], 'pg-card-sad');
  }

  function tone(freq, dur, type, delay, vol = 0.06) {
    const ctx = S.audio;
    if (!ctx) return;
    try {
      const o = ctx.createOscillator(), g = ctx.createGain(), t = ctx.currentTime + delay;
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + 0.02);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(ctx.destination);
      o.start(t); o.stop(t + dur + 0.05);
    } catch (_) {}
  }
  function fanfare() {
    [[523, 0], [659, 0.12], [784, 0.24], [1046, 0.36], [784, 0.52], [1046, 0.64]]
      .forEach(([f, d]) => tone(f, d === 0.64 ? 0.6 : 0.18, 'triangle', d, 0.07));
  }
  function sadTrombone() {
    [[392, 0], [370, 0.35], [349, 0.7], [330, 1.05]].forEach(([f, d], i) => tone(f, i === 3 ? 0.9 : 0.32, 'sawtooth', d, 0.035));
  }

  function countUp(node) {
    if (!node) return;
    const to = +node.dataset.to, t0 = performance.now(), dur = 1600;
    const step = (now) => {
      if (!node.isConnected) return;
      const k = Math.min(1, (now - t0) / dur);
      node.textContent = Math.round(to * (1 - Math.pow(1 - k, 3)));
      if (k < 1) requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }

  function confetti(cv) {
    if (!cv) return;
    const ctx = cv.getContext('2d');
    const W = cv.width = innerWidth, H = cv.height = innerHeight;
    const colors = ['#e6c35c', '#ffd54a', '#ff8c1a', '#8f5bff', '#6fe6ff', '#ff5a7a', '#ffffff'];
    const bits = Array.from({ length: 160 }, (_, i) => ({
      x: W / 2 + (Math.random() - 0.5) * 200, y: H * 0.35,
      vx: (Math.random() - 0.5) * 18, vy: -6 - Math.random() * 14,
      r: Math.random() * 6.28, vr: (Math.random() - 0.5) * 0.4,
      w: 6 + Math.random() * 8, h: 4 + Math.random() * 6,
      c: colors[i % colors.length], fish: i % 23 === 0,
    }));
    const t0 = performance.now();
    const frame = (now) => {
      if (!cv.isConnected) return;
      ctx.clearRect(0, 0, W, H);
      for (const b of bits) {
        b.vy += 0.32; b.vx *= 0.985; b.x += b.vx; b.y += b.vy; b.r += b.vr;
        if (b.y > H + 20 && now - t0 < 4500) { b.y = -20; b.x = Math.random() * W; b.vy = 2 + Math.random() * 3; }
        ctx.save();
        ctx.translate(b.x, b.y);
        ctx.rotate(b.r);
        if (b.fish) { ctx.font = '22px serif'; ctx.fillText('🐟', -11, 8); }
        else { ctx.fillStyle = b.c; ctx.fillRect(-b.w / 2, -b.h / 2, b.w, b.h * Math.abs(Math.cos(b.r * 2))); }
        ctx.restore();
      }
      if (now - t0 < 9000) requestAnimationFrame(frame); else ctx.clearRect(0, 0, W, H);
    };
    requestAnimationFrame(frame);
  }

  const pageHas = (sel) => { const c = new Map(); return [...document.querySelectorAll(sel)].some((el) => !isGameNode(el) && el.getClientRects().length && !isAnchored(el, c)); };

  function startLabel() {
    return `<span class="pg-start-play">▶</span><span>${museumMode() ? 'Visite nocturne avec Pingu' : 'Jouer avec Pingu'}</span>`;
  }

  function museumMode() {
    return !!document.querySelector(CONFIG.exhibitSel);
  }

  function fixedTopBar() {
    let bottom = 0;
    for (const el of document.body.querySelectorAll('*')) {
      if (isGameNode(el)) continue;
      const pos = getComputedStyle(el).position;
      if (pos !== 'fixed' && pos !== 'sticky') continue;
      const r = el.getBoundingClientRect();
      if (r.top <= 4 && r.bottom > 0 && r.height < 160 && r.width > innerWidth * 0.5) bottom = Math.max(bottom, r.bottom);
    }
    return Math.round(bottom);
  }

  function placeAtStart() {
    const p = S.p;
    const vTop = scrollY + S.topBar + PH + 30, vBottom = scrollY + innerHeight * 0.8;
    const cx = scrollX + innerWidth / 2;
    const spots = S.objects.filter((o) => o.type === 'platform' && !o.clip && o.r.w >= PW + 40 &&
      o.r.top >= vTop && o.r.top <= vBottom && o.r.left >= scrollX - 1 && o.r.right <= scrollX + innerWidth + 1);
    if (!spots.length) return;

    const ty = scrollY + innerHeight * 0.55;
    const score = (o) => Math.abs(o.r.top - ty) + Math.abs((o.r.left + o.r.right) / 2 - cx) * 0.3;
    spots.sort((a, b) => score(a) - score(b));
    const o = spots[0];
    p.x = clamp(cx - PW / 2, o.r.left, o.r.right - PW);
    p.y = o.r.top - PH;
    p.vy = 0;
    p.onGround = true;
    p.standOn = o;
  }

  function beginGame() {
    hideOverlay();
    try { S.audio = S.audio || new (window.AudioContext || window.webkitAudioContext)(); } catch (_) { S.audio = null; }
    if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();

    S.root = mk('div');
    S.root.id = 'pg-root';
    document.body.appendChild(S.root);
    S.ice = mk('div', 'pg-ice');
    S.root.appendChild(S.ice);
    S.pingu = mk('div', 'pg-pingu', pinguHTML());
    S.root.appendChild(S.pingu);
    if (CONFIG.night) { S.night = mk('div', 'pg-night'); S.ui.appendChild(S.night); }
    S.hud = mk('div', 'pg-hud');
    S.hint = mk('div', 'pg-hint', '← → bouger · Espace sauter (x2 en l\'air) · Maj glisser · ↓ descendre · X boule de neige · Échap quitter');
    S.ui.appendChild(S.hud);
    S.ui.appendChild(S.hint);

    if (CONFIG.revealClass) document.querySelectorAll(CONFIG.exhibitSel).forEach((el) => el.classList.add(CONFIG.revealClass));
    collectElements();
    updateRects();
    S.topBar = fixedTopBar();
    S.ui.style.setProperty('--pg-top', S.topBar + 'px');
    S.hudHtml = '';
    S.arrow = mk('div', 'pg-arrow');
    S.arrow.style.display = 'none';
    S.arrowHtml = '';
    S.ui.appendChild(S.arrow);
    S.parts = [];
    S.combo = 0;
    S.comboT = 0;
    S.maxCombo = 1;
    S.p = {
      x: scrollX + innerWidth / 2 - PW / 2, y: scrollY + 5, vx: 0, vy: 0, facing: 1,
      onGround: false, coyote: 0, climbing: false, onLadder: false,
      dropTimer: 0, invuln: 0, standOn: null, airJumps: 1, sliding: false, spin: 0, squash: 0,
    };
    placeAtStart();
    computeReachable();
    setupExhibits();
    spawnFish();
    spawnEnemies();
    S.balls = [];
    S.keys = {};
    S.score = 0;
    S.lives = CONFIG.lives;
    S.startTime = performance.now();
    S.waiting = true;
    S.ready = mk('div', 'pg-ready', '<span>Prêt ? Bouge ou saute pour commencer !</span>');
    S.root.appendChild(S.ready);
    S.running = true;
    S.paused = false;
    document.body.classList.add('pg-playing');
    S.startBtn.innerHTML = '<span>✖ Quitter le jeu</span>';
    S.launch.classList.add('pg-on');
    if (S.exhibits.length) showToast('🔦 Trouve les pièces brouillées et rebondis dessus !');
    S.last = performance.now();
    S.raf = requestAnimationFrame(loop);
  }

  function stopGame() {
    S.running = false;
    S.paused = false;
    S.waiting = false;
    S.ready = null;
    cancelAnimationFrame(S.raf);
    hideOverlay();
    [S.root, S.hud, S.hint, S.night, S.toast, S.arrow].forEach((n) => n && n.remove());
    S.root = S.hud = S.hint = S.night = S.toast = S.ice = S.arrow = null;
    S.parts = [];
    clearTimeout(S.toastTimer);
    teardownExhibits();
    document.querySelectorAll('.pg-stepped, .pg-frozen, .pg-boing').forEach((el) => el.classList.remove('pg-stepped', 'pg-frozen', 'pg-boing'));
    S.stepped = null;
    document.body.classList.remove('pg-playing');
    S.startBtn.innerHTML = startLabel();
    if (S.launch) S.launch.classList.remove('pg-on');
  }

  function restart() {
    stopGame();
    beginGame();
  }

  function init() {
    S.ui = mk('div');
    S.ui.id = 'pg-ui';
    document.body.appendChild(S.ui);

    S.launch = mk('div', 'pg-launch', `
      <div class="pg-bubble">Psst… on sauve le musée ? 🐟</div>
      <div class="pg-peek-box">${mascotImg('pg-peek')}</div>`);
    S.startBtn = mk('button', 'pg-start', startLabel());
    S.startBtn.addEventListener('click', () => (S.running ? stopGame() : showIntro()));
    S.launch.appendChild(S.startBtn);
    S.ui.appendChild(S.launch);
    addEventListener('keydown', onKeyDown);
    addEventListener('keyup', onKeyUp);
    addEventListener('blur', () => { S.keys = {}; });
  }

  if (/[?&]pingu-debug/.test(location.search)) {
    window.pinguDebug = { state: S, win: () => win(), gameOver: () => gameOver(), teleport(x, y) { if (S.p) { S.p.x = x; S.p.y = y; S.p.vy = 0; } } };
  }

  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init);
  else init();
})();
