import React from 'react';
import { createRoot } from 'react-dom/client';
import { createPortal } from 'react-dom';
import { GlassLayer } from './vendor/glass-layer';
// Original upstream GlassLayer renders its own canvas into the existing DOM. No React takeover of Leaflet.
const selectors = document.body.classList.contains('map-page')
  ? '#sidebar,.top-panel,#calendar-popup,#update-panel,#info-panel,#geo-panel,#ruler-panel,#draw-panel,#basemap-panel,.icon,.control-panel button,.close-btn,.draw-tool,.draw-actions button,#today-button,.geo-go'
  : '.top,.leftInner,.btn,.langToggle';
const mount = document.createElement('div');
mount.hidden = true; document.body.append(mount);
const root = createRoot(mount);
const ids = new WeakMap<Element,number>(); let nextId=0;
let frame=0, previous:Element[]=[];
function refresh() {
  frame=0;
  const targets=Array.from(document.querySelectorAll<HTMLElement>(selectors)).filter(e=>e.getClientRects().length>0 && getComputedStyle(e).visibility!=='hidden');
  if(targets.length===previous.length && targets.every((e,i)=>e===previous[i]))return;
  for(const e of previous) if(!targets.includes(e))e.removeAttribute('data-glass-host');
  previous=targets;
  root.render(<>{targets.map(e=>{
    if(!ids.has(e))ids.set(e,++nextId);
    e.setAttribute('data-glass-host','');
    const button=e.matches('button,.btn');
    // Keep scrollable panels clipped; use upstream on top-level fixed controls instead.
    const dark=document.body.classList.contains('map-page');
    return createPortal(<GlassLayer material="clear" tint={dark ? (button ? .55 : .78) : .85}
      blur={button?0:3} pull={false} swell={button} live={false}
      optics={{tintColor:dark?'#282828':'#ffffff',dispersion:0,refraction:1}}/>,e,String(ids.get(e)));
  })}</>);
}
function schedule(){if(!frame)frame=requestAnimationFrame(refresh)}
const observer=new MutationObserver(records=>{
  if(records.some(r=>r.type==='attributes' || [...r.addedNodes,...r.removedNodes].some(n=>n instanceof Element && !n.matches('canvas,style'))))schedule();
});
observer.observe(document.body,{childList:true,subtree:true,attributes:true,attributeFilter:['class','hidden']});
window.addEventListener('resize',schedule,{passive:true});schedule();
const map=(window as any).map;
if(map)map.on('moveend zoomend layeradd',()=>previous.forEach(e=>e.dispatchEvent(new Event('glass-measure'))));
