import { test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp,readFile,rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { generateKeyPairSync, verify } from "node:crypto";
import { build,sha256 } from "../scripts/build-content.mjs";
import { policySchema } from "../src/schemas.mjs";
test("content package checksums and detached signature",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"schoolday-api-"));t.after(()=>rm(dir,{recursive:true,force:true}));
  const output=join(dir,"public");
  const {privateKey,publicKey}=generateKeyPairSync("ed25519");
  const manifest=await build({output,privateKey:privateKey.export({type:"pkcs8",format:"pem"}),production:true});
  const raw=await readFile(join(output,"v1/manifest.json"));
  const sig=JSON.parse(await readFile(join(output,"v1/manifest.sig.json")));
  assert(verify(null,raw,publicKey,Buffer.from(sig.signature,"base64")));
  assert.equal(verify(null,Buffer.concat([raw,Buffer.from(" ")]),publicKey,Buffer.from(sig.signature,"base64")),false);
  for(const e of manifest.entries){
    const bytes=await readFile(join(output,e.path.slice(1)));
    assert.equal(sha256(bytes),e.sha256);assert.equal(bytes.length,e.bytes);
  }
  assert.equal(manifest.entries.filter(e=>e.kind==="quiz").length,4);
  const policy=JSON.parse(await readFile(join(output,"v1/points/policy.json")));
  assert.equal(policy.rules.skipQuiz,5);
  assert.equal(policy.rules.completeQuiz,0);
  assert(!policySchema.safeParse({...policy,rules:{...policy.rules,correctSupportAnswer:2}}).success);
  await assert.rejects(build({output,production:true}),/requires/);
});

test("escaped signing key produces the same verified signature as multiline PEM",async t=>{
  const dir=await mkdtemp(join(tmpdir(),"schoolday-key-"));t.after(()=>rm(dir,{recursive:true,force:true}));
  const {privateKey,publicKey}=generateKeyPairSync("ed25519");
  const pem=privateKey.export({type:"pkcs8",format:"pem"}).replace(/\n/g,"\\n");
  const output=join(dir,"public");
  await build({output,privateKey:pem,production:true});
  const raw=await readFile(join(output,"v1/manifest.json"));
  const sig=JSON.parse(await readFile(join(output,"v1/manifest.sig.json")));
  assert(verify(null,raw,publicKey,Buffer.from(sig.signature,"base64")));
});
