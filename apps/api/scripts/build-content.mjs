import { readFile, writeFile, mkdir, readdir, rm, rename } from "node:fs/promises";
import { createHash, createPrivateKey, createPublicKey, sign } from "node:crypto";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { policySchema, quizSchema, quizPath } from "../src/schemas.mjs";
const root = fileURLToPath(new URL("../",import.meta.url));
const encode = x => Buffer.from(JSON.stringify(x,null,2)+"\n");
export const sha256 = bytes => createHash("sha256").update(bytes).digest("hex");
export async function build({source=join(root,"content"),output=join(root,"public"),privateKey,production=false}={}) {
  if (production && !privateKey) throw new Error("Production requires an Ed25519 content signing key");
  const key = privateKey ? createPrivateKey(privateKey) : null;
  if (key && key.asymmetricKeyType !== "ed25519") throw new Error("Expected Ed25519 key");
  const read = async (folder,schema) => {
    const names=(await readdir(join(source,folder))).filter(n=>n.endsWith(".json")).sort();
    return Promise.all(names.map(async name=>schema.parse(JSON.parse(await readFile(join(source,folder,name),"utf8")))));
  };
  const policies=(await read("policies",policySchema)).sort((a,b)=>a.policyVersion-b.policyVersion);
  const quizzes=await read("quizzes",quizSchema);
  if (!policies.length || !quizzes.length) throw new Error("Content must not be empty");
  if (new Set(policies.map(p=>p.policyVersion)).size!==policies.length) throw new Error("Duplicate policy version");
  const current=policies.filter(p=>Date.parse(p.effectiveFrom)<=Date.now()).at(-1);
  if (!current) throw new Error("No effective policy");
  const staging=output+".staging";
  await rm(staging,{recursive:true,force:true});
  const entries=[];
  const paths=new Set();
  const write=async (path,bytes) => {
    if(paths.has(path)) throw new Error("Duplicate path: "+path);
    paths.add(path);const target=join(staging,path);
    await mkdir(dirname(target),{recursive:true});await writeFile(target,bytes);
  };
  const add=async(path,value,metadata={})=>{
    const bytes=encode(value);await write(path,bytes);
    entries.push({path:"/"+path,sha256:sha256(bytes),bytes:bytes.length,...metadata});
  };
  try {
    for (const p of policies) await add(`v1/points/versions/v${p.policyVersion}.json`,p,{kind:"policy",version:p.policyVersion});
    await add("v1/points/policy.json",current,{kind:"policy-current",version:current.policyVersion});
    for (const q of quizzes) await add(quizPath(q),q,{kind:"quiz",quizId:q.quizId,version:q.version,country:q.country,educationLevel:q.educationLevel,grade:q.grade,subject:q.subject,language:q.language,ageRange:q.ageRange});
    const manifest={schemaVersion:1,signing:key?"Ed25519":"unsigned-development",policyVersion:current.policyVersion,entries:entries.sort((a,b)=>a.path.localeCompare(b.path))};
    const bytes=encode(manifest); await write("v1/manifest.json",bytes);
    if(key){
      const keyId=sha256(createPublicKey(key).export({type:"spki",format:"der"}));
      await write("v1/manifest.sig.json",encode({algorithm:"Ed25519",keyId,signature:sign(null,bytes,key).toString("base64")}));
    }
    await rm(output,{recursive:true,force:true});await rename(staging,output);
    return manifest;
  } catch(error){await rm(staging,{recursive:true,force:true});throw error;}
}
if(process.argv[1] && resolve(process.argv[1])===fileURLToPath(import.meta.url)){
  await build({privateKey:process.env.CONTENT_SIGNING_KEY_PEM,production:process.argv.includes("--production")});
}
