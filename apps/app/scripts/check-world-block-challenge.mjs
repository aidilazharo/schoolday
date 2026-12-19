// SD-092: standalone text and keyboard prototype, not an application route.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-block-challenge.html',entry='/__sd-block-challenge.mjs',id='\0sd-block-challenge';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'local-block-challenge',
  configureServer(vite){vite.middlewares.use((req,res,next)=>{
   const path=req.url?.split('?')[0];
   if(path==='/@vite/client'){
    res.setHeader('Content-Type','text/javascript');
    res.end('export const createHotContext=()=>({accept(){},dispose(){},on(){},send(){}});export const injectQuery=(u)=>u;');
    return;
   }
   if(path!==html)return next();
   res.setHeader('Content-Type','text/html');
   res.end('<!doctype html><meta charset="utf-8"><title>Block challenge</title><div id="root"></div><script type="module" src="'+entry+'"></script>');
  });},
  resolveId(source){if(source===entry)return id;},
  load(source){if(source===id)return [
   "import {createElement} from 'react';",
   "import {createRoot} from 'react-dom/client';",
   "import {BlockChallengePreview} from '/scripts/fixtures/world-blocks/BlockChallengePreview.jsx';",
   "createRoot(document.getElementById('root')).render(createElement(BlockChallengePreview));",
  ].join('\n');},
 }]});
let browser;
try{
 await server.listen();
 const base=new URL(server.resolvedUrls.local[0]);
 assert.equal(base.hostname,'127.0.0.1');
 const executablePath=process.env.SCHOOLDAY_TEST_CHROMIUM??process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE;
 browser=await chromium.launch({headless:true,...(executablePath?{executablePath}:{})});
 const context=await browser.newContext({serviceWorkers:'block'});
 const external=[],errors=[];
 await context.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin===base.origin)return route.continue();
  external.push(url.href);return route.abort();
 });
 await context.routeWebSocket('**/*',async ws=>{external.push(ws.url());await ws.close();});
 const page=await context.newPage();
 page.setDefaultTimeout(8000);
 page.on('pageerror',error=>{errors.push(String(error));console.error(error.message);});
 const button=name=>page.getByRole('button',{name,exact:true});
 const grid=page.getByRole('group',{name:'Block placement grid',exact:true});
 const catalogue=page.getByRole('region',{name:'Local challenge catalogue',exact:true});
 const block=(row,col)=>grid.getByRole('button',{name:'Row '+row+', column '+col,exact:true});
 const count=n=>page.getByText('Blocks: '+n+' / 4.',{exact:true});
 const complete=page.getByText('Challenge complete. No rewards.',{exact:true});
 await page.goto(new URL(html,base).href);
 await page.getByRole('heading',{name:'Block challenge preview',exact:true}).waitFor();
 await catalogue.getByText('Block Bridge',{exact:true}).waitFor();
 await page.getByText('Target cells: R1 C1, R2 C1, R2 C2, R2 C3.',{exact:true}).waitFor();
 await count(0).waitFor();
 assert.equal(await grid.getByRole('button').count(),16);
 assert.equal(await button('Restore checkpoint').isDisabled(),true);
 assert.equal(await complete.count(),0);

 await block(2,1).focus();
 await page.keyboard.press('Enter');
 await count(1).waitFor();
 assert.equal(await block(2,1).getAttribute('aria-pressed'),'true');
 await page.keyboard.press('Tab');
 assert.equal(await block(2,2).evaluate(el=>document.activeElement===el),true);
 await page.keyboard.press('Enter');
 await block(2,3).click();
 await block(4,4).click();
 await count(4).waitFor();
 assert.equal(await complete.count(),0,'Four blocks in an incorrect arrangement are incomplete');
 // An unfilled cell may be disabled at quota, or explicitly reject the action.
 if(await block(1,1).isEnabled())await block(1,1).click();
 assert.equal(await block(1,1).getAttribute('aria-pressed'),'false');
 await block(4,4).click();
 await count(3).waitFor();
 await block(1,1).click();
 await complete.waitFor();
 await button('Save checkpoint').click();
 await button('Clear board').click();
 await count(0).waitFor();
 assert.equal(await complete.count(),0);
 await button('Restore checkpoint').click();
 await complete.waitFor();
 for(const [row,col] of [[1,1],[2,1],[2,2],[2,3]])assert.equal(await block(row,col).getAttribute('aria-pressed'),'true');
 await block(2,2).click();
 await count(3).waitFor();
 assert.equal(await complete.count(),0);
 await page.reload();
 await count(0).waitFor();
 assert.equal(await button('Restore checkpoint').isDisabled(),true);
 assert.deepEqual(external,[]);
 assert.deepEqual(errors,[]);
 console.log('SD-092 offline block preview: keyboard moves, quota, exact target, and memory-only checkpoint passed.');
}finally{try{await browser?.close();}finally{await server.close();}}
