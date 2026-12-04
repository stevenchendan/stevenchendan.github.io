import assert from 'node:assert/strict';
import sharp from 'sharp';
import {fileURLToPath} from 'node:url';
import {loadArenaModule} from './arena-model-fixture.mjs';

const {channels,strikePulse}=loadArenaModule('stormSky');
const first=channels(412);
assert.deepEqual(channels(412),first,'A strike stays stable across frames');
assert.notDeepEqual(channels(479),first,'Successive strikes take different paths');
assert.ok(first.length>10);
const arc=first[0].points,ground=first[1].points;
assert.ok(arc.at(-1)[0]-arc[0][0]>.7,'Horizontal arc crosses the main cloud');
assert.ok(ground.at(-1)[1]>.9,'A connected channel drops through the rain shaft');
const reached=new Set();
for(const {points,strength} of first){
  assert.ok(strength>0&&strength<=1);
  if(reached.size)assert.ok(reached.has(points[0]),'Every fork starts on a parent channel');
  for(const point of points){
    assert.ok(point.every(Number.isFinite));
    reached.add(point);
  }
}
assert.equal(strikePulse(-1),0);
assert.equal(strikePulse(0),0);
assert.equal(strikePulse(.24),1);
assert.ok(strikePulse(2.1)>0,'The cloud keeps a fading afterglow');
assert.equal(strikePulse(4.6),0);
for(let i=1;i<=470;i++){
  const now=strikePulse(i/100),previous=strikePulse((i-1)/100);
  assert.ok(now>=0&&now<=1);
  assert.ok(i<=24?now>=previous:now<=previous,'One rise and one decay per strike');
}
// Check the baked light and occlusion where the shader projects the arc.
const atlas=fileURLToPath(new URL('../public/data/ao-storm-clouds.webp',import.meta.url));
const {data,info}=await sharp(atlas).raw().toBuffer({resolveWithObject:true});
assert.deepEqual([info.width,info.height,info.channels],[1600,704,4]);
let lit=0,covered=0,exposed=0;
for(const [u,v] of arc){
  const x=Math.floor(480+640*u),y=703-Math.floor(640*(1-v));
  const i=4*(x+y*info.width);
  if(data[i+3]>180&&data[i+1]>60)lit++;
  if(data[i+2]>200)covered++;
  if(data[i+3]<20)exposed++;
}
assert.ok(lit>40&&covered>5&&exposed>25,'Arc lights the interior, passes behind lobes and emerges in open sky');
console.log('Storm channels, cloud lighting, occlusion and single-pulse timing passed.');
