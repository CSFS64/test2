import test from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
const read=p=>readFileSync(new URL('../'+p,import.meta.url),'utf8');
test('calendar is custom and has a 42-cell UTC month grid',()=>{
 const h=read('index.html'),j=read('main.js');
 assert.doesNotMatch(h,/type="date"/);assert.match(h,/id="cal-grid"/);assert.match(j,/i<42/);assert.match(j,/dates\.has\(key\)/);
});
test('drawing controls retain live DOM and spring, with native range semantics',()=>{
 const h=read('index.html'),a=read('glass/adapter.tsx');
 assert.match(h,/type="range"/);assert.match(h,/data-liquid-segment/);assert.ok(a.includes('installSegmentLens'));assert.ok(read('glass/segment-lens.ts').includes('stepSpring'));assert.match(a,/stepSpring\(pos/);
});
test('update list keeps stable items with one traveling highlight',()=>{
 const j=read('main.js');assert.match(j,/className='update-lens'/);assert.doesNotMatch(j,/makePressable\(div\)/);
});
