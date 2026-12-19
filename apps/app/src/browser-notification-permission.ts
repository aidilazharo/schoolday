// Observe browser settings without asking the browser for access.
export function observeBrowserPermission(
 permissions:Pick<Permissions,'query'>|undefined,
 name:PermissionName,
 update:(state:PermissionState)=>void,
 unavailable?:()=>void,
):()=>void {
 let active=true;
 let status:PermissionStatus|undefined;
 const changed=()=>{if(active&&status)update(status.state)};
 if(permissions){
  void Promise.resolve().then(()=>permissions.query({name})).then(current=>{
   if(!active)return;
   status=current;
   current.addEventListener('change',changed);
   changed();
  }).catch(()=>{if(active)unavailable?.()});
 }else unavailable?.();
 return ()=>{
  active=false;
  status?.removeEventListener('change',changed);
 };
}

export function observeBrowserNotificationPermission(permissions:Pick<Permissions,'query'>|undefined,update:()=>void):()=>void{
 // Focus/visibility fallbacks remain active on browsers without this descriptor.
 return observeBrowserPermission(permissions,'notifications',update);
}
