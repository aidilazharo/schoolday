import test from 'node:test';
import assert from 'node:assert/strict';
import {execFileSync} from 'node:child_process';
import {mkdtemp,readFile,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {sanitizeVideo,verifyVideoValidator,validVideoHeader} from '../src/video-validation.mjs';
test('video validation rejects malformed and oversized payloads',async()=>{
 assert.equal(validVideoHeader(Buffer.alloc(10*1024*1024+1)),false);
 await assert.rejects(sanitizeVideo(Buffer.from('not a video')));
});
test('FFmpeg self-test and safe MP4 reconstruction',async()=>{
 assert.equal(await verifyVideoValidator(),true);
 const dir=await mkdtemp(join(tmpdir(),'schoolday-video-test-'));
 try{
  const path=join(dir,'source.mov');
  execFileSync('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','color=c=blue:s=64x64:r=5:d=1','-c:v','libx264','-threads','1','-metadata','comment=SCHOOLDAY_PRIVATE_MARKER','-f','mov',path]);
  const input=await readFile(path),output=await sanitizeVideo(input);
  assert.equal(validVideoHeader(output),true);
  assert.equal(output.includes(Buffer.from('SCHOOLDAY_PRIVATE_MARKER')),false);
  assert.notDeepEqual(output,input);
 }finally{await rm(dir,{recursive:true,force:true});}
});
