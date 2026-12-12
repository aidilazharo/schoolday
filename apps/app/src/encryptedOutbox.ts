import {localRepository} from './liveRepositoryClient';
import type {PendingEnvelope} from './encryptedOutboxDirect';
export type {PendingEnvelope} from './encryptedOutboxDirect';
export function queueEncryptedMessage(row:PendingEnvelope):Promise<void>{return localRepository('queueMessage',row)}
export function pendingEncryptedMessages(account:string,conversation:string):Promise<PendingEnvelope[]>{return localRepository('pendingMessages',account,conversation)}
export function removeEncryptedMessage(row:PendingEnvelope):Promise<void>{return localRepository('removeMessage',row)}
