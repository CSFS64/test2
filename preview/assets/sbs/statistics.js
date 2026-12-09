// SBS published statistical archive. No private endpoints or live combat feed.
import {reportDate,beijingClock,officialOptions,rangeFor,selectRecords,aggregate,exportCsv,validArchive,archiveFresh,mergeArchives,validPeriodCache,selectOfficialPeriod} from './archive-utils.js?v=13';
import {historicalPeriods} from './periods.js?v=10';
import {unitNames,labels,words} from './translations.js?v=12';
(() => {
  const panel=document.getElementById('info-panel'),territory=document.getElementById('info-content'),sbs=document.getElementById('sbs-content'),report=document.getElementById('sbs-report'),scope=document.getElementById('sbs-scope');
  if(!panel||!territory||!sbs||!report||!scope)return;
  const origin='https://sbs-group.army/';
  const lastUpdate=document.getElementById('sbs-last-update'),exportArea=document.getElementById('sbs-exports'),sourceCard=document.getElementById('sbs-usf-card');
  function updateDateLabel(records){
    const latest=records.map(r=>r.sourceUpdatedAt).filter(s=>s&&Number.isFinite(Date.parse(s))).sort().at(-1);
    if(!lastUpdate)return;
    if(latest){const iso=new Date(latest).toISOString();lastUpdate.dateTime=iso;lastUpdate.textContent=beijingClock(new Date(iso)).slice(0,16)+'（北京时间）';}
    else{lastUpdate.removeAttribute('datetime');lastUpdate.textContent='—';}
  }
  const units=[
    ["all",unitNames["all"],null,"en/subdivision/usf_grouping/?period=daily"],
    ["magyars-birds",unitNames["magyars-birds"],7,"subdivision/magyars_birds/"],
    ["fenix",unitNames["fenix"],4,"en/subdivision/phoenix/"],
    ["rarog",unitNames["rarog"],10,"en/subdivision/rarog/"],
    ["nemesis",unitNames["nemesis"],8,"en/subdivision/nemesis/"],
    ["hawks",unitNames["hawks"],5,"en/subdivision/hawks/"],
    ["k-2",unitNames["k-2"],6,"subdivision/k_2/"],
    ["achilles",unitNames["achilles"],2,"en/subdivision/achilles/"],
    ["raid",unitNames["raid"],9,"en/subdivision/raid/"],
    ["9-susbr",unitNames["9-susbr"],1,"en/subdivision/9_susbr/"],
    ["svarog",unitNames["svarog"],11,"en/subdivision/svarog/"],
    ["cons-us-det-ssts",unitNames["cons-us-det-ssts"],3,"en/subdivision/cusd_stss/"],
    ["1-cus",unitNames["1-cus"],0,"en/"]
  ];
  const create=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
  const fmt=n=>Number.isSafeInteger(n)&&n>=0?n.toLocaleString('zh-CN'):'—';
  const link=(label,url)=>{const a=create('a','sbs-report-link',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a};
  let chosen='all',archive=null,request=null,active=false,loadedAt=0,cacheMode='local',period='latest',customFrom=reportDate(),customTo=reportDate();
  const periodCaches=new Map(),periodRequests=new Map(),periodLoadedAt=new Map();
  const dateToggle=document.getElementById('sbs-period-toggle'),unitToggle=document.getElementById('sbs-unit-toggle'),dateMenu=document.getElementById('sbs-period-menu'),dateOptions=document.getElementById('sbs-period-options'),periodLabel=document.getElementById('sbs-period-label'),periodCaption=document.getElementById('sbs-period-caption'),unitLabel=document.getElementById('sbs-selected-unit'),unitIcon=document.getElementById('sbs-selected-icon');
  let openPicker=null,menuKey='',reportDay=reportDate();
  const unitOptions=document.getElementById('sbs-unit-options');
  const pickers={date:[dateToggle,dateMenu],unit:[unitToggle,scope]};
  const motion=matchMedia('(prefers-reduced-motion: reduce)');
  const closeTimers=new WeakMap();
  function setPicker(key,restoreFocus=false){
    const previous=openPicker;openPicker=key;
    for(const [name,[toggle,menu]] of Object.entries(pickers)){
      const opening=name===key;
      if(opening=== (toggle.getAttribute('aria-expanded')==='true'))continue;
      clearTimeout(closeTimers.get(menu));
      toggle.setAttribute('aria-expanded',String(opening));
      const host=toggle.closest('.sbs-picker');
      if(opening){
        menu.hidden=false;menu.inert=false;
        // Establish the collapsed geometry before transitioning, even on the first open.
        if(!host.hasAttribute('data-expanded'))void menu.offsetHeight;
        host.setAttribute('data-expanded','');
      }else{
        menu.inert=true;host.removeAttribute('data-expanded');
        const finish=()=>{
          if(toggle.getAttribute('aria-expanded')==='false'){
            menu.hidden=true;
            panel.dispatchEvent(new Event('glass-measure'));
          }
        };
        if(motion.matches||!active||sbs.classList.contains('hidden'))finish();
        else closeTimers.set(menu,setTimeout(finish,230));
      }
    }
    if(restoreFocus&&previous)pickers[previous][0].focus({preventScroll:true});
    panel.dispatchEvent(new Event('glass-measure'));
  }
  for(const [toggle,menu] of Object.values(pickers)){
    menu.inert=true;
    menu.addEventListener('transitionend',e=>{
      if(e.target===menu&&e.propertyName==='grid-template-rows'&&toggle.getAttribute('aria-expanded')==='false'){
        clearTimeout(closeTimers.get(menu));menu.hidden=true;
        panel.dispatchEvent(new Event('glass-measure'));
      }
    });
  }
  for(const [key,[toggle]] of Object.entries(pickers))toggle.addEventListener('click',()=>setPicker(openPicker===key?null:key));
  document.addEventListener('pointerdown',e=>{if(openPicker&&!e.target.closest?.('.sbs-picker'))setPicker(null)},true);
  document.addEventListener('keydown',e=>{
    if(openPicker&&e.key==='Escape'){e.preventDefault();e.stopImmediatePropagation();setPicker(null,true);}
  },true);
  const monthsLabel=m=>m.slice(0,4)+'年'+Number(m.slice(5,7))+'月';
  function updateClock(){
    if(period==='latest'){
      periodLabel.textContent=beijingClock();
      return;
    }
    if(period==='today')periodLabel.textContent='今日 · '+reportDate();
    else if(period==='yesterday')periodLabel.textContent='前一日 · '+rangeFor(period,reportDate()).from;
    else if(period==='last30')periodLabel.textContent='过去30天';
    else if(period==='custom')periodLabel.textContent=customFrom+' 至 '+customTo;
    else if(period.startsWith('month:'))periodLabel.textContent=monthsLabel(period.slice(6));
    else if(period==='since')periodLabel.textContent='成立至今';
    else if(period.startsWith('year:'))periodLabel.textContent=period.slice(5)+'年';
  }
  function updateSelectors(records,today){
    const unit=units.find(u=>u[0]===chosen);
    unitLabel.textContent=unit[1];unitIcon.className=unit[2]===null?'sbs-usf-mark':'sbs-unit-icon';
    unitIcon.textContent='';
    unitIcon.style.backgroundImage=unit[2]===null?'':`url('assets/sbs/icons/${unit[0]}.svg')`;
    // The decorative clock is the current Beijing time, never the source update timestamp.
    const latest=records[0]?.date;
    periodCaption.textContent=period==='latest'?(latest&&latest!==today?'北京时间 · 报告 '+latest:'北京时间'):'官方统计日期（基辅时间）';
    updateClock();
    const opts=officialOptions(today);
    const key=JSON.stringify(opts);
    if(key!==menuKey){
      menuKey=key;dateOptions.replaceChildren();
      for(const [id,label] of opts){
        const b=create('button','sbs-period-option',label);b.type='button';b.dataset.period=id;
        b.addEventListener('click',()=>{period=id;setPicker(null,true);render();});
        dateOptions.append(b);
      }
    }
    for(const b of dateOptions.children)b.setAttribute('aria-pressed',String(b.dataset.period===period));
  }
  const buttons=new Map();
  for(const [id,name,icon] of units){
    const button=create('button','sbs-unit',undefined);button.type='button';button.dataset.unit=id;button.setAttribute('aria-label',name);button.setAttribute('aria-pressed',String(id==='all'));
    const graphic=create('span',icon===null?'sbs-usf-mark':'sbs-unit-icon');
    if(icon!==null)graphic.style.backgroundImage=`url('assets/sbs/icons/${id}.svg')`;
    graphic.setAttribute('aria-hidden','true');
    button.append(graphic,create('span','sbs-unit-name',name));unitOptions.append(button);buttons.set(id,button);
    button.addEventListener('click',()=>{chosen=id;for(const [k,b] of buttons)b.setAttribute('aria-pressed',String(k===id));setPicker(null,true);render();void loadPeriods();});
  }
  let countFrame=0,lastAnimatedKey=null,countTargets=[];
  const countNode=(tag,n)=>{
    const el=create(tag,'sbs-number',fmt(n));
    if(Number.isSafeInteger(n)&&n>=0){el.dataset.countTarget=String(n);countTargets.push([el,n]);}
    return el;
  };
  const cell=(label,n)=>{const el=create('div','sbs-metric');el.append(countNode('strong',n),create('span','',label));return el};
  function animateCounts(key){
    if(key===lastAnimatedKey||!countTargets.length)return;
    lastAnimatedKey=key;
    if(motion.matches)return;
    const targets=countTargets,started=performance.now(),duration=580;
    for(const [el,n] of targets)if(n>0)el.textContent='0';
    report.dataset.counting='true';
    function tick(now){
      const p=Math.max(0,Math.min(1,(now-started)/duration)),eased=1-Math.pow(1-p,3);
      for(const [el,n] of targets){
        const text=fmt(p===1?n:Math.floor(n*eased));
        if(el.textContent!==text)el.textContent=text;
      }
      if(p<1)countFrame=requestAnimationFrame(tick);
      else{countFrame=0;delete report.dataset.counting;}
    }
    countFrame=requestAnimationFrame(tick);
  }
  function stopCounts(){
    if(countFrame)cancelAnimationFrame(countFrame);
    countFrame=0;
    for(const [el,n] of countTargets)el.textContent=fmt(n);
    countTargets=[];delete report.dataset.counting;
  }
  function download(name,content,type){
    const url=URL.createObjectURL(new Blob([content],{type})),a=create('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function render(){
    stopCounts();report.replaceChildren();exportArea.replaceChildren();exportArea.hidden=true;
    updateDateLabel([]);
    const unit=units.find(u=>u[0]===chosen);
    const records=(archive?.records||[]).filter(r=>r.scope===chosen).sort((a,b)=>b.date.localeCompare(a.date));
    const today=reportDate();
    reportDay=today;updateSelectors(records,today);
    if(period==='custom'){
      const dates=create('div','sbs-custom-dates');
      for(const [key,label,value] of [['from','开始日期',customFrom],['to','结束日期',customTo]]){
        const wrap=create('label','',label),input=create('input');input.type='date';input.value=value;input.max=today;
        input.setAttribute('aria-label',label);input.addEventListener('change',()=>{if(key==='from')customFrom=input.value;else customTo=input.value;render();});
        wrap.append(input);dates.append(wrap);
      }
      report.append(dates);
    }
    const requested=rangeFor(period,today,customFrom,customTo,records[0]?.date);
    const selection=selectRecords(records,chosen,requested.from,requested.to);
    if(!selection.valid||requested.to>today){lastAnimatedKey=null;report.append(create('p','sbs-empty','请选择有效日期范围，结束日期不能晚于今天。'),sourceCard);return}
    const localExact=historicalPeriods.find(r=>r.scope===chosen&&r.from===requested.from&&r.to===requested.to);
    const published=selectOfficialPeriod(periodCaches.get(chosen),chosen,period,today);
    let exact=published&&(!localExact||published.sourceUpdatedAt>=localExact.sourceUpdatedAt)?published:localExact;
    // A more recent daily grouping archive must not be overwritten by an older period cache.
    if(exact&&['latest','yesterday'].includes(period)&&selection.records.some(r=>r.date===exact.from&&r.sourceUpdatedAt>exact.sourceUpdatedAt))exact=null;
    const {from,to}=exact||requested;
    if(!selection.records.length&&!exact){
      const empty=create('div','sbs-empty');
      empty.append(create('strong','',unit[1]),create('p','',request&&!archive?'正在读取本地档案…':'尚无已核验的官方统计档案。该时间段没有记录，不代表数值为零。'),link(chosen==='1-cus'?'查看官网单位目录':'查看官方报告',origin+unit[3]));
      lastAnimatedKey=null;report.append(empty,sourceCard);return;
    }
    const found=exact?[exact]:selection.records;
    updateDateLabel(found);
    const result=exact?{summary:exact.summary,rows:exact.rows}:aggregate(found);
    const reportSource=exact?.source||archive?.source||origin;
    if(exact&&(from!==requested.from||to!==requested.to)&&!['latest','yesterday'].includes(period))report.append(create('p','sbs-range-gap','官网报告范围：'+from+' 至 '+to+(exact.officialLabel?'（'+exact.officialLabel+'）':'')));
    // Only show a short coverage notice when a selected range is genuinely incomplete.
    if(!exact&&found.length<selection.days)report.append(create('p','sbs-range-gap','所选时段仅 '+found.length+' / '+selection.days+' 天有数据（非完整官方报告）'));
    const top=create('div','sbs-metrics sbs-two');top.append(cell(words.hit,result.summary.hit),cell(words.destroyed,result.summary.destroyed));
    const bottom=create('div','sbs-metrics sbs-three');bottom.append(cell(words.personnel,result.summary.personnel),cell(words.killed,result.summary.killed),cell(words.wounded,result.summary.wounded));report.append(top,bottom);
    if(result.summary.strike!==null||result.summary.recon!==null){const flights=create('div','sbs-metrics sbs-two');flights.append(cell(words.strike,result.summary.strike),cell(words.recon,result.summary.recon));report.append(flights);}
    report.append(sourceCard);
    const exports=exportArea;exports.hidden=false;
    for(const format of ['CSV','JSON']){
      const button=create('button','', words.export+' '+format);button.type='button';
      button.addEventListener('click',()=>{
        const name='sbs-'+chosen+'-'+from+'_'+to;
        if(format==='CSV')download(name+'.csv',exportCsv(found,labels,reportSource),'text/csv;charset=utf-8');
        else download(name+'.json',JSON.stringify({schema:1,source:reportSource,from,to,coverage:{days:selectRecords([],chosen,from,to).days,records:found.length,officialPeriod:!!exact},records:found},null,2),'application/json');
      });exports.append(button);
    }

    const table=create('table','sbs-table'),head=create('thead'),hr=create('tr');
    for(const label of [words.category,words.tableHit,words.destroyed])hr.append(create('th','',label));head.append(hr);table.append(head);
    const tbody=create('tbody');for(const row of result.rows){if(!labels[row[0]])continue;const tr=create('tr');tr.append(create('th','',labels[row[0]]),countNode('td',row[1]),countNode('td',row[2]));tbody.append(tr)}table.append(tbody);report.append(table,link(words.source,reportSource));
    animateCounts(chosen+'|'+period+'|'+from+'|'+to);
  }
  async function load(){
    if(request||archive&&Date.now()-loadedAt<60000)return;
    const old=archive,oldMode=cacheMode;
    request=(async()=>{
      async function readCache(url){
        try{
          const r=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(5000)});
          if(!r.ok)return null;
          const data=await r.json();return validArchive(data)?data:null;
        }catch{return null;}
      }
      const cloud=await readCache('https://stats.kalyna.homes/archive.json');
      if(cloud&&archiveFresh(cloud))return {data:mergeArchives(old,cloud),mode:'cloudflare'};
      const github=await readCache('https://raw.githubusercontent.com/CSFS64/test2/sbs-cache/archive.json');
      if(cloud||github){
        const latest=mergeArchives(old,github,cloud);
        const mode=github&&archiveFresh(github)&&!archiveFresh(cloud)?'remote':cloud?'cloudflare-stale':'remote';
        return {data:latest,mode};
      }
      if(old)return {data:old,mode:'offline'};
      const local=await readCache('assets/sbs/archive.json');
      if(local)return {data:local,mode:'local'};
      throw Error('archive unavailable');
    })();
    if(!archive&&active)render();
    try{
      const {data,mode}=await request;
      archive=data;cacheMode=mode;sbs.dataset.cacheMode=mode;
    }catch{
      if(archive){cacheMode='offline';sbs.dataset.cacheMode=cacheMode;}
    }finally{
      request=null;loadedAt=Date.now();
      // No reflow for an unchanged archive, and do not steal focus from date input.
      if(active&&(JSON.stringify(old)!==JSON.stringify(archive)||oldMode!==cacheMode||!archive)){
        if(!report.contains(document.activeElement)||!document.activeElement.matches('input,select'))render();
        else report.addEventListener('focusout',()=>{if(active)render()},{once:true});
      }
    }
  }
  async function loadPeriods(){
    const scope=chosen;
    if(scope==='1-cus'||periodRequests.has(scope)||Date.now()-(periodLoadedAt.get(scope)||0)<60000)return;
    const old=periodCaches.get(scope);
    const pending=(async()=>{
      try{
        const r=await fetch('https://stats.kalyna.homes/periods.json?scope='+encodeURIComponent(scope),{cache:'no-cache',signal:AbortSignal.timeout(5000)});
        if(!r.ok)return;
        const data=await r.json();
        if(!validPeriodCache(data,scope))return;
        if(old&&Date.parse(old.sync?.lastAttemptAt)>Date.parse(data.sync?.lastAttemptAt))return;
        periodCaches.set(scope,data);
        if(active&&chosen===scope&&JSON.stringify(old)!==JSON.stringify(data)){
          if(!report.contains(document.activeElement)||!document.activeElement.matches('input,select'))render();
          else report.addEventListener('focusout',()=>{if(active&&chosen===scope)render()},{once:true});
        }
      }catch{}finally{periodRequests.delete(scope);periodLoadedAt.set(scope,Date.now());}
    })();
    periodRequests.set(scope,pending);
    await pending;
  }
  // Recheck the cached JSON while the statistics panel is visible, not the source API.
  const visible=()=>active&&panel.dataset.motion==='open'&&document.visibilityState==='visible';
  setInterval(()=>{if(visible()){void load();void loadPeriods();}},60000);
  setInterval(()=>{if(!visible())return;if(reportDay!==reportDate())render();else updateClock();},1000);
  document.addEventListener('visibilitychange',()=>{if(visible()){void load();void loadPeriods();}});
  const tabs=[...panel.querySelectorAll('[data-stats-view]')];
  for(const tab of tabs)tab.addEventListener('click',()=>{
    const wasActive=active;active=tab.dataset.statsView==='sbs';if(active&&!wasActive)lastAnimatedKey=null;tabs.forEach(t=>{const on=t===tab;t.classList.toggle('selected',on);t.setAttribute('aria-checked',String(on));t.tabIndex=on?0:-1;});
    territory.classList.toggle('hidden',active);sbs.classList.toggle('hidden',!active);
    if(active){render();void load();void loadPeriods();}else{stopCounts();setPicker(null);}
    panel.dispatchEvent(new Event('glass-measure'));
  });
  window.addEventListener('kalyna-panel-phase',e=>{if(e.detail.id!=='info-panel')return;if(e.detail.phase==='open'&&active){render();void load();void loadPeriods();}else if(e.detail.phase==='closing'||e.detail.phase==='closed'){stopCounts();lastAnimatedKey=null;setPicker(null);}});
})();