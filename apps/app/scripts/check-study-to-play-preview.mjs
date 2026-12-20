import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const server=await createServer({mode:'production-site',optimizeDeps:{include:['react','react-dom/client','react/jsx-dev-runtime']},server:{host:'127.0.0.1',port:0}});
let browser;
try{
 await server.listen();
 const origin=server.resolvedUrls.local[0];
 browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE||undefined});
 const page=await browser.newPage({serviceWorkers:'block'});
 await page.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
 page.setDefaultTimeout(10000);
 await page.clock.install();
 await page.goto(new URL('tests/fixtures/study-to-play-preview.html',origin).href);
 await page.locator('summary').click();
 assert.ok(await page.locator('details').evaluate(node=>node.open),'Preview disclosure should open');
 await page.getByLabel('Correct answers',{exact:true}).selectOption('1');
 await page.getByLabel('Access duration',{exact:true}).selectOption({label:'15 minutes'});
 await page.getByRole('button',{name:'Start quiz'}).click();
 const progress=page.getByRole('progressbar',{name:'Correct answers'});
 assert.equal(await progress.getAttribute('value'),'0');
 const correct=await page.evaluate(async()=>{
  const {studyBank}=await import('/src/studyBank.ts');
  const prompt=document.querySelector('h3').textContent;
  return studyBank.bands.flatMap(b=>b.questions).find(q=>q.prompt===prompt).answer;
 });
 await page.getByRole('button',{name:String(correct+1),exact:true}).click();
 await page.getByText('Try again. Take your time.',{exact:true}).waitFor();
 assert.equal(await progress.getAttribute('value'),'0');
 await page.getByRole('button',{name:String(correct),exact:true}).click();
 const timer=page.getByRole('timer');
 const status=page.getByRole('status');
 assert.equal(await timer.getAttribute('aria-live'),'off');
 assert.equal(await status.textContent(),'Practice access started.');
 const secondsRemaining=text=>{
  const match=/^Practice access: (\d+)m (\d+)s$/.exec(text??'');
  assert.ok(match,'Expected an active preview timer');
  return Number(match[1])*60+Number(match[2]);
 };
 const initial=secondsRemaining(await timer.textContent());
 assert.ok(initial>0&&initial<=15*60,'The simulated grant cannot exceed 15 minutes');
 // fastForward fires timers at most once, as when a tab becomes active
 // after being suspended. The display must follow the deadline.
 await page.clock.fastForward(61_000);
 const resumed=secondsRemaining(await timer.textContent());
 assert.ok(initial-resumed>=60,'Countdown must reflect at least 60 elapsed seconds after resuming');
 assert.equal(await status.textContent(),'Practice access started.');
 await page.clock.fastForward(15*60_000);
 await page.getByText('Practice access expired.',{exact:true}).waitFor();
 assert.equal(await timer.count(),0);
 await page.getByRole('button',{name:'End practice / reset'}).click();
 await page.getByRole('button',{name:'Start quiz'}).waitFor();
 assert.equal(await status.textContent(),'');
 console.log('Unpublished Study-to-Play preview: accessible progress, retry, timer resume, expiry and reset passed.');
}finally{
 await browser?.close();
 await server.close();
}
