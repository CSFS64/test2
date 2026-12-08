// SBS published statistical archive. No private endpoints or live combat feed.
import {kyivDate,rangeFor,selectRecords,aggregate,exportCsv} from './archive-utils.js';
(() => {
  const panel=document.getElementById('info-panel'),territory=document.getElementById('info-content'),sbs=document.getElementById('sbs-content'),report=document.getElementById('sbs-report'),scope=document.getElementById('sbs-scope');
  if(!panel||!territory||!sbs||!report||!scope)return;
  const origin='https://sbs-group.army/';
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
  const labels={personnel:'人员',drone_launch:'无人机起飞点',antennas:'天线',sam:'防空导弹及弹炮合一系统',aircraft:'飞机及直升机',vessels:'舰船',power:'能源设施',radar:'雷达、电子侦察及通信系统',ew:'电子战系统',mobile_ew_radar:'车载及便携式雷达、电子战设备',fixed_wing:'固定翼无人机',shahed:'沙赫德及 Gerbera 无人机',tanks:'坦克',afv:'装甲战斗车辆及输送车',guns:'火炮及榴弹炮',spg:'自行火炮',mortars:'迫击炮',mlrs:'多管火箭炮',vehicles:'运输、工程及特种车辆、油罐车',motorcycles:'摩托车及军用越野车',depots:'弹药、燃料及装备仓库',strategic:'战略基础设施',tactical:'战术基础设施',shelters:'掩体及工事',network:'网络设备及摄像头',multirotor:'多旋翼无人机',ugv:'无人地面车辆',other:'其他'};
  const create=(tag,cls,text)=>{const el=document.createElement(tag);if(cls)el.className=cls;if(text!==undefined)el.textContent=text;return el;};
  const fmt=n=>Number.isSafeInteger(n)&&n>=0?n.toLocaleString('zh-CN'):'—';
  const link=(label,url)=>{const a=create('a','sbs-report-link',label);a.href=url;a.target='_blank';a.rel='noopener noreferrer';return a};
  let chosen='all',archive=null,request=null,active=false,period='latest',customFrom=kyivDate(),customTo=kyivDate();
  const buttons=new Map();
  for(const [id,name,icon] of units){
    const button=create('button','sbs-unit',undefined);button.type='button';button.dataset.unit=id;button.setAttribute('aria-label',name);button.setAttribute('aria-pressed',String(id==='all'));
    const graphic=create('span',icon===null?'sbs-all-mark':'sbs-unit-icon',icon===null?'SBS':undefined);
    if(icon!==null)graphic.style.backgroundPosition=(-(icon%4)*32)+'px '+(-Math.floor(icon/4)*32)+'px';
    graphic.setAttribute('aria-hidden','true');
    button.append(graphic,create('span','sbs-unit-name',name));scope.append(button);buttons.set(id,button);
    button.addEventListener('click',()=>{chosen=id;for(const [k,b] of buttons)b.setAttribute('aria-pressed',String(k===id));render();});
  }
  const cell=(label,n)=>{const el=create('div','sbs-metric');el.append(create('strong','',fmt(n)),create('span','',label));return el};
  function download(name,content,type){
    const url=URL.createObjectURL(new Blob([content],{type})),a=create('a');a.href=url;a.download=name;document.body.append(a);a.click();a.remove();setTimeout(()=>URL.revokeObjectURL(url),1000);
  }
  function render(){
    report.replaceChildren();
    const unit=units.find(u=>u[0]===chosen);
    const records=(archive?.records||[]).filter(r=>r.scope===chosen).sort((a,b)=>b.date.localeCompare(a.date));
    const today=kyivDate();
    const select=create('select','sbs-period');select.setAttribute('aria-label','统计日期范围');
    for(const [id,label] of [['latest','最新档案'],['today','今天'],['yesterday','前一天'],['last30','过去30天'],['custom','自定义时间段']]){
      const o=create('option','',label);o.value=id;o.selected=id===period;select.append(o);
    }
    select.addEventListener('change',()=>{period=select.value;render();});
    report.append(select);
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
    if(!selection.records.length){
      const empty=create('div','sbs-empty');
      empty.append(create('strong','',unit[1]),create('p','',request&&!archive?'正在读取本地档案…':'尚无已核验的本地历史档案。该时间段没有记录，不代表数值为零。'),link(chosen==='1-cus'?'查看官网单位目录':'查看官方报告',origin+unit[3]));
      report.append(empty);return;
    }
    const found=selection.records,partial=found.length<selection.days||found.some(r=>r.status!=='final');
    const result=aggregate(found);
    const meta=create('div','sbs-meta');
    meta.append(create('span','','统计日期：'+(from===to?from:from+' 至 '+to)),create('span','','日期口径：Europe/Kyiv'),create('span','','档案覆盖：'+found.length+' / '+selection.days+' 天'));
    const updates=found.map(r=>r.sourceUpdatedAt).filter(Boolean).sort();
    meta.append(create('span','','来源最后更新：'+(updates.at(-1)||'未提供')));
    const imports=found.map(r=>r.importedAt||r.importedDate).filter(Boolean).sort();
    meta.append(create('span','','档案导入：'+(imports.at(-1)||'未提供')));
    if(partial)meta.append(create('span','sbs-status','仅汇总现有记录；包含缺失日期或历史快照，非今日实时或最终结算数据'));
    report.append(meta);
    const top=create('div','sbs-metrics sbs-two');top.append(cell('命中目标',result.summary.hit),cell('其中摧毁',result.summary.destroyed));
    const bottom=create('div','sbs-metrics sbs-three');bottom.append(cell('人员伤亡',result.summary.personnel),cell('其中死亡',result.summary.killed),cell('其中受伤',result.summary.wounded));report.append(top,bottom);
    const exports=create('div','sbs-export');
    for(const format of ['CSV','JSON']){
      const button=create('button','', '导出 '+format);button.type='button';
      button.addEventListener('click',()=>{
        const name='sbs-'+chosen+'-'+from+'_'+to;
        if(format==='CSV')download(name+'.csv',exportCsv(found,labels,archive.source),'text/csv;charset=utf-8');
        else download(name+'.json',JSON.stringify({schema:1,source:archive.source,from,to,coverage:{days:selection.days,records:found.length},records:found},null,2),'application/json');
      });exports.append(button);
    }
    report.append(exports);
    const table=create('table','sbs-table'),head=create('thead'),hr=create('tr');
    for(const label of ['类别','命中','其中摧毁'])hr.append(create('th','',label));head.append(hr);table.append(head);
    const tbody=create('tbody');for(const row of result.rows){if(!labels[row[0]])continue;const tr=create('tr');tr.append(create('th','',labels[row[0]]),create('td','',fmt(row[1])),create('td','',fmt(row[2])));tbody.append(tr)}table.append(tbody);report.append(table,link('查看统计来源',archive.source));
  }
  async function load(){
    if(archive||request)return;
    request=fetch('assets/sbs/archive.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('archive');return r.json()});
    render();
    try{const data=await request;if(data.schema!==1||!Array.isArray(data.records)||data.source!=='https://sbs-group.army/en/subdivision/usf_grouping/?period=daily')throw Error('schema');archive=data;}catch{archive=null;}finally{request=null;if(active)render();}
  }
  const tabs=[...panel.querySelectorAll('[data-stats-view]')];
  for(const tab of tabs)tab.addEventListener('click',()=>{
    active=tab.dataset.statsView==='sbs';tabs.forEach(t=>{const on=t===tab;t.classList.toggle('selected',on);t.setAttribute('aria-checked',String(on));t.tabIndex=on?0:-1;});
    territory.classList.toggle('hidden',active);sbs.classList.toggle('hidden',!active);
    if(active){render();void load();}
    panel.dispatchEvent(new Event('glass-measure'));
  });
  window.addEventListener('kalyna-panel-phase',e=>{if(e.detail.id==='info-panel'&&e.detail.phase==='open'&&active){render();void load();}});
})();