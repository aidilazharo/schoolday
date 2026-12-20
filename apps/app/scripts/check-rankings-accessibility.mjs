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
        import {createElement,useState} from 'react';
        import {createRoot} from 'react-dom/client';
        import {LiveLeaderboard,PublicNameSetting} from '/src/LiveLeaderboard.tsx';
        import '/src/style.css';
        import '/src/live.css';
        const leader={id:'local',fullName:'Fictional Student With a Very Long Name',rank:10,points:123456789,
          publicProfile:false,primaryInstitution:{id:'local-school',name:'Sample Institution'}};
        const root='/v1/auth/awards/leaderboard';
        const other={id:'local-other',fullName:'Another Fictional Student',rank:11,points:100,publicProfile:false};
        const pending=[];
        let unavailable=new URL(location.href).searchParams.has('outage');
        window.fixtureRankings={setUnavailable(next){unavailable=next},pending:()=>pending.filter(Boolean).length,resolve(i,name){
          const finish=pending[i];pending[i]=null;
          finish({profile:{...leader,fullName:name}});
        }};
        const replacement={id:'fake-mrsm',name:'Maktab Rendah Sains MARA Bukit Contoh'};
        const names=Array.from({length:120},(_,i)=>({id:'fake-'+i,name:'Example School '+i}));
        let saved={id:'fake-uia',name:'Universiti Islam Antarabangsa Malaysia (UIA / UIAM)'};
        window.savedInstitutionWrites=[];
        async function request(path,body,token){
          if(path===root){
           if(unavailable)throw Error('Synthetic service outage');
           return {automatic:true,leaders:[leader,other],publicProfileEligible:true,publicProfileEnabled:false};
          }
          if(path===root+'/profile/local')return new Promise(resolve=>pending.push(resolve));
          if(path===root+'/profile/local-other')return {profile:other};
          if(path==='/v1/institutions/MY')return {institutions:[...names,replacement]};
          if(path===root+'/primary-institution'&&token==='fictional'){
            if(body){
              window.savedInstitutionWrites.push(body.primaryInstitutionId);
              saved=body.primaryInstitutionId===null?null:replacement;
            }
            return {primaryInstitution:saved};
          }
          throw new Error('Unexpected fixture path');
        }
        const scoped=new URL(location.href).searchParams.has('scope-switch');
        let resumeScope;
        window.fixtureScopeWaiting=()=>Boolean(resumeScope);
        window.fixtureFinishScope=()=>resumeScope();
        const scopeRequest=account=>account==='signed-in-first'?
         async()=>({automatic:true,leaders:[{...leader,fullName:'First Fixture Name',publicProfile:true}]}):
         async()=>new Promise(resolve=>{resumeScope=()=>resolve({automatic:true,leaders:[{...leader,id:'anon-scope',fullName:'Learner Scope',publicProfile:false,primaryInstitution:undefined}]})});
        function ScopeHost(){
         const [account,setAccount]=useState('signed-in-first');
         window.fixtureChangeScope=setAccount;
         return account?createElement(LiveLeaderboard,{key:account,token:'cookie',request:scopeRequest(account)}):createElement('h1',null,'Signed out');
        }
        createRoot(document.getElementById('root')).render(scoped?createElement(ScopeHost):createElement('div',null,
          createElement(LiveLeaderboard,{token:'fictional',request}),
          createElement(PublicNameSetting,{token:'fictional',request})));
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
  assert.equal(await page.getByRole('region',{name:'Top ten rankings'}).getByRole('heading',{name:'Public profile'}).count(),0);
  const ranking=page.getByRole('region',{name:'Top ten rankings'});
  const back=ranking.getByRole('button',{name:'‹ Rankings'});
  async function releaseProfile(i,name){
    await page.evaluate(async({i,name})=>{
      window.fixtureRankings.resolve(i,name);
      await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
    },{i,name});
  }
  await back.click();
  await releaseProfile(0,'Stale profile after returning');
  assert.ok(await ranking.getByRole('heading',{name:'Top 10 rankings'}).isVisible(),'late details must leave the rankings list open');

  await button.click();
  await back.click();
  await ranking.getByRole('button',{name:/Another Fictional Student/}).click();
  await ranking.getByRole('heading',{name:'Another Fictional Student'}).waitFor();
  await releaseProfile(1,'Stale profile from the previous selection');
  assert.ok(await ranking.getByRole('heading',{name:'Another Fictional Student'}).isVisible());

  await back.click();
  await button.click();
  await back.click();
  await button.click();
  await releaseProfile(3,'Fresh details from the reopened profile');
  const freshDetails=ranking.getByRole('heading',{name:'Fresh details from the reopened profile'});
  await freshDetails.waitFor();
  await releaseProfile(2,'Old details for the same profile');
  assert.ok(await freshDetails.isVisible(),'reopening the same row must not reuse its older response');
  assert.equal(await page.evaluate(()=>window.fixtureRankings.pending()),0);
  const select=page.getByRole('combobox',{name:'Primary institution'});
  const search=page.getByRole('searchbox',{name:'Search institutions'});
  const save=page.getByRole('button',{name:'Save institution'});
  await select.waitFor();
  assert.equal(await select.inputValue(),'fake-uia','Saved school must remain selected when absent from the directory response');
  assert.equal(await select.locator('option:checked').textContent(),'UNIVERSITI ISLAM ANTARABANGSA MALAYSIA');
  assert.ok((await select.locator('option').count())<=101,'Directory cap excludes the empty option');
  assert.ok(await save.isDisabled());
  await search.fill('MRSM Bukit Contoh');
  await select.getByRole('option',{name:'MRSM Bukit Contoh'}).waitFor({state:'attached'});
  assert.equal(await select.inputValue(),'fake-uia');
  assert.deepEqual(await page.evaluate(()=>window.savedInstitutionWrites),[]);
  await select.selectOption('fake-mrsm');
  await save.click();
  await page.getByRole('status').filter({hasText:'Primary institution saved.'}).waitFor();
  assert.deepEqual(await page.evaluate(()=>window.savedInstitutionWrites),['fake-mrsm']);
  assert.equal(await select.inputValue(),'fake-mrsm');
  await search.fill('absent query');
  assert.equal(await select.inputValue(),'fake-mrsm');
  await select.selectOption('');
  await save.click();
  await save.waitFor();
  assert.deepEqual(await page.evaluate(()=>window.savedInstitutionWrites),['fake-mrsm',null]);
  assert.equal(await select.inputValue(),'');
  assert.ok(await save.isDisabled());
  assert.equal(await select.getByRole('option',{name:'MRSM Bukit Contoh'}).count(),0);
  console.log('Ranking layout, accessible rows, delayed profile details, and primary-institution selection passed.');
 // A separate synthetic tab exercises first-load outage and expiry/recovery.
 const outage=await browser.newPage();
 await outage.route('**/*',route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort());
 await outage.clock.install();
 const outageUrl=new URL(url);
 outageUrl.searchParams.set('outage','1');
 await outage.goto(outageUrl.href);
 const outageRanking=outage.getByRole('region',{name:'Top ten rankings'});
 const status=outageRanking.getByRole('status');
 const firstOutage=status.filter({hasText:'Rankings unavailable. Retrying automatically.'});
 await firstOutage.waitFor({timeout:5000});
 await outage.evaluate(()=>window.fixtureRankings.setUnavailable(false));
 await outage.clock.fastForward(21000);
 const local=outageRanking.getByRole('button',{name:/Rank 10,/});
 await local.waitFor();
 assert.equal(await status.count(),0);
 await local.click();
 await outageRanking.getByRole('heading',{name:'Ranking details'}).waitFor();
 await outage.evaluate(()=>window.fixtureRankings.setUnavailable(true));
 await outage.clock.fastForward(21000);
 await status.filter({hasText:'Showing the last rankings. Refresh unavailable.'}).waitFor();
 await outage.clock.fastForward(300000);
 await firstOutage.waitFor();
 assert.equal(await outageRanking.getByRole('heading',{name:'Ranking details'}).count(),0);
 assert.equal(await local.count(),0);
 await outage.evaluate(()=>window.fixtureRankings.setUnavailable(false));
 await outage.clock.fastForward(21000);
 await local.waitFor();
 assert.equal(await status.count(),0);
 await outage.close();
 const switched=await browser.newPage();
 await switched.route('**/*',route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort());
 const scopedUrl=new URL(url);
 scopedUrl.searchParams.set('scope-switch','1');
 await switched.goto(scopedUrl.href);
 const first=switched.getByRole('button',{name:/First Fixture Name/});
 await first.waitFor();
 await switched.evaluate(()=>window.fixtureChangeScope(''));
 await switched.getByRole('heading',{name:'Signed out',exact:true}).waitFor();
 await switched.evaluate(()=>window.fixtureChangeScope('signed-in-second'));
 await switched.waitForFunction(()=>window.fixtureScopeWaiting());
 assert.equal(await first.count(),0,'A new sign-in cannot display the previous ranking responses while its own request is pending');
 await switched.evaluate(()=>window.fixtureFinishScope());
 await switched.getByRole('button',{name:/Learner Scope/}).waitFor();
 assert.equal(await first.count(),0);
 await switched.close();
} finally {
  await browser?.close();
  await server.close();
}
