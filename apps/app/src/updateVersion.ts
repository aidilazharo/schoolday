export function newerRelease(installed:string,value:unknown):string|null{
 if(!value||typeof value!=='object')return null;
 const {version,commit}=value as {version?:unknown;commit?:unknown};
 if(typeof version!=='string'||typeof commit!=='string'||!/^0\.0\.[1-9]\d*$/.test(version)||!/^0\.0\.[1-9]\d*$/.test(installed)||!/^[a-f0-9]{40}$/.test(commit))return null;
 const next=Number(version.split('.')[2]),current=Number(installed.split('.')[2]);
 return Number.isSafeInteger(next)&&Number.isSafeInteger(current)&&next>current?version:null;
}
