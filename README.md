# dgslist.com store ("Holdout", working name)

A store with no inventory. Every listing points at a supplier's own product page. Before anyone pays, the store asks that supplier whether the item is in stock and what it costs right now.

## What is where
- `public/` the storefront (plain HTML, CSS, JavaScript; no build step)
- `functions/api/[[route]].js` the backend (Cloudflare Pages Function)
- `migrations/` database tables and the starting catalog (Cloudflare D1)
- `data/seed.json` the starting catalog, suppliers, departments and guides. Edit this, then run `node tools/build.mjs`
- `test/run.sh` end-to-end test against a stand-in supplier: `bash test/run.sh`
- `.github/workflows/source.yml` every 3 hours: re-check stock, list new finds

## How it behaves
- **Buy**: live check with the supplier, then payment. Sold out or unreachable means no charge.
- **Search**: looks in the catalog; if it finds fewer than 3 items it searches every supplier and lists what fits, at cost plus markup.
- **Sold out**: stays listed, collects emails. When stock returns the entries are flagged "ready" in the owner view.
- **Owner view**: `/#/admin` shows orders (with a link to place each one at the supplier), waiting lists, requests, what people search for, and the email list.
- Without a Stripe key, checkout saves a reservation instead of taking payment.

## One-time setup (Cloudflare Pages)
1. Create a D1 database named `dgslist-store`; put its id in `wrangler.toml`.
2. Create a Pages project from this repository. Build command: none. Output folder: `public`.
3. Apply the migrations: `npx wrangler d1 migrations apply dgslist-store --remote`.
4. In the Pages project settings add secrets: `ADMIN_KEY`, `CRON_KEY`, and when ready `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (webhook address: `/api/stripe-webhook`, event `checkout.session.completed`).
5. In this repository add Actions secrets `SITE_URL` and `CRON_KEY`.
6. Optional: bind Workers AI as `AI` so automatically found items get written descriptions.

Settings in `wrangler.toml`: `MARKUP` (0.15 = 15%), `SHIP_FLAT_CENTS`, `SHIP_FREE_OVER_CENTS`, `MIN_COST_CENTS`.

## Not yet tested against the real services
Stripe payment and webhook, Workers AI descriptions, and deployment itself. The stock check and supplier search were tested against a stand-in built to the suppliers' real response format; the real endpoints were read by hand on 2026-12-19.
