import {institutionLogos as images} from './logoData';
const keys:Record<string,string>={"school":"sk","class":"sk","staff":"sk","admin":"sk","secondary":"smk","university":"um","uni-course":"um","research-group":"um","science-club":"sk","support-sk":"sk","support-smk":"smk","support-um":"um"};
const names:Record<string,string>={"school":"SK Cyberjaya","secondary":"SMK Cyberjaya","university":"Universiti Malaya"};
export function groupTitle(id:string,fallback:string){return names[id]??fallback}
export function GroupAvatar({channel,title,size=44}:{channel:string;title:string;size?:number}){
 const key=keys[channel]??channel,src=Object.hasOwn(images,key)?images[key]:undefined;
 return <span className={'group-avatar'+(src?' institution-logo':'')} style={{width:size,height:size}} aria-hidden="true">{src?<img src={src} alt="" width={size} height={size}/>:title.charAt(0).toUpperCase()}</span>
}

// Match only known institution IDs; never borrow a crest from another school.
export function institutionLogoChannel(id:string){return ({'my-sk-cyberjaya':'school','my-smk-cyberjaya':'secondary','my-um':'university'} as Record<string,string>)[id]??id}
