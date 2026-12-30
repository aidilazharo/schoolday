export type RegistrationDraft={
 register:boolean;
 fullName:string;
 nric:string;
 email:string;
 birthYear:string;
 primaryInstitutionId:string;
 registrationConsent:boolean;
};
export function createRegistrationDraft():RegistrationDraft{
 return {register:false,fullName:'',nric:'',email:'',birthYear:'',primaryInstitutionId:'',registrationConsent:false};
}
type IdentityField=Exclude<keyof RegistrationDraft,'registrationConsent'>;
// Consent belongs to the exact identity draft. Clear it in the same state
// transition as a field change, not a later React effect after rendering.
export function updateRegistrationDraft<K extends IdentityField>(draft:RegistrationDraft,key:K,value:RegistrationDraft[K]):RegistrationDraft{
 if(draft[key]===value)return draft;
 return {...draft,[key]:value,registrationConsent:false};
}
export function consentRegistrationDraft(draft:RegistrationDraft,checked:boolean):RegistrationDraft{
 const registrationConsent=draft.register&&checked;
 return draft.registrationConsent===registrationConsent?draft:{...draft,registrationConsent};
}
