/* =========================================================
   TOOLKIT STAR SCHEMA
   Evidence (projects, work, modules, courses) is the fact table, tools are dimensions (all in the HTML).
   Tap a tool or a project: the matching rows light up and the query bar
   types out the join. Tap the selected row again to reset.
   ========================================================= */
(() => {
  const box = document.querySelector('.schema');
  if (!box) return;
  const reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const sql = box.querySelector('.schema__sql');
  const res = box.querySelector('.schema__res');
  const fact = box.querySelector('.tbl--fact');
  const projects = [...fact.querySelectorAll('[data-proj]')];
  const tools = [...box.querySelectorAll('[data-tool]')];
  const dims = [...box.querySelectorAll('[data-dim]')];
  const toolsOf = p => p.dataset.tools.split('|');
  const esc = s => s.replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  const lit = s => esc(s.replace(/'/g, "''")); // SQL string literal
  const rows = n => `→ ${n} row${n === 1 ? '' : 's'}`;
  const reset = [sql.innerHTML, res.textContent];

  /* ---------- Relationship lines (wide screens only) ---------- */
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('aria-hidden', 'true');
  box.prepend(svg);
  const drawLinks = () => {
    if (getComputedStyle(svg).display === 'none') return;
    const b = box.getBoundingClientRect(), f = fact.getBoundingClientRect();
    svg.setAttribute('viewBox', `0 0 ${b.width} ${b.height}`);
    svg.innerHTML = dims.map((t, i) => {
      const r = t.getBoundingClientRect(), left = r.right <= f.left, d = left ? 1 : -1;
      const sx = (left ? r.right : r.left) - b.left, sy = r.top + 18 - b.top;
      const ex = (left ? f.left : f.right) - b.left, ey = f.top + 40 + (i % 3) * ((f.height - 80) / 2) - b.top;
      const mx = (sx + ex) / 2;
      // Curve from the dimension to the fact table, ending in a crow's foot ("many").
      return `<path data-dim="${t.dataset.dim}" d="M${sx} ${sy} C${mx} ${sy} ${mx} ${ey} ${ex} ${ey}` +
        ` M${ex - d * 10} ${ey} L${ex} ${ey - 6} M${ex - d * 10} ${ey} L${ex} ${ey + 6}"/>`;
    }).join('');
  };
  new ResizeObserver(drawLinks).observe(box);

  /* ---------- Query bar: types the SQL, then shows the result ---------- */
  let timer = 0;
  const typeQuery = (html, result) => {
    clearTimeout(timer);
    res.textContent = '';
    if (reduce) { sql.innerHTML = html; res.textContent = result; return; }
    const plain = html.replace(/<[^>]+>/g, '').replace(/&#39;/g, "'").replace(/&amp;/g, '&');
    let i = 0;
    const tick = () => {
      i = Math.min(plain.length, i + 3);
      sql.textContent = plain.slice(0, i);
      if (i < plain.length) timer = setTimeout(tick, 12);
      else { sql.innerHTML = html; res.textContent = result; }
    };
    tick();
  };

  /* ---------- Selection ---------- */
  const light = (hitRows, hitDims) => {
    [...projects, ...tools].forEach(r => r.classList.toggle('is-hit', hitRows.includes(r)));
    svg.querySelectorAll('path').forEach(p => p.classList.toggle('is-hit', hitDims.includes(p.dataset.dim)));
  };

  box.addEventListener('click', e => {
    const row = e.target.closest('.tbl__row');
    if (!row) return;
    const wasSelected = row.classList.contains('is-sel');
    box.querySelectorAll('.is-sel').forEach(r => r.classList.remove('is-sel'));

    if (wasSelected) {
      box.classList.remove('has-sel');
      light([], []);
      typeQuery(...reset);
      return;
    }
    box.classList.add('has-sel');
    row.classList.add('is-sel');

    if (row.dataset.tool) {
      const tool = row.dataset.tool, dim = row.closest('[data-dim]').dataset.dim;
      const hits = projects.filter(p => toolsOf(p).includes(tool));
      light(hits, [dim]);
      typeQuery(`<b>SELECT</b> f.source <b>FROM</b> <i>fct_evidence</i> f <b>JOIN</b> <i>${dim}</i> d <b>USING</b> (tool_key) <b>WHERE</b> d.tool = '${lit(tool)}';`, rows(hits.length));
    } else {
      const used = toolsOf(row);
      const hits = tools.filter(t => used.includes(t.dataset.tool));
      light(hits, [...new Set(hits.map(t => t.closest('[data-dim]').dataset.dim))]);
      typeQuery(`<b>SELECT</b> tool <b>FROM</b> <i>bridge_evidence_tool</i> <b>WHERE</b> source = '${lit(row.dataset.proj)}';`, rows(hits.length));
    }
  });
})();
