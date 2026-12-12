import {localRepository} from './liveRepositoryClient';
export function prepareLiveStore():Promise<void>{return localRepository('prepare')}
