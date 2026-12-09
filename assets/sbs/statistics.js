// SBS published statistical archive. No private endpoints or live combat feed.
import {reportDate,beijingClock,officialOptions,rangeFor,selectRecords,aggregate,exportCsv} from './archive-utils.js?v=10';
import {historicalPeriods} from './periods.js?v=10';
(() => {
  const panel=document.getElementById('info-panel'),territory=document.getElementById('info-content'),sbs=document.getElementById('sbs-content'),report=document.getElementById('sbs-report'),scope=document.getElementById('sbs-scope');
  if(!panel||!territory||!sbs||!report||!scope)return;
  const origin='https://sbs-group.army/';
  const lastUpdate=document.getElementById('sbs-last-update'),exportArea=document.getElementById('sbs-exports');
  function updateDateLabel(records){
    const latest=records.map(r=>r.sourceUpdatedAt).filter(s=>s&&Number.isFinite(Date.parse(s))).sort().at(-1);
    if(!lastUpdate)return;
    if(latest){const iso=new Date(latest).toISOString();lastUpdate.dateTime=iso;lastUpdate.textContent=beijingClock(new Date(iso)).slice(0,16)+'（北京时间）';}
    else{lastUpdate.removeAttribute('datetime');lastUpdate.textContent='—';}
  }
  const units=[
    ['all','全部单位',null,'en/subdivision/usf_grouping/?period=daily'],
    ['magyars-birds','414旅 · 马扎尔之鸟',7,'subdivision/magyars_birds/'],
    ['fenix','凤凰',4,'en/subdivision/phoenix/'],
    ['rarog','427旅 · Rarog',10,'en/subdivision/rarog/'],
    ['nemesis','412旅 · 复仇女神',8,'en/subdivision/nemesis/'],
    ['hawks','411旅 · 猎鹰',5,'en/subdivision/hawks/'],
    ['k-2','20旅 · K-2',6,'subdivision/k_2/'],
    ['achilles','429旅 · 阿喀琉斯',2,'en/subdivision/achilles/'],
    ['raid','413团 · Raid',9,'en/subdivision/raid/'],
    ['9-susbr','第9无人系统旅',1,'en/subdivision/9_susbr/'],
    ['svarog','424营 · Svarog',11,'en/subdivision/svarog/'],
    ['cons-us-det-ssts','国家特种运输局无人系统支队',3,'en/subdivision/cusd_stss/'],
    ['1-cus','第1无人系统中心',0,'en/']
  ];
  const labels={personnel:'人员',drone_launch:'无人机起飞点',antennas:'天线',sam:'防空导弹及弹炮合一系统',aircraft:'飞机及直升机',vessels:'舰船',power:'能源设施',radar:'雷达、电子侦察及通信系统',ew:'电子战系统',mobile_ew_radar:'车载及便携式雷达、电子战设备',fixed_wing:'固定翼无人机',shahed:'Geran及 Gerbera 无人机',tanks:'坦克',afv:'装甲战斗车辆及输送车',guns:'火炮及榴弹炮',spg:'自行火炮',mortars:'迫击炮',mlrs:'多管火箭炮',vehicles:'运输、工程及特种车辆、油罐车',motorcycles:'摩托车及军用越野车',depots:'弹药、燃料及装备仓库',strategic:'战略基础设施',tactical:'战术基础设施',shelters:'掩体及工事',network:'网络设备及摄像头',multirotor:'多旋翼无人机',ugv:'无人地面车辆',other:'其他'};
  Object.assign(labels,{"class_1":"坦克","class_2":"装甲战斗车辆及输送车","class_3":"火炮及榴弹炮","class_4":"自行火炮","class_5":"多管火箭炮","class_6":"迫击炮","class_7":"运输、工程及特种车辆、油罐车","class_8":"雷达及瞄准系统（工事）","class_9":"雷达、电子侦察及通信系统","class_10":"电子战系统（工事）","class_11":"电子战系统（设备）","class_12":"电子战系统（车辆）","class_13":"天线","class_14":"网络设备","class_15":"人员","class_16":"战略基础设施","class_17":"战术基础设施","class_18":"摩托车","class_19":"军用越野车","class_20":"仓库","class_21":"掩体","class_22":"防护工事","class_23":"无人机起飞点","class_24":"多旋翼无人机","class_25":"固定翼无人机","class_26":"无人地面车辆","class_27":"摄像头","class_28":"其他","class_29":"直升机","class_30":"Geran无人机","class_31":"Gerbera 无人机","class_32":"防空导弹及弹炮合一系统","class_33":"高射炮","class_34":"防空系统","class_35":"无人航空系统维护设备","class_36":"便携式多管火箭炮","class_37":"无人机控制点","class_38":"前线弹药仓库","class_39":"前线燃料仓库","class_40":"前线物资仓库","class_41":"飞机","class_42":"舰船","class_43":"能源节点"});
  const create=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
  const fmt=n=>Number.isSafeInteger(n)&&n>=0?n.toLocaleString('zh-CN'):'—';
  const link=(label,url)=>{const a=create('a','sbs-report-link',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a};
  let chosen='all',archive=null,request=null,active=false,loadedAt=0,cacheMode='local',period='latest',customFrom=reportDate(),customTo=reportDate();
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
    button.addEventListener('click',()=>{chosen=id;for(const [k,b] of buttons)b.setAttribute('aria-pressed',String(k===id));setPicker(null,true);render();});
  }
  const cell=(label,n)=>{const el=create('div','sbs-metric');el.append(create('strong','',fmt(n)),create('span','',label));return el};
  function download(name,content,type){
    const url=URL.createObjectURL(new Blob([content],{type})),a=create('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function render(){
    report.replaceChildren();exportArea.replaceChildren();exportArea.hidden=true;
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
    const {from,to}=rangeFor(period,today,customFrom,customTo,records[0]?.date);
    const selection=selectRecords(records,chosen,from,to);
    if(!selection.valid||to>today){report.append(create('p','sbs-empty','请选择有效日期范围，结束日期不能晚于今天。'));return}
    const exact=historicalPeriods.find(r=>r.scope===chosen&&r.from===from&&r.to===to);
    if(!selection.records.length&&!exact){
      const empty=create('div','sbs-empty');
      empty.append(create('strong','',unit[1]),create('p','',request&&!archive?'正在读取本地档案…':'尚无已核验的本地历史档案。该时间段没有记录，不代表数值为零。'),link(chosen==='1-cus'?'查看官网单位目录':'查看官方报告',origin+unit[3]));
      report.append(empty);return;
    }
    const found=exact?[exact]:selection.records;
    updateDateLabel(found);
    const result=exact?{summary:exact.summary,rows:exact.rows}:aggregate(found);
    // Only show a short coverage notice when a selected range is genuinely incomplete.
    if(!exact&&found.length<selection.days)report.append(create('p','sbs-range-gap','所选时段仅 '+found.length+' / '+selection.days+' 天有数据（非完整官方报告）'));
    const top=create('div','sbs-metrics sbs-two');top.append(cell('命中目标',result.summary.hit),cell('其中摧毁',result.summary.destroyed));
    const bottom=create('div','sbs-metrics sbs-three');bottom.append(cell('人员伤亡',result.summary.personnel),cell('其中死亡',result.summary.killed),cell('其中受伤',result.summary.wounded));report.append(top,bottom);
    if(result.summary.strike!==null||result.summary.recon!==null){const flights=create('div','sbs-metrics sbs-two');flights.append(cell('打击出动架次',result.summary.strike),cell('侦察出动架次',result.summary.recon));report.append(flights);}
    const exports=exportArea;exports.hidden=false;
    for(const format of ['CSV','JSON']){
      const button=create('button','', '导出 '+format);button.type='button';
      button.addEventListener('click',()=>{
        const name='sbs-'+chosen+'-'+from+'_'+to;
        if(format==='CSV')download(name+'.csv',exportCsv(found,labels,archive.source),'text/csv;charset=utf-8');
        else download(name+'.json',JSON.stringify({schema:1,source:archive.source,from,to,coverage:{days:selection.days,records:found.length,officialPeriod:!!exact},records:found},null,2),'application/json');
      });exports.append(button);
    }

    const table=create('table','sbs-table'),head=create('thead'),hr=create('tr');
    for(const label of ['类别','命中','其中摧毁'])hr.append(create('th','',label));head.append(hr);table.append(head);
    const tbody=create('tbody');for(const row of result.rows){if(!labels[row[0]])continue;const tr=create('tr');tr.append(create('th','',labels[row[0]]),create('td','',fmt(row[1])),create('td','',fmt(row[2])));tbody.append(tr)}table.append(tbody);report.append(table,link('查看统计来源',exact?.source||archive.source));
  }
  async function load(){
    if(request||archive&&Date.now()-loadedAt<60000)return;
    const old=archive,oldMode=cacheMode;
    request=(async()=>{
      const remote='https://raw.githubusercontent.com/CSFS64/test2/sbs-cache/archive.json';
      for(const [url,mode] of [[remote,'remote'],['assets/sbs/archive.json','local']]){
        if(mode==='local'&&old&&oldMode!=='local')break;
        try{
          const r=await fetch(url,{cache:'no-cache',signal:AbortSignal.timeout(5000)});
          if(!r.ok)continue;
          const data=await r.json();
          if(data.schema===1&&Array.isArray(data.records)&&data.source==='https://sbs-group.army/en/subdivision/usf_grouping/?period=daily')return {data,mode};
        }catch{}
      }
      throw Error('archive unavailable');
    })();
    if(!archive&&active)render();
    try{
      const {data,mode}=await request;
      archive=data;cacheMode=mode;
    }catch{
      if(archive)cacheMode='offline';
    }finally{
      request=null;loadedAt=Date.now();
      // No reflow for an unchanged archive, and do not steal focus from date input.
      if(active&&(JSON.stringify(old)!==JSON.stringify(archive)||oldMode!==cacheMode||!archive)){
        if(!report.contains(document.activeElement)||!document.activeElement.matches('input,select'))render();
        else report.addEventListener('focusout',()=>{if(active)render()},{once:true});
      }
    }
  }
  // Recheck the cached JSON while the statistics panel is visible, not the source API.
  const visible=()=>active&&panel.dataset.motion==='open'&&document.visibilityState==='visible';
  setInterval(()=>{if(visible())void load()},60000);
  setInterval(()=>{if(!visible())return;if(reportDay!==reportDate())render();else updateClock();},1000);
  document.addEventListener('visibilitychange',()=>{if(visible())void load()});
  const tabs=[...panel.querySelectorAll('[data-stats-view]')];
  for(const tab of tabs)tab.addEventListener('click',()=>{
    active=tab.dataset.statsView==='sbs';tabs.forEach(t=>{const on=t===tab;t.classList.toggle('selected',on);t.setAttribute('aria-checked',String(on));t.tabIndex=on?0:-1;});
    territory.classList.toggle('hidden',active);sbs.classList.toggle('hidden',!active);
    if(active){render();void load();}else setPicker(null);
    panel.dispatchEvent(new Event('glass-measure'));
  });
  window.addEventListener('kalyna-panel-phase',e=>{if(e.detail.id!=='info-panel')return;if(e.detail.phase==='open'&&active){render();void load();}else if(e.detail.phase==='closing'||e.detail.phase==='closed')setPicker(null);});
})();