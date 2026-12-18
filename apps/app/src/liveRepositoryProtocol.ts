import type {Cached,CatalogueCommit,CatalogueRevision} from './institutionCacheTypes';
import type {PendingEnvelope} from './encryptedOutboxDirect';
export type Operations={
 prepare:{args:[];value:void};
 readCatalogue:{args:[string];value:Cached|null};
 writeCatalogue:{args:[string,Cached,CatalogueRevision|null];value:CatalogueCommit};
 queueMessage:{args:[PendingEnvelope];value:void};
 pendingMessages:{args:[string,string];value:PendingEnvelope[]};
 removeMessage:{args:[PendingEnvelope];value:void};
};
export type Operation=keyof Operations;
export type Request={ [K in Operation]:{id:number;op:K;args:Operations[K]['args']} }[Operation];
export type Reply={id:number;ok:true;value:unknown}|{id:number;ok:false;error:string};
