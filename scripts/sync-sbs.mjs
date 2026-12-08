import {readFile,writeFile,rename} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {shiftDay,validCount,validDate,reportDate} from '../assets/sbs/archive-utils.js';
export const source='https://sbs-group.army/en/subdivision/usf_grouping/?period=daily';
const base='https://sbs-group.army/api/public/statistics/68b0c85589944c4bfb2a5edc/';
export const endpoints={daily:base+'68fa98652f31834f2e051459',prev_day:base+'68b4852e792cdf918400daf1'};
const check=(condition,message)=>{if(!condition)throw Error(message)};
export function normalizeReport(response,kind,now=new Date()){
  const d=response?.data,today=reportDate(now);
  check(response?.success===true&&d&&String(d.subdivision?.division_id)==='0','Unexpected grouping');
  check(d.period?.periodType===kind,'Unexpected period');
  const date=String(d.startDate||'').slice(0,10);
  check(validDate(date)&&d.startDate===date+'T00:00:00.000Z'&&d.endDate===date+'T23:59:59.999Z','Invalid UTC bounds');
  const expected=kind==='daily'?today:shiftDay(today,-1);
  check(date===expected,'Stale or unexpected report date: expected '+expected+', received '+date+' (Europe/Kyiv)');
  const updated=new Date(d.lastUpdated);
  check(d.lastUpdated&&Number.isFinite(+updated)&&+updated<=+now+300000&&+updated>=+now-8*3600000,'Missing, stale or future timestamp');
  const summary={hit:d.totalTargetsHit,destroyed:d.totalTargetsDestroyed,personnel:d.totalPersonnelCasualties,killed:d.personnel?.killed,wounded:d.personnel?.wounded,strike:d.flights?.strike,recon:d.flights?.recon};
  check(Object.values(summary).every(validCount)&&summary.destroyed<=summary.hit&&summary.killed+summary.wounded===summary.personnel,'Invalid totals');
  check(Array.isArray(d.targetsByType),'Missing categories');
  const ids=new Set(),rows=d.targetsByType.map(r=>{
    check(Number.isSafeInteger(r.targetClassId)&&r.targetClassId>0&&!ids.has(r.targetClassId)&&validCount(r.hit)&&validCount(r.destroyed)&&r.destroyed<=r.hit,'Invalid category');
    ids.add(r.targetClassId);return ['class_'+r.targetClassId,r.hit,r.destroyed];
  });
  check(Array.from({length:43},(_,i)=>i+1).every(id=>ids.has(id)),'Incomplete categories');
  check(rows.reduce((s,r)=>s+r[1],0)===summary.hit&&rows.reduce((s,r)=>s+r[2],0)===summary.destroyed,'Category totals mismatch');
  const personnel=rows.find(r=>r[0]==='class_15');check(personnel[1]===summary.personnel&&personnel[2]===summary.killed,'Personnel mismatch');
  return {id:'all-'+date,scope:'all',date,startDate:d.startDate,endDate:d.endDate,status:'snapshot',sourceUpdatedAt:updated.toISOString(),sourceRevisionAt:d.updatedAt||null,importedAt:now.toISOString(),source:endpoints[kind],summary,rows};
}
export function mergeRecords(archive,incoming){
  const map=new Map(archive.records.map(r=>[r.scope+'|'+r.date,r]));
  for(const r of incoming){
    const key=r.scope+'|'+r.date,old=map.get(key);
    if(old?.sourceUpdatedAt&&old.sourceUpdatedAt>r.sourceUpdatedAt)continue;
    if(old&&old.sourceUpdatedAt===r.sourceUpdatedAt&&old.sourceRevisionAt===r.sourceRevisionAt&&JSON.stringify(old.summary)===JSON.stringify(r.summary)&&JSON.stringify(old.rows)===JSON.stringify(r.rows))continue;
    map.set(key,r);
  }
  return [...map.values()].sort((a,b)=>a.date.localeCompare(b.date)||a.scope.localeCompare(b.scope));
}
async function request(kind){
  const response=await fetch(endpoints[kind],{headers:{Accept:'application/json','User-Agent':'Kalyna-Battle-Map public statistics archive'},signal:AbortSignal.timeout(15000),redirect:'error'});
  check(response.ok,'HTTP '+response.status);check(response.headers.get('content-type')?.includes('application/json'),'Unexpected response format');
  return normalizeReport(await response.json(),kind);
}
export async function run(path){
  const archive=JSON.parse(await readFile(path,'utf8'));
  check(archive.schema===1&&archive.source===source&&Array.isArray(archive.records),'Invalid existing archive');
  const kinds=Object.keys(endpoints),results=await Promise.allSettled(kinds.map(request)),good=[],errors={};
  results.forEach((r,i)=>{if(r.status==='fulfilled')good.push(r.value);else errors[kinds[i]]=String(r.reason?.message||r.reason).slice(0,160)});
  const now=new Date().toISOString();
  const next={...archive,records:mergeRecords(archive,good),sync:{lastAttemptAt:now,lastSuccessfulSyncAt:good.length?now:archive.sync?.lastSuccessfulSyncAt||null,status:good.length===2?'ok':good.length?'partial':'error',errors}};
  await writeFile(path+'.tmp',JSON.stringify(next,null,2)+'\n');await rename(path+'.tmp',path);
  console.log('Public report validation:',good.length+'/2',good.map(r=>r.date+' source '+r.sourceUpdatedAt).join('; '),errors);
  return good.length===2;
}
if(process.argv[1]&&fileURLToPath(import.meta.url)===process.argv[1]){
  if(!await run(process.argv[2]||'assets/sbs/archive.json'))process.exitCode=1;
}
