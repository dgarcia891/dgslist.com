// Stand-in for supplier sites, shaped like the real Shopify endpoints the store reads.
import http from 'node:http';
const stock = { 'basecharge-600-portable-power-station': { available: true, price: 39900 }, '24oz-geopress-purifier-black-camo': { available: false, price: 9995 },
  '14-day-emergency-food-kit': { available: true, price: 28999 }, 't1000-e-meshtastic-radio': { available: true, price: 4299 } };
http.createServer((req, res) => {
  const u = new URL(req.url, 'http://x'), send = (c, b) => { res.writeHead(c, { 'content-type': 'application/json' }); res.end(JSON.stringify(b)); };
  const m = u.pathname.match(/^\/products\/(.+)\.js$/);
  if (m) { const h = decodeURIComponent(m[1]); if (h === 'down') return res.destroy(); const s = stock[h];
    return s ? send(200, { handle: h, featured_image: '//cdn.example.test/p/' + h + '.jpg?v=1', available: s.available, price: s.price, variants: [{ available: s.available, price: s.price }, { available: s.available, price: s.price + 5000 }] }) : send(404, {}); }
  if (u.pathname === '/search/suggest.json') { const q = u.searchParams.get('q');
    const all = [{ handle: 'hand-crank-lantern', image: 'https://cdn.example.test/lantern.jpg', title: 'Hand Crank Lantern™ 500', price: '79.00', available: true, vendor: 'MockCo' }, { handle: 'lantern-sticker', title: 'Lantern Sticker', price: '45.00', available: true, vendor: 'MockCo' },
      { handle: 'cheap-lantern', title: 'Pocket Lantern', price: '12.00', available: true, vendor: 'MockCo' }, { handle: 'gone-lantern', title: 'Big Lantern', price: '99.00', available: false, vendor: 'MockCo' }, { handle: 'lantern-knife', title: 'Lantern Knife Combo', price: '99.00', available: true, vendor: 'MockCo' }];
    return send(200, { resources: { results: { products: /lantern/i.test(q) ? all : [] } } }); }
  send(404, {});
}).listen(9911, () => console.log('mock supplier on 9911'));
