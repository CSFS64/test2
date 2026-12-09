import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync as read} from 'node:fs';
test('SBS snapshots are dated, sourced and explicitly historical',()=>{
  const a=JSON.parse(read('assets/sbs/archive.json','utf8'));
  assert.equal(a.schema,1);assert.match(a.source,/^https:\/\/sbs-group\.army\//);
  for(const r of a.records){
    assert.match(r.date,/^\d{4}-\d{2}-\d{2}$/);
    assert.equal(r.status,'snapshot');assert.equal(r.sourceUpdatedAt,null);
    assert.ok(r.summary.destroyed<=r.summary.hit);
    assert.equal(r.summary.personnel,r.summary.killed+r.summary.wounded);
    for(const [id,hit,destroyed] of r.rows){assert.equal(typeof id,'string');if(hit!==null){assert.ok(Number.isSafeInteger(hit)&&hit>=0);assert.ok(Number.isSafeInteger(destroyed)&&destroyed>=0&&destroyed<=hit)}else assert.equal(destroyed,null)}
  }
  const png=read('assets/sbs/unit-icons.png');
  assert.equal(png.readUInt32BE(16),128);assert.equal(png.readUInt32BE(20),96);
});

import {utcDate,reportDate,beijingClock,availableMonths,officialOptions,shiftDay,rangeFor,selectRecords,aggregate,exportCsv} from '../assets/sbs/archive-utils.js';
test('date arithmetic includes both endpoints',()=>{
  assert.equal(utcDate(new Date('2026-12-08T22:01:00Z')),'2026-12-08');
  assert.equal(shiftDay('2026-03-01',-1),'2026-02-28');
  assert.deepEqual(rangeFor('last30','2026-12-08'),{from:'2026-11-09',to:'2026-12-08'});
  assert.equal(selectRecords([],'all','2026-02-30','2026-03-01').valid,false);
});
test('same-day revisions do not double-count; missing dates and unknown values stay missing',()=>{
  const make=(date,hit,status='snapshot',rev='2026-12-08')=>({scope:'all',date,status,importedDate:rev,summary:{hit,destroyed:0,personnel:0,killed:0,wounded:0},rows:[['personnel',0,0],['unknown',null,null]]});
  const sel=selectRecords([make('2026-11-28',3),make('2026-11-28',5,'final'),make('2026-11-30',2)],'all','2026-11-28','2026-11-30');
  assert.equal(sel.days,3);assert.equal(sel.records.length,2);
  const a=aggregate(sel.records);assert.equal(a.summary.hit,7);assert.deepEqual(a.rows.find(r=>r[0]==='unknown'),['unknown',null,null]);
  const csv=exportCsv(sel.records,{},'https://example.com');assert.ok(csv.startsWith('\ufeff'));assert.ok(csv.includes('"2026-11-28","all","final"'));
});

import {normalizeReport,mergeRecords} from '../scripts/sync-sbs.mjs';
test('validate public aggregate date, totals and revision deduplication',()=>{
 const now=new Date('2026-12-08T12:00:00Z'),rows=Array.from({length:43},(_,i)=>({targetClassId:i+1,hit:i===14?3:0,destroyed:i===14?1:0}));
 const r={success:true,data:{subdivision:{division_id:'0'},period:{periodType:'daily'},startDate:'2026-12-08T00:00:00.000Z',endDate:'2026-12-08T23:59:59.999Z',lastUpdated:'2026-12-08T11:55:00Z',updatedAt:'2026-12-08T11:56:00Z',totalTargetsHit:3,totalTargetsDestroyed:1,totalPersonnelCasualties:3,personnel:{killed:1,wounded:2},flights:{strike:5,recon:4},targetsByType:rows}};
 const record=normalizeReport(r,'daily',now);assert.equal(record.date,'2026-12-08');assert.equal(record.rows.length,43);assert.equal(mergeRecords({records:[record]},[record]).length,1);
 assert.throws(()=>normalizeReport(r,'prev_day',now),/period/);
 assert.throws(()=>normalizeReport(r,'daily',new Date('2026-12-09T12:00:00Z')),/date/);
 r.data.totalTargetsHit=4;assert.throws(()=>normalizeReport(r,'daily',now),/mismatch/);
});

test('Beijing clock crosses midnight independently of report dates; month ranges are inclusive',()=>{
  const now=new Date('2026-12-08T16:02:03Z');
  assert.equal(beijingClock(now),'2026-12-09 00:02:03');
  assert.equal(utcDate(now),'2026-12-08');
  assert.deepEqual(rangeFor('month:2026-12','2026-12-08'),{from:'2026-12-01',to:'2026-12-08'});
  assert.deepEqual(rangeFor('month:2026-11','2026-12-08'),{from:'2026-11-01',to:'2026-11-30'});
  assert.deepEqual(rangeFor('month:2024-02','2026-12-08'),{from:'2024-02-01',to:'2024-02-29'});
  assert.deepEqual(availableMonths([{date:'2026-10-02'},{date:'2026-10-03'},{date:'2027-01-01'}],'2026-12-08'),['2026-12','2026-11','2026-10']);
});

test('Kyiv calendar handles winter and summer midnight and year boundaries',()=>{
  for(const [instant,expected] of [
    ['2026-12-08T21:59:59Z','2026-12-08'],
    ['2026-12-08T22:00:00Z','2026-12-09'],
    ['2026-12-08T22:47:39Z','2026-12-09'],
    ['2026-07-08T20:59:59Z','2026-07-08'],
    ['2026-07-08T21:00:00Z','2026-07-09'],
    ['2026-12-31T22:00:00Z','2027-01-01']
  ])assert.equal(reportDate(new Date(instant)),expected);
  assert.equal(rangeFor('yesterday',reportDate(new Date('2026-12-08T22:47:39Z'))).from,'2026-12-08');
});
test('date-label regression from Dec 8 response, without changing UTC timestamps',()=>{
  const now=new Date('2026-12-08T22:48:17Z');
  const make=(kind,date)=>({success:true,data:{subdivision:{division_id:'0'},period:{periodType:kind},startDate:date+'T00:00:00.000Z',endDate:date+'T23:59:59.999Z',lastUpdated:'2026-12-08T22:46:46.569Z',totalTargetsHit:0,totalTargetsDestroyed:0,totalPersonnelCasualties:0,personnel:{killed:0,wounded:0},flights:{strike:0,recon:0},targetsByType:Array.from({length:43},(_,i)=>({targetClassId:i+1,hit:0,destroyed:0}))}});
  const r=normalizeReport(make('daily','2026-12-09'),'daily',now);
  assert.equal(r.date,'2026-12-09');
  assert.equal(r.sourceUpdatedAt,'2026-12-08T22:46:46.569Z');
  assert.equal(normalizeReport(make('prev_day','2026-12-08'),'prev_day',now).date,'2026-12-08');
  assert.throws(()=>normalizeReport(make('daily','2026-12-08'),'daily',now),/expected 2026-12-09, received 2026-12-08/);
});

test('official menu order and period range',()=>{
 const opts=officialOptions('2026-12-09');
 assert.deepEqual(opts.slice(0,4).map(x=>x[0]),['latest','since','yesterday','month:2026-11']);
 assert.equal(opts.at(-1)[0],'year:2025');
 assert.deepEqual(rangeFor('year:2025','2026-12-09'),{from:'2025-06-11',to:'2025-12-31'});
 assert.deepEqual(rangeFor('since','2026-12-09'),{from:'2025-06-11',to:'2026-12-09'});
});

import {validArchive,archiveFresh,mergeArchives} from '../assets/sbs/archive-utils.js';
test('cache failover preserves historical records and newer source revisions',()=>{
 const src='https://sbs-group.army/en/subdivision/usf_grouping/?period=daily';
 const day=(date,rev)=>({scope:'all',date,status:'snapshot',sourceUpdatedAt:rev,summary:{hit:0},rows:[]});
 const make=(records,at,status='ok')=>({schema:1,source:src,records,sync:{lastAttemptAt:at,lastSuccessfulSyncAt:at,status}});
 const now=Date.parse('2026-12-09T02:44:24Z'),fresh=make([day('2026-12-09','2026-12-09T02:40:00Z')],'2026-12-09T02:44:24Z'),old=make([day('2026-12-08','2026-12-09T00:01:00Z'),day('2026-12-09','2026-12-09T00:01:00Z')],'2026-12-09T00:06:54Z');
 assert.equal(validArchive(fresh),true);assert.equal(validArchive({status:'not_initialized'}),false);assert.equal(validArchive(null),false);
 assert.equal(archiveFresh(fresh,now),true);assert.equal(archiveFresh(old,now),false);assert.equal(archiveFresh(null,now),false);
 assert.equal(archiveFresh(make(fresh.records,'2026-12-09T02:44:24Z','partial'),now),false);
 const merged=mergeArchives(fresh,old);assert.equal(merged.records.length,2);
 assert.equal(merged.records[1].sourceUpdatedAt,'2026-12-09T02:40:00Z');
 assert.equal(mergeArchives(null,old).records.length,2);
});

import {validPeriodCache,selectOfficialPeriod} from '../assets/sbs/archive-utils.js';
test('published period cache selects exact dates and prevents hidden or wrong-unit data',()=>{
 const today='2026-12-09',scope='sample',src='https://sbs-group.army/api/public/statistics/example';
 const item=(period,from,to)=>({scope,period,from,to,date:from,status:'official-period-snapshot',sourceUpdatedAt:'2026-12-09T02:30:00Z',source:src,summary:{hit:0,destroyed:0,personnel:0,killed:0,wounded:0,strike:0,recon:0},rows:[]});
 const periods=[item('latest',today,today),item('yesterday','2026-12-08','2026-12-08'),item('month:2026-11','2026-11-01','2026-11-30'),item('since','2025-11-01',today),item('year:2025','2025-01-01','2025-12-31')];
 const data={schema:1,scope,periods,available:periods.map(r=>r.period)};
 assert.equal(validPeriodCache(data,scope),true);
 assert.equal(selectOfficialPeriod(data,scope,'latest',today),periods[0]);
 assert.equal(selectOfficialPeriod(data,scope,'latest','2026-12-10'),null);
 assert.equal(selectOfficialPeriod(data,scope,'yesterday','2026-12-10'),null);
 assert.equal(selectOfficialPeriod(data,scope,'month:2026-11',today),periods[2]);
 assert.equal(selectOfficialPeriod(data,scope,'since',today).from,'2025-11-01');
 assert.equal(selectOfficialPeriod(data,scope,'year:2025',today).from,'2025-01-01');
 assert.equal(selectOfficialPeriod(data,'other','latest',today),null);
 assert.equal(validPeriodCache({...data,scope:'1-cus'},'1-cus'),false);
 assert.equal(selectOfficialPeriod({...data,periods:[{...periods[2],to:'2026-11-29'}]},scope,'month:2026-11',today),null);
 assert.equal(validPeriodCache({...data,periods:[periods[0],periods[0]]},scope),false);
});
