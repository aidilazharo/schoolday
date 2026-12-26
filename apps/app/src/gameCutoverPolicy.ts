export type VisibleGame='world'|'chess'|'tic';
export function gameChoicesFor(worldEnabled:boolean,cutover:boolean):readonly VisibleGame[]{
 return cutover?(worldEnabled?['world','chess']:['chess']):(worldEnabled?['world','chess','tic']:['chess','tic']);
}
export function initialGameFor(worldEnabled:boolean,cutover:boolean):VisibleGame{
 return cutover?(worldEnabled?'world':'chess'):'tic';
}
// Missing capability supports the older API only before the build opts in.
export function legacyCreationAllowed(cutover:boolean,serverCapability:unknown):boolean{
 return !cutover&&(serverCapability===undefined||serverCapability===true);
}
