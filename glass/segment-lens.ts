import { stepSpring } from './vendor/controls/glass/physics';

// Upstream spring drives a DOM glass surface UNDER the live buttons. Never paint
// thumbnails, text or color chips into a canvas that can obscure their appearance.
export function installSegmentLens(group: HTMLElement) {
  if(group.dataset.lensReady)return;
  const lens=document.createElement('span');
  lens.className='segment-lens';lens.setAttribute('aria-hidden','true');
  group.prepend(lens);group.dataset.lensReady='true';
  const reduced=matchMedia('(prefers-reduced-motion: reduce)');
  const options=()=>Array.from(group.querySelectorAll<HTMLButtonElement>('[role=radio],[role=tab]')).filter(el=>!el.disabled);
  const selected=()=>options().find(el=>el.getAttribute('aria-checked')==='true'||el.getAttribute('aria-selected')==='true');
  type Box={x:number;y:number;w:number;h:number};
  const box=(el:HTMLElement):Box=>({x:el.offsetLeft,y:el.offsetTop,w:el.offsetWidth,h:el.offsetHeight});
  const states={x:{x:0,v:0},y:{x:0,v:0},w:{x:0,v:0},h:{x:0,v:0},press:{x:0,v:0}};
  let goal:Box|null=null,initialized=false,frame=0,last=0,down=false,dragged=false,finger:number|null=null;
  let sx=0,sy=0,blockUntil=0,dragGoal:Box|null=null;
  const keys=['x','y','w','h'] as const;
  function draw(){
    const swell=group.classList.contains('bm-grid') ? .018 : .045;
    const scale=1+Math.max(0,states.press.x)*swell;
    lens.style.width=states.w.x+'px';lens.style.height=states.h.x+'px';
    lens.style.transform='translate3d('+states.x.x+'px,'+states.y.x+'px,0) scale('+scale+')';
  }
  function tick(t:number){
    frame=0;if(!goal||!group.getClientRects().length){last=0;initialized=false;return}
    const dt=last?Math.min(.04,(t-last)/1000):1/60;last=t;
    const dest=dragGoal||goal;
    let moving=false;
    for(const k of keys){
      if(reduced.matches){states[k].x=dest[k];states[k].v=0}
      else moving=stepSpring(states[k],dest[k],dragged?40:27,.92,dt)||moving;
    }
    if(reduced.matches){states.press.x=0;states.press.v=0}
    else moving=stepSpring(states.press,down?1:0,22,.78,dt)||moving;
    draw();if(moving)frame=requestAnimationFrame(tick);else last=0;
  }
  function wake(){if(!frame)frame=requestAnimationFrame(tick)}
  function sync(){
    const el=selected();if(!el||!group.getClientRects().length){lens.classList.remove('visible');initialized=false;return}
    const next=box(el);if(!next.w||!next.h)return;
    goal=next;
    if(!initialized||reduced.matches){for(const k of keys){states[k].x=next[k];states[k].v=0}initialized=true;draw()}
    lens.classList.add('visible');wake();
  }
  const ro=new ResizeObserver(sync);ro.observe(group);
  const mo=new MutationObserver(sync);mo.observe(group,{subtree:true,attributes:true,attributeFilter:['aria-checked','aria-selected']});
  group.addEventListener('click',sync);
  function nearest(e:PointerEvent){
    const r=group.getBoundingClientRect(),x=e.clientX-r.left-group.clientLeft,y=e.clientY-r.top-group.clientTop;
    return options().reduce<{el:HTMLButtonElement,b:Box,d:number}|null>((best,el)=>{
      const b=box(el),d=Math.hypot(x-b.x-b.w/2,y-b.y-b.h/2);
      return !best||d<best.d?{el,b,d}:best;
    },null);
  }
  group.addEventListener('pointerdown',e=>{
    if(e.button!==0||finger!==null||!(e.target instanceof Element)||!e.target.closest('[role=radio],[role=tab]'))return;
    blockUntil=0;finger=e.pointerId;sx=e.clientX;sy=e.clientY;down=true;dragged=false;dragGoal=null;wake();
    // A touch has implicit capture on its original button; retain it until a drag
    // starts, then transfer capture to the group. Native taps keep normal click semantics.
  });
  function move(e:PointerEvent){
    if(e.pointerId!==finger)return;
    if(!dragged){
      const dx=Math.abs(e.clientX-sx),dy=Math.abs(e.clientY-sy);
      if(Math.hypot(dx,dy)<5)return;
      if(e.pointerType==='mouse'&&dy>dx+4&&options().every(el=>el.offsetTop===options()[0].offsetTop))return;
      dragged=true;try{group.setPointerCapture(e.pointerId)}catch{}
    }
    if(e.cancelable)e.preventDefault();
    const near=nearest(e);if(!near)return;
    const r=group.getBoundingClientRect(),x=e.clientX-r.left-group.clientLeft,y=e.clientY-r.top-group.clientTop;
    const all=options().map(box),min=Math.min(...all.map(b=>b.x)),max=Math.max(...all.map(b=>b.x+b.w));
    const minY=Math.min(...all.map(b=>b.y)),maxY=Math.max(...all.map(b=>b.y+b.h));
    dragGoal={...near.b,x:Math.max(min,Math.min(max-near.b.w,x-near.b.w/2)),y:Math.max(minY,Math.min(maxY-near.b.h,y-near.b.h/2))};wake();
  }
  function finish(e:PointerEvent){
    if(e.pointerId!==finger)return;
    const didDrag=dragged;finger=null;down=false;dragged=false;dragGoal=null;
    if(didDrag){blockUntil=performance.now()+350;if(e.type==='pointerup'){const near=nearest(e);if(near&&near.el!==selected())near.el.click()}}
    sync();wake();
    try{if(group.hasPointerCapture(e.pointerId))group.releasePointerCapture(e.pointerId)}catch{}
  }
  window.addEventListener('pointermove',move,{passive:false});
  window.addEventListener('pointerup',finish);
  window.addEventListener('pointercancel',finish);
  group.addEventListener('lostpointercapture',e=>{if(e.target===group)finish(e);});
  window.addEventListener('blur',()=>{finger=null;down=false;dragged=false;dragGoal=null;sync();wake()});
  group.addEventListener('click',e=>{if(e.detail>0&&performance.now()<blockUntil){e.preventDefault();e.stopImmediatePropagation();blockUntil=0}},true);
  sync();
}
