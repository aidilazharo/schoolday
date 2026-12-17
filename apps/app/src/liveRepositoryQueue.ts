import type {Request, Reply} from './liveRepositoryProtocol';

type Dispatch = (request: Request) => Promise<unknown>;

// Keep operations ordered within one tab. A lost reply may follow a committed
// write: never replay it, and don't let it prevent later requests from running.
export function createRepositoryQueue(dispatch: Dispatch, reply: (message: Reply) => void) {
 let chain = Promise.resolve();
 return (request: Request) => {
  chain = chain.then(async () => {
   try {
    const value = await dispatch(request);
    reply({id: request.id, ok: true, value});
   } catch {
    reply({id: request.id, ok: false, error: 'Local repository operation failed'});
   }
  }).catch(() => {
   // The reply channel also failed. The client times out and checks stored state.
  });
  return chain;
 };
}
