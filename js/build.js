/* =========================================================
   AGENTIC BUILD
   On every page load, three cursor "agents" assemble the hero:
   each one flies to a wireframe block, drags a selection box over it, and the
   real content wipes in. A fourth traces the ECG line, and the pulse starts once it is drawn. The head script adds .is-building to <html>; this file
   plays the build and removes the class. Any scroll, key or tap finishes it.
   ========================================================= */
(() => {
  const root = document.documentElement;
  if (!root.classList.contains('is-building')) return;

  const hero = document.querySelector('.hero');
  const targets = [...hero.querySelectorAll('[data-build]')];
  const ecg = hero.querySelector('.ecg');
  const AGENTS = [
    { name: 'extract', colour: '#5eead4', from: [-0.08, 1.05] },
    { name: 'load', colour: '#f4d35e', from: [1.08, 0.2] },
    { name: 'transform', colour: '#b7a9e0', from: [1.08, 1.05] },
    { name: 'monitor', colour: '#f87171', from: [-0.08, 0.6] }, // traces the ECG
  ];
  const GLIDE = 380, DRAG = 300, WIPE = 520, TRACE = 1700;
  const EASE = 'cubic-bezier(.22, 1, .36, 1)';

  const el = (cls, html = '') => {
    const n = document.createElement('div');
    n.className = cls;
    n.innerHTML = html;
    return n;
  };
  const place = (n, b) => Object.assign(n.style, { left: `${b.x}px`, top: `${b.y}px`, width: `${b.w}px`, height: `${b.h}px` });
  const box = t => {
    const h = hero.getBoundingClientRect(), r = t.getBoundingClientRect();
    return { x: r.left - h.left, y: r.top - h.top, w: r.width, h: r.height };
  };

  /* ---------- Stage: wireframe ghosts, agents, progress pill ---------- */
  const layer = el('build');
  layer.setAttribute('aria-hidden', 'true');
  hero.appendChild(layer);

  const ghosts = targets.map(t => {
    const g = el('build__ghost');
    place(g, box(t));
    layer.appendChild(g);
    return g;
  });

  const hb = hero.getBoundingClientRect();
  const agents = AGENTS.map(a => {
    const n = el('build__agent',
      '<svg viewBox="0 0 24 24"><path d="M3 2l16 9.5-7 1.6-3.6 6.4z"/></svg>' +
      `<span>${a.name}</span>`);
    n.style.setProperty('--agent', a.colour);
    const x = a.from[0] * hb.width, y = a.from[1] * hb.height;
    n.style.transform = `translate(${x}px, ${y}px)`;
    layer.appendChild(n);
    return { ...a, el: n, x, y };
  });
  const workers = agents.slice(0, -1), monitor = agents.at(-1);

  const hud = el('build-hud',
    `<span class="build-hud__dots">${AGENTS.map(a => `<i style="background:${a.colour}"></i>`).join('')}</span>` +
    `<span>${AGENTS.length} agents</span><span class="build-hud__sep">·</span>` +
    `<span class="build-hud__count">0 / ${targets.length} layers</span><span class="build-hud__sep">·</span>` +
    '<span class="build-hud__state">building</span>');
  hud.setAttribute('aria-hidden', 'true');
  document.body.appendChild(hud);
  const count = hud.querySelector('.build-hud__count');
  const state = hud.querySelector('.build-hud__state');

  /* ---------- Finish: reveal everything and clean up ---------- */
  let finished = false;
  const SKIP = ['wheel', 'touchmove', 'keydown', 'pointerdown'];
  const finish = () => {
    if (finished) return;
    finished = true;
    targets.forEach(t => t.classList.add('is-built'));
    ecg.getAnimations().forEach(an => an.cancel());
    root.classList.remove('is-building');
    layer.remove();
    hud.remove();
    SKIP.forEach(e => removeEventListener(e, finish));
    removeEventListener('resize', finish);
  };
  SKIP.forEach(e => addEventListener(e, finish, { passive: true }));
  addEventListener('resize', finish);

  // Loaded part-way down the page: nothing to watch, so skip straight to the end.
  if (hb.bottom < innerHeight * 0.5) return finish();

  /* ---------- One agent: glide, drag a selection, reveal ---------- */
  const move = (a, x, y, ms) => {
    const from = `translate(${a.x}px, ${a.y}px)`, to = `translate(${x}px, ${y}px)`;
    a.x = x; a.y = y;
    a.el.style.transform = to;
    return a.el.animate([{ transform: from }, { transform: to }], { duration: ms, easing: EASE }).finished;
  };

  const queue = targets.map((_, i) => i);
  let built = 0;

  const run = async a => {
    for (let i = queue.shift(); i !== undefined && !finished; i = queue.shift()) {
      const t = targets[i], b = box(t);
      await move(a, b.x, b.y, GLIDE);
      if (finished) return;

      const sel = el('build__sel',
        '<i></i><i></i><i></i><i></i>' +
        `<span>${Math.round(b.w)} × ${Math.round(b.h)}</span>`);
      sel.style.setProperty('--agent', a.colour);
      place(sel, b);
      layer.appendChild(sel);
      sel.animate(
        [{ clipPath: 'inset(-8px 100% 100% -8px)' }, { clipPath: 'inset(-8px -8px -40px -8px)' }],
        { duration: DRAG, easing: EASE, fill: 'forwards' });
      await move(a, b.x + b.w, b.y + b.h, DRAG);
      if (finished) return;

      ghosts[i].remove();
      t.classList.add('is-built');
      t.animate([{ clipPath: 'inset(-10% 100% -20% 0)' }, { clipPath: 'inset(-10% 0 -20% 0)' }], { duration: WIPE, easing: EASE });
      sel.animate([{ opacity: 1 }, { opacity: 0 }], { duration: WIPE, easing: EASE, fill: 'forwards' })
        .finished.then(() => sel.remove());
      count.textContent = `${++built} / ${targets.length} layers`;
    }
  };

  /* ---------- Monitor: trace the ECG line left to right ---------- */
  const trace = async a => {
    const path = ecg.querySelector('.ecg__base'), e = box(ecg), len = path.getTotalLength();
    // Sample the line. Keyframe offsets follow x, so the agent and the reveal move together.
    const pts = [];
    for (let l = 0; l <= len; l += 6) {
      const p = path.getPointAtLength(l);
      if (p.x > e.w) break;
      pts.push({ x: e.x + p.x, y: e.y + p.y, o: p.x / e.w });
    }
    pts[0].o = 0;
    pts.at(-1).o = 1;

    await move(a, pts[0].x, pts[0].y, GLIDE);
    if (finished) return;
    const end = pts.at(-1);
    a.x = end.x; a.y = end.y;
    a.el.style.transform = `translate(${end.x}px, ${end.y}px)`;
    ecg.animate([{ clipPath: 'inset(-40% 100% -40% 0)' }, { clipPath: 'inset(-40% 0 -40% 0)' }],
      { duration: TRACE, easing: 'linear', fill: 'forwards' });
    await a.el.animate(pts.map(p => ({ transform: `translate(${p.x}px, ${p.y}px)`, offset: p.o })),
      { duration: TRACE, easing: 'linear' }).finished;
    if (finished) return;
    ecg.classList.add('is-live');
  };

  const start = () => Promise.all([
    ...workers.map((a, i) => new Promise(r => setTimeout(r, i * 140)).then(() => run(a))),
    trace(monitor),
  ]).then(() => {
    if (finished) return;
    state.textContent = '● live';
    hud.classList.add('is-done');
    agents.forEach(a => a.el.classList.add('is-leaving'));
    setTimeout(finish, 900);
  });

  // Wait for fonts so every box is measured at its final size.
  document.fonts.ready.then(() => {
    if (finished) return;
    targets.forEach((t, i) => place(ghosts[i], box(t)));
    start();
  });
})();
