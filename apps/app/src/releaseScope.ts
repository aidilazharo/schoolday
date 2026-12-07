// UI scope for the fictional-data pilot, not an authorization boundary.
export const pilotMode = import.meta.env?.MODE === 'pilot';
type Area = 'module'|'channel'|'wallAction'|'memberAction'|'group';
const deferred: Record<Exclude<Area,'channel'>, ReadonlySet<string>> = {
 module: new Set(['Calls','Classroom','Games','Gate','Offline','Research','Internship','Career','University','CertificateDraft','Credentials','Portfolio','Assessment','Attendance','Assignments','Timetable']),
 wallAction: new Set(['ban','accept']),
 memberAction: new Set(['Ban member']),
 group: new Set(['election','recall','polls','calls','certificates','tasks','attendance'])
};
export function releaseAllows(area:Area,id:string,pilot:boolean):boolean {
 if(!pilot)return true;
 return area==='channel'?!id.startsWith('support-'):!deferred[area].has(id);
}
