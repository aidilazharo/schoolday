import {useWorldSessionStorage} from './worldSessionStorage';
import {useEffect,useLayoutEffect,useRef,useState,type PointerEvent} from 'react';
import {Engine,WebGPUEngine,Scene,ArcRotateCamera,Vector3,HemisphericLight,MeshBuilder,StandardMaterial,Color3,Mesh,type AbstractEngine} from '@babylonjs/core';
import type {State,Direction} from './gameModel';
import {BENCH_SECONDS,CAPS,coins,frameStats,benchmarkPosition,sampleBatteryPercent,type Cap} from './worldBench';
import {campusSchool,campusBlocks,campusCoins,type CampusState} from './worldCampus';
import {localWorldDirection} from './worldKeyboard';
import {courseBarriers,courseCheckpoints,describeNextCourseStep,returnToCheckpoint,startCourse,stepCourse,type CourseState} from './worldCourse';
import {forgetPractice,loadPractice,savePractice} from './worldCourseStorage';
import {isWorldAvatarPreset,loadWorldAvatar,saveWorldAvatar,worldAvatarPresets,type WorldAvatarPreset} from './worldAvatarPresets';
type Report={backend:string;cap:number;seconds:number;averageFps:number;p95Ms:number;frames:number;width:number;height:number;startBattery:number|null;endBattery:number|null};
const battery=()=>sampleBatteryPercent(()=>{const browser=navigator as Navigator&{getBattery?:()=>Promise<unknown>};return browser.getBattery?.()});
export default function World({positions,online,onStep,enabled,seat,onOpenLocalChess,offlineAvatarPresets=false,offlineCourseCues=false,offlineTextPractice=false,offlineCampus}:{positions:State['positions'];online:boolean;onStep:(d:Direction)=>void;enabled:boolean;seat:number;onOpenLocalChess?:()=>void;offlineAvatarPresets?:boolean;offlineCourseCues?:boolean;offlineTextPractice?:boolean;offlineCampus?:CampusState}){
 // Keep campus saves isolated to the mounted session.
 const sessionStorage=useWorldSessionStorage();
 const storage=()=>offlineCampus?sessionStorage:window.localStorage;
 const campusMode=!!offlineCampus&&!online;
 const questCoins=campusMode?campusCoins:coins;
 const canvas=useRef<HTMLCanvasElement>(null),avatars=useRef<Mesh[]>([]),latest=useRef(positions),mode=useRef(online),capRef=useRef<Cap>(30);
 const [cap,setCap]=useState<Cap>(30),[backend,setBackend]=useState<'webgl'|'webgpu'>('webgl'),[actual,setActual]=useState('Starting'),[error,setError]=useState(''),[retry,setRetry]=useState(0);
 const [metrics,setMetrics]=useState({frames:0,averageFps:0,p95Ms:0}),[score,setScore]=useState(0),[elapsed,setElapsed]=useState(0),[running,setRunning]=useState(false),[report,setReport]=useState<Report|null>(null);
 const collected=useRef(new Set<number>()),coinMeshes=useRef<Mesh[]>([]),run=useRef<{attempt:number;start:number;times:number[];battery:number|null}|null>(null),benchAttempt=useRef(0),epoch=useRef(0),live=useRef(false);
 const engineRef=useRef<AbstractEngine|null>(null),rendering=useRef(false),visibilityEpoch=useRef(0);
 const [course,setCourse]=useState<CourseState|null>(null),courseRef=useRef<CourseState|null>(null);
 const [checkpointNotice,setCheckpointNotice]=useState('');
 const avatarEnabled=offlineAvatarPresets&&!online;
 const [avatarPreset,setAvatarPreset]=useState<WorldAvatarPreset>('blue'),[avatarNotice,setAvatarNotice]=useState('');
 const visibleAvatar=useRef<WorldAvatarPreset>('blue');
 useLayoutEffect(()=>{
  if(!avatarEnabled){setAvatarPreset('blue');setAvatarNotice('');return}
  const stored=loadWorldAvatar(storage);
  setAvatarPreset(stored.kind==='found'?stored.preset:'blue');
  setAvatarNotice(stored.kind==='found'?'Saved avatar restored.':stored.kind==='invalid'?'Saved avatar was not recognized.':stored.kind==='unavailable'?'Avatar storage is unavailable.':'');
 },[avatarEnabled]);
 useLayoutEffect(()=>{
  visibleAvatar.current=avatarEnabled?avatarPreset:'blue';
  const material=avatars.current[0]?.material;
  const [r,g,b]=worldAvatarPresets[visibleAvatar.current].rgb;
  if(material instanceof StandardMaterial)material.diffuseColor.set(r,g,b);
 },[avatarEnabled,avatarPreset]);
 function changeAvatar(value:unknown){
  if(!avatarEnabled||!isWorldAvatarPreset(value))return;
  setAvatarPreset(value);
  const result=saveWorldAvatar(storage,value);
  setAvatarNotice(result==='saved'?(offlineCampus?'Avatar saved for this session.':'Avatar saved on this browser.'):'Avatar changed for this session only. Could not save it.');
 }

 const movement=useRef<HTMLDivElement>(null),practiceButton=useRef<HTMLButtonElement>(null),restartButton=useRef<HTMLButtonElement>(null);
 const focusAfterCourse=useRef<'course'|'quest'|null>(null);
 const touchHold=useRef<{pointer:number;timer:number}|null>(null),repeatedTouch=useRef<Direction|null>(null);
 function stopTouchHold(pointer?:number){
  const hold=touchHold.current;
  if(hold&&(pointer===undefined||hold.pointer===pointer)){
   window.clearTimeout(hold.timer);touchHold.current=null;
  }
 }
 const questMeshes=useRef<Mesh[]>([]),courseMeshes=useRef<Mesh[]>([]),checkpoints=useRef<Mesh[]>([]);
 const courseActive=!online&&course!==null;
 const [textRequested,setTextRequested]=useState(false);
 const textAllowed=offlineTextPractice&&!online;
 const textMode=textAllowed&&textRequested;
 const textToggle=useRef<HTMLButtonElement>(null);
 const focusTextToggle=useRef(false);
 useEffect(()=>{if(!textAllowed)setTextRequested(false)},[textAllowed]);
 useLayoutEffect(()=>{
  if(!textMode&&focusTextToggle.current){
   focusTextToggle.current=false;textToggle.current?.focus();
  }
 },[textMode]);

 const [courseCue,setCourseCue]=useState('');
 const courseCueEnabled=offlineCourseCues&&courseActive;
 useEffect(()=>{setCourseCue('')},[courseCueEnabled,course?.position.x,course?.position.z,course?.reached]);
 function describeNextStep(){
  if(!courseCueEnabled||!course)return;
  const next=describeNextCourseStep(course);
  if(!next){setCourseCue('No route to the next checkpoint.');return}
  const direction=next.direction[0].toUpperCase()+next.direction.slice(1);
  setCourseCue(`Checkpoint ${next.checkpoint} of ${courseCheckpoints.length}. Next step: ${direction}. ${next.steps} ${next.steps===1?'move':'moves'} remaining.`);
 }

 function switchCourse(next:CourseState|null){courseRef.current=next;setCourse(next)}
 function updateLayers(){
  const active=!mode.current&&courseRef.current!==null;
  questMeshes.current.forEach(m=>m.setEnabled(!active));
  courseMeshes.current.forEach(m=>m.setEnabled(active));
  checkpoints.current.forEach((m,i)=>m.setEnabled(active&&i===(courseRef.current?.reached??0)));
  coinMeshes.current.forEach((m,i)=>m.setEnabled(!active&&!collected.current.has(i)));
 }
 useEffect(()=>{if(online&&courseRef.current)switchCourse(null);updateLayers()},[course,online]);
 useEffect(()=>{if(online)setCheckpointNotice('')},[online]);
 useEffect(()=>{capRef.current=cap},[cap]);
 useEffect(()=>{latest.current=positions;mode.current=online;avatars.current.forEach((m,i)=>{if(!run.current){m.position.x=positions[i].x;m.position.z=positions[i].z}m.setEnabled(i===0||online)});
  if(!online&&!run.current&&!courseRef.current){questCoins.forEach(([x,z],i)=>{if(Math.hypot(x-positions[0].x,z-positions[0].z)<.8&&!collected.current.has(i)){collected.current.add(i);coinMeshes.current[i]?.setEnabled(false)}});setScore(collected.current.size)}
 },[positions,online,questCoins]);
 function resetQuest(){collected.current.clear();updateLayers();setScore(0)}
 function stopBench(){benchAttempt.current++;run.current=null;setRunning(false);setElapsed(0)}
 async function startBench(){
  if(!engineRef.current||online||run.current||courseRef.current)return;
  if(document.hidden||!rendering.current){setError('Keep the game visible to start the benchmark.');return}
  const token=epoch.current,visibleToken=visibilityEpoch.current,attempt=++benchAttempt.current,b=await battery();
  if(!live.current||attempt!==benchAttempt.current||token!==epoch.current||!engineRef.current||run.current||mode.current||courseRef.current)return;
  if(document.hidden||!rendering.current||visibleToken!==visibilityEpoch.current){
   setError('The game left view before the benchmark started. Try again with the game visible.');return;
  }
  setError('');setReport(null);resetQuest();run.current={attempt,start:performance.now(),times:[],battery:b};setElapsed(0);setRunning(true);
 }
 useEffect(()=>{
  if(textMode||!canvas.current)return;const el=canvas.current;let engine:AbstractEngine|undefined,observer:ResizeObserver|undefined,intersection:IntersectionObserver|undefined,scene:Scene|undefined,disposed=false,visible=true,looping=false,graphicsLost=false;
  const token=++epoch.current;live.current=true;setError('');setActual('Starting');stopBench();setMetrics({frames:0,averageFps:0,p95Ms:0});
  let previous=0,deadline=0,lastUI=0,windowTimes:number[]=[];
  const loseGraphics=()=>{
   if(disposed||graphicsLost||backend!=='webgl')return;
   graphicsLost=true;rendering.current=false;epoch.current++;
   if(looping){engine?.stopRenderLoop();looping=false}
   stopBench();setReport(null);setActual('Unavailable');
   setError('3D graphics were interrupted. Retry to continue.');
  };
  const suspend=()=>{if(graphicsLost)return;if(document.hidden||!visible){rendering.current=false;visibilityEpoch.current++;if(run.current){stopBench();setError('Benchmark interrupted when the game was hidden. Restart to measure continuously.')}if(looping){engine?.stopRenderLoop();looping=false}previous=0;deadline=0;windowTimes=[]}else if(engine&&scene&&!disposed&&!looping){engine.runRenderLoop(render);looping=true;rendering.current=true}};
  function render(){
   if(graphicsLost||document.hidden||!visible||disposed||!scene||!engine)return;
   const now=performance.now(),period=1000/capRef.current;
   if(deadline&&now+1<deadline)return;
   deadline=deadline?Math.max(deadline+period,now):now+period;
   const delta=previous?now-previous:0;previous=now;
   const test=run.current;
   if(test){const seconds=(now-test.start)/1000;const p=benchmarkPosition(seconds);if(avatars.current[0]){avatars.current[0].position.x=p.x;avatars.current[0].position.z=p.z}if(delta>0&&test.times.length<10000)test.times.push(delta);
    if(seconds>=BENCH_SECONDS){const stats=frameStats(test.times),width=engine.getRenderWidth(),height=engine.getRenderHeight(),name=backend,measuredCap=capRef.current;run.current=null;setRunning(false);setElapsed(BENCH_SECONDS);
      void battery().then(b=>{if(!disposed&&epoch.current===token&&benchAttempt.current===test.attempt)setReport({backend:name,cap:measuredCap,seconds:BENCH_SECONDS,...stats,width,height,startBattery:test.battery,endBattery:b})});
    }else if(now-lastUI>500)setElapsed(Math.floor(seconds));
   }else{avatars.current.forEach((m,i)=>{const p=i===0&&!mode.current?courseRef.current?.position??latest.current[i]:latest.current[i];m.position.x=p.x;m.position.z=p.z})}
   scene.render();if(delta>0)windowTimes.push(delta);
   if(now-lastUI>500){setMetrics(frameStats(windowTimes));windowTimes=[];lastUI=now}
  }
  async function init(){
   try{
    if(backend==='webgpu'){
     if(!await WebGPUEngine.IsSupportedAsync)throw Error('WebGPU unsupported. Select WebGL.');
     if(disposed)return;
     const gpu=new WebGPUEngine(el,{antialias:false});engine=gpu;await gpu.initAsync();
    }else engine=new Engine(el,false);
    if(disposed){engine.dispose();return}
    engineRef.current=engine;engine.setHardwareScalingLevel(Math.max(1,window.devicePixelRatio/1.5));setActual(backend==='webgpu'?'WebGPU':'WebGL '+(engine as Engine).webGLVersion);
    scene=new Scene(engine);const sc=scene;const cam=new ArcRotateCamera('camera',-Math.PI/2,Math.PI/3,24,Vector3.Zero(),sc);cam.attachControl(el,true);cam.lowerRadiusLimit=10;cam.upperRadiusLimit=35;
    new HemisphericLight('sun',new Vector3(0,1,0),sc);
    const mat=(name:string,r:number,g:number,b:number)=>{const m=new StandardMaterial(name,sc);m.diffuseColor=new Color3(r,g,b);return m};
    const ground=MeshBuilder.CreateGround('campus',{width:20,height:20},sc);ground.material=mat('grass',.32,.65,.37);
    const school=MeshBuilder.CreateBox('school',{width:campusSchool.width,height:campusSchool.height,depth:campusSchool.depth},sc);school.position=new Vector3(campusSchool.x,campusSchool.height/2,campusSchool.z);school.material=mat('school',.85,.7,.45);questMeshes.current=[school];
    const blocks=mat('blocks',.6,.6,.8);
    campusBlocks.forEach((b,i)=>{const m=MeshBuilder.CreateBox('block'+i,{width:b.width,height:b.height,depth:b.depth},sc);m.position=new Vector3(b.x,b.height/2,b.z);m.material=blocks;questMeshes.current.push(m)});
    const gold=mat('gold',1,.75,.05);coinMeshes.current=questCoins.map(([x,z],i)=>{const m=MeshBuilder.CreateSphere('coin'+i,{diameter:.45,segments:8},sc);m.position=new Vector3(x,.45,z);m.material=gold;return m});
    const barrierMaterial=mat('barriers',.75,.28,.15);
    courseMeshes.current=courseBarriers.map(({x,z,width,depth},i)=>{const barrier=MeshBuilder.CreateBox('course-barrier'+i,{width,depth,height:1},sc);barrier.position=new Vector3(x,.5,z);barrier.material=barrierMaterial;return barrier});
    const markerMaterial=mat('flags',.13,.45,.95);
    checkpoints.current=courseCheckpoints.map(({x,z},i)=>{const marker=MeshBuilder.CreateCylinder('checkpoint'+i,{diameter:.8,height:.15,tessellation:12},sc);marker.position=new Vector3(x,.075,z);marker.material=markerMaterial;return marker});
    updateLayers();
    const [avatarR,avatarG,avatarB]=worldAvatarPresets[visibleAvatar.current].rgb;
    avatars.current=latest.current.map((p,i)=>{const m=MeshBuilder.CreateBox('avatar'+i,{width:.7,height:1.6,depth:.7},sc);m.position=new Vector3(p.x,.8,p.z);m.material=i===0?mat('blue',avatarR,avatarG,avatarB):mat('orange',.95,.4,.12);m.setEnabled(i===0||mode.current);return m});
    const e=engine;observer=new ResizeObserver(()=>e.resize());observer.observe(el);
    visible=el.getBoundingClientRect().width>0&&el.getBoundingClientRect().height>0;intersection=new IntersectionObserver(entries=>{visible=entries.some(entry=>entry.isIntersecting);suspend()});intersection.observe(el);document.addEventListener('visibilitychange',suspend);suspend();
   }catch(e){if(!disposed){setError(e instanceof Error?e.message:'Graphics unavailable');setActual('Unavailable')}engine?.dispose();if(engineRef.current===engine)engineRef.current=null}
  }
  el.addEventListener('webglcontextlost',loseGraphics);
  void init();
  return()=>{disposed=true;live.current=false;rendering.current=false;epoch.current++;run.current=null;el.removeEventListener('webglcontextlost',loseGraphics);document.removeEventListener('visibilitychange',suspend);observer?.disconnect();intersection?.disconnect();engine?.stopRenderLoop();engine?.dispose();if(engineRef.current===engine)engineRef.current=null;avatars.current=[];coinMeshes.current=[];questMeshes.current=[];courseMeshes.current=[];checkpoints.current=[]};
 },[backend,retry,textMode,questCoins]);
 function resumeCourse(){
  stopTouchHold();
  const saved=loadPractice(storage);
  if(saved.kind==='found'){
   focusAfterCourse.current='course';
   switchCourse(saved.course);
   setCheckpointNotice('Saved checkpoint resumed.');
  }else{
   setCheckpointNotice(saved.kind==='missing'?'No saved checkpoint in this session.':saved.kind==='invalid'?'Saved checkpoint is not recognized. Your current course was kept.':'Checkpoint storage is unavailable. Your current course was kept.');
  }
 }
 function storeCheckpoint(){
  const current=courseRef.current;
  if(!current)return;
  const outcome=savePractice(storage,current.reached);
  setCheckpointNotice(outcome==='saved'?'Checkpoint saved for this session.':outcome==='unavailable'?'Could not save the checkpoint. Your current course was kept.':'Reach a checkpoint before saving.');
 }
 function forgetCheckpoint(){
  setCheckpointNotice(forgetPractice(storage)?'Saved checkpoint forgotten. Current practice is unchanged.':'Could not forget the saved checkpoint. Your current course was kept.');
 }
 const courseFinished=courseActive&&course.reached===courseCheckpoints.length;
 const graphicsReady=actual!=='Starting'&&actual!=='Unavailable';
 const canMove=enabled&&!running&&(textMode?courseActive:graphicsReady)&&!courseFinished;
 function step(direction:Direction){
  if(!canMove)return;
  const current=courseRef.current;
  if(!online&&current){
   const next=stepCourse(current,direction);
   // Completing the course disables movement. Move focus to the usable restart control.
   if(next!==current&&next.reached===courseCheckpoints.length)focusAfterCourse.current='course';
   switchCourse(next);
  }else if(!textMode)onStep(direction);
 }
 const touchPractice=courseActive&&canMove;
 function startTouchHold(e:PointerEvent<HTMLButtonElement>,direction:Direction){
  if(!e.isPrimary)return;
  repeatedTouch.current=null;
  if(e.pointerType!=='touch'||!touchPractice||document.hidden)return;
  stopTouchHold();
  e.currentTarget.setPointerCapture?.(e.pointerId);
  const hold={pointer:e.pointerId,timer:0};
  const repeat=()=>{
   const before=courseRef.current;
   if(touchHold.current!==hold)return;
   if(document.hidden||!before){stopTouchHold();return}
   repeatedTouch.current=direction;
   step(direction);
   const next=courseRef.current;
   // Pause at a barrier or checkpoint; a deliberate new press continues.
   if(!next||next.blocked||next.reached!==before.reached){stopTouchHold();return}
   hold.timer=window.setTimeout(repeat,95);
  };
  touchHold.current=hold;
  hold.timer=window.setTimeout(repeat,300);
 }
 useLayoutEffect(()=>{
  if(!touchPractice)return;
  const cancel=()=>stopTouchHold();
  const visibility=()=>{if(document.hidden)cancel()};
  document.addEventListener('visibilitychange',visibility);
  window.addEventListener('blur',cancel);window.addEventListener('pagehide',cancel);
  return()=>{
   document.removeEventListener('visibilitychange',visibility);
   window.removeEventListener('blur',cancel);window.removeEventListener('pagehide',cancel);
   cancel();
  };
 },[touchPractice,backend,retry,textMode]);
 const localKeyboard=!online&&canMove;
 const canResume=!online&&!running&&(textMode||graphicsReady);
 useLayoutEffect(()=>{
  const target=focusAfterCourse.current;
  if(!target)return;
  focusAfterCourse.current=null;
  if(target==='quest')practiceButton.current?.focus();
  else if(localKeyboard)movement.current?.focus();
  else restartButton.current?.focus();
 },[course,localKeyboard,textMode]);
 function changePractice(next:CourseState|null){
  stopTouchHold();
  focusAfterCourse.current=next?'course':'quest';
  setCheckpointNotice('');
  switchCourse(next);
 }
 function enterTextPractice(){
  if(!textAllowed||running)return;
  stopTouchHold();
  focusAfterCourse.current='course';
  setActual('Starting');
  setError('');
  if(!courseRef.current)switchCourse(startCourse());
  setTextRequested(true);
 }
 function leaveTextPractice(){
  stopTouchHold();
  focusTextToggle.current=true;
  setActual('Starting');
  setTextRequested(false);
 }
 return <>
  {textAllowed&&<div className="game-actions">{textMode?<button type="button" onClick={leaveTextPractice}>Return to 3D practice</button>:<button type="button" ref={textToggle} disabled={running} onClick={enterTextPractice}>Use text-only practice</button>}</div>}
  {textMode&&<p role="status">Text-only practice. 3D graphics off.</p>}
  {!textMode&&<>
  <div className="world-settings"><label>Renderer<select value={backend} disabled={running} onChange={e=>{setReport(null);setBackend(e.target.value as 'webgl'|'webgpu')}}><option value="webgl">WebGL (offline baseline)</option><option value="webgpu">WebGPU (experimental)</option></select></label><label>FPS cap<select value={cap} disabled={running} onChange={e=>{setReport(null);setCap(Number(e.target.value) as Cap)}}>{CAPS.map(c=><option key={c} value={c}>{c} FPS</option>)}</select></label></div>
  {avatarEnabled&&<div className="world-settings"><label>Practice avatar<select value={avatarPreset} onChange={e=>changeAvatar(e.target.value)}>{Object.entries(worldAvatarPresets).map(([id,preset])=><option key={id} value={id}>{preset.label}</option>)}</select></label>{avatarNotice&&<p role="status">{avatarNotice}</p>}</div>}
  <canvas key={backend+'-'+retry} ref={canvas} className="world-canvas" aria-label="3D campus world"/>{error&&<p role="alert">{error}</p>}
  {actual==='Unavailable'&&<div className="game-actions" role="group" aria-label="World graphics recovery">
    <button type="button" onClick={()=>{setReport(null);setRetry(current=>current+1)}}>Retry 3D graphics</button>
    {backend==='webgpu'&&<button type="button" onClick={()=>{setReport(null);setBackend('webgl')}}>Use offline WebGL</button>}
    {!online&&onOpenLocalChess&&<button type="button" onClick={onOpenLocalChess}>Open local Chess</button>}
  </div>}

  <div className="world-metrics"><div><small>Renderer</small><strong>{actual}</strong></div><div><small>FPS</small><strong>{metrics.averageFps}</strong></div><div><small>P95 frame</small><strong>{metrics.p95Ms} ms</strong></div><div><small>Local quest</small><strong>{online||courseActive?'Off':score+' / '+questCoins.length}</strong></div></div>
  </>}
  <p>{textMode?'Use the movement controls to reach each checkpoint.':online?'Your avatar: '+(seat===0?'blue':'orange'):courseActive?'Move your avatar around the barriers to the checkpoints in order. Drag to orbit.':'Collect six gold markers by moving your avatar. Drag to orbit.'}</p>
  {!online&&<p>Use the movement buttons, or focus the movement controls and use the arrow or WASD keys.{courseActive?' On touchscreens, hold a direction to move until the next checkpoint or barrier.':''}</p>}
  <div ref={movement} className={'game-actions world-movement'+(courseActive?' world-touch-practice':'')} role="group" aria-label="World movement controls" tabIndex={localKeyboard?0:undefined}
    onKeyDown={e=>{const direction=localWorldDirection(e.nativeEvent,localKeyboard);if(direction){e.preventDefault();step(direction)}}}>
   {(['up','left','down','right'] as Direction[]).map(d=><button key={d} disabled={!canMove}
    onPointerDown={e=>startTouchHold(e,d)} onPointerUp={e=>stopTouchHold(e.pointerId)}
    onPointerCancel={e=>stopTouchHold(e.pointerId)} onLostPointerCapture={e=>stopTouchHold(e.pointerId)}
    onContextMenu={e=>{if(touchHold.current||repeatedTouch.current)e.preventDefault()}}
    onClick={e=>{
     const alreadyMoved=e.detail>0&&repeatedTouch.current===d;
     repeatedTouch.current=null;
     if(!alreadyMoved)step(d);
    }}>{d}</button>)}
  </div>
  {campusMode&&!courseActive&&!running&&offlineCampus&&<p role="status" aria-label="Campus position">Campus position: {offlineCampus.position.x}, {offlineCampus.position.z}.{offlineCampus.blocked?' Way blocked.':''}</p>}
  {!online&&(courseActive?<>
   <p role="status">{courseFinished?'Course complete.':`Checkpoints: ${course.reached} / ${courseCheckpoints.length}.${course.blocked?' Way blocked.':''}`}</p>
   {courseCueEnabled&&<div><button type="button" disabled={courseFinished} onClick={describeNextStep}>Describe next step</button><p role="status" aria-label="Course directions">{courseCue}</p></div>}
   <div className="game-actions">
    <button disabled={courseFinished||!course.reached} onClick={()=>{stopTouchHold();switchCourse(returnToCheckpoint(course))}}>Return to checkpoint</button>
    <button disabled={!course.reached} onClick={storeCheckpoint}>Save checkpoint</button>
    <button ref={restartButton} onClick={()=>changePractice(startCourse())}>Restart obstacle course</button>
    {!textMode&&<button onClick={()=>changePractice(null)}>Back to collection quest</button>}
   </div>
  </>:!textMode&&<div className="game-actions"><button ref={practiceButton} disabled={!canResume} onClick={()=>changePractice(startCourse())}>Practice obstacle course</button><button disabled={running} onClick={resetQuest}>Reset quest</button><button disabled={running||actual==='Starting'||actual==='Unavailable'} onClick={()=>void startBench()}>Run 60-second benchmark</button><button disabled={!running} onClick={stopBench}>Stop benchmark</button></div>)}
  {!online&&!running&&<div className="game-actions">
   <button disabled={!canResume} onClick={resumeCourse}>Resume saved checkpoint</button>
   <button onClick={forgetCheckpoint}>Forget saved checkpoint</button>
  </div>}
  {!online&&<p role="status">{checkpointNotice}</p>}
  {!textMode&&running&&<p role="status">Benchmark running: {elapsed} / {BENCH_SECONDS} s</p>}
  {!textMode&&report&&<><h4>Measured benchmark result</h4><pre className="world-report">{JSON.stringify(report,null,2)}</pre><button onClick={()=>{const url=URL.createObjectURL(new Blob([JSON.stringify(report,null,2)],{type:'application/json'}));const a=document.createElement('a');a.href=url;a.download='schoolday-world-benchmark.json';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000)}}>Export JSON report</button></>}
  {!textMode&&<small>FPS and frame intervals are measured, not GPU timings. Battery readings are approximate and omitted when unavailable; record OS battery percentage separately. WebGPU may need additional online compiler assets; WebGL is the offline baseline. Obstacle practice uses fixed local barrier checks, not a physics engine.</small>}
 </>;
}
