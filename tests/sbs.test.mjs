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
