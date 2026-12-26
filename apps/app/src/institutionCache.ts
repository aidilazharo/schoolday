import {localRepository} from './liveRepositoryClient';
import {notifyLiveStorage} from './liveStorageCoordination';
import type {Cached,CatalogueRevision} from './institutionCacheTypes';
export {catalogueRevision,validInstitutionPack,projectInstitutionPack,INSTITUTION_REFRESH_MS} from './institutionCacheTypes';
export type {InstitutionPack,PublicInstitution} from './institutionCacheTypes';
export function readInstitutionCache(base:string):Promise<Cached|null>{return localRepository('readCatalogue',base)}
export async function writeInstitutionCache(base:string,value:Cached,observed:CatalogueRevision|null):Promise<Cached>{
 const result=await localRepository('writeCatalogue',base,value,observed);
 if(result.committed)notifyLiveStorage('catalogue');
 return result.value;
}
