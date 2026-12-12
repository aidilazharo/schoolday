import {Component,type ReactNode} from 'react';
/** Isolate a failed optional panel so the chat workspace remains usable. */
export class LivePanelBoundary extends Component<{children:ReactNode},{failed:boolean}>{
 state={failed:false};
 static getDerivedStateFromError(){return {failed:true}}
 render(){
  if(this.state.failed)return <section className="live-card"><p role="alert">This screen could not be loaded. Reconnect and reload Schoolday to try again.</p><button type="button" onClick={()=>window.location.reload()}>Reload Schoolday</button></section>;
  return this.props.children;
 }
}
