// Storefront. Reads the live catalog from /api; if the backend is not reachable it shows the last saved
// snapshot and says so, and forms do not pretend to save.
const $ = (s, el = document) => el.querySelector(s);
const main = $('#main'), dlg = $('#dlg');
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = (c) => '$' + (c / 100).toLocaleString('en-US', { minimumFractionDigits: c % 100 ? 2 : 0, maximumFractionDigits: 2 });
const state = { products: [], categories: [], guides: [], pages: [], live: false };

const ICONS = {
  power: '<path d="M13 2 5 14h6l-1 8 8-12h-6z"/>',
  water: '<path d="M12 3c4 5 6 8 6 11a6 6 0 0 1-12 0c0-3 2-6 6-11z"/>',
  food: '<path d="M5 8h14v11H5zM5 8l2-4h10l2 4M9 12h6"/>',
  comms: '<path d="M12 12v9M8 16a5 5 0 0 1 0-8M16 8a5 5 0 0 1 0 8M5 19a9 9 0 0 1 0-14M19 5a9 9 0 0 1 0 14"/>',
  signal: '<path d="M12 3 4 6v6c0 5 3.5 8 8 9 4.5-1 8-4 8-9V6zM8 8l8 8"/>',
  knowledge: '<path d="M4 5h6a2 2 0 0 1 2 2v12a2 2 0 0 0-2-2H4zM20 5h-6a2 2 0 0 0-2 2v12a2 2 0 0 1 2-2h6z"/>',
  medical: '<path d="M9 4h6v5h5v6h-5v5H9v-5H4V9h5z"/>',
  kits: '<path d="M6 8h12v12H6zM9 8V5a3 3 0 0 1 6 0v3M6 13h12"/>',
};
const icon = (cat) => `<svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.7" stroke-linejoin="round" stroke-linecap="round">${ICONS[cat] || ICONS.kits}</svg>`;
const when = (t) => new Date(String(t).replace(' ', 'T') + (String(t).length > 10 ? 'Z' : 'T12:00:00Z'));
const day = (t) => { const d = when(t), today = new Date(); return d.toDateString() === today.toDateString() ? 'today' : d.toLocaleDateString('en-US', { month: 'short', day: 'numeric' }); };
let opened = 0; // when the oldest listing was added: stock from opening day is not "new"
const isNew = (p) => Date.now() - when(p.created_at) < 14 * 864e5 && when(p.created_at) - opened > 864e5;
const catName = (id) => (state.categories.find((c) => c[0] === id) || [id, id])[1];

async function api(path, body, headers = {}) {
  const r = await fetch('/api/' + path, body ? { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body: JSON.stringify(body) } : { headers });
  const data = await r.json();
  if (!r.ok) throw new Error(data.error || 'Request failed');
  return data;
}

async function load() {
  const content = await (await fetch('content.json')).json();
  Object.assign(state, content);
  try { const c = await api('catalog'); state.products = c.products; state.live = true; }
  catch { state.products = (await (await fetch('catalog.json')).json()).products; }
  opened = Math.min(...state.products.map((p) => +when(p.created_at)));
  $('#cats').innerHTML = state.categories.map((c) => `<a href="#/c/${c[0]}" data-cat="${c[0]}">${esc(c[1])}</a>`).join('');
}

const shot = (p, cls = '') => `<span class="shot ${cls}">${icon(p.category)}${p.image_url ? `<img src="${esc(p.image_url)}" alt="" loading="lazy" onerror="this.remove()">` : ''}</span>`;
const card = (p) => { const out = p.status === 'sold_out';
  return `<a class="card${out ? ' out' : ''}" href="#/p/${esc(p.slug)}"><span style="position:relative">${out ? '<span class="badge gone">Sold out</span>' : isNew(p) ? '<span class="badge new">New</span>' : ''}${shot(p)}</span>
  <span class="meta"><em>${esc(p.brand)}</em><h3>${esc(p.title)}</h3><p>${esc(p.blurb)}</p><span class="cost">${out ? 'Get notified' : money(p.price_cents)}</span></span></a>`; };
const rows = (list) => list.length ? `<div class="grid">${list.map(card).join('')}</div>` : '';
const band = (title, note, body, link = '') => `<section class="band"><div class="band-head"><div><h2>${title}</h2>${note ? `<p>${note}</p>` : ''}</div>${link}</div>${body}</section>`;
const liveFirst = (a, b) => (a.status > b.status) - (a.status < b.status);

function captureForm(id, button, extra = '') {
  return `<form class="cap" id="${id}" novalidate>${extra}
    <label class="sr" for="${id}-e">Email address</label><input id="${id}-e" name="email" type="email" placeholder="you@example.com" required autocomplete="email">
    <span class="trap" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></span>
    <button class="btn" type="submit">${button}</button><p class="msg" role="status"></p></form>`;
}
function wire(id, path, extra, done) {
  const f = $('#' + id); if (!f) return;
  f.addEventListener('submit', async (e) => {
    e.preventDefault();
    const msg = $('.msg', f), data = Object.fromEntries(new FormData(f));
    msg.className = 'msg';
    if (!state.live) { msg.textContent = 'This is a preview. Nothing was saved.'; return; }
    try { await api(path, { ...data, ...extra() }); msg.textContent = done; f.reset(); }
    catch (err) { msg.className = 'msg err'; msg.textContent = err.message; }
  });
}
const signup = () => `<section class="signup"><div><h2>Dispatches from before the uprising</h2><p>One useful email a week: how to use what you own, what is newly in stock, and what is worth having as daily life gets more automated. No spam. We are not the robots.</p></div>${captureForm('sub', 'Send me the guides')}</section>`;

const views = {
  home() {
    const live = state.products.filter((p) => p.status === 'live');
    const oldest = (list) => list.sort((a, b) => a.id - b.id)[0]; // hand-picked stock was listed first
    const pick = (c) => oldest(live.filter((p) => p.category === c && p.image_url)) || live.find((p) => p.category === c);
    const feature = pick('kits') || live.find((p) => p.image_url) || live[0];
    const start = ['water', 'power', 'knowledge', 'food'].map(pick).filter(Boolean);
    const fresh = state.products.filter(isNew).sort(liveFirst).slice(0, 8);
    main.innerHTML = `<section class="hero"><div><h1>Prepare like the <b>robots</b> are reading this.</h1>
      <p class="lede">They probably are. Premium power, water, food and offline knowledge for city households: calm, well-made gear for a future that is getting weird.</p>
      <div class="cta"><a class="btn" href="#/c/kits">Shop ready kits</a><a class="btn ghost" href="#/g/why-ai-changes-prep">Why now</a></div></div>
      ${feature ? `<a class="feature" href="#/p/${esc(feature.slug)}">${shot(feature)}<span class="cap"><h3>${esc(feature.title)}</h3><span>${money(feature.price_cents)}</span></span></a>` : ''}</section>
      <div class="assure"><div><b>Checked before you pay</b><span>We ask the supplier, live, at checkout. No stock, no charge, no drama.</span></div><div><b>Ships from the maker</b><span>Straight from the brand or its authorised seller. No mystery warehouse.</span></div><div><b>Ask for anything</b><span>Search for it. If we don't carry it, we go and find it. We're resourceful like that.</span></div></div>
      ${band('Departments', '', `<div class="depts">${state.categories.map((c) => { const n = live.filter((p) => p.category === c[0]).length, p = pick(c[0]) || { category: c[0] };
        return `<a class="dept" href="#/c/${c[0]}">${shot(p)}<span class="label"><h3>${esc(c[1])}</h3><i>${n ? n + ' in stock' : 'Sold out'}</i></span></a>`; }).join('')}</div>`)}
      ${band('Start here', 'Own nothing yet? Start with these four. Future you says thanks.', rows(start))}
      ${fresh.length ? band('New arrivals', 'Freshly found, listed in the last two weeks.', rows(fresh), '<a href="#/new">See everything new</a>') : ''}
      ${band('Guides', '', `<div class="glist">${state.guides.map((g) => `<a href="#/g/${g.slug}">${esc(g.title)}</a>`).join('')}</div>`)}${signup()}`;
    wire('sub', 'subscribe', () => ({}), 'You are on the list.');
  },
  c(id) {
    const cat = state.categories.find((c) => c[0] === id); if (!cat) return views.missing();
    const list = state.products.filter((p) => p.category === id).sort(liveFirst);
    main.innerHTML = `<div class="page"><p class="crumb"><a href="#/">Store</a> / ${esc(cat[1])}</p><h1>${esc(cat[1])}</h1><p class="note">${esc(cat[2])}</p>${rows(list)}</div>`;
  },
  new() {
    const list = state.products.filter(isNew);
    main.innerHTML = `<div class="page"><h1>New arrivals</h1><p class="note">Everything we found in the last two weeks.</p>${rows(list) || '<p class="note">Nothing new this fortnight. Either the world is stable or we are slacking. Search for what you want and we will go and find it.</p>'}</div>`;
  },
  p(slug) {
    const p = state.products.find((x) => x.slug === slug); if (!p) return views.missing();
    const out = p.status === 'sold_out';
    document.title = `${p.title} | Holdout`;
    main.innerHTML = `<div class="page${out ? ' out' : ''}"><p class="crumb"><a href="#/">Store</a> / <a href="#/c/${p.category}">${esc(catName(p.category))}</a></p>
      <div class="item">${shot(p)}<div class="info"><p class="brand">${esc(p.brand)}</p><h1>${esc(p.title)}</h1><p class="blurb">${esc(p.blurb)}</p>
        ${out ? `<p class="price">Sold out</p><p class="stock gone">The supplier has none right now. Apparently we are not the only ones preparing.</p>${captureForm('wait', 'Tell me when it is back')}<p class="small">Leave your email and we will tell you when it is back, or find it elsewhere.</p>`
              : `<p class="price">${money(p.price_cents)}</p><p class="stock">In stock at the supplier, checked ${esc(day(p.checked_at))}</p><button class="btn" id="buy">Check stock and buy</button><p class="small">We confirm the price with the supplier again before you pay. Shipping is shown then too.</p>`}
        <dl class="plate"><div><dt>Department</dt><dd>${esc(catName(p.category))}</dd></div><div><dt>Made by</dt><dd>${esc(p.brand)}</dd></div><div><dt>Ships from</dt><dd>${esc(p.brand)} or authorised seller</dd></div></dl></div></div>
      <div class="story"><div><p>${esc(p.description)}</p>
        ${out ? '' : `<ol class="steps"><li>You choose it. We ask the supplier, right then, whether it is in stock and what it costs today.</li><li>Confirmed? You pay. Not confirmed? You don't. It is a simple system.</li><li>It ships to you directly from ${esc(p.brand)} or their authorised seller.</li></ol>`}</div>
        ${p.why ? `<aside class="why"><h2>Why it matters now</h2><p>${esc(p.why)}</p></aside>` : '<span></span>'}</div></div>`;
    wire('wait', 'waitlist', () => ({ id: p.id }), 'We will email you when it is available.');
    $('#buy')?.addEventListener('click', () => checkout(p));
  },
  async search(q) {
    q = decodeURIComponent(q || ''); $('#q').value = q;
    main.innerHTML = `<div class="page"><h1>Looking for “${esc(q)}”</h1><p class="note">Checking our shelves, then everybody else's.</p><div class="pulse"></div></div>`;
    let list;
    if (state.live) {
      try { list = (await api('search?q=' + encodeURIComponent(q))).products;
        for (const p of list) if (!state.products.some((x) => x.id === p.id)) state.products.unshift(p); }
      catch { list = []; }
    } else {
      const words = q.toLowerCase().split(/\s+/).filter(Boolean);
      list = state.products.filter((p) => words.every((w) => `${p.title} ${p.brand} ${p.blurb} ${p.category}`.toLowerCase().includes(w)));
    }
    if (location.hash !== '#/search/' + encodeURIComponent(q)) return;
    main.innerHTML = `<div class="page"><h1>${list.length ? `${list.length} result${list.length > 1 ? 's' : ''} for “${esc(q)}”` : `Nothing for “${esc(q)}” yet`}</h1>
      ${rows(list)}<section class="signup"><div><h2>${list.length ? 'Not what you meant?' : 'We will find it for you'}</h2>
      <p>Tell us what you are after. We hunt it down at our suppliers and email you when it is listed. Consider us your slightly paranoid personal shopper.</p></div>
      ${captureForm('req', 'Find this for me', `<label class="sr" for="req-q">What you want</label><input id="req-q" name="q" value="${esc(q)}" required>`)}</section></div>`;
    wire('req', 'request', () => ({}), 'Noted. We will email you when we have it.');
  },
  guides() { main.innerHTML = `<div class="page"><h1>Guides</h1><p class="note">Short, practical, and written for people who live in cities and would like to keep doing so.</p><div class="glist">${state.guides.map((g) => `<a href="#/g/${g.slug}">${esc(g.title)}</a>`).join('')}</div>${signup()}</div>`; wire('sub', 'subscribe', () => ({}), 'You are on the list.'); },
  g(slug) {
    const g = state.guides.find((x) => x.slug === slug); if (!g) return views.missing();
    main.innerHTML = `<div class="page guide"><p class="crumb"><a href="#/guides">Guides</a></p><h1>${esc(g.title)}</h1><p class="note"></p>${g.body.map((t) => `<p>${esc(t)}</p>`).join('')}${signup()}</div>`;
    wire('sub', 'subscribe', () => ({}), 'You are on the list.');
  },
  i(slug) {
    const pg = (state.pages || []).find((x) => x.slug === slug); if (!pg) return views.missing();
    const form = slug === 'contact' ? `<div class="signup" style="margin-top:8px"><div><h2>Send a message</h2><p>We reply by email.</p></div>${captureForm('msg', 'Send message', '<label class="sr" for="msg-b">Your message</label><textarea id="msg-b" name="message" rows="5" placeholder="How can we help?" required></textarea>')}</div>` : '';
    main.innerHTML = `<div class="page guide"><h1>${esc(pg.title)}</h1><p class="note"></p>${pg.body.map((t) => `<p>${esc(t)}</p>`).join('')}${form}</div>`;
    wire('msg', 'contact', () => ({}), 'Sent. We will reply by email.');
  },
  thanks(id) { main.innerHTML = `<div class="page"><h1>Order ${esc(id)} received</h1><p class="note">Thank you. We are placing it with the supplier now and will email tracking as soon as it ships.</p><div class="cta"><a class="btn" href="#/">Back to the store</a></div></div>`; },
  missing() { main.innerHTML = `<div class="page"><h1>That page did not survive</h1><p class="note">Search for what you want. If we do not carry it, we go and look for it.</p><div class="cta"><a class="btn" href="#/">Back to the store</a></div></div>`; },
  async admin() {
    const key = sessionStorage.getItem('k');
    if (!key) {
      main.innerHTML = `<div class="page"><h1>Owner sign-in</h1><form class="cap" id="adm" style="max-width:360px"><label class="sr" for="k">Owner key</label><input id="k" type="password" autocomplete="current-password" placeholder="Owner key" required><button class="btn">Open</button></form></div>`;
      $('#adm').addEventListener('submit', (e) => { e.preventDefault(); sessionStorage.setItem('k', $('#k').value); views.admin(); });
      return;
    }
    try {
      const d = await api('admin', null, { 'x-admin-key': key });
      const table = (name, list) => `<h2 style="margin:24px 0 8px">${name} (${list.length})</h2>${list.length ? `<div class="scroll"><table><tr>${Object.keys(list[0]).map((k) => `<th>${esc(k)}</th>`).join('')}</tr>${list.map((r) => `<tr>${Object.entries(r).map(([k, v]) => `<td>${k.endsWith('_cents') ? money(v) : k === 'source_url' ? `<a href="${esc(v)}" rel="noopener" target="_blank">Order at supplier</a>` : esc(v)}</td>`).join('')}</tr>`).join('')}</table></div>` : '<p class="note">None yet.</p>'}`;
      main.innerHTML = `<div class="page"><h1>Owner view</h1>${table('Orders', d.orders)}${table('Waiting for sold-out items', d.waitlist)}${table('Requests', d.requests)}${table('Messages', d.messages)}${table('What people search for', d.searches)}${table('Listed automatically', d.auto_listed)}${table('Email list', d.subscribers)}</div>`;
    } catch (e) { sessionStorage.removeItem('k'); main.innerHTML = `<div class="page"><h1>Owner sign-in</h1><p class="msg err">${esc(e.message)}</p><div class="cta"><a class="btn ghost" href="#/admin">Try again</a></div></div>`; }
  },
};

// Buying: confirm with the supplier first, then take details, then pay or reserve.
async function checkout(p) {
  const show = (html) => { dlg.innerHTML = `<div class="dl">${html}</div>`; if (!dlg.open) dlg.showModal(); $('[data-close]', dlg)?.addEventListener('click', () => dlg.close()); };
  const close = '<button class="btn ghost" data-close type="button">Close</button>';
  show(`<h2 id="dlg-title">Checking with ${esc(p.brand)}</h2><p>Confirming it is in stock and what it costs right now.</p><div class="pulse"></div>`);
  if (!state.live) return show(`<h2 id="dlg-title">Preview only</h2><p>The live store checks the supplier at this step. This preview is not connected, so nothing was checked or ordered.</p>${close}`);
  let v;
  try { v = await api('verify', { id: p.id }); } catch { v = { confirmed: false }; }
  if (!v.confirmed) return show(`<h2 id="dlg-title">We could not reach the supplier</h2><p>We will not sell something we cannot confirm. Try again in a minute. They are probably just busy, not overthrown.</p>${close}`);
  if (!v.available) { p.status = 'sold_out'; route(); return show(`<h2 id="dlg-title">It just sold out</h2><p>Someone prepared faster than you. The supplier has none left and you have not been charged. Leave your email on the page and we will tell you when it is back.</p>${close}`); }
  const changed = v.price_cents !== p.price_cents; p.price_cents = v.price_cents;
  const total = v.price_cents + v.shipping_cents;
  show(`<h2 id="dlg-title">In stock. Confirmed just now.</h2>${changed ? '<p>The supplier changed their price since this page loaded. The current price is below.</p>' : ''}
    <div class="sum"><div><span>${esc(p.title)}</span><span>${money(v.price_cents)}</span></div><div><span>Shipping</span><span>${v.shipping_cents ? money(v.shipping_cents) : 'Free'}</span></div><div class="tot"><span>Total</span><span>${money(total)}</span></div></div>
    <form class="cap" id="co"><label class="sr" for="co-n">Name</label><input id="co-n" name="name" placeholder="Full name" required autocomplete="name">
    <label class="sr" for="co-e">Email address</label><input id="co-e" name="email" type="email" placeholder="you@example.com" required autocomplete="email">
    <span class="trap" aria-hidden="true"><input name="website" tabindex="-1" autocomplete="off"></span>
    <button class="btn" type="submit">${v.pay ? `Pay ${money(total)}` : 'Reserve it'}</button>${v.pay ? '' : '<p>Card payment is not switched on yet. Reserving holds your order and we email you a payment link.</p>'}<p class="msg" role="status"></p></form>${close}`);
  $('#co').addEventListener('submit', async (e) => {
    e.preventDefault();
    const f = e.target, msg = $('.msg', f), btn = $('button', f);
    btn.disabled = true; msg.className = 'msg'; msg.textContent = '';
    try {
      const r = await api('checkout', { ...Object.fromEntries(new FormData(f)), id: p.id, price_cents: v.price_cents });
      if (r.ok && r.mode === 'pay') return void (location.href = r.url);
      if (r.ok) return show(`<h2 id="dlg-title">Reserved. Order ${r.order_id}</h2><p>We confirmed stock and saved your order. Card payment is not switched on yet, so we will email you a secure payment link to finish it. You have not been charged.</p>${close}`);
      if (r.reason === 'sold_out') return show(`<h2 id="dlg-title">It just sold out</h2><p>You have not been charged.</p>${close}`);
      if (r.reason === 'price_changed') { dlg.close(); return checkout(p); }
      msg.className = 'msg err'; msg.textContent = r.reason === 'supplier_unreachable' ? 'We could not reach the supplier. Try again in a minute.' : 'Payment could not be started. You have not been charged.';
    } catch (err) { msg.className = 'msg err'; msg.textContent = err.message; }
    btn.disabled = false;
  });
}

function route() {
  const [, name = 'home', ...rest] = (location.hash || '#/').split('/');
  document.title = 'Holdout: premium readiness for the age of AI';
  if (name !== 'search') $('#q').value = '';
  document.querySelectorAll('#cats a').forEach((a) => a.toggleAttribute('aria-current', name === 'c' && a.dataset.cat === rest[0]));
  (views[name || 'home'] || views.missing)(rest.join('/'));
}
$('#find').addEventListener('submit', (e) => { e.preventDefault(); const q = $('#q').value.trim(); if (q) location.hash = '#/search/' + encodeURIComponent(q); });
addEventListener('hashchange', () => { route(); scrollTo(0, 0); main.focus({ preventScroll: true }); });
load().then(route);
