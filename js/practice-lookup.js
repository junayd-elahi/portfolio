/* GP practice lookup on the NHS project page: find a practice, see its monthly rate against the national rate.
   Data: data/nhs-practices.json, written by scripts/nhs_site_data.py from the pipeline's database. */
(() => {
  const root = document.getElementById('lookup');
  if (!root) return;
  const form = root.querySelector('.lookup');
  const input = root.querySelector('#practiceSearch');
  const results = root.querySelector('#practiceResults');
  const card = root.querySelector('#practiceCard');
  const url = new URL('../data/nhs-practices.json', document.currentScript.src);
  const month = ym => new Date(+ym.slice(0, 4), +ym.slice(5) - 1).toLocaleString('en-GB', { month: 'short', year: 'numeric' });
  const times = r => `${r.toFixed(2)}×`;
  const ordinal = n => n + (['th', 'st', 'nd', 'rd'][(n % 100 - 20) % 10] || ['th', 'st', 'nd', 'rd'][n % 100] || 'th');
  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

  let data; // the loaded practices
  let loading; // the one request for them, made on first use
  const load = () => (loading ??= fetch(url)
    .then(r => { if (!r.ok) throw new Error(`${r.status} for ${url}`); return r.json(); })
    .then(d => { data = d; }));

  // Show the lookup only once its data file is published (scripts/nhs_site_data.py writes it).
  fetch(url, { method: 'HEAD' }).then(r => {
    if (!r.ok) return;
    root.querySelector('#lookupPending').remove();
    form.hidden = false;
  });
  form.addEventListener('submit', e => e.preventDefault());

  const search = q => {
    const query = q.trim().toLowerCase();
    if (query.length < 2) return [];
    return data.practices.filter(([code, name]) => code.toLowerCase().startsWith(query) || name.toLowerCase().includes(query)).slice(0, 8);
  };

  const showResults = matches => {
    results.replaceChildren(...matches.map(p => {
      const li = el('li');
      const b = el('button', 'lookup__hit');
      b.type = 'button';
      b.append(el('span', '', p[1]), el('small', '', `${p[0]}, ${p[2]}`));
      b.addEventListener('click', () => { showPractice(p); results.replaceChildren(); input.value = p[1]; });
      li.append(b);
      return li;
    }));
    if (!matches.length && input.value.trim().length >= 2) results.append(el('li', 'lookup__none', 'No practice matches that name or code.'));
  };

  const chart = (ratios, high, threshold) => {
    const top = Math.max(2, Math.ceil(Math.max(...ratios.filter(r => r !== null)) * 2) / 2);
    const box = el('div', 'lookup__chart');
    const known = ratios.filter(r => r !== null);
    box.setAttribute('role', 'img');
    box.setAttribute('aria-label', `Monthly rate between ${times(Math.min(...known))} and ${times(Math.max(...known))} the national rate`);
    for (const [at, text, cls] of [[1, 'National rate', ''], [threshold, `${threshold}×`, ' lookup__line--threshold']]) {
      const line = el('span', 'lookup__line' + cls, text);
      line.style.bottom = `${(at / top) * 100}%`;
      box.append(line);
    }
    ratios.forEach((r, i) => {
      const bar = el('i', r === null ? 'is-missing' : high[i] === '1' ? 'is-high' : '');
      bar.style.height = r === null ? '100%' : `${(Math.min(r, top) / top) * 100}%`;
      bar.title = `${month(data.months[i])}: ${r === null ? 'no data' : times(r)}`;
      box.append(bar);
    });
    return box;
  };

  const showPractice = ([code, name, icb, ratios, rank, flags]) => {
    const known = ratios.filter(r => r !== null);
    const high = [...flags].filter(f => f === '1').length; // exact, from the unrounded ratios
    const mean = known.reduce((a, b) => a + b, 0) / known.length;
    const head = el('div', 'lookup__head');
    head.append(el('h3', '', name), el('p', 'lookup__where', `${code}, ${icb}`));
    const stats = el('dl', 'lookup__stats');
    for (const [term, value] of [
      ['Months above ' + data.threshold + '×', `${high} of ${data.months.length}`],
      ['Average rate', `${times(mean)} the national rate`],
      ['Rank', rank ? `${ordinal(rank)} highest of ${data.ranked.toLocaleString('en-GB')}` : `Not ranked: data for ${known.length} of ${data.months.length} months`],
    ]) {
      const row = el('div');
      row.append(el('dt', '', term), el('dd', '', value));
      stats.append(row);
    }
    const axis = el('p', 'lookup__axis');
    axis.append(el('span', '', month(data.months[0])), el('span', '', month(data.months.at(-1))));
    const verdict = high === data.months.length
      ? `This practice is one of ${data.outliers} above ${data.threshold}× the national rate in every month.`
      : `This practice was above ${data.threshold}× the national rate in ${high} of the ${known.length} months it has data for.`;
    card.replaceChildren(head, stats, chart(ratios, flags, data.threshold), axis, el('p', 'lookup__verdict', verdict));
    card.hidden = false;
  };

  input.addEventListener('focus', () => load().catch(fail), { once: true });
  input.addEventListener('input', () => load().then(() => showResults(search(input.value))).catch(fail));
  const fail = err => { card.replaceChildren(el('p', 'lookup__error', `The practice data could not be loaded (${err.message}). Please try again later.`)); card.hidden = false; };
})();
