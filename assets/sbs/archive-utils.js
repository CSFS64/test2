// Date-based operations on published statistical archives. No network collection.
export const validCount=n=>Number.isSafeInteger(n)&&n>=0;
export function validDate(s){
  if(typeof s!=='string'||!/^\d{4}-\d{2}-\d{2}$/.test(s))return false;
  const d=new Date(s+'T00:00:00Z');return !Number.isNaN(+d)&&d.toISOString().slice(0,10)===s;
}
export function shiftDay(s,offset){
  if(!validDate(s))throw Error('Invalid date');
  const d=new Date(s+'T00:00:00Z');d.setUTCDate(d.getUTCDate()+offset);return d.toISOString().slice(0,10);
}
export function utcDate(now=new Date()){return now.toISOString().slice(0,10);}
const kyivCalendar=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Kyiv',year:'numeric',month:'2-digit',day:'2-digit'});
// UTC midnight strings are report date labels; the publisher switches the label at Kyiv midnight.
export function reportDate(now=new Date()){
  const p=Object.fromEntries(kyivCalendar.formatToParts(now).map(({type,value})=>[type,value]));
  return p.year+'-'+p.month+'-'+p.day;
}
export function beijingClock(now=new Date()){return new Date(+now+8*3600000).toISOString().slice(0,19).replace('T',' ');}
export function availableMonths(records,today){
  const months=new Set(records.filter(r=>validDate(r.date)&&r.date<=today).map(r=>r.date.slice(0,7)));
  months.add(today.slice(0,7));
  const previous=new Date(today.slice(0,7)+'-01T00:00:00Z');previous.setUTCMonth(previous.getUTCMonth()-1);
  months.add(previous.toISOString().slice(0,7));
  return [...months].sort().reverse();
}
export function rangeFor(period,today,customFrom,customTo,latest){
  if(period==='latest')return {from:latest||today,to:latest||today};
  if(period==='yesterday'){const d=shiftDay(today,-1);return {from:d,to:d}}
  if(period==='last30')return {from:shiftDay(today,-29),to:today};
  if(period==='custom')return {from:customFrom,to:customTo};
  if(period==='since')return {from:'2025-06-11',to:today};
  if(/^year:\d{4}$/.test(period)){
    const year=period.slice(5),from=year==='2025'?'2025-06-11':year+'-01-01',end=year+'-12-31';
    return {from,to:end>today?today:end};
  }
  if(/^month:\d{4}-\d{2}$/.test(period)){
    const from=period.slice(6)+'-01';
    if(!validDate(from)||from>today)return {from:'',to:''};
    const next=new Date(from+'T00:00:00Z');next.setUTCMonth(next.getUTCMonth()+1);next.setUTCDate(0);
    const end=next.toISOString().slice(0,10);
    return {from,to:end>today?today:end};
  }
  return {from:today,to:today};
}
export function selectRecords(records,scope,from,to){
  if(!validDate(from)||!validDate(to)||from>to)return {valid:false,days:0,records:[]};
  const days=(Date.parse(to)-Date.parse(from))/86400000+1;
  const unique=new Map();
  for(const r of records){
    if(r.scope!==scope||!validDate(r.date)||r.date<from||r.date>to)continue;
    const prior=unique.get(r.date);
    // A finalized daily report takes precedence over an interim snapshot.
    // Within a status, prefer explicit revision/import timestamp.
    const revision=r.sourceUpdatedAt||r.importedAt||r.importedDate||'';
    const oldRevision=prior?.sourceUpdatedAt||prior?.importedAt||prior?.importedDate||'';
    if(!prior||(r.status==='final'&&prior.status!=='final')||(r.status===prior.status&&revision>=oldRevision))unique.set(r.date,r);
  }
  return {valid:true,days,records:[...unique.values()].sort((a,b)=>a.date.localeCompare(b.date))};
}
const SUM_KEYS=['hit','destroyed','personnel','killed','wounded','strike','recon'];
const sum=values=>values.length&&values.every(validCount)?values.reduce((a,b)=>a+b,0):null;
export function aggregate(records){
  const summary=Object.fromEntries(SUM_KEYS.map(k=>[k,sum(records.map(r=>r.summary?.[k]))]));
  const keys=[...new Set(records.flatMap(r=>(r.rows||[]).map(row=>row[0])))];
  const byDay=records.map(r=>new Map((r.rows||[]).map(row=>[row[0],row])));
  const rows=keys.map(k=>[k,sum(byDay.map(d=>d.get(k)?.[1])),sum(byDay.map(d=>d.get(k)?.[2]))]);
  return {summary,rows};
}
const csvField=x=>'"'+String(x??'').replaceAll('"','""')+'"';
export function exportCsv(records,labels,source){
  const lines=[['date','scope','status','category','label_zh','hit','destroyed','wounded','source_updated_at','imported_at','source']];
  for(const r of records){
    const meta=[r.sourceUpdatedAt,r.importedAt||r.importedDate,r.source||source];
    lines.push([r.date,r.scope,r.status,'total','命中目标',r.summary.hit,r.summary.destroyed,null,...meta]);
    for(const [key,label] of [['strike','打击出动架次'],['recon','侦察出动架次']])if(validCount(r.summary[key]))lines.push([r.date,r.scope,r.status,key,label,r.summary[key],null,null,...meta]);
    for(const [k,hit,destroyed] of r.rows||[])lines.push([r.date,r.scope,r.status,k,labels[k]||k,hit,destroyed,(k==='personnel'||k==='class_15')?r.summary.wounded:null,...meta]);
  }
  return '\ufeff'+lines.map(row=>row.map(csvField).join(',')).join('\r\n')+'\r\n';
}

export function officialOptions(today){
  const year=Number(today.slice(0,4)),month=Number(today.slice(5,7));
  const opts=[['latest','当日实时'],['since','成立至今（2025.06.11 至今）'],['yesterday','上一天']];
  for(let m=month-1;m>=1;m--)opts.push(['month:'+year+'-'+String(m).padStart(2,'0'),m+'月']);
  for(let y=year;y>=2025;y--)opts.push(['year:'+y,y===2025?'2025（06.11–12.31）':String(y)]);
  return opts;
}

// Remote caches are interchangeable; a failure or an older revision must never erase a day.
export function validArchive(a){
  return a?.schema===1&&a.source==='https://sbs-group.army/en/subdivision/usf_grouping/?period=daily'&&Array.isArray(a.records)&&a.records.length>0&&a.records.every(r=>r&&typeof r.scope==='string'&&validDate(r.date)&&r.summary&&Array.isArray(r.rows)&&r.rows.every(row=>Array.isArray(row)&&row.length>=3));
}
export function archiveFresh(a,now=Date.now()){
  const time=Date.parse(a?.sync?.lastSuccessfulSyncAt);
  return a?.sync?.status==='ok'&&Number.isFinite(time)&&time<=now+300000&&now-time<=90*60000&&Array.isArray(a.records)&&a.records.some(r=>r.scope==='all'&&r.date===reportDate(new Date(now)));
}
export function mergeArchives(...archives){
  const valid=archives.filter(validArchive);
  if(!valid.length)return null;
  const revision=r=>r.sourceUpdatedAt||r.importedAt||r.importedDate||'';
  const records=new Map();
  for(const a of valid)for(const r of a.records){
    const key=r.scope+'|'+r.date,old=records.get(key);
    if(!old||(r.status==='final'&&old.status!=='final')||(old.status!=='final'||r.status==='final')&&revision(r)>=revision(old))records.set(key,r);
  }
  const newest=valid.reduce((a,b)=>Date.parse(b.sync?.lastAttemptAt||0)>Date.parse(a.sync?.lastAttemptAt||0)?b:a);
  return {...newest,records:[...records.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.scope.localeCompare(b.scope))};
}

// Validate cached publisher reports independently of the daily archive.
const periodKeys=/^(latest|yesterday|since|month:\d{4}-\d{2}|year:\d{4})$/;
export function validPeriodCache(a,scope){
  if(!a||a.schema!==1||a.scope!==scope||scope==='1-cus'||!Array.isArray(a.available)||!Array.isArray(a.periods)||!a.available.every(k=>typeof k==='string'&&periodKeys.test(k)))return false;
  const seen=new Set();
  return a.periods.every(r=>{
    if(!r||r.scope!==scope||!a.available.includes(r.period)||seen.has(r.period)||!validDate(r.from)||!validDate(r.to)||r.from>r.to||r.date!==r.from||r.status!=='official-period-snapshot'||!Number.isFinite(Date.parse(r.sourceUpdatedAt))||typeof r.source!=='string'||!r.source.startsWith('https://sbs-group.army/api/public/statistics/')||!r.summary||!SUM_KEYS.every(k=>validCount(r.summary[k]))||!Array.isArray(r.rows)||!r.rows.every(row=>Array.isArray(row)&&row.length===3&&typeof row[0]==='string'&&validCount(row[1])&&validCount(row[2])&&row[2]<=row[1]))return false;
    seen.add(r.period);return true;
  });
}
export function selectOfficialPeriod(cache,scope,period,today){
  if(!validPeriodCache(cache,scope)||!validDate(today))return null;
  const r=cache.periods.find(r=>r.period===period);
  if(!r||r.to>today)return null;
  if(period==='latest'||period==='yesterday'){
    const day=period==='latest'?today:shiftDay(today,-1);
    return r.from===day&&r.to===day?r:null;
  }
  if(period.startsWith('month:')){
    const range=rangeFor(period,today);
    return r.from===range.from&&r.to===range.to?r:null;
  }
  if(period.startsWith('year:')){
    const year=period.slice(5);
    if(r.from.slice(0,4)!==year||r.to.slice(0,4)!==year||year<today.slice(0,4)&&r.to!==year+'-12-31')return null;
  }
  return r;
}
