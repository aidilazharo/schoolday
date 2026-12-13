import pg from 'pg';
import {mkdtemp,writeFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {createHash} from 'node:crypto';
import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {databaseConfig} from '../src/database.mjs';
import {createSpaces,spacesConfig} from '../src/spaces.mjs';
import {validateFile} from '../src/storage.mjs';
const exec=promisify(execFile);
export async function scanBytes(row,bytes,check){
 if(bytes.length!==Number(row.size_bytes)||createHash('sha256').update(bytes).digest('hex')!==row.sha256||!validateFile(row.content_type,row.filename,bytes))return 'rejected';
 return await check(bytes);
}
async function clam(bytes){
 const dir=await mkdtemp(join(tmpdir(),'schoolday-scan-'));
 try{
  const file=join(dir,'upload');await writeFile(file,bytes,{mode:0o600,flag:'wx'});
  try{
   const {stdout}=await exec('clamscan',['--no-summary','--max-filesize=20M','--max-scansize=100M','--alert-exceeds-max=yes',file],{timeout:90000,maxBuffer:65536});
   return stdout.trim().endsWith(': OK')?'clean':'pending';
  }catch(e){return e.code===1?'rejected':'pending'}
 }finally{await rm(dir,{recursive:true,force:true})}
}
async function main(){
 const config=databaseConfig({DATABASE_URL:process.env.SCHOOLDAY_SCANNER_DATABASE_URL,DATABASE_CA_CERT:process.env.SCHOOLDAY_SCANNER_DATABASE_CA_CERT});
 if(config.user!=='schoolday_scanner'||!config.ssl||config.database!=='schoolday')throw Error('Dedicated scanner role and verified TLS required');
 const pool=new pg.Pool({...config,max:1,connectionTimeoutMillis:5000,query_timeout:15000});
 const spaces=createSpaces(spacesConfig(process.env));let scanned=0;
 try{
  const {rows}=await pool.query("SELECT id,object_key,filename,content_type,size_bytes,sha256 FROM storage_files WHERE state='quarantined' AND scan_status='pending' ORDER BY created LIMIT 20");
  for(const row of rows){
   try{
    if(row.object_key!=='schoolday/quarantine/'+row.id||Number(row.size_bytes)>10485760)continue;
    const head=await spaces.head(row.object_key);if(head.size!==Number(row.size_bytes))continue;
    const result=await scanBytes(row,await spaces.getSmall(row.object_key),clam);
    if(result==='pending')continue;
    const saved=await pool.query("UPDATE storage_files SET scan_status=$2 WHERE id=$1 AND state='quarantined' AND scan_status='pending' AND sha256=$3",[row.id,result,row.sha256]);scanned+=saved.rowCount;
   }catch{console.error('Schoolday scanner: file remains quarantined');}
  }
  console.log('Schoolday scanner: completed '+scanned+' scan decisions');
 }finally{spaces.close();await pool.end()}
}
if(process.argv[1]&&import.meta.url===new URL('file://'+process.argv[1]).href)main().catch(()=>{console.error('Schoolday scanner unavailable; files remain quarantined');process.exitCode=1});
