import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {test} from 'node:test';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createWorldIOSDocument,writeWorldIOSDocument} from '../scripts/build-world-ios-document.mjs';

const fixture=(js='(()=>{})();\r\n',css='body{}')=>new Map([
 ['index.html',Buffer.from('<link href="./assets/entry.css"><script src="./assets/entry.js"></script>')],
 ['assets/entry.css',Buffer.from(css)],['assets/entry.js',Buffer.from(js)],
]);

test('emits one asset-free document and only permits the exact inline JavaScript',()=>{
 const document=createWorldIOSDocument(fixture());
 const script=document.match(/<script>([\s\S]*?)<\/script>/)?.[1];
 assert.equal(script,'(()=>{})();\n');
 assert.ok(document.includes("script-src 'sha256-"+createHash('sha256').update(script).digest('base64')+"'"));
 assert.ok(document.includes("connect-src 'none'"));
 assert.ok(!/<script[^>]+src=|<link[^>]+href=/.test(document));
});
test('does not assemble malformed or ambiguous HTML embedding',()=>{
 assert.throws(()=>createWorldIOSDocument(fixture('"</ScRiPt >"')),/closing script tag/);
 assert.throws(()=>createWorldIOSDocument(fixture('void 0;','/* </style> */')),/closing style tag/);
 const extra=fixture();extra.set('remote.js',Buffer.from('0;'));
 assert.throws(()=>createWorldIOSDocument(extra),/Unexpected World package files/);
});
test('preserves a pre-existing local document',async t=>{
 const dir=await mkdtemp(join(tmpdir(),'schoolday-ios-doc-test-'));
 t.after(()=>rm(dir,{recursive:true,force:true}));
 const path=join(dir,'world.html');
 await writeWorldIOSDocument(path,fixture());
 await assert.rejects(writeWorldIOSDocument(path,fixture('1;')),{code:'EEXIST'});
 assert.equal(await readFile(path,'utf8'),createWorldIOSDocument(fixture()));
});
