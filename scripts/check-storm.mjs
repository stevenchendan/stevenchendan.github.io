import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import sharp from 'sharp';
import {fileURLToPath} from 'node:url';
import {PerspectiveCamera,Vector3} from 'three';
import {loadArenaModule} from './arena-model-fixture.mjs';

const {channels,strikePulse,stormSites,stormCells,stormLayout}=loadArenaModule('stormSky');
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
// Use the model's actual court centres, including the irregular John Cain footprint.
const precinct=JSON.parse(readFileSync(new URL('../public/data/1573-context.json',import.meta.url)));
const courts=loadArenaModule('courtPlacements').courtDirectory(precinct);
const {skinHeight}=loadArenaModule('roofs');
const sites=stormSites(courts),cells=stormCells(sites);
assert.deepEqual(Array.from(sites,s=>s.id),['rla','mca','john']);
assert.ok(new Set(cells.map(c=>c.position.z)).size>3,'Clouds occupy distinct depths');
assert.equal(cells.filter(c=>c.geometry.attributes.primaryCell.getX(0)>0).length,3);
for(const seed of [412,479,546,613]){
  const [x,y]=channels(seed)[1].points.at(-1);
  assert.ok(Math.abs(x*640+480-844)<.001&&Math.abs((1-y)*640-36)<.001);
}
for(const [i,{id,position}] of sites.entries()){
  const {x,z}=courts.find(c=>c.key===id);
  const roof=new Vector3(x,skinHeight(id,0,x),z);
  const main=cells.find(c=>c.geometry.attributes.primaryCell.getX(0)===i+1);
  const {uv,position:local}=main.geometry.attributes;
  const end=uv.count-2,u=(844-uv.getX(end))/(uv.getX(end+1)-uv.getX(end));
  assert.equal(uv.getY(end),36);
  assert.ok(Math.abs(local.getX(end)*(1-u)+local.getX(end+1)*u)<.001);
  assert.equal(local.getY(end),0);
  for(const aspect of [.46,.52,1,2,2.6]){
    const {focus,eye,target}=stormLayout(sites,x,z,aspect);
    assert.equal(focus,i);
    assert.ok(position.equals(roof)&&main.position.equals(roof),id+' shaft and reflection stay on its own roof');
    const camera=new PerspectiveCamera(49,aspect,1,1800);
    camera.position.copy(target).add(eye);camera.lookAt(target);camera.updateMatrixWorld();
    for(const landmark of [new Vector3(x,0,z),roof.clone(),roof.clone().setY(roof.y+local.getY(0))]){
      landmark.project(camera);
      assert.ok(Math.abs(landmark.x)<.95&&Math.abs(landmark.y)<.9,id+' arena and cloud stay in frame');
    }
  }
}
for(const cell of cells)cell.geometry.dispose();
console.log('Storm lighting, occlusion, timing, three roof contacts and framing passed.');
