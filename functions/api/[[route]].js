// Store backend: catalog, search that sources on demand, live stock check, checkout, capture forms, admin, sourcing job.
// Runs as a Cloudflare Pages Function with a D1 database bound as DB.

import seed from '../../data/seed.json';

const BLOCK = /\b(gun|firearm|ammo|ammunition|rifle|pistol|holster|kni(fe|ves)|blade|machete|crossbow|taser|stun|pepper spray|armor|suppressor|gift ?card|warranty|sticker|patch|shirt|hat|hoodie|replacement|refill|cable|adapter|mount|cartridge|bogo|sample|subscription)\b/i;
const CATEGORY_WORDS = {
  power: /power|solar|battery|generator|charg/i, water: /water|purif|filter/i, food: /food|meal|freeze|ration|calorie/i,
  comms: /radio|inreach|satellite|gmrs|mesh|walkie/i, signal: /faraday|emp|rf shield|signal/i,
  knowledge: /offline|wikipedia|library|disk|book|guide/i, medical: /first aid|medic|trauma|tourniquet|ifak/i,
  kits: /kit|bag|pack|system/i,
};
// What the sourcing job looks for at every supplier when nobody has asked for anything.
const STANDING_TERMS = ['power station', 'solar', 'water purifier', 'emergency food', 'radio', 'faraday', 'first aid kit', 'survival kit', 'offline'];

const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', 'cache-control': 'no-store' } });
const bad = (message, status = 400) => json({ error: message }, status);
const validEmail = (e) => typeof e === 'string' && e.length < 200 && /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e);
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
const num = (v, fallback) => Number.isFinite(Number(v)) && v !== undefined && v !== '' ? Number(v) : fallback;
const priceFor = (env, costCents) => Math.round((costCents / 100) * (1 + num(env.MARKUP, 0.15))) * 100;
const shippingFor = (env, priceCents) => priceCents >= num(env.SHIP_FREE_OVER_CENTS, 25000) ? 0 : num(env.SHIP_FLAT_CENTS, 995);
const sourceUrl = (base, handle) => `${base}/products/${encodeURIComponent(handle)}`;
const PUBLIC = 'id, slug, title, brand, category, price_cents, status, blurb, description, why, image_url, created_at, checked_at';
// Supplier photo addresses come in several shapes; store one https address sized for the page.
function photo(src) {
  const u = typeof src === 'string' ? src : src?.url || src?.src;
  if (!u) return null;
  const full = u.startsWith('//') ? `https:${u}` : u;
  if (!/^https:\/\//.test(full)) return null;
  return /[?&]width=/.test(full) ? full : `${full}${full.includes('?') ? '&' : '?'}width=900`;
}

async function getJson(url, ms = 6000, tries = 3) {
  let last = { ok: false, status: 0 };
  for (let i = 0; i < tries; i++) {
    const ctl = new AbortController();
    const timer = setTimeout(() => ctl.abort(), ms);
    try {
      const r = await fetch(url, { signal: ctl.signal, headers: { accept: 'application/json', 'user-agent': 'dgslist-store/1.0 (+https://dgslist.com)' } });
      if (r.ok) return { ok: true, data: await r.json(), tries: i + 1 };
      last = { ok: false, status: r.status, retryAfter: r.headers.get('retry-after') };
      if (r.status !== 429 && r.status < 500) return last;
      // The supplier asked us to slow down: wait as told (capped) and ask again.
      await new Promise((res) => setTimeout(res, Math.min(Number(last.retryAfter) || 1, 2) * 1000 * (i + 1)));
    } catch (e) {
      last = { ok: false, status: 0, error: String(e) };
    } finally { clearTimeout(timer); }
  }
  return last;
}

// Ask the supplier right now whether the item can be ordered and what it costs.
// Returns { known:false } when the supplier could not be reached, so callers never guess.
async function checkSupplier(base, handle) {
  const r = await getJson(`${sourceUrl(base, handle)}.js`);
  if (!r.ok) return r.status === 404 ? { known: true, available: false, gone: true } : { known: false, why: `${r.status} retry-after=${r.retryAfter} ${r.error || ''}` };
  const p = r.data;
  if (typeof p.available !== 'boolean' || !Number.isFinite(p.price)) return { known: false };
  const open = (p.variants || []).filter((v) => v.available).map((v) => v.price).filter(Number.isFinite);
  return { known: true, available: p.available, cost_cents: open.length ? Math.min(...open) : p.price, image: photo(p.featured_image) || photo((p.images || [])[0]) };
}

async function recheck(env, product) {
  const live = await checkSupplier(product.base_url, product.handle);
  if (!live.known) return { ...live, product };
  const cost = live.available ? live.cost_cents : product.cost_cents;
  const price = priceFor(env, cost), status = live.available ? 'live' : 'sold_out';
  await env.DB.prepare("UPDATE products SET cost_cents=?, price_cents=?, status=?, image_url=coalesce(?, image_url), image_tried=1, checked_at=datetime('now') WHERE id=?").bind(cost, price, status, live.image || null, product.id).run();
  if (status === 'live' && product.status === 'sold_out') {
    await env.DB.prepare("UPDATE waitlist SET status='ready' WHERE product_id=? AND status='waiting'").bind(product.id).run();
  }
  return { ...live, product: { ...product, cost_cents: cost, price_cents: price, status } };
}

const withSupplier = (env, where, ...args) =>
  env.DB.prepare(`SELECT p.*, s.base_url FROM products p JOIN suppliers s ON s.id = p.supplier_id WHERE ${where}`).bind(...args);

function guessCategory(text) {
  for (const [cat, re] of Object.entries(CATEGORY_WORDS)) if (re.test(text)) return cat;
  return 'kits';
}

const plainText = (html) => String(html || '').replace(/<[^>]+>/g, ' ').replace(/&[a-z#0-9]+;/gi, ' ').replace(/\s+/g, ' ').trim().slice(0, 1500);
const plainCopy = (title, brand) => ({ blurb: `${title}, sourced from ${brand}.`, description: `Freshly found at ${brand}; the witty description is still being written. Stock and price are confirmed with the supplier before you pay.`, why: null });

// Write the listing text. Facts come only from the supplier's own notes; without the AI binding the plain text is used.
async function describe(env, title, brand, notes) {
  const plain = { ...plainCopy(title, brand), written: false };
  if (!env.AI) return plain;
  try {
    const out = await env.AI.run(env.AI_MODEL || '@cf/meta/llama-3.3-70b-instruct-fp8-fast', { max_tokens: 320, messages: [
      { role: 'system', content: 'You write product copy for Holdout, a premium preparedness store for city households. Voice: dry, deadpan and clever, with a little gallows humour about machines taking over and the end of civilisation, written by someone who clearly knows the gear. The joke lives in the phrasing; the facts are always stated straight. Rules: use only facts found in the supplier notes; never invent or exaggerate specifications, numbers or claims; never joke about a specification, safety or medical use; never copy the supplier wording; no hype words, no exclamation marks, no emoji, no questions. End every sentence with a full stop. Do not begin any sentence with "This item" or "This product". Reply with JSON only: {"blurb": one witty sentence under 16 words about what it does for the owner, not repeating the product name, "description": two or three plain factual sentences on what it is and how it is used, "why": one or two short sentences, concrete and a little wry, on why this particular item matters when power, networks and supply chains are increasingly automated}.' },
      { role: 'user', content: `Product: ${title}. Brand: ${brand}. Supplier notes: ${notes || 'none given; keep it general and make no factual claims beyond the product name.'}` }] });
    const parsed = typeof out.response === 'object' && out.response ? out.response : JSON.parse(String(out.response).match(/\{[\s\S]*\}/)[0]);
    const clean = (v, max) => typeof v === 'string' && v.trim().length > 8 ? v.trim().slice(0, max) : null;
    const blurb = clean(parsed.blurb, 160), description = clean(parsed.description, 700);
    if (blurb && description) return { blurb, description, why: clean(parsed.why, 300), written: true };
  } catch (e) { console.warn('description failed', title, String(e)); }
  return plain;
}

// Listings the store found by itself start with plain text (auto = 1); rewrite a few at a time (auto = 2 when done).
async function writeUp(env, limit = 3) {
  if (!env.AI) return 0;
  const todo = (await withSupplier(env, "p.auto = 1 AND p.status != 'hidden' ORDER BY p.id LIMIT ?", limit).all()).results;
  let done = 0;
  for (const p of todo) {
    const r = await getJson(`${sourceUrl(p.base_url, p.handle)}.js`);
    const text = await describe(env, p.title, p.brand, r.ok ? plainText(r.data.description) : '');
    if (text.written) { await env.DB.prepare('UPDATE products SET blurb=?, description=?, why=?, auto=2 WHERE id=?').bind(text.blurb, text.description, text.why, p.id).run(); done++; }
  }
  return done;
}

// Look for a term in every supplier's own search and list anything suitable that we do not carry yet.
async function sourceTerm(env, term, limit = 4) {
  const suppliers = (await env.DB.prepare('SELECT * FROM suppliers WHERE active = 1').all()).results;
  const found = await Promise.all(suppliers.map(async (s) => {
    const r = await getJson(`${s.base_url}/search/suggest.json?q=${encodeURIComponent(term)}&resources[type]=product&resources[limit]=6`, 4500);
    const items = r.ok ? r.data?.resources?.results?.products || [] : [];
    return items.map((it) => ({ supplier: s, handle: it.handle, title: String(it.title || '').replace(/[®™]/g, ''), brand: it.vendor || s.name, notes: plainText(it.body), available: it.available !== false, cost: Math.round(parseFloat(it.price) * 100), image: photo(it.featured_image) || photo(it.image) }));
  }));
  const added = [];
  for (const it of found.flat()) {
    if (added.length >= limit) break;
    if (!it.handle || !it.available || !Number.isFinite(it.cost) || it.cost < num(env.MIN_COST_CENTS, 4000) || BLOCK.test(it.title)) continue;
    const exists = await env.DB.prepare('SELECT 1 FROM products WHERE supplier_id=? AND handle=?').bind(it.supplier.id, it.handle).first();
    if (exists) continue;
    const text = plainCopy(it.title, it.brand);
    const slug = `${slugify(it.title)}-${it.supplier.id}`;
    const res = await env.DB.prepare("INSERT OR IGNORE INTO products (slug,title,brand,category,supplier_id,handle,cost_cents,price_cents,status,blurb,description,why,image_url,image_tried,auto,checked_at) VALUES (?,?,?,?,?,?,?,?,'live',?,?,?,?,1,1,datetime('now'))")
      .bind(slug, it.title, it.brand, guessCategory(`${it.title} ${term}`), it.supplier.id, it.handle, it.cost, priceFor(env, it.cost), text.blurb, text.description, text.why, it.image).run();
    if (res.meta.changes) added.push(slug);
  }
  return added;
}

async function search(env, q) {
  const words = q.toLowerCase().split(/\s+/).filter((w) => w.length > 1).slice(0, 6);
  if (!words.length) return [];
  const where = words.map(() => "(lower(title) LIKE ? OR lower(brand) LIKE ? OR lower(blurb) LIKE ? OR lower(category) LIKE ?)").join(' AND ');
  const args = words.flatMap((w) => Array(4).fill(`%${w}%`));
  return (await env.DB.prepare(`SELECT ${PUBLIC} FROM products WHERE status != 'hidden' AND ${where} ORDER BY status, created_at DESC LIMIT 40`).bind(...args).all()).results;
}

async function stripeSession(env, origin, order, product) {
  const form = new URLSearchParams({
    mode: 'payment', customer_email: order.email, client_reference_id: String(order.id), 'metadata[order_id]': String(order.id),
    success_url: `${origin}/#/thanks/${order.id}`, cancel_url: `${origin}/#/p/${product.slug}`,
    'shipping_address_collection[allowed_countries][0]': 'US',
    'line_items[0][quantity]': '1', 'line_items[0][price_data][currency]': 'usd',
    'line_items[0][price_data][unit_amount]': String(order.price_cents), 'line_items[0][price_data][product_data][name]': product.title,
  });
  if (order.shipping_cents) {
    form.set('shipping_options[0][shipping_rate_data][type]', 'fixed_amount');
    form.set('shipping_options[0][shipping_rate_data][display_name]', 'Standard shipping');
    form.set('shipping_options[0][shipping_rate_data][fixed_amount][amount]', String(order.shipping_cents));
    form.set('shipping_options[0][shipping_rate_data][fixed_amount][currency]', 'usd');
  }
  const r = await fetch('https://api.stripe.com/v1/checkout/sessions', { method: 'POST', headers: { authorization: `Bearer ${env.STRIPE_SECRET_KEY}`, 'content-type': 'application/x-www-form-urlencoded' }, body: form });
  const data = await r.json();
  return r.ok ? data : { error: data.error?.message || 'Stripe refused the request' };
}

async function verifyStripe(env, raw, header) {
  const parts = Object.fromEntries(String(header || '').split(',').map((kv) => kv.split('=')));
  if (!parts.t || !parts.v1 || Math.abs(Date.now() / 1000 - Number(parts.t)) > 300) return false;
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(env.STRIPE_WEBHOOK_SECRET), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const sig = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(`${parts.t}.${raw}`));
  const hex = [...new Uint8Array(sig)].map((b) => b.toString(16).padStart(2, '0')).join('');
  if (hex.length !== parts.v1.length) return false;
  let diff = 0;
  for (let i = 0; i < hex.length; i++) diff |= hex.charCodeAt(i) ^ parts.v1.charCodeAt(i);
  return diff === 0;
}

// First run on an empty database: load the starting catalog that ships with the code.
async function ensureSeed(env) {
  if ((await env.DB.prepare('SELECT count(*) AS n FROM suppliers').first()).n) {
    // Catalog exists: if the hand-written copy in the code is newer than what is stored, refresh it.
    const have = await env.DB.prepare("SELECT v FROM meta WHERE k = 'copy_version'").first();
    if (String(have?.v || 1) === String(seed.copy_version || 1)) return;
    await env.DB.batch([...seed.products.map((p) => env.DB.prepare('UPDATE products SET blurb=?, description=?, why=? WHERE supplier_id=? AND handle=? AND auto=0').bind(p.blurb, p.d, p.w, p.s, p.h)),
      env.DB.prepare("UPDATE products SET auto = 1 WHERE auto = 2"),
      env.DB.prepare("INSERT INTO meta (k, v) VALUES ('copy_version', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(String(seed.copy_version || 1))]);
    return;
  }
  const stmts = seed.suppliers.map(([id, name, url]) => env.DB.prepare('INSERT OR IGNORE INTO suppliers (id,name,base_url) VALUES (?,?,?)').bind(id, name, url));
  for (const p of seed.products) {
    const cost = Math.round(p.cost * 100);
    stmts.push(env.DB.prepare("INSERT OR IGNORE INTO products (slug,title,brand,category,supplier_id,handle,cost_cents,price_cents,status,blurb,description,why,checked_at) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,datetime('now'))")
      .bind(slugify(p.t), p.t, p.b, p.c, p.s, p.h, cost, priceFor(env, cost), p.a ? 'live' : 'sold_out', p.blurb, p.d, p.w));
  }
  stmts.push(env.DB.prepare("INSERT INTO meta (k, v) VALUES ('copy_version', ?) ON CONFLICT(k) DO UPDATE SET v = excluded.v").bind(String(seed.copy_version || 1)));
  await env.DB.batch(stmts);
}

const routes = {
  'GET catalog': async (env, req, url, body, ctx) => {
    await ensureSeed(env);
    const bare = (await withSupplier(env, "p.image_url IS NULL AND p.image_tried = 0 AND p.status != 'hidden' LIMIT 6").all()).results;
    await Promise.all(bare.map(async (p) => { const r = await recheck(env, p); if (!r.known) await env.DB.prepare('UPDATE products SET image_tried = 1 WHERE id = ?').bind(p.id).run(); }));
    ctx.waitUntil(writeUp(env));
    return json({ products: (await env.DB.prepare(`SELECT ${PUBLIC} FROM products WHERE status != 'hidden' ORDER BY created_at DESC, id`).all()).results, live: true }); },

  'GET search': async (env, req, url) => {
    const q = (url.searchParams.get('q') || '').trim().slice(0, 80);
    if (q.length < 2) return json({ q, products: [] });
    let products = await search(env, q), sourced = 0;
    if (products.length < 3 && q.length >= 3 && !BLOCK.test(q)) {
      const recent = await env.DB.prepare("SELECT 1 FROM searches WHERE q=? AND sourced=1 AND created_at > datetime('now','-1 day')").bind(q.toLowerCase()).first();
      if (!recent) { sourced = 1; if ((await sourceTerm(env, q)).length) products = await search(env, q); }
    }
    await env.DB.prepare('INSERT INTO searches (q, results, sourced) VALUES (?,?,?)').bind(q.toLowerCase(), products.length, sourced).run();
    return json({ q, products });
  },

  'POST verify': async (env, req, url, body) => {
    const product = await withSupplier(env, 'p.id = ?', body.id).first();
    if (!product) return bad('Unknown item', 404);
    const r = await recheck(env, product);
    if (!r.known) { console.warn('supplier check failed', product.handle, r.why); return json({ confirmed: false, reason: 'supplier_unreachable' }); }
    return json({ confirmed: true, available: r.available, price_cents: r.product.price_cents, shipping_cents: shippingFor(env, r.product.price_cents), pay: Boolean(env.STRIPE_SECRET_KEY) });
  },

  'POST checkout': async (env, req, url, body) => {
    if (!validEmail(body.email)) return bad('Enter a valid email address');
    const product = await withSupplier(env, 'p.id = ?', body.id).first();
    if (!product) return bad('Unknown item', 404);
    const r = await recheck(env, product);
    if (!r.known) return json({ ok: false, reason: 'supplier_unreachable' });
    if (!r.available) return json({ ok: false, reason: 'sold_out' });
    const p = r.product;
    if (p.price_cents !== Number(body.price_cents)) return json({ ok: false, reason: 'price_changed', price_cents: p.price_cents, shipping_cents: shippingFor(env, p.price_cents) });
    const pay = Boolean(env.STRIPE_SECRET_KEY), shipping = shippingFor(env, p.price_cents);
    const ins = await env.DB.prepare('INSERT INTO orders (product_id,title,email,name,price_cents,cost_cents,shipping_cents,source_url,status) VALUES (?,?,?,?,?,?,?,?,?)')
      .bind(p.id, p.title, body.email, String(body.name || '').slice(0, 120), p.price_cents, p.cost_cents, shipping, sourceUrl(p.base_url, p.handle), pay ? 'pending_payment' : 'reserved').run();
    const order = { id: ins.meta.last_row_id, email: body.email, price_cents: p.price_cents, shipping_cents: shipping };
    if (!pay) return json({ ok: true, mode: 'reserved', order_id: order.id });
    const session = await stripeSession(env, url.origin, order, p);
    if (session.error) return json({ ok: false, reason: 'payment_unavailable', detail: session.error });
    await env.DB.prepare('UPDATE orders SET stripe_session=? WHERE id=?').bind(session.id, order.id).run();
    return json({ ok: true, mode: 'pay', url: session.url });
  },

  'POST stripe-webhook': async (env, req) => {
    const raw = await req.text();
    if (!env.STRIPE_WEBHOOK_SECRET || !(await verifyStripe(env, raw, req.headers.get('stripe-signature')))) return bad('Invalid signature');
    const event = JSON.parse(raw);
    if (event.type === 'checkout.session.completed') {
      await env.DB.prepare("UPDATE orders SET status='paid' WHERE stripe_session=?").bind(event.data.object.id).run();
    }
    return json({ received: true });
  },

  'POST waitlist': async (env, req, url, body) => {
    if (!validEmail(body.email)) return bad('Enter a valid email address');
    if (!(await env.DB.prepare('SELECT 1 FROM products WHERE id=?').bind(body.id).first())) return bad('Unknown item', 404);
    await env.DB.prepare('INSERT OR IGNORE INTO waitlist (product_id, email) VALUES (?,?)').bind(body.id, body.email).run();
    return json({ ok: true });
  },

  'POST subscribe': async (env, req, url, body) => {
    if (!validEmail(body.email)) return bad('Enter a valid email address');
    await env.DB.prepare('INSERT OR IGNORE INTO subscribers (email) VALUES (?)').bind(body.email).run();
    return json({ ok: true });
  },

  'POST request': async (env, req, url, body) => {
    const q = String(body.q || '').trim().slice(0, 200);
    if (!validEmail(body.email) || q.length < 2) return bad('Tell us what you want and where to reach you');
    await env.DB.prepare('INSERT INTO requests (q, email) VALUES (?,?)').bind(q, body.email).run();
    return json({ ok: true });
  },

  'POST contact': async (env, req, url, body) => {
    const text = String(body.message || '').trim().slice(0, 2000);
    if (!validEmail(body.email) || text.length < 5) return bad('Add your email and a short message');
    await env.DB.prepare('INSERT INTO messages (email, body) VALUES (?,?)').bind(body.email, text).run();
    return json({ ok: true });
  },

  'GET admin': async (env, req) => {
    if (!env.ADMIN_KEY || req.headers.get('x-admin-key') !== env.ADMIN_KEY) return bad('Not allowed', 401);
    const all = async (sql) => (await env.DB.prepare(sql).all()).results;
    return json({
      orders: await all('SELECT * FROM orders ORDER BY id DESC LIMIT 200'),
      waitlist: await all('SELECT w.*, p.title FROM waitlist w JOIN products p ON p.id = w.product_id ORDER BY w.id DESC LIMIT 200'),
      requests: await all('SELECT * FROM requests ORDER BY id DESC LIMIT 200'),
      messages: await all('SELECT * FROM messages ORDER BY id DESC LIMIT 200'),
      searches: await all("SELECT q, count(*) AS times, min(results) AS fewest_results FROM searches WHERE created_at > datetime('now','-30 day') GROUP BY q ORDER BY times DESC LIMIT 50"),
      subscribers: await all('SELECT * FROM subscribers ORDER BY created_at DESC LIMIT 500'),
      auto_listed: await all('SELECT slug, title, price_cents, created_at FROM products WHERE auto = 1 ORDER BY id DESC LIMIT 50'),
    });
  },

  // Called on a schedule. Re-checks stock and prices, then looks for new items: first what people searched for and did not find.
  'POST cron': async (env, req) => {
    if (!env.CRON_KEY || req.headers.get('x-cron-key') !== env.CRON_KEY) return bad('Not allowed', 401);
    const stale = (await withSupplier(env, "p.status != 'hidden' ORDER BY p.checked_at LIMIT 25").all()).results;
    const checks = await Promise.all(stale.map((p) => recheck(env, p)));
    const unmet = (await env.DB.prepare("SELECT q FROM searches WHERE results < 3 AND created_at > datetime('now','-7 day') GROUP BY q ORDER BY count(*) DESC LIMIT 4").all()).results.map((r) => r.q);
    const open = (await env.DB.prepare("SELECT q FROM requests WHERE status='open' ORDER BY id LIMIT 3").all()).results.map((r) => r.q);
    const standing = STANDING_TERMS[Math.floor(Date.now() / 36e5) % STANDING_TERMS.length];
    const added = [];
    for (const term of [...new Set([...open, ...unmet, standing])]) if (!BLOCK.test(term)) added.push(...await sourceTerm(env, term, 3));
    return json({ rechecked: checks.length, unreachable: checks.filter((c) => !c.known).length, added, written: await writeUp(env, 6) });
  },
};

export async function onRequest({ request, env, params, waitUntil }) {
  const url = new URL(request.url), name = (params.route || []).join('/');
  const handler = routes[`${request.method} ${name}`];
  if (!handler) return bad('Not found', 404);
  let body = {};
  if (request.method === 'POST' && name !== 'stripe-webhook' && name !== 'cron') {
    try { body = await request.json(); } catch { return bad('Send JSON'); }
    if (body.website) return json({ ok: true }); // hidden field only bots fill in
  }
  try { return await handler(env, request, url, body, { waitUntil }); }
  catch (e) { console.error(name, e); return bad('Something went wrong on our side', 500); }
}
