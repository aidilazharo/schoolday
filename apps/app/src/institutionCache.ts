import {localRepository} from './liveRepositoryClient';
import type {Cached} from './institutionCacheTypes';
export {validInstitutionPack,INSTITUTION_REFRESH_MS} from './institutionCacheTypes';
export type {InstitutionPack,PublicInstitution} from './institutionCacheTypes';
export function readInstitutionCache(base:string):Promise<Cached|null>{return localRepository('readCatalogue',base)}
export function writeInstitutionCache(base:string,value:Cached):Promise<void>{return localRepository('writeCatalogue',base,value)}
