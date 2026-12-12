import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const manifest=JSON.parse(readFileSync(new URL('../public/manifest.webmanifest',import.meta.url),'utf8'));
test('install manifest resolves within both supported web hosting scopes',()=>{
 for(const base of ['https://app.schoolday.my/','https://example.invalid/schoolday/']){
  const url=new URL('manifest.webmanifest',base);
  assert.equal(new URL(manifest.start_url,url).href,base);
  assert.equal(new URL(manifest.scope,url).href,base);
  assert.equal(new URL(manifest.id,url).href,base);
  for(const icon of manifest.icons)assert.ok(new URL(icon.src,url).href.startsWith(base));
 }
 assert.equal(manifest.display,'standalone');
 assert.ok(manifest.icons.some(i=>i.sizes==='192x192'));
 assert.ok(manifest.icons.some(i=>i.sizes==='512x512'));
});
