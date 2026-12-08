import test from 'node:test';
import assert from 'node:assert/strict';
import vm from 'node:vm';
import { readFileSync, existsSync } from 'node:fs';
const source=readFileSync(new URL('../main.js',import.meta.url),'utf8');
const dates=JSON.parse(readFileSync(new URL('../data/available-dates.json',import.meta.url),'utf8'));
test('public Map Note implementation and admin page removed',()=>{
  assert.doesNotMatch(source,/MAP_NOTES_API|mapNotePane|mapnote-modal|loadApprovedNotes|onMapDblClickCreateMapNote|noteEditTokens/);
  assert.equal(existsSync(new URL('../admin.html',import.meta.url)),false);
  assert.match(source,/function createNoteAt\(/);
});
test('all indexed snapshots exist, index sorted and unique',()=>{
  assert.deepEqual(dates,[...new Set(dates)].sort());
  for(const d of dates)assert.ok(existsSync(new URL('../data/frontline-'+d+'.json',import.meta.url)),d);
});
function loader(){
  const pending=new Map(), messages=[], layers=new Set();
  const ctx=vm.createContext({AbortController,fetch:(url,opts)=>new Promise(resolve=>pending.set(url,{resolve,signal:opts.signal})),showMessage:m=>messages.push(m),vecRenderer:{},map:{removeLayer:l=>layers.delete(l)},L:{geoJSON:data=>({data,addTo(){layers.add(this);return this;}})}});
  vm.runInContext('let currentLayer=null;\n'+source.slice(source.indexOf('let frontlineRequest = 0;'),source.indexOf('/* Date state:'))+'\nthis.load=loadDataForDate;',ctx);
  const respond=(date,data,ok=true)=>pending.get('data/frontline-'+date+'.json').resolve({ok,status:ok?200:404,json:async()=>data});
  return {ctx,pending,messages,layers,respond};
}
const data=id=>({type:'FeatureCollection',features:[],id});
test('late responses cannot overwrite the most recent requested snapshot',async()=>{
  const {ctx,respond,pending,layers}=loader();
  const first=ctx.load('2025-01-01'), second=ctx.load('2025-01-02');
  assert.equal(pending.get('data/frontline-2025-01-01.json').signal.aborted,true);
  respond('2025-01-02',data(2));assert.equal(await second,true);
  respond('2025-01-01',data(1));assert.equal(await first,false);
  assert.deepEqual([...layers].map(l=>l.data.id),[2]);
});
test('failed or invalid snapshot leaves last valid map intact',async()=>{
  const {ctx,respond,layers,messages}=loader();
  const first=ctx.load('2025-01-01');respond('2025-01-01',data(1));await first;
  const fail=ctx.load('2025-01-02');respond('2025-01-02',null,false);assert.equal(await fail,false);
  const invalid=ctx.load('2025-01-03');respond('2025-01-03',{});assert.equal(await invalid,false);
  assert.deepEqual([...layers].map(l=>l.data.id),[1]);assert.equal(messages.length,2);
});
