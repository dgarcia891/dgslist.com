// Turns data/seed.json into the seed migration and the static files the storefront falls back to.
import fs from 'node:fs';
const seed = JSON.parse(fs.readFileSync('data/seed.json', 'utf8'));
const MARKUP = 0.15;
const q = (v) => v == null ? 'NULL' : `'${String(v).replace(/'/g, "''")}'`;
const slugify = (s) => s.toLowerCase().normalize('NFKD').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70);
const price = (cost) => Math.round(cost * (1 + MARKUP)) * 100;
let sql = '';
for (const [id, name, url] of seed.suppliers) sql += `INSERT OR IGNORE INTO suppliers (id,name,base_url) VALUES (${q(id)},${q(name)},${q(url)});\n`;
const out = [];
seed.products.forEach((p, i) => {
  const cost = Math.round(p.cost * 100), row = { id: i + 1, slug: slugify(p.t), title: p.t, brand: p.b, category: p.c,
    price_cents: price(p.cost), status: p.a ? 'live' : 'sold_out', blurb: p.blurb, description: p.d, why: p.w,
    created_at: seed.checked, checked_at: seed.checked };
  out.push(row);
  sql += `INSERT OR IGNORE INTO products (slug,title,brand,category,supplier_id,handle,cost_cents,price_cents,status,blurb,description,why,checked_at) VALUES (${[row.slug, p.t, p.b, p.c, p.s, p.h].map(q).join(',')},${cost},${row.price_cents},${q(row.status)},${[p.blurb, p.d, p.w].map(q).join(',')},datetime('now'));\n`;
});
fs.writeFileSync('migrations/0002_seed.sql', sql);
fs.writeFileSync('public/catalog.json', JSON.stringify({ products: out, snapshot: seed.checked }));
fs.writeFileSync('public/content.json', JSON.stringify({ categories: seed.categories, guides: seed.guides, pages: seed.pages }));
console.log(`${out.length} products, ${seed.suppliers.length} suppliers`);
