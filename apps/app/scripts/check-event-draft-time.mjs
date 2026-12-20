// Exercise the real form in synthetic timezones without sending a message.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';
import {text} from 'node:stream/consumers';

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
  const page=await browser.newPage({timezoneId,locale:'en-US',serviceWorkers:'block',acceptDownloads:true});
  const downloads=[],egress=[],requests=[];
  page.on('download',download=>downloads.push(download));
  await page.route('**/*',route=>{
   const request=route.request(),target=new URL(request.url());
   if(target.protocol==='blob:'&&target.origin===url.origin)return route.continue();
   requests.push(request.url());
   if(target.origin===url.origin)return route.continue();
   egress.push(request.url());
   return route.abort();
  });
  await page.clock.install({time:new Date('2026-02-01T00:00:00Z')});
  await page.goto(url.href);
  const dialog=page.getByRole('dialog',{name:'Create event'});
  const add=dialog.getByRole('button',{name:'Add draft',exact:true});
  const calendar=dialog.getByRole('button',{name:'Download calendar file',exact:true});
  const downloadCalendar=async()=>{
   const requestCount=requests.length;
   const before=await page.evaluate(()=>window.fixtureDrafts.length);
   const [download]=await Promise.all([page.waitForEvent('download'),calendar.click()]);
   assert.equal(download.suggestedFilename(),'schoolday-event.ics');
   const stream=await download.createReadStream();
   assert.ok(stream,'Calendar file is readable');
   const contents=await text(stream);
   assert.equal(requests.length,requestCount,'Calendar export must not make network requests');
   assert.equal(await page.evaluate(()=>window.fixtureDrafts.length),before,'Calendar export must not submit a draft');
   return contents;
  };
  const starts=dialog.getByLabel('Starts',{exact:true});
  await dialog.getByLabel('Event name').fill('Synthetic event');
  await starts.fill('2026-03-08T02:30');
  if(timezoneId==='America/New_York'){
   assert.equal(await add.isDisabled(),true,'A nonexistent spring-forward time cannot be added');
   assert.equal(await calendar.isDisabled(),true,'A nonexistent spring-forward time cannot be exported');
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
  const calendarFile=await downloadCalendar();
  assert.match(calendarFile,/^BEGIN:VCALENDAR\r?$/m);
  assert.match(calendarFile,/^SUMMARY:Synthetic event\r?$/m);
  if(timezoneId==='America/New_York'){
   assert.match(calendarFile,/^DTSTART:20261101T053000Z\r?$/m);
   assert.match(calendarFile,/^DTEND:20261101T073000Z\r?$/m);
  }else{
   assert.match(calendarFile,/^DTSTART:20260307T183000Z\r?$/m);
   assert.doesNotMatch(calendarFile,/^DTEND(?:[:;])/m);
  }
  await add.click();
  assert.equal(downloads.length,1,'Adding a text draft must not download a calendar file');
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
  await starts.fill('2026-12-24T10:00');
  assert.equal(await calendar.isEnabled(),true);
  await page.clock.setSystemTime(new Date('2026-12-25T00:00:00Z'));
  assert.equal(await calendar.isEnabled(),true,'A stale enabled download button is still rendered');
  await calendar.click();
  await dialog.getByRole('alert').filter({hasText:'Choose an event start time in the future.'}).waitFor();
  assert.equal(downloads.length,1,'An expired start cannot download a calendar file');
  assert.equal(await page.evaluate(()=>window.fixtureDrafts.length),1,'Rejected calendar export cannot add a draft');
  assert.deepEqual(egress,[],'Synthetic fixture attempted no external network traffic');
  await starts.fill('2026-12-28T10:00');
  assert.equal(await dialog.getByRole('alert').count(),0);
  await page.close();
 }
 console.log('Event drafts: nonexistent local times are rejected, actual offsets are visible, end defaults are safe, stale starts are rejected, calendar export stays local, and no event was published.');
}finally{
 await browser?.close();
 await server.close();
}
