// SBS public-report archive. No private endpoints, live combat feed, or map overlays.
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
  let chosen='all',archive=null,request=null,selectedDate=null,active=false;
  const buttons=new Map();
  for(const [id,name,icon] of units){
    const button=create('button','sbs-unit',undefined);button.type='button';button.dataset.unit=id;button.setAttribute('aria-label',name);button.setAttribute('aria-pressed',String(id==='all'));
    const graphic=create('span',icon===null?'sbs-all-mark':'sbs-unit-icon',icon===null?'SBS':undefined);
    if(icon!==null)graphic.style.backgroundPosition=(-(icon%4)*32)+'px '+(-Math.floor(icon/4)*32)+'px';
    graphic.setAttribute('aria-hidden','true');
    button.append(graphic,create('span','sbs-unit-name',name));scope.append(button);buttons.set(id,button);
    button.addEventListener('click',()=>{chosen=id;selectedDate=null;for(const [k,b] of buttons)b.setAttribute('aria-pressed',String(k===id));render();});
  }
  const cell=(label,n)=>{const el=create('div','sbs-metric');el.append(create('strong','',fmt(n)),create('span','',label));return el};
  function render(){
    report.replaceChildren();
    const unit=units.find(u=>u[0]===chosen);
    const records=(archive?.records||[]).filter(r=>r.scope===chosen).sort((a,b)=>b.date.localeCompare(a.date));
    if(!records.length){
      const empty=create('div','sbs-empty');
      empty.append(create('strong','',unit[1]),create('p','',request&&!archive?'正在读取本地档案…':'尚无已核验的本地历史档案。可查看官方报告。'),link(chosen==='1-cus'?'查看官网单位目录':'查看官方报告',origin+unit[3]));
      report.append(empty);return;
    }
    const record=records.find(r=>r.id===selectedDate)||records[0];selectedDate=record.id;
    const select=create('select','sbs-period');select.setAttribute('aria-label','选择历史报告');
    records.forEach(r=>{const option=create('option','',r.date+' · '+(r.status==='snapshot'?'日统计快照':'历史报告'));option.value=r.id;option.selected=r.id===record.id;select.append(option)});
    select.addEventListener('change',()=>{selectedDate=select.value;render();});
    report.append(select);
    const meta=create('div','sbs-meta');meta.append(create('span','','页面显示日期：'+record.date),create('span','','来源最后更新：'+(record.sourceUpdatedAt||'未提供')),create('span','','档案导入：'+record.importedDate));
    if(record.status==='snapshot')meta.append(create('span','sbs-status','历史快照，非今日实时或最终结算数据'));
    report.append(meta);
    const top=create('div','sbs-metrics sbs-two');top.append(cell('命中目标',record.summary.hit),cell('其中摧毁',record.summary.destroyed));
    const bottom=create('div','sbs-metrics sbs-three');bottom.append(cell('人员伤亡',record.summary.personnel),cell('其中死亡',record.summary.killed),cell('其中受伤',record.summary.wounded));report.append(top,bottom);
    const table=create('table','sbs-table');const head=create('thead');const hr=create('tr');
    for(const label of ['类别','命中','其中摧毁'])hr.append(create('th','',label));head.append(hr);table.append(head);
    const tbody=create('tbody');for(const row of record.rows){if(!labels[row[0]])continue;const tr=create('tr');tr.append(create('th','',labels[row[0]]),create('td','',fmt(row[1])),create('td','',fmt(row[2])));tbody.append(tr)}table.append(tbody);report.append(table,link('查看统计来源',archive.source));
  }
  async function load(){
    if(archive||request)return;
    request=fetch('assets/sbs/archive.json',{cache:'no-cache'}).then(r=>{if(!r.ok)throw Error('archive');return r.json()});
    render();
    try{const data=await request;if(data.schema!==1||!Array.isArray(data.records)||data.source!=='https://sbs-group.army/en/subdivision/usf_grouping/?period=daily')throw Error('schema');archive=data;}catch{archive=null;}finally{request=null;if(active)render();}
  }
  const tabs=[...panel.querySelectorAll('[data-stats-view]')];
  for(const tab of tabs)tab.addEventListener('click',()=>{
    active=tab.dataset.statsView==='sbs';tabs.forEach(t=>t.classList.toggle('selected',t===tab));
    territory.classList.toggle('hidden',active);sbs.classList.toggle('hidden',!active);
    if(active){render();void load();}
    panel.dispatchEvent(new Event('glass-measure'));
  });
  window.addEventListener('kalyna-panel-phase',e=>{if(e.detail.id==='info-panel'&&e.detail.phase==='open'&&active){render();void load();}});
})();