// Only exact local catalogue entries are installable. Never resolve URIs or pass
// arbitrary GLB data to a renderer. The scene nodes are grid markers.
export const packKey='schoolday.world.lab.pack.v1';
export const maxPackBytes=1024;
const manifest={id:'court-drill',version:1,route:[0,1,2,3]};
const scene={
 asset:{version:'2.0'},scene:0,scenes:[{nodes:manifest.route}],
 nodes:[[0,0,0],[2,0,1],[0,0,2],[1,0,0]].map(translation=>({translation})),
};

function bundledGlb(){
 const json=JSON.stringify(scene);
 const chunk=new TextEncoder().encode(json.padEnd(Math.ceil(json.length/4)*4));
 const bytes=new Uint8Array(20+chunk.length);
 const header=new DataView(bytes.buffer);
 [0x46546c67,2,bytes.length,chunk.length,0x4e4f534a].forEach((word,i)=>header.setUint32(i*4,word,true));
 bytes.set(chunk,20);
 return btoa(String.fromCharCode(...bytes));
}

export const bundledPack=JSON.stringify({manifest,glb:bundledGlb()});

// A second course visits the same approved markers in a different order.
export const reversePack=JSON.stringify({
 manifest:{id:'return-pass',version:1,route:[3,2,1,0]},glb:bundledGlb()
});

export function openPack(raw:string|null){
 // Exact ASCII envelope comparison before decoding also excludes duplicate
 // keys, extensions, unknown assets, extra chunks and noncanonical encodings.
 if(!raw || raw.length>maxPackBytes || (raw!==bundledPack && raw!==reversePack))return null;
 const pack=JSON.parse(raw) as {manifest:typeof manifest,glb:string};
 const bytes=Uint8Array.from(atob(pack.glb),c=>c.charCodeAt(0));
 const view=new DataView(bytes.buffer);
 if(bytes.length<20 || bytes.length%4 ||
    [0x46546c67,2,bytes.length,bytes.length-20,0x4e4f534a].some((word,i)=>view.getUint32(i*4,true)!==word))return null;
 const model=JSON.parse(new TextDecoder().decode(bytes.subarray(20))) as typeof scene;
 return pack.manifest.route.map(index=>{
  const [x,,z]=model.nodes[index].translation;
  return z*3+x+1;
 });
}

export function installPack(storage:Pick<Storage,'setItem'>,raw:string){
 const route=openPack(raw);
 if(!route)throw new Error('Unapproved World pack');
 storage.setItem(packKey,raw);
 return route;
}
