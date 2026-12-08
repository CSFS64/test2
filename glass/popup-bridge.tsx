import React from 'react';
import {createRoot} from 'react-dom/client';
import {createPortal,flushSync} from 'react-dom';
import {getGlassEngine} from './vendor/engine';
import {GlassPopupAnchor,GlassPopupSurface,useGlassPopup} from './vendor/glass-popup';

// The original kit renders its own growing outline on the existing DOM panel.
// The map owns focus, positioning, tool state and the serial queue; the kit owns motion.
function Pair({button,panel}:{button:HTMLElement,panel:HTMLElement}){
  const popup=useGlassPopup({opening:'grow',tempo:'quick'});
  return <>{createPortal(<GlassPopupAnchor popup={popup}/>,button)}
    {createPortal(<GlassPopupSurface popup={popup}/>,panel)}</>;
}
export function installPopupBridge(){
  const mount=document.createElement('div');mount.hidden=true;document.body.append(mount);
  const root=createRoot(mount);
  let active:{button:HTMLElement,panel:HTMLElement}|null=null;
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  function cleanup(){
    if(!active)return;
    const {panel,button}=active;
    flushSync(()=>root.render(null));
    for(const k of ['glassHost','glassReady','glassAnchor','glassMorphing','glassLabel','glassTone','glassTempo','popupAnchor'])delete button.dataset[k];
    for(const k of ['glassPopup','glassSkip','glassOff','glassTone','popupNative','popupSingleCanvas','popupLite','popupSettled','popupProgress','popupRendered','open','endingStyle','closed'])delete panel.dataset[k];
    for(const k of ['--glass-out','--glass-items','--glass-gap','--glass-fade'])panel.style.removeProperty(k);
    const list=panel.querySelector<HTMLElement>('[data-glass-list]');
    if(list)for(const k of ['--glass-clip','--glass-soft','--glass-ride-x','--glass-ride-y','--glass-zoom','--glass-list-lit'])list.style.removeProperty(k);
    active=null;
  }
  function wait(panel:HTMLElement,goal:string){
    return new Promise<boolean>(resolve=>{
      let timer:number,observer:MutationObserver;
      const finish=(ok:boolean,reason?:string)=>{clearTimeout(timer);observer.disconnect();if(reason){panel.dataset.popupFailure=reason;console.warn('GlassPopup '+panel.id+': '+reason)}resolve(ok)};
      const check=()=>{if(panel.hasAttribute('data-glass-off'))finish(false,'WebGL context lost');else if(panel.dataset.popupSettled===goal&&(goal==='closed'||panel.dataset.popupRendered==='true'))finish(true)};
      observer=new MutationObserver(check);
      observer.observe(panel,{attributes:true,attributeFilter:['data-popup-settled','data-popup-rendered','data-glass-off']});
      // A lost GPU or suspended renderer must never strand an inert map panel.
      timer=window.setTimeout(()=>finish(false,'spring/paint timeout: progress='+String(panel.dataset.popupProgress)+' settled='+String(panel.dataset.popupSettled)+' rendered='+String(panel.dataset.popupRendered)),4500);check();
    });
  }
  (window as any).kalynaPopupMotion=async(button:HTMLElement,panel:HTMLElement,opening:boolean,switching=false)=>{
    if(opening){
      cleanup();
      delete panel.dataset.popupFailure;
      delete panel.dataset.popupExit;
      if(reduced.matches||!getGlassEngine()){panel.dataset.popupMode='fallback';panel.dataset.popupFailure=reduced.matches?'reduced motion':'WebGL unavailable';return false}
      active={button,panel};panel.dataset.popupNative='';panel.dataset.popupSingleCanvas='';panel.dataset.glassPopup='';panel.dataset.glassSkip='';
      panel.dataset.popupPace=switching?'switch':'normal';
      if(matchMedia('(max-width: 700px), (pointer: coarse) and (max-width: 1024px)').matches)panel.dataset.popupLite='';
      panel.dataset.popupMode='grow';
      button.dataset.glassHost='';button.dataset.popupAnchor='';
      delete panel.dataset.popupSettled;
      panel.setAttribute('data-open','');
      flushSync(()=>root.render(<Pair button={button} panel={panel}/>));
      const ok=await wait(panel,'open');
      if(!ok){cleanup();panel.dataset.popupMode='fallback';return false}
      return true;
    }
    if(!active||active.panel!==panel)return false;
    panel.dataset.popupPace=switching?'switch':'normal';
    delete panel.dataset.popupSettled;panel.removeAttribute('data-open');panel.setAttribute('data-ending-style','');
    const ok=await wait(panel,'closed');
    panel.dataset.popupExit=ok?'grow-settled':'fallback';
    if(!ok){cleanup();panel.dataset.popupMode='fallback'}
    return ok;
  };
  (window as any).kalynaPopupRelease=cleanup;
  window.dispatchEvent(new Event('kalyna-popup-ready'));
}
