#!/usr/bin/env bash
# End-to-end check of the store backend against a mock supplier. Usage: bash test/run.sh
set -u; cd "$(dirname "$0")/.."; export NO_PROXY=127.0.0.1,localhost WRANGLER_SEND_METRICS=false CI=1
# The AI binding needs a Cloudflare login, so tests run without it (descriptions fall back to plain text).
cp wrangler.toml /tmp/wrangler.toml.keep; trap 'cp /tmp/wrangler.toml.keep wrangler.toml' EXIT; sed -i '/^\[ai\]/,$d' wrangler.toml
rm -rf .wrangler; node test/mock-supplier.mjs & M=$!
npx wrangler d1 migrations apply dgslist-store --local >/dev/null 2>&1 || { echo "migrations failed"; kill $M; exit 1; }
npx wrangler d1 execute dgslist-store --local --command "UPDATE suppliers SET base_url='http://127.0.0.1:9911'; UPDATE suppliers SET active=0 WHERE id!='ns'; UPDATE products SET handle='down' WHERE slug LIKE 'lifestraw%';" >/dev/null 2>&1
npx wrangler pages dev public --port 8799 -b CRON_KEY=c -b ADMIN_KEY=a >/tmp/pages.log 2>&1 & P=$!
for i in $(seq 1 40); do curl -s --noproxy '*' localhost:8799/api/catalog >/dev/null 2>&1 && break; sleep 1; done
B=localhost:8799/api; pass=0; fail=0
get(){ curl -s --noproxy '*' "$@"; }
post(){ local path=$1 body=$2; shift 2; curl -s --noproxy '*' -X POST -H 'content-type: application/json' "$@" -d "$body" "$B/$path"; }
t(){ if echo "$2" | grep -q -- "$3"; then pass=$((pass+1)); echo "ok   $1"; else fail=$((fail+1)); echo "FAIL $1 => $2"; fi; }
id(){ npx wrangler d1 execute dgslist-store --local --json --command "SELECT id FROM products WHERE slug LIKE '$1%' LIMIT 1" 2>/dev/null | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s)[0].results[0].id))'; }
PWR=$(id biolite-basecharge); GEO=$(id grayl-geopress-purifier); NS=$(id nutrient-survival-14); LS=$(id lifestraw); T1=$(id sensecap)
t "catalog lists 29 items"            "$(get $B/catalog | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",()=>console.log(JSON.parse(s).products.length))')" '^29$'
t "catalog hides cost and supplier"   "$(get $B/catalog | grep -c '"cost_cents"\|"handle"\|"supplier_id"')" '^0$'
t "in-stock item confirmed"           "$(post verify "{\"id\":$PWR}")" '"available":true,"price_cents":45900'
t "item that sold out is caught"      "$(post verify "{\"id\":$GEO}")" '"available":false'
t "sold-out item now marked in catalog" "$(get $B/catalog | grep -o '"slug":"grayl-geopress-purifier-24-oz"[^}]*"status":"[a-z_]*"' | grep -o 'status.*')" 'sold_out'
t "supplier down is not guessed"      "$(post verify "{\"id\":$LS}")" '"confirmed":false'
t "price rise blocks old price"       "$(post checkout "{\"id\":$NS,\"email\":\"a@b.co\",\"name\":\"A\",\"price_cents\":31000}")" '"reason":"price_changed","price_cents":33300'
t "checkout at confirmed price reserves" "$(post checkout "{\"id\":$NS,\"email\":\"a@b.co\",\"name\":\"A\",\"price_cents\":33300}")" '"mode":"reserved"'
t "checkout of sold-out item refused" "$(post checkout "{\"id\":$GEO,\"email\":\"a@b.co\",\"price_cents\":11500}")" '"reason":"sold_out"'
t "checkout rejects bad email"        "$(post checkout "{\"id\":$NS,\"email\":\"nope\",\"price_cents\":33300}")" 'valid email'
t "waitlist saves"                    "$(post waitlist "{\"id\":$T1,\"email\":\"w@b.co\"}")" '"ok":true'
t "subscribe saves"                   "$(post subscribe '{"email":"s@b.co"}')" '"ok":true'
t "bot trap saves nothing"            "$(post subscribe '{"email":"bot@b.co","website":"x"}'; npx wrangler d1 execute dgslist-store --local --json --command "SELECT count(*) c FROM subscribers WHERE email='bot@b.co'" 2>/dev/null | grep -o '"c": *[0-9]*')" '"c": *0'
t "search finds existing item"        "$(get "$B/search?q=faraday+backpack" | grep -o '"slug":"[^"]*"' | wc -l)" '^2$'
S=$(get "$B/search?q=lantern")
t "unknown search sources a new item" "$S" '"slug":"hand-crank-lantern-500-ns"'
t "sourced price has markup"          "$S" '"price_cents":9100'
t "sourcing skips blocked, cheap, sold out" "$(echo "$S" | grep -c 'sticker\|pocket\|big-lantern\|knife')" '^0$'
t "blocked search term not sourced"   "$(get "$B/search?q=pistol" )" '"products":\[\]'
t "verified item gets supplier photo"  "$(get $B/catalog | grep -o 'https://cdn.example.test/p/basecharge-600-portable-power-station.jpg?v=1&width=900' | head -1)" 'width=900'
t "sourced item gets supplier photo"   "$S" 'https://cdn.example.test/lantern.jpg?width=900'
t "request saves"                     "$(post request '{"q":"geiger counter","email":"r@b.co"}')" '"ok":true'
t "contact message saves"            "$(post contact '{"email":"c@b.co","message":"Where is my order?"}')" '"ok":true'
t "contact rejects empty message"    "$(post contact '{"email":"c@b.co","message":""}')" 'short message'
t "admin refuses wrong key"           "$(get -H 'x-admin-key: no' $B/admin)" 'Not allowed'
A=$(get -H 'x-admin-key: a' $B/admin)
t "admin shows the message"          "$A" 'Where is my order'
t "admin shows the order"             "$A" '"status":"reserved"'
t "admin shows supplier link"         "$A" 'http://127.0.0.1:9911/products/14-day-emergency-food-kit'
t "cron refuses wrong key"            "$(post cron '' -H 'x-cron-key: no')" 'Not allowed'
npx wrangler d1 execute dgslist-store --local --command "UPDATE products SET status='sold_out', checked_at='2000-01-01' WHERE id=$T1" >/dev/null 2>&1
C=$(post cron '' -H 'x-cron-key: c')
t "cron rechecks stock"               "$C" '"rechecked":25'
t "restock flags the waitlist"        "$(npx wrangler d1 execute dgslist-store --local --json --command "SELECT w.status s, p.status ps FROM waitlist w JOIN products p ON p.id=w.product_id" 2>/dev/null | tr -d ' \n')" '"s":"ready","ps":"live"'
t "webhook rejects unsigned call"     "$(post stripe-webhook '{}')" 'Invalid signature'
t "storefront page served"            "$(get localhost:8799/ | grep -c 'Holdout')" '[1-9]'
echo "cron said: $C"; echo "passed $pass, failed $fail"; pkill -P $P 2>/dev/null; kill $P $M 2>/dev/null; pkill -f workerd 2>/dev/null; [ $fail -eq 0 ]
