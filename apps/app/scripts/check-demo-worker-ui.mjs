// Automated browser coverage for the unpublished fictional demo, never a live service.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const fixtureUrl='/__schoolday-demo-worker.html';
const entryUrl='/__schoolday-demo-worker.js';
const fixtureEntry='\0schoolday-demo-worker-fixture';
const server=await createServer({
 mode:'pilot',
 server:{host:'127.0.0.1',port:0},
 plugins:[{
  name:'local-demo-worker-fixture',
  configureServer(vite){
   vite.middlewares.use(fixtureUrl,(_request,response)=>{
    response.setHeader('Content-Type','text/html; charset=utf-8');
    response.end('<!doctype html><title>Local fictional demo</title><div id="root"></div><script type="module" src="'+entryUrl+'"></script>');
   });
  },
  resolveId(id){if(id===entryUrl)return fixtureEntry},
  load(id){
   if(id===fixtureEntry)return `
    import {StrictMode,createElement} from 'react';
    import {createRoot} from 'react-dom/client';
    import {DemoWorkspace} from '/src/DemoWorkspace.tsx';
    createRoot(document.getElementById('root')).render(createElement(StrictMode,null,createElement(DemoWorkspace)));
   `;
  },
  transform(code,id){
   if(id.endsWith('/src/database.ts')){
    // Dev tools can attribute a worker dependency download to the page. Test
    // actual module evaluation, not the page's resource timing labels.
    return 'if (typeof document !== "undefined") throw Error("Demo SQLite evaluated in the UI");\n'+code;
   }
  },
 }],
});

let browser;
try{
 await server.listen();
 const origin=server.resolvedUrls.local[0];
 const executablePath=process.env.SCHOOLDAY_TEST_CHROMIUM;
 browser=await chromium.launch(executablePath?{executablePath}:{});
 const context=await browser.newContext({serviceWorkers:'block',viewport:{width:1440,height:960}});
 await context.route('**/*',route=>route.request().url().startsWith(origin)?route.continue():route.abort());
 const page=await context.newPage();
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.addInitScript(()=>{
  window.schooldayWorkerUrls=[];
  const NativeWorker=window.Worker;
  window.Worker=class extends NativeWorker{
   constructor(url,options){super(url,options);window.schooldayWorkerUrls.push(String(url))}
  };
 });
 await page.goto(new URL(fixtureUrl,origin).href);
 await page.locator('#sample option[value=student]').waitFor({state:'attached'});
 await page.locator('#sample').selectOption('student');
 await page.locator('button[data-channel=class]').click();
 const message=page.locator('.timeline-composer textarea');
 await message.fill('Fictional worker smoke message');
 await message.press('Enter');
 await page.locator('.message-body').getByText('Fictional worker smoke message',{exact:true}).waitFor();
 await page.reload();
 await page.locator('button[data-channel=class]').click();
 await page.locator('.message-body').getByText('Fictional worker smoke message',{exact:true}).waitFor();
 await page.locator('.group-settings-toggle:visible').first().click();
 await page.locator('.group-settings-heading small').filter({hasText:/[1-9]\d* members/}).waitFor();
 await page.getByRole('button',{name:'Close group settings'}).click();
 await page.locator('.account-shortcut').click();
 await page.locator('.profile-hero').getByText('Muhammad Aiman Hakim',{exact:true}).waitFor();
 await page.locator('.profile-fields select').first().selectOption('Hakim');
 await page.locator('.profile-hero h1').getByText('Hakim',{exact:true}).waitFor();
 await page.locator('.footer-nav button').nth(2).click();
 await page.locator('.workspace-tools button[data-module=Calendar]').click();
 await page.getByRole('heading',{name:'Create event'}).waitFor();
 await page.getByLabel('Title',{exact:true}).fill('Fictional worker calendar event');
 await page.getByLabel('Start',{exact:true}).fill('2030-01-14T09:00');
 await page.getByLabel('End',{exact:true}).fill('2030-01-14T09:30');
 await page.getByRole('button',{name:'Save event',exact:true}).click();
 await page.getByText('Fictional worker calendar event',{exact:true}).waitFor();
 assert.ok(await page.evaluate(()=>window.schooldayWorkerUrls.some(url=>url.includes('demoDatabase.worker'))));
 assert.deepEqual(errors,[]);
 console.log('Local Chromium: demo sign-in, post, reload, roster, nickname, calendar and worker isolation passed');
}finally{
 await browser?.close();
 await server.close();
}
