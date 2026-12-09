import React from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { GlassLayer } from './vendor/glass-layer';
import { installPopupBridge } from './popup-bridge';
import { installSegmentLens } from './segment-lens';
import { stepSpring } from './vendor/controls/glass/physics';

// A single continuous lens per dock/capsule. Native CSS handles live backdrop and readable
// content panels; never put a second lens on individual controls inside the dock.
const mapPage=document.body.classList.contains('map-page');
const touchLayout=matchMedia('(max-width: 700px), (pointer: coarse) and (max-width: 1024px)');
const panelSelector='#calendar-popup,#update-panel,#info-panel,#geo-panel,#ruler-panel,#draw-panel,#basemap-panel';
const workspaceUI=document.body.classList.contains('workspace-ui');
const selectors=mapPage?(workspaceUI?'.top-panel,#workspace-shell,#map-toast':'#sidebar,.logo-bar,.control-panel,#map-toast'):'.top,.leftInner';
if(mapPage&&!workspaceUI)installPopupBridge();
const mount=document.createElement('div');
mount.hidden=true;document.body.append(mount);
const root=createRoot(mount);
const ids=new WeakMap<Element,number>();let nextId=0;
let frame=0,previous:Element[]=[];
if(mapPage)document.querySelectorAll<HTMLElement>('[data-liquid-segment]').forEach(installSegmentLens);
const panelOptics={tintColor:'#f5faf6',bendMode:'radial' as const,refraction:.65,bendDepth:.75,bendCurve:12,dispersion:0,saturation:1.15,light:.18,rim:.40,inner:.06,reflection:.18,caustic:0,mirror:0,cursorLight:false,shadow:0,borderAlpha:.08,outlineAlpha:.06};
const optics={tintColor:'#f6faf4',bendMode:'radial' as const,refraction:.52,bendDepth:.65,bendCurve:12,
  dispersion:0,saturation:1.35,light:.12,rim:.25,inner:0,reflection:.12,caustic:0,mirror:0,
  cursorLight:false,shadow:0,borderAlpha:0,outlineAlpha:0};
function refresh(){
  frame=0;
  const targets=Array.from(document.querySelectorAll<HTMLElement>(selectors)).filter(e=>e.getClientRects().length>0 && getComputedStyle(e).visibility!=='hidden' && !(mapPage&&touchLayout.matches));
  if(targets.length===previous.length&&targets.every((e,i)=>e===previous[i]))return;
  for(const e of previous)if(!targets.includes(e))e.removeAttribute('data-glass-host');
  previous=targets;
  root.render(<>{targets.map(e=>{
    if(!ids.has(e))ids.set(e,++nextId);
    e.setAttribute('data-glass-host','');
    const panel=e.matches(panelSelector+",#map-toast,#workspace-shell[data-panel]");
    const shared=workspaceUI&&e.matches('.top-panel,#workspace-shell');
    return createPortal(<GlassLayer material={shared?"clear":panel?"tinted":"clear"} tint={shared ? .45 : mapPage ? .24 : .68} blur={3} pull={false} swell={false} live={false} optics={shared?optics:panel?panelOptics:optics}/>,e,String(ids.get(e)));
  })}</>);
}
function schedule(){if(!frame)frame=requestAnimationFrame(refresh)}
const observer=new MutationObserver(schedule);
for(const el of document.querySelectorAll(selectors)){
  observer.observe(el,{attributes:true,attributeFilter:['class','hidden']});
  el.addEventListener('transitionend',e=>{if(e.target===el&&(e as TransitionEvent).propertyName==='display')schedule();});
}
window.addEventListener('resize',schedule,{passive:true});touchLayout.addEventListener('change',schedule);schedule();
const map=(window as any).map;
if(map)map.on('moveend zoomend layeradd',()=>previous.filter(e=>!e.matches(panelSelector+',#map-toast')).forEach(e=>e.dispatchEvent(new Event('glass-measure'))));

// Native input remains the accessible source of truth. The upstream control spring drives
// the custom slider lens, so it keeps keyboard and no-WebGL behavior without the SDK.
const input=document.querySelector<HTMLInputElement>('#draw-weight');
const host=document.querySelector<HTMLElement>('#draw-range-host');
if(input&&host){
  host.dataset.springReady='true';
  const f=()=> (Number(input.value)-Number(input.min))/(Number(input.max)-Number(input.min));
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const pos={x:f(),v:0},press={x:1,v:0};let down=false,id=0,last=0;
  function tick(t:number){
    id=0;const dt=last?Math.min(.05,(t-last)/1000):1/60;last=t;
    const a=motion.matches?(pos.x=f(),false):stepSpring(pos,f(),30,1,dt);
    const b=motion.matches?(press.x=1,false):stepSpring(press,down?(touchLayout.matches?1.16:1.36):1,16,.6,dt);
    host!.style.setProperty('--fraction',String(Math.max(0,Math.min(1,pos.x))));
    host!.style.setProperty('--lens-scale',String(press.x));
    if(a||b)id=requestAnimationFrame(tick);else last=0;
  }
  const wake=()=>{if(!id)id=requestAnimationFrame(tick)};
  input.addEventListener('input',wake);
  input.addEventListener('pointerdown',()=>{down=true;wake()});
  for(const type of ['pointerup','pointercancel','blur'])input.addEventListener(type,()=>{down=false;wake()});
  window.addEventListener('pointerup',()=>{down=false;wake()});wake();
}
