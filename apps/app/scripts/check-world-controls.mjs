import {build} from 'esbuild';
import {chromium} from 'playwright';
import assert from 'node:assert/strict';
import {fileURLToPath} from 'node:url';

export async function exerciseControls(call){
 const browser=await chromium.launch({executablePath:process.env.SCHOOLDAY_TEST_CHROMIUM});
 try {
  const {outputFiles}=await build({
   stdin:{contents:`
    import {createRoot} from 'react-dom/client';
    import {WorldAccess} from './src/WorldAccess';
    const root=createRoot(document.body);
    window.show=token=>root.render(<WorldAccess key={token} token={token} request={window.send}/>);
   `,resolveDir:fileURLToPath(new URL('../',import.meta.url)),loader:'tsx'},
   define:{'import.meta.env.VITE_WORLD_VERIFICATION_KEY':'""'},jsx:'automatic',bundle:true,write:false
  });
  const page=await browser.newPage();
  page.setDefaultTimeout(30000);
  await page.exposeFunction('send',(path,body,user)=>{
   assert.equal(path,'/v1/auth/institution-access/world');
   return call(user,body);
  });
  await page.addScriptTag({content:outputFiles[0].text});
  const click=async name=>{
   await page.getByRole('button',{name}).first().click();
   await page.locator('fieldset:not([disabled])').waitFor();
  };
  async function show(user){
   await page.evaluate(u=>window.show(u),user);
   await click('Check my World controls');
  }
  await show('guest');
  await page.getByText('No active World seats.').waitFor();
  await show('parent');
  await click('Withdraw World consent');
  await click(/Allow until/);
  await show('ben');
  await click('Report safety concern');
  await click('Block other player');
  assert.equal(await page.getByRole('button',{name:'Dismiss'}).count(),0);
  await show('staff');
  await click('Pause access');
  await click('Resume access');
  await click('Dismiss');
  await page.getByText('Recorded.').waitFor();
  console.log('Chromium World controls through authenticated account route passed.');
 }finally{await browser.close()}
}
