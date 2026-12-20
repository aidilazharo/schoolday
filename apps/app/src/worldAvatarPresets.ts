export const worldAvatarSaveKey='schoolday.world.lab.avatar.v1';
export const worldAvatarPresets={
 blue:{label:'Blue',rgb:[.15,.4,.95]},
 violet:{label:'Violet',rgb:[.63,.27,.86]},
 teal:{label:'Teal',rgb:[.03,.46,.52]},
} as const;
export type WorldAvatarPreset=keyof typeof worldAvatarPresets;

export function isWorldAvatarPreset(value:unknown):value is WorldAvatarPreset{
 return typeof value==='string'&&Object.hasOwn(worldAvatarPresets,value);
}

export function loadWorldAvatar(getStorage:()=>Pick<Storage,'getItem'>):{kind:'found';preset:WorldAvatarPreset}|{kind:'missing'|'invalid'|'unavailable'}{
 let raw:string|null;
 try{raw=getStorage().getItem(worldAvatarSaveKey)}catch{return {kind:'unavailable'}}
 if(raw===null)return {kind:'missing'};
 if(raw.length>64)return {kind:'invalid'};
 try{
  const value:unknown=JSON.parse(raw);
  if(!value||typeof value!=='object'||Array.isArray(value))return {kind:'invalid'};
  const record=value as Record<string,unknown>;
  if(Object.keys(record).length!==2||record.version!==1||!isWorldAvatarPreset(record.preset))return {kind:'invalid'};
  return {kind:'found',preset:record.preset};
 }catch{return {kind:'invalid'}}
}

export function saveWorldAvatar(getStorage:()=>Pick<Storage,'setItem'>,preset:unknown):'saved'|'invalid'|'unavailable'{
 if(!isWorldAvatarPreset(preset))return 'invalid';
 try{getStorage().setItem(worldAvatarSaveKey,JSON.stringify({version:1,preset}));return 'saved'}
 catch{return 'unavailable'}
}
