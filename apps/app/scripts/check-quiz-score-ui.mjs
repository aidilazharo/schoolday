// Score responses are synthetic and never reach a live quiz or account.
import assert from 'node:assert/strict';
import {chromium} from 'playwright';
import {createServer} from 'vite';

const html='/__sd-quiz.html',entry='/__sd-quiz.mjs',moduleId='\0sd-quiz';
const server=await createServer({mode:'pilot',server:{host:'127.0.0.1',port:0,hmr:false},
 optimizeDeps:{include:['react','react-dom','react-dom/client','react/jsx-runtime','react/jsx-dev-runtime']},
 plugins:[{
  name:'synthetic-quiz-score',
  configureServer(vite){vite.middlewares.use(html,(_req,res)=>{
   res.setHeader('Content-Type','text/html');res.end('<!doctype html><div id="root"></div><script type="module" src="'+entry+'"></script>');
  })},
  resolveId(id){if(id===entry)return moduleId},
  load(id){if(id===moduleId)return `
   import {createElement} from 'react';
   import {createRoot} from 'react-dom/client';
   import {StartupQuiz} from '/src/StartupQuiz.tsx';
   const scenario=new URL(location.href).searchParams.get('case');
   const replies=scenario==='fresh'?[{balance:-1,correct:false,delta:-1,alreadySettled:false,correctAnswer:'4',explanation:'Two plus two is four.'}]:[
    {balance:700},
    {balance:800,correct:true,delta:-1,alreadySettled:false,correctAnswer:'4',explanation:'Fixture arithmetic'},
    {balance:Number.MAX_SAFE_INTEGER+1,correct:false,delta:-1,alreadySettled:true},
    {balance:101,correct:true,delta:1,alreadySettled:true},
   ];
   const attempts=[];
   window.fixtureQuizAttempts=attempts;
   async function request(path,body,token){
    if(token!=='fixture-session')throw Error('Unexpected session');
    if(path==='/v1/auth/startup-quiz/v2')return {id:'fictional-quiz',subject:'Math',prompt:'2 + 2 = ?',options:[{id:'a',text:'4'},{id:'b',text:'5'}],slot:3,bankVersion:2,balance:scenario==='fresh'?0:100,settled:false};
    if(path==='/v1/auth/startup-quiz/v2/answer'){attempts.push(body);return replies.shift()}
    throw Error('Unexpected route');
   }
   createRoot(document.getElementById('root')).render(createElement(StartupQuiz,{embedded:true,token:'fixture-session',request}));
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
 const submit=page.getByRole('button',{name:'Submit answer',exact:true});
 const scoreError=page.getByRole('alert').filter({hasText:'Score not confirmed.'});
 const option=page.getByRole('group',{name:'Answer choices'}).getByRole('button',{name:/4$/});
 await option.click();
 for(let i=0;i<3;i++){
  await submit.click();
  await scoreError.waitFor({timeout:3000});
  assert.equal(await page.getByText('Activity points: 100',{exact:true}).isVisible(),true);
  assert.equal(await option.getAttribute('aria-pressed'),'true');
  assert.equal(await page.getByText(/^(Correct!|Incorrect\.|Points already recorded\.)/).count(),0);
 }
 await submit.click();
 await page.getByText('Points already recorded.',{exact:true}).waitFor();
 await page.getByText('Activity points: 101',{exact:true}).waitFor();
 assert.equal(await scoreError.count(),0);
 assert.deepEqual(await page.evaluate(()=>window.fixtureQuizAttempts),Array(4).fill({slot:3,bankVersion:2,questionId:'fictional-quiz',answer:'a'}));
 const fresh=new URL(url);
 fresh.searchParams.set('case','fresh');
 await page.goto(fresh.href);
 await page.getByRole('group',{name:'Answer choices'}).getByRole('button',{name:/5$/}).click();
 await submit.click();
 await page.getByText('Incorrect. −1 point',{exact:true}).waitFor();
 await page.getByText('Correct answer: 4 · Two plus two is four.',{exact:true}).waitFor();
 await page.getByText('Activity points: -1',{exact:true}).waitFor();
 assert.equal(await scoreError.count(),0);
 console.log('Startup quiz: incomplete and contradictory results cannot change the UI score; retry recognizes an already recorded result.');
}finally{
 await browser?.close();
 await server.close();
}
