// SD-056: actual web composer controls, generated payloads, and mock delivery only.
import assert from 'node:assert/strict';
import {PNG} from 'pngjs';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-picker.html',entry='/__sd-picker.mjs',fixtureId='\0sd-picker';
const png={name:'synthetic-pixel.png',mimeType:'image/png',buffer:PNG.sync.write(new PNG({width:1,height:1}))};
function blankPdf(){
 const objects=['<< /Type /Catalog /Pages 2 0 R >>','<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
  '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 72 72] /Contents 4 0 R >>','<< /Length 0 >>\nstream\nendstream'];
 let body='%PDF-1.4\n';const offsets=[];
 objects.forEach((object,i)=>{offsets.push(Buffer.byteLength(body));body+=(i+1)+' 0 obj\n'+object+'\nendobj\n';});
 const xref=Buffer.byteLength(body);
 return Buffer.from(body+'xref\n0 5\n0000000000 65535 f \n'+offsets.map(n=>String(n).padStart(10,'0')+' 00000 n \n').join('')+
  'trailer\n<< /Size 5 /Root 1 0 R >>\nstartxref\n'+xref+'\n%%EOF\n');
}
const pdf={name:'synthetic-blank.pdf',mimeType:'application/pdf',buffer:blankPdf()};
const fixture = [
 "import {createElement} from 'react';",
 "import {createRoot} from 'react-dom/client';",
 "import {ChatComposerControls} from '/src/ChatChrome.tsx';",
 "const calls=[],revoked=[],created=[]; let pending;",
 "const create=URL.createObjectURL.bind(URL),revoke=URL.revokeObjectURL.bind(URL);",
 "URL.createObjectURL=file=>{const url=create(file);created.push(url);return url;};",
 "URL.revokeObjectURL=url=>{revoked.push(url);revoke(url);};",
 "const delivery=file=>{calls.push({name:file.name,type:file.type,size:file.size});return new Promise((resolve,reject)=>{",
 " if(pending)throw Error('Unexpected duplicate send');pending={resolve,reject};",
 "});};",
 "window.pickerAudit=()=>({calls:[...calls],created:[...created],revoked:[...revoked],pending:!!pending});",
 "window.settlePicker=(ok)=>{if(!pending)throw Error('No pending synthetic delivery');const reply=pending;pending=undefined;",
 " if(ok)reply.resolve();else reply.reject(new Error('Synthetic delivery not confirmed.'));",
 "};",
 "const read=Blob.prototype.arrayBuffer;let pauseNext=false,heldRead;",
 "window.holdNextPickerRead=()=>{pauseNext=true;};window.pickerReadHeld=()=>!!heldRead;",
 "Blob.prototype.arrayBuffer=function(){if(!pauseNext)return read.call(this);pauseNext=false;const blob=this;return new Promise(resolve=>{heldRead=()=>{heldRead=undefined;resolve(read.call(blob));};});};",
 "window.releasePickerRead=()=>heldRead();",
 "const root=createRoot(document.getElementById('root'));window.unmountPicker=()=>root.unmount();",
 "const onMedia=new URLSearchParams(location.search).get('mode')==='mock-delivery'?delivery:undefined;",
 "root.render(createElement('main',null,createElement('h1',null,'Synthetic attachment selection'),",
 " createElement(ChatComposerControls,{hasText:false,canSend:false,onMedia},createElement('input',{'aria-label':'Message draft'}))));",
].join('\n');
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-attachment-picker',
  configureServer(vite){vite.middlewares.use((request,response,next)=>{
   const path=request.url?.split('?')[0];
   if(path==='/@vite/client'){
    response.setHeader('Content-Type','text/javascript');
    response.end('export const createHotContext=()=>({accept(){},dispose(){},on(){},send(){}});export const injectQuery=(u)=>u;');
    return;
   }
   if(path!==html)return next();
   response.setHeader('Content-Type','text/html');
   response.end('<!doctype html><meta charset="utf-8"><title>Synthetic picker</title><div id="root"></div><script type="module" src="'+entry+'"></script>');
  });},
  resolveId(source){if(source===entry)return fixtureId;},
  load(source){if(source===fixtureId)return fixture;},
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
 page.on('pageerror',error=>errors.push(String(error)));
 const button=(name)=>page.getByRole('button',{name,exact:typeof name==='string'});
 const preview=page.locator('.schoolday-attachment-preview');
 const photo=page.getByRole('img',{name:'Selected photo',exact:true});
 const status=(message)=>page.getByRole('status').filter({hasText:message});
 const snapshot=()=>page.evaluate(()=>window.pickerAudit());
 const open=async mode=>{
  await page.goto(new URL(html+'?mode='+mode,base).href);
  await page.getByRole('heading',{name:'Synthetic attachment selection'}).waitFor();
 };
 async function usePicker(name,file){
  await button('Add attachment').click();
  const [chooser]=await Promise.all([page.waitForEvent('filechooser'),button(name).click()]);
  assert.equal(chooser.isMultiple(),false);
  assert.equal(await chooser.element().getAttribute('capture'),null);
  await chooser.setFiles(file);
 }
 await open('local-only');
 await button('Add attachment').click();
 await button('Close').click();
 assert.equal(await preview.count(),0);
 await usePicker(/^Photos/,png);
 await photo.waitFor();
 await page.waitForFunction(()=>document.querySelector('img[alt="Selected photo"]')?.naturalWidth===1);
 await status('Secure attachment sending is unavailable in this private chat.').waitFor();
 assert.equal(await button('Send attachment').count(),0);
 const first=(await snapshot()).created[0];
 await button('Cancel attachment').click();
 await preview.waitFor({state:'detached'});
 await page.waitForFunction(url=>window.pickerAudit().revoked.includes(url),first);
 assert.deepEqual((await snapshot()).calls,[]);
 assert.deepEqual((await snapshot()).revoked,[first]);
 // An empty replacement selection is the fixture's no-file/cancel path;
 // it does not require, or claim to test, a native operating-system dialog.
 await usePicker(/^Photos/,png);
 await photo.waitFor();
 const previous=(await snapshot()).created.at(-1);
 await usePicker(/^Photos/,[]);
 assert.equal(await photo.getAttribute('src'),previous);
 await usePicker(/^Photos/,{name:'unsupported.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic')});
 await status('Unsupported file type.').waitFor();
 assert.equal(await photo.getAttribute('src'),previous);
 await usePicker(/^Document/,{name:'fake.pdf',mimeType:'application/pdf',buffer:Buffer.from('not a PDF')});
 await status('Unsupported file content.').waitFor();
 assert.equal(await photo.getAttribute('src'),previous);
 assert.deepEqual((await snapshot()).revoked,[first]);
 await usePicker(/^Document/,pdf);
 await preview.getByText('Document',{exact:true}).waitFor();
 await photo.waitFor({state:'detached'});
 await page.waitForFunction(url=>window.pickerAudit().revoked.includes(url),previous);
 assert.equal(await button('Send attachment').count(),0);
 assert.deepEqual((await snapshot()).calls,[]);
 await button('Cancel attachment').click();

 await open('mock-delivery');
 for(const [input,notice] of [
  [{name:'invalid.txt',mimeType:'text/plain',buffer:Buffer.from('synthetic')},'Unsupported file type.'],
  [{name:'fake.png',mimeType:'image/png',buffer:Buffer.from('not a PNG')},'Unsupported file content.'],
  [{name:'empty.png',mimeType:'image/png',buffer:Buffer.alloc(0)},'Select a file up to 10 MB.'],
  [{name:'large.pdf',mimeType:'application/pdf',buffer:Buffer.alloc(10*1024*1024+1)},'Select a file up to 10 MB.'],
 ]){
  await usePicker(input.mimeType==='application/pdf'?/^Document/:/^Photos/,input);
  await status(notice).waitFor();
  assert.equal(await preview.count(),0);
 }
 assert.deepEqual(await snapshot(),{calls:[],created:[],revoked:[],pending:false});
 await usePicker(/^Photos/,png);
 await photo.waitFor();
 const heldUrl=(await snapshot()).created[0];
 // A slow read cannot overwrite a newer selection or revive a canceled preview.
 await page.evaluate(()=>window.holdNextPickerRead());
 await usePicker(/^Document/,pdf);
 await page.waitForFunction(()=>window.pickerReadHeld());
 await button('Cancel attachment').click();
 await page.evaluate(()=>window.releasePickerRead());
 await page.waitForFunction(()=>!window.pickerReadHeld());
 assert.equal(await preview.count(),0);
 await usePicker(/^Photos/,png);
 await photo.waitFor();
 const activeUrl=(await snapshot()).created.at(-1);
 assert.deepEqual((await snapshot()).calls,[]);
 await button('Send attachment').click();
 const sending=button('Sending…');
 await sending.waitFor();
 assert.equal(await sending.isDisabled(),true);
 assert.equal(await button('Cancel attachment').isDisabled(),true);
 // Ordinary programmatic activation of a disabled control must not send twice.
 await sending.evaluate(control=>control.click());
 assert.equal((await snapshot()).calls.length,1);
 assert.equal(await status('Attachment sent.').count(),0);
 await page.evaluate(()=>window.settlePicker(false));
 await status('Synthetic delivery not confirmed.').waitFor();
 assert.equal(await photo.getAttribute('src'),activeUrl);
 assert.equal((await snapshot()).pending,false);
 assert.equal((await snapshot()).calls.length,1);
 assert.equal(await status('Attachment sent.').count(),0);
 await button('Send attachment').click();
 await sending.waitFor();
 assert.deepEqual((await snapshot()).calls,[{name:png.name,type:png.mimeType,size:png.buffer.length},
  {name:png.name,type:png.mimeType,size:png.buffer.length}]);
 await page.evaluate(()=>window.settlePicker(true));
 await status('Attachment sent.').waitFor();
 await preview.waitFor({state:'detached'});
 await page.waitForFunction(url=>window.pickerAudit().revoked.includes(url),activeUrl);

 await usePicker(/^Photos/,png);
 await photo.waitFor();
 const unmountUrl=(await snapshot()).created.at(-1);
 assert.notEqual(unmountUrl,heldUrl);
 await page.evaluate(()=>window.unmountPicker());
 assert.deepEqual((await snapshot()).revoked,[heldUrl,activeUrl,unmountUrl]);
 assert.equal((await snapshot()).calls.length,2,'Selecting and abandoning a second draft does not send');
 assert.deepEqual(external,[]);
 assert.deepEqual(errors,[]);
 console.log('SD-056 actual web picker: generated PNG/PDF, local-only preview, validation, cancel/revoke, explicit retry and acknowledgement, no egress.');
}finally{try{await browser?.close();}finally{await server.close();}}
