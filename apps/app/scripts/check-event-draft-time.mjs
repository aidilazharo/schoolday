// Exercise the real form in synthetic timezones without sending a message.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-event.html',entry='/__sd-event.mjs',id='\0sd-event';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-event-time',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(url){if(url===entry)return id},
  load(url){if(url===id)return `
   import {createElement} from 'react';import {createRoot} from 'react-dom/client';
   import {ChatActivityCreator} from '/src/ChatActivityCreator.tsx';
   window.fixtureDrafts=[];
   createRoot(document.getElementById('root')).render(createElement(ChatActivityCreator,{
    kind:'Event',onClose:()=>{},onDraft:draft=>window.fixtureDrafts.push(draft),
    onPoll:async()=>{throw Error('An event draft must never post a poll')}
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
  const dialog=page.getByRole('dialog',{name:'Create event'});
  const add=dialog.getByRole('button',{name:'Add draft',exact:true});
  const starts=dialog.getByLabel('Starts',{exact:true});
  await dialog.getByLabel('Event name').fill('Synthetic event');
  await starts.fill('2026-03-08T02:30');
  if(timezoneId==='America/New_York'){
   assert.equal(await add.isDisabled(),true,'A nonexistent spring-forward time cannot be added');
   await dialog.getByText('That start time does not exist in your time zone. Choose another time.',{exact:true}).waitFor();
   await starts.fill('2026-11-01T01:30');
   await dialog.getByText('Time zone: America/New_York (UTC-04:00)',{exact:true}).waitFor();
   await dialog.getByRole('switch',{name:'Include end time'}).check();
   const ends=dialog.getByLabel('Ends',{exact:true});
   assert.equal(await ends.inputValue(),'','An unrepresentable second 01:30 is not suggested');
   await ends.fill('2026-11-01T01:00');
   assert.equal(await add.isDisabled(),true,'An end before the saved start cannot be added');
   await ends.fill('2026-11-01T02:30');
   await dialog.getByText('Time zone: America/New_York (UTC-05:00)',{exact:true}).waitFor();
  }else{
   assert.equal(await add.isEnabled(),true,'The same wall time exists in Malaysia');
  }
  await add.click();
  const drafts=await page.evaluate(()=>window.fixtureDrafts);
  assert.equal(drafts.length,1);
  const draft=drafts[0];
  assert.match(draft,/^Event draft: Synthetic event/);
  assert.match(draft,/Requested reminder \(not scheduled\)/);
  if(timezoneId==='America/New_York'){
   assert.match(draft,/Starts: .*1:30.*America\/New_York \(UTC-04:00\)/);
   assert.match(draft,/Ends: .*2:30.*America\/New_York \(UTC-05:00\)/);
  }else{assert.match(draft,/Starts: .*2:30.*Asia\/Kuala_Lumpur \(UTC\+08:00\)/)}

  // The mounted form stays open; only its synthetic draft callback is observed.
  const includeEnd=dialog.getByRole('switch',{name:'Include end time'});
  if(await includeEnd.isChecked())await includeEnd.uncheck();
  if(timezoneId==='Asia/Kuala_Lumpur'){
   await starts.fill('');
   await includeEnd.check();
   const ends=dialog.getByLabel('Ends',{exact:true});
   assert.equal(await ends.inputValue(),'','No start must not invent a closing time');
   assert.equal(await add.isDisabled(),true);
   await includeEnd.uncheck();
   await starts.fill('2026-07-25T10:00');
   await includeEnd.check();
   assert.equal(await ends.inputValue(),'2026-07-25T11:00');
   await ends.fill('2026-07-25T12:30');
   await includeEnd.uncheck();
   await starts.fill('2026-07-25T11:30');
   await includeEnd.check();
   assert.equal(await ends.inputValue(),'2026-07-25T12:30','An explicit end is preserved');
  }
  if(await includeEnd.isChecked())await includeEnd.uncheck();
  await starts.fill('2026-12-20T10:00');
  assert.equal(await add.isEnabled(),true);
  await page.clock.setSystemTime(new Date('2026-12-23T00:00:00Z'));
  assert.equal(await add.isEnabled(),true,'A stale enabled button is still rendered');
  await add.click();
  await dialog.getByRole('alert').filter({hasText:'Choose an event start time in the future.'}).waitFor();
  assert.equal(await page.evaluate(()=>window.fixtureDrafts.length),1,'An expired start cannot add a second draft');
  await starts.fill('2026-12-28T10:00');
  assert.equal(await dialog.getByRole('alert').count(),0);
  await page.close();
 }
 console.log('Event drafts: nonexistent local times are rejected, actual offsets are visible, end defaults are safe, stale starts are rejected, and no event was published.');
}finally{
 await browser?.close();
 await server.close();
}
