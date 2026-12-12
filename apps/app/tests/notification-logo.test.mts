import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import vm from 'node:vm';
const worker=await readFile(new URL('../public/sw.js',import.meta.url),'utf8');
async function notify(payload:unknown,available=false,cacheFails=false){
 const events=new Map<string,Function>();let shown:any;
 const self={location:{href:'https://example.test/app/sw.js'},addEventListener:(name:string,fn:Function)=>events.set(name,fn),registration:{showNotification:async(title:string,options:any)=>{shown={title,...options}}}};
 vm.runInNewContext(worker,{self,URL,caches:{open:async()=>{if(cacheFails)throw Error('Unavailable');return {match:async()=>available?{ok:true,headers:{get:()=> 'image/png'}}:undefined}}}});
 let pending:Promise<unknown>|undefined;
 events.get('push')!({data:{json:()=>payload},waitUntil:(p:Promise<unknown>)=>{pending=p}});
 await pending;return shown;
}
test('available institution logo wins; missing or unknown logo uses Schoolday',async()=>{
 const title='SMK Cyberjaya';
 assert.equal((await notify({title,logoKey:'smk'},true)).icon,'https://example.test/app/assets/institution-notification-smk.png');
 for(const payload of [{title,logoKey:'smk'},{title,logoKey:'unknown'},{title,logoKey:'https://other.test/x.png'},{title,logoKey:''},{title,logoKey:'schoolday'}]){
  const result=await notify(payload);assert.equal(result.icon,'https://example.test/app/assets/schoolday-notification.png');assert.equal(result.title,title);
 }
 assert.equal((await notify({title,logoKey:'smk'},false,true)).icon,'https://example.test/app/assets/schoolday-notification.png');
 assert.equal((await notify({})).title,'Schoolday');
});
