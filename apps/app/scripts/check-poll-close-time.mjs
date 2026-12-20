// Exercise the real poll form in synthetic timezones without any API calls.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-poll-close.html',entry='/__sd-poll-close.mjs',id='\0sd-poll-close';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-poll-close-time',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(url){if(url===entry)return id},
  load(url){if(url===id)return `
   import {createElement} from 'react';import {createRoot} from 'react-dom/client';
   import {ChatActivityCreator} from '/src/ChatActivityCreator.tsx';
   window.fixturePolls=[];
   createRoot(document.getElementById('root')).render(createElement(ChatActivityCreator,{
    kind:'Poll',onClose:()=>{},onDraft:()=>{throw Error('A poll must not emit an event draft')},
    onPoll:async payload=>{window.fixturePolls.push(payload)}
   }));
  `;}
 }]
});
let browser;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 browser=await chromium.launch(process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE?{executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE}:{});
 for(const timezoneId of ['America/New_York','Asia/Kuala_Lumpur']){
  const page=await browser.newPage({timezoneId,locale:'en-US',serviceWorkers:'block'});
  await page.route('**/*',route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort());
  await page.clock.install({time:new Date('2026-02-01T00:00:00Z')});
  await page.goto(url.href);

  const dialog=page.getByRole('dialog',{name:'Create poll'});
  const publish=dialog.getByRole('button',{name:'Publish poll',exact:true});
  await dialog.getByLabel('Question',{exact:true}).fill('Synthetic poll');
  await dialog.getByLabel('Option 1',{exact:true}).fill('Yes');
  await dialog.getByLabel('Option 2',{exact:true}).fill('No');
  const setEnd=dialog.getByRole('switch',{name:'Set end time',exact:true});
  await setEnd.check();
  const end=dialog.getByLabel('Poll end time',{exact:true});
  await end.fill('2026-03-08T02:30');
  if(timezoneId==='America/New_York'){
   await dialog.getByText('That closing time does not exist in your time zone. Choose another time.',{exact:true}).waitFor();
   assert.equal(await end.getAttribute('aria-invalid'),'true');
   assert.equal(await publish.isDisabled(),true);
   assert.equal(await page.evaluate(()=>window.fixturePolls.length),0);
   await end.fill('2026-03-08T03:30');
   await dialog.getByText('Time zone: America/New_York (UTC-04:00)',{exact:true}).waitFor();
  }else{
   await dialog.getByText('Time zone: Asia/Kuala_Lumpur (UTC+08:00)',{exact:true}).waitFor();
  }
  assert.equal(await publish.isEnabled(),true);
  await publish.click();
  const closes=Date.parse(timezoneId==='America/New_York'?'2026-03-08T07:30:00Z':'2026-03-07T18:30:00Z');
  assert.deepEqual(await page.evaluate(()=>window.fixturePolls.map(p=>p.ends)),[closes]);
  await page.clock.setSystemTime(closes);
  assert.equal(await publish.isEnabled(),true,'The rendered button is stale.');
  await publish.click();
  await dialog.getByRole('alert').filter({hasText:'Choose a poll closing time in the future.'}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixturePolls.length),1,'Expired time cannot post.');
  await setEnd.uncheck();
  assert.equal(await dialog.getByRole('alert').count(),0,'Changing the setting clears deadline-only errors.');
  await publish.click();
  assert.deepEqual(await page.evaluate(()=>window.fixturePolls.map(p=>p.ends)),[closes,null]);
  await page.close();
 }
 console.log('Poll deadlines: local gap, resolved timezone, submit-time expiry and no-deadline payload verified.');
}finally{
 await browser?.close();
 await server.close();
}
