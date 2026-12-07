// Production hosting, authentication and registration are independent controls.
// Legacy flags remain supported during configuration migration.
export function serviceConfig(env) {
  const mode=env.SCHOOLDAY_ENV||'infrastructure';
  if(!['production','staging','infrastructure'].includes(mode))throw Error('Invalid SCHOOLDAY_ENV');
  const flag=(key,fallback)=>{const value=env[key];if(value===undefined)return fallback;if(!['true','false'].includes(value))throw Error('Invalid '+key);return value==='true'};
  const legacy=env.SCHOOLDAY_AUTH_ENABLED===undefined && env.SCHOOLDAY_REGISTRATION_ENABLED===undefined && env.SCHOOLDAY_REGISTRATION_MODE===undefined;
  const authEnabled=flag('SCHOOLDAY_AUTH_ENABLED',flag('SCHOOLDAY_PILOT_ENABLED',false));
  const registrationEnabled=authEnabled&&flag('SCHOOLDAY_REGISTRATION_ENABLED',legacy&&authEnabled);
  const registrationMode=env.SCHOOLDAY_REGISTRATION_MODE||(registrationEnabled?'allowlist':'closed');
  if(!['closed','allowlist'].includes(registrationMode))throw Error('Public registration is not supported');
  if(registrationEnabled&&registrationMode!=='allowlist')throw Error('Registration requires allowlist mode');
  const registrationEmails=(env.SCHOOLDAY_REGISTRATION_EMAILS??env.SCHOOLDAY_PILOT_EMAILS??'').split(',').map(x=>x.trim().toLowerCase()).filter(Boolean);
  if(registrationEmails.some(x=>x.length>254||!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(x)))throw Error('Invalid registration allowlist');
  if(registrationEnabled&&!registrationEmails.length)throw Error('Registration allowlist required');
  const origins=(env.SCHOOLDAY_WEB_ORIGINS??(mode==='production'?'https://app.schoolday.my':'')).split(',').map(x=>x.trim()).filter(Boolean);
  for(const origin of origins){const u=new URL(origin);if(u.protocol!=='https:'||u.origin!==origin||u.username||u.password)throw Error('Invalid web origin')}
  return {mode,authEnabled,registrationEnabled,registrationMode:registrationEnabled?'allowlist':'closed',registrationEmails,origins,restrictLogin:legacy};
}
