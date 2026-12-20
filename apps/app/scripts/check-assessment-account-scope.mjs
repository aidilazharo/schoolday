// Fictional practice scores and cookie-based sessions. No live credentials.
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-practice-scope.html',entry='/__sd-practice-scope.mjs',id='\0sd-practice-scope';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-practice-scope',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(url){if(url===entry)return id},
  load(url){if(url===id)return `
   import {createElement,useState} from 'react';
   import {createRoot} from 'react-dom/client';
   import {LiveLearn} from '/src/LiveLearn.tsx';
   async function request(path,body){
    if(body)throw Error('Local subject practice must not write to the API');
    if(path==='/v1/quiz/subject-practice')return {
     levels:[{id:1,label:'Year 1',typicalAge:7}],
     questions:[{id:'fixture-addition',subject:'Mathematics',prompt:'1 + 1 = ?',options:[{id:'one',text:'1'},{id:'two',text:'2'}],correctAnswer:'two',explanation:'Fixture addition',minLevel:1,maxLevel:1}],
    };
    if(path==='/v1/auth/learn/progress')return {attempts:0,correct:0,quizPoints:0,counts:[],history:[]};
    throw Error('Unexpected route');
   }
   function Host(){
    const [account,setAccount]=useState('first-fictional-account');
    window.practiceAccount=setAccount;
    return createElement('div',null,createElement('h1',null,account),createElement(LiveLearn,{
     key:account,account,token:'cookie',module:'Quiz',request,onBack:()=>{},onQuiz:()=>{}
    }));
   }
   createRoot(document.getElementById('root')).render(createElement(Host));
  `;}
 }]
});
let browser;
try{
 await server.listen();
 const url=new URL(html,server.resolvedUrls.local[0]);
 browser=await chromium.launch(process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE?{executablePath:process.env.SCHOOLDAY_CHROMIUM_EXECUTABLE}:{});
 const page=await browser.newPage({serviceWorkers:'block'});
 await page.route('**/*',route=>new URL(route.request().url()).origin===url.origin?route.continue():route.abort());
 await page.goto(url.href);
 const mathematics=page.getByRole('button',{name:/^Mathematics/});
 async function finish(option,score){
  await mathematics.click();
  await page.getByRole('button',{name:option,exact:true}).click();
  await page.getByRole('button',{name:'Finish assessment',exact:true}).click();
  await page.getByRole('heading',{name:score,exact:true}).waitFor();
  await page.getByRole('button',{name:'Done',exact:true}).click();
  await mathematics.locator('strong').filter({hasText:new RegExp('^'+score+'$')}).waitFor();
 }
 await mathematics.waitFor();
 // Give the client a turn to resolve its local namespace before training.
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 await finish('2','100%');
 await page.evaluate(()=>window.practiceAccount('second-fictional-account'));
 await page.getByRole('heading',{name:'second-fictional-account'}).waitFor();
 await mathematics.waitFor();
 await page.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.match(await mathematics.innerText(),/Not attempted/,'The second session reuses the cookie sentinel but not the first learner’s score');
 await finish('1','0%');
 await page.evaluate(()=>window.practiceAccount('first-fictional-account'));
 await mathematics.filter({hasText:'100%'}).waitFor();
 await page.evaluate(()=>window.practiceAccount('second-fictional-account'));
 await mathematics.locator('strong').filter({hasText:/^0%$/}).waitFor();
 const legacyKey='schoolday.assessment.'+createHash('sha256').update('cookie').digest('hex');
 await page.evaluate(key=>localStorage.setItem(key,JSON.stringify({'1:Mathematics':40})),legacyKey);
 await page.evaluate(()=>window.practiceAccount('third-fictional-account'));
 await page.getByRole('heading',{name:'third-fictional-account'}).waitFor();
 await mathematics.filter({hasText:'Not attempted'}).waitFor();
 assert.equal(await page.evaluate(key=>localStorage.getItem(key),legacyKey),'{"1:Mathematics":40}');
 await page.reload();
 await mathematics.filter({hasText:'100%'}).waitFor();
 console.log('Practice scores: two accounts on one browser keep separate results and no scores were sent to the server.');
}finally{
 await browser?.close();
 await server.close();
}
