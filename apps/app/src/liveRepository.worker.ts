import {dispatch} from './liveRepositoryDirect';
import {createRepositoryQueue} from './liveRepositoryQueue';
import type {Request, Reply} from './liveRepositoryProtocol';

const worker = globalThis as unknown as {
 onmessage: ((event: MessageEvent<Request>) => void) | null;
 postMessage: (reply: Reply) => void;
};
const enqueue = createRepositoryQueue(dispatch, reply => worker.postMessage(reply));
worker.onmessage = ({data}) => { void enqueue(data); };
