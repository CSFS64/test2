import React from 'react';
import {createRoot} from 'react-dom/client';
import {createPortal,flushSync} from 'react-dom';
import {GlassPopupAnchor,GlassPopupSurface,useGlassPopup} from './vendor/glass-popup';
import {getGlassEngine} from './vendor/engine';
function PickerPair({button,menu}:{button:HTMLElement,menu:HTMLElement}){
  const popup=useGlassPopup({opening:'grow',tempo:'quick',matchWidth:true});
  return <>{createPortal(<GlassPopupAnchor popup={popup}/>,button)}{createPortal(<GlassPopupSurface popup={popup}/>,menu)}</>;
}
export function installSbsPickerGlass(){
  const mount=document.createElement('div');mount.hidden=true;document.body.append(mount);
  const root=createRoot(mount);
  let active:{button:HTMLElement,menu:HTMLElement}|null=null,timer=0,observer:MutationObserver|null=null;
  function release(){
    clearTimeout(timer);observer?.disconnect();observer=null;
    if(!active)return;
    const {button,menu}=active;active=null;
    flushSync(()=>root.render(null));
    for(const k of ['glassHost','glassReady','glassAnchor','glassMorphing','glassLabel','glassTone','glassTempo','sbsGlassAnchor'])delete button.dataset[k];
    for(const k of ['glassPopup','glassSkip','glassOff','glassTone','popupSettled','popupProgress','popupRendered','open','endingStyle','closed','sbsGlassNative','glassArriving'])delete menu.dataset[k];
    for(const k of ['--glass-out','--glass-items','--glass-gap','--glass-fade'])menu.style.removeProperty(k);
  }
  (window as any).kalynaSbsGlassOpen=(button:HTMLElement,menu:HTMLElement)=>{
    if(active?.menu===menu)return;
    release();
    if(matchMedia('(prefers-reduced-motion: reduce)').matches||!getGlassEngine())return;
    active={button,menu};
    button.dataset.glassHost='';button.dataset.sbsGlassAnchor='';
    menu.dataset.glassPopup='';menu.dataset.glassSkip='';menu.dataset.sbsGlassNative='';menu.dataset.open='';
    flushSync(()=>root.render(<PickerPair button={button} menu={menu}/>));
    const check=()=>{if(menu.hasAttribute('data-glass-off'))release();else if(menu.dataset.popupSettled==='open'&&menu.dataset.popupRendered==='true'){clearTimeout(timer);observer?.disconnect();observer=null;}};
    observer=new MutationObserver(check);observer.observe(menu,{attributes:true,attributeFilter:['data-glass-off','data-popup-settled','data-popup-rendered']});
    timer=window.setTimeout(release,3500);check();
  };
  (window as any).kalynaSbsGlassClose=(menu:HTMLElement)=>{if(active?.menu===menu)release()};
}
