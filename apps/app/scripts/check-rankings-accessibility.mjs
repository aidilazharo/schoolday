// Run with Playwright Chromium against synthetic rankings, never a live account.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const fixture = '/__rank-layout.html';
const script = '/__rank-layout.mjs';
const server = await createServer({
  mode: 'pilot', server: {host: '127.0.0.1', port: 0, hmr: false},
  optimizeDeps: {include: ['react', 'react-dom', 'react-dom/client', 'react/jsx-runtime', 'react/jsx-dev-runtime']},
  plugins: [{
    name: 'rank-layout-fixture',
    configureServer(vite) {
      vite.middlewares.use(fixture, (_req, res) => {
        res.setHeader('Content-Type', 'text/html');
        res.end('<!doctype html><meta name="viewport" content="width=device-width"><div id="root" class="live-module-menu"></div><script type="module" src="' + script + '"></script>');
      });
    },
    resolveId(id) { if (id === script) return '\0rank-layout'; },
    load(id) {
      if (id !== '\0rank-layout') return;
      return `
        import {createElement} from 'react';
        import {createRoot} from 'react-dom/client';
        import {LiveLeaderboard} from '/src/LiveLeaderboard.tsx';
        import '/src/style.css';
        import '/src/live.css';
        const leader={id:'local',fullName:'Fictional Student With a Very Long Name',rank:10,points:123456789,
          publicProfile:false,primaryInstitution:{id:'local-school',name:'Sample Institution'}};
        const root='/v1/auth/awards/leaderboard';
        createRoot(document.getElementById('root')).render(createElement(LiveLeaderboard,
          {token:'fictional',request:async(path)=> {
            if(path===root)return {automatic:true,leaders:[leader]};
            if(path===root+'/profile/local')return {profile:leader};
            throw new Error('Unexpected fixture path');
          }}));
      `;
    }
  }]
});
let browser;
try {
  await server.listen();
  browser = await chromium.launch(process.env.SCHOOLDAY_TEST_CHROMIUM ? {executablePath: process.env.SCHOOLDAY_TEST_CHROMIUM} : {});
  const page = await browser.newPage({viewport:{width:320,height:740}, locale:"en-US"});
  const url = new URL(fixture, server.resolvedUrls.local[0]);
  await page.route('**/*', route => new URL(route.request().url()).origin === url.origin ? route.continue() : route.abort());
  await page.goto(url.href);
  const button = page.getByRole('button',{name:/Rank 10, Fictional Student With a Very Long Name, Sample Institution, 123,456,789 points/i});
  await button.waitFor();
  for (const size of [16,32]) {
    await page.evaluate(size => { document.documentElement.style.fontSize = size + 'px'; },size);
    const box = await button.evaluate(row => {
      const name = row.querySelector('.live-rank-name');
      const points = row.querySelector('.live-rank-points');
      return {width: row.clientWidth, scroll: row.scrollWidth, name: name.getBoundingClientRect().width,
        stacked: points.getBoundingClientRect().top >= name.getBoundingClientRect().bottom - 1};
    });
    assert.ok(box.scroll <= box.width+1, 'rank row does not overflow');
    assert.ok(box.name >= 100, 'long name retains usable width');
    if(size===32) assert.ok(box.stacked, 'points move below the name when text grows');
  }
  await button.click();
  await page.getByRole('heading',{name:'Ranking details'}).waitFor();
  assert.equal(await page.getByRole('heading',{name:'Public profile'}).count(),0);
  console.log('Ranking layout, full accessible row label, and existing detail route passed.');
} finally {
  await browser?.close();
  await server.close();
}
