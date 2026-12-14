import {execFile} from 'node:child_process';
import {promisify} from 'node:util';
import {mkdtemp,writeFile,readFile,stat,rm} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const exec=promisify(execFile);
const MAX=10*1024*1024, MAX_SECONDS=30, MAX_PIXELS=3840*2160;
function run(binary,args,cwd,timeout=30000){return exec(binary,args,{cwd,env:{PATH:'/usr/bin:/bin',LANG:'C',HOME:cwd},timeout,maxBuffer:256*1024,killSignal:'SIGKILL'});}
const inputOptions=['-protocol_whitelist','file,pipe','-f','mov','-enable_drefs','0','-use_absolute_path','0'];
export function validVideoHeader(bytes){return Buffer.isBuffer(bytes)&&bytes.length>=12&&bytes.length<=MAX&&bytes.subarray(4,8).toString('ascii')==='ftyp';}
async function probe(file,dir){
 const {stdout}=await run('ffprobe',['-v','error',...inputOptions,'-show_entries','format=duration:stream=codec_type,width,height,duration','-of','json',file],dir,8000);
 const info=JSON.parse(stdout),video=info.streams?.find(s=>s.codec_type==='video'),duration=Number(info.format?.duration);
 if(!video||!Number.isFinite(duration)||duration<=0||duration>MAX_SECONDS+0.1||!Number.isInteger(video.width)||!Number.isInteger(video.height)||video.width<2||video.height<2||video.width*video.height>MAX_PIXELS)throw Error('Unsupported video dimensions or duration');
 return duration;
}
export async function sanitizeVideo(bytes){
 if(!validVideoHeader(bytes))throw Error('Invalid video');
 const dir=await mkdtemp(join(tmpdir(),'schoolday-video-'));
 try{
  const input=join(dir,'source.mov'),output=join(dir,'video.mp4');await writeFile(input,bytes,{mode:0o600,flag:'wx'});
  const duration=await probe(input,dir);
  await run('ffmpeg',['-nostdin','-hide_banner','-loglevel','error','-xerror','-threads','2',...inputOptions,'-i',input,'-map','0:v:0','-map','0:a:0?','-sn','-dn','-map_metadata','-1','-map_chapters','-1','-filter_threads','1','-vf',"scale=720:720:force_original_aspect_ratio=decrease:force_divisible_by=2,fps=30,format=yuv420p",'-c:v','libx264','-preset','ultrafast','-threads','2','-b:v','1000k','-maxrate','1200k','-bufsize','2400k','-c:a','aac','-b:a','96k','-ac','2','-t','30','-fs',String(MAX),'-movflags','+faststart','-f','mp4',output],dir);
  const size=(await stat(output)).size;if(size<12||size>=MAX)throw Error('Invalid output size');
  const outputDuration=await probe(output,dir);if(Math.abs(outputDuration-duration)>0.5)throw Error('Incomplete video output');
  const result=await readFile(output);if(!validVideoHeader(result))throw Error('Invalid output');return result;
 }finally{await rm(dir,{recursive:true,force:true});}
}
export async function verifyVideoValidator(){
 const dir=await mkdtemp(join(tmpdir(),'schoolday-video-check-'));
 try{
  const fixture=join(dir,'fixture.mp4');
  await run('ffmpeg',['-nostdin','-v','error','-f','lavfi','-i','color=c=black:s=32x32:r=5:d=1','-c:v','libx264','-threads','1','-pix_fmt','yuv420p','-f','mp4',fixture],dir,8000);
  await sanitizeVideo(await readFile(fixture));return true;
 }finally{await rm(dir,{recursive:true,force:true});}
}
