import React from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { GlassLayer } from './vendor/glass-layer';

// A single continuous lens per dock/capsule. Native CSS handles live backdrop and readable
// content panels; never put a second lens on individual controls inside the dock.
const mapPage=document.body.classList.contains('map-page');
const selectors=mapPage?'#sidebar,.logo-bar,.control-panel':'.top,.leftInner';
const mount=document.createElement('div');
mount.hidden=true;document.body.append(mount);
const root=createRoot(mount);
const ids=new WeakMap<Element,number>();let nextId=0;
let frame=0,previous:Element[]=[];
const optics={tintColor:'#f6faf4',bendMode:'radial' as const,refraction:.52,bendDepth:.65,bendCurve:12,
  dispersion:0,saturation:1.35,light:.12,rim:.25,inner:0,reflection:.12,caustic:0,mirror:0,
  cursorLight:false,shadow:0,borderAlpha:0,outlineAlpha:0};
function refresh(){
  frame=0;
  const targets=Array.from(document.querySelectorAll<HTMLElement>(selectors)).filter(e=>e.getClientRects().length>0 && getComputedStyle(e).visibility!=='hidden');
  if(targets.length===previous.length&&targets.every((e,i)=>e===previous[i]))return;
  for(const e of previous)if(!targets.includes(e))e.removeAttribute('data-glass-host');
  previous=targets;
  root.render(<>{targets.map(e=>{
    if(!ids.has(e))ids.set(e,++nextId);
    e.setAttribute('data-glass-host','');
    return createPortal(<GlassLayer material="clear" tint={mapPage ? .24 : .68} blur={3} pull={false} swell={false} live={false} optics={optics}/>,e,String(ids.get(e)));
  })}</>);
}
function schedule(){if(!frame)frame=requestAnimationFrame(refresh)}
const observer=new MutationObserver(schedule);
observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden']});
window.addEventListener('resize',schedule,{passive:true});schedule();
const map=(window as any).map;
if(map)map.on('moveend zoomend layeradd',()=>previous.forEach(e=>e.dispatchEvent(new Event('glass-measure'))));
