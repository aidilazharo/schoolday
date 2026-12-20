import type {Direction} from './gameModel';

interface MovementKey {
 key: string;
 altKey?: boolean;
 ctrlKey?: boolean;
 metaKey?: boolean;
 shiftKey?: boolean;
 isComposing?: boolean;
 defaultPrevented?: boolean;
}

/** Only interpret intentional movement in the focused local World controls. */
export function localWorldDirection(event:MovementKey,enabled:boolean):Direction|null{
 if(!enabled||event.defaultPrevented||event.isComposing||event.altKey||event.ctrlKey||event.metaKey||event.shiftKey)return null;
 switch(event.key.toLowerCase()){
  case 'arrowup':case 'w':return 'up';
  case 'arrowdown':case 's':return 'down';
  case 'arrowleft':case 'a':return 'left';
  case 'arrowright':case 'd':return 'right';
  default:return null;
 }
}
