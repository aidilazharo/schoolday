import {useEffect,useRef,useState} from 'react';
import {Engine,Scene,ArcRotateCamera,Vector3,HemisphericLight,MeshBuilder,StandardMaterial,Color3,Mesh} from '@babylonjs/core';
import type {State,Direction} from './gameModel';
export default function World({positions,online,onStep,enabled}:{positions:State['positions'];online:boolean;onStep:(d:Direction)=>void;enabled:boolean}){
 const canvas=useRef<HTMLCanvasElement>(null),avatars=useRef<Mesh[]>([]),latest=useRef(positions);
 const [error,setError]=useState('');
 useEffect(()=>{latest.current=positions;avatars.current.forEach((m,i)=>{m.position.x=positions[i].x;m.position.z=positions[i].z;m.setEnabled(i===0||online)})},[positions,online]);
 useEffect(()=>{if(!canvas.current)return;let engine:Engine|undefined;let observer:ResizeObserver|undefined;
 try{
  engine=new Engine(canvas.current,true);const scene=new Scene(engine);
  const cam=new ArcRotateCamera('camera',-Math.PI/2,Math.PI/3,24,Vector3.Zero(),scene);cam.attachControl(canvas.current,true);cam.lowerRadiusLimit=10;cam.upperRadiusLimit=35;
  new HemisphericLight('sun',new Vector3(0,1,0),scene);
  const mat=(name:string,r:number,g:number,b:number)=>{const m=new StandardMaterial(name,scene);m.diffuseColor=new Color3(r,g,b);return m};
  const ground=MeshBuilder.CreateGround('campus',{width:20,height:20},scene);ground.material=mat('grass',.32,.65,.37);
  const building=MeshBuilder.CreateBox('school',{width:7,height:3,depth:3},scene);building.position=new Vector3(0,1.5,7);building.material=mat('school',.85,.7,.45);
  for(let i=0;i<5;i++){const cube=MeshBuilder.CreateBox('block'+i,{size:1},scene);cube.position=new Vector3(-7+i*3.5,.5,-6);cube.material=mat('blockMaterial'+i,.6,.6,.8)}
  avatars.current=latest.current.map((p,i)=>{const m=MeshBuilder.CreateBox('avatar'+i,{width:.7,height:1.6,depth:.7},scene);m.position=new Vector3(p.x,.8,p.z);m.material=i===0?mat('blue',.15,.4,.95):mat('orange',.95,.4,.12);m.setEnabled(i===0||online);return m});
  const e=engine;observer=new ResizeObserver(()=>e.resize());observer.observe(canvas.current);e.runRenderLoop(()=>scene.render());
 }catch{setError('WebGL unavailable on this device. Try chess or Tic-Tac-Toe.');engine?.dispose();engine=undefined}
 return()=>{observer?.disconnect();engine?.dispose();avatars.current=[]}},[]);
 return <><canvas ref={canvas} className="world-canvas" aria-label="3D campus world"/>{error&&<p role="alert">{error}</p>}<div className="game-actions">{(['up','left','down','right'] as Direction[]).map(d=><button key={d} disabled={!enabled||!!error} onClick={()=>onStep(d)}>{d}</button>)}</div><p>Move your block avatar. Drag to orbit. Decorative objects only; collision and building tools are not implemented.</p></>;
}
