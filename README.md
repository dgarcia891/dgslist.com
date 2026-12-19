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

## Where it runs
Cloudflare Pages project `dgslist-store` (test address: https://dgslist-store.pages.dev), database `dgslist-store` (D1). Every push to the `store` branch deploys.

Still to set, in the Pages project settings: `ADMIN_KEY` (opens the owner view), `CRON_KEY`, and when ready `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` (webhook address `/api/stripe-webhook`, event `checkout.session.completed`). The 3-hourly job also needs Actions secrets `SITE_URL` and `CRON_KEY`, and only runs once this branch is the repository's default branch. Optional: bind Workers AI as `AI` for written descriptions of automatically found items.

Settings in `wrangler.toml`: `MARKUP` (0.15 = 15%), `SHIP_FLAT_CENTS`, `SHIP_FREE_OVER_CENTS`, `MIN_COST_CENTS`.

## What has and has not been tested
Tested on the deployed site on 2026-12-19: catalog, live stock check against all 12 suppliers, search that lists new items from suppliers, waitlist form, and the buy dialog up to "Reserve it". Suppliers sometimes answer "slow down" (HTTP 429); the store waits and asks again, and refuses the sale if it still cannot confirm.
Not tested against the real services: Stripe payment and webhook, Workers AI descriptions, the scheduled job.
