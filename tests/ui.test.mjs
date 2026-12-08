import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
const html=readFileSync(new URL('../index.html',import.meta.url),'utf8');
const js=readFileSync(new URL('../main.js',import.meta.url),'utf8');
const css=readFileSync(new URL('../style.css',import.meta.url),'utf8');
test('shared feedback and date status exist',()=>{
  for(const id of ['map-toast','ui-tooltip','date-state','current-date'])assert.equal((html.match(new RegExp('id="'+id+'"','g'))||[]).length,1);
  assert.doesNotMatch(js,/\balert\(/);
  assert.match(css,/\.map-toast\[data-kind=error\]/);
});
test('interactive controls retain their unique IDs',()=>{
  const ids=[...html.matchAll(/\bid="([^"]+)"/g)].map(m=>m[1]);
  assert.equal(new Set(ids).size,ids.length);
  for(const id of ['btn-geo','btn-updates','btn-info','btn-basemap','btn-ruler','btn-draw','btn-trench','prev-day','next-day','open-calendar','jump-latest'])assert.ok(ids.includes(id));
});
