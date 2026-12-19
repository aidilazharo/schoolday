// Watch browser settings without requesting a permission. Focus/visibility
// fallbacks remain active where this permission descriptor is unsupported.
export function observeBrowserNotificationPermission(
 permissions:Pick<Permissions,'query'>|undefined,
 update:()=>void,
):()=>void {
 let active=true;
 let status:PermissionStatus|undefined;
 const changed=()=>{if(active)update()};
 if(permissions){
  void Promise.resolve().then(()=>permissions.query({name:'notifications'})).then(current=>{
   if(!active)return;
   current.addEventListener('change',changed);
   status=current;
   changed();
  }).catch(()=>{/* Focus/visibility provide the fallback. */});
 }
 return ()=>{
  active=false;
  status?.removeEventListener('change',changed);
 };
}
