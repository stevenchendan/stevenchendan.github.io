import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {loadArenaModule as load} from './arena-model-fixture.mjs';

const json=name=>JSON.parse(fs.readFileSync(new URL('../public/data/'+name+'.json',import.meta.url)));
const data=json('1573-context');
const {riverRing,riverSections,pointInRing,outsideRingIntervals}=load('precinctGeometry');
const {routeFinish}=load('eventLayout');
const {easternPlazaHeight}=load('courtPlacements');
const {buildBridges}=load('precinctBridges');

// Keep individual slabs for ray tests before the renderer batches by material.
const decks=[],piers=[],rails=[];
const covered=buildBridges({
  add(geometry){
    const mesh=new T.Mesh(geometry,new T.MeshBasicMaterial());
    assert.ok(geometry.attributes.position.array.every(Number.isFinite));
    decks.push(mesh);
  },
  box(x,y,z,w,h,d,color){
    if(color==='#929f98')piers.push({x,z,radius:w/2,top:y+h/2});
  },
  rod(a,b,r,color){
    if(color==='#536b74')rails.push([a,b]);
  },
},data);
function level(x,z){
  const hit=new T.Raycaster(new T.Vector3(x,30,z),new T.Vector3(0,-1,0)).intersectObjects(decks)[0];
  assert.ok(hit,`Missing deck at ${x},${z}`);
  return hit.point.y;
}
const close=(a,b)=>assert.ok(Math.abs(a-b)<.035,`Expected ${b}, found ${a}`);
const distance=(x,z,a,b)=>{
  const dx=b[0]-a[0],dz=b[1]-a[1];
  const t=T.MathUtils.clamp(((x-a[0])*dx+(z-a[1])*dz)/(dx*dx+dz*dz||1),0,1);
  return Math.hypot(x-a[0]-t*dx,z-a[1]-t*dz);
};
const atGrade=data.features.filter(f=>f.kind==='rail'||(f.kind==='path'&&!f.layer&&routeFinish(f)&&!covered.has(f.id)));
assert.ok(piers.length>=90);
for(const {x,z,radius,top} of piers){
  close(top,level(x,z)-.65);
  for(const f of atGrade){
    const clearance=radius+(f.kind==='rail'?1.35:routeFinish(f).width/2);
    for(let i=1;i<f.points.length;i++)
      assert.ok(distance(x,z,f.points[i-1],f.points[i])>=clearance,`Pier at ${x},${z} obstructs ${f.id}`);
  }
}

// Reproduce the view behind courts 23/24. The old deck ended in mid-air
// at x=776 and had a guard across both ends. Sample through the former cut.
let previous=easternPlazaHeight;
for(let x=708.55;x<=820.97;x+=.25){
  const z=199+Math.max(0,x-778)*.089;
  const h=level(x,z);
  assert.ok(h<=previous+.001&&previous-h<.03,`Eastern ramp discontinuity at ${x}`);
  previous=h;
}
close(previous,.025);
for(const [x,z,h] of [[708.51,199,easternPlazaHeight],[729.2,199,easternPlazaHeight],[820.95,202.84,.025],
  [711.33,-8,.025],[722.91,188.2,.025],[347.7,-220,.025],[334.8,-154.55,8.5],
  [518,166,easternPlazaHeight],[576,247.5,easternPlazaHeight],[579,290.95,easternPlazaHeight],
  [-242,-135,5.5],[-204.1,-94.1,.025],[-237.7,-222,.025],[210,-267,.025]]){
  close(level(x,z),h);
  assert.ok(!rails.some(([a,b])=>distance(x,z,[a[0],a[2]],[b[0],b[2]])<.18),`Blocked landing at ${x},${z}`);
}
for(const [x,z] of [[712,96],[567,55],[579,268],[122,-267],[-80,-87],[723,199]])
  assert.ok(level(x,z)-.65>4.4,`Insufficient clearance at ${x},${z}`);
for(const f of data.features.filter(f=>f.kind==='court')){
  for(const [x,z] of f.points)assert.ok(!new T.Raycaster(new T.Vector3(x,30,z),new T.Vector3(0,-1,0)).intersectObjects(decks).length,
    `Bridge covers ${f.id}`);
}

const bank=new T.Group();
const {addYarra,riverWalks}=load('yarra');
addYarra(bank);
const water=bank.getObjectByName('ground-water');
assert.equal(water.geometry.attributes.position.count,riverSections.length*2);
assert.ok(water.receiveShadow&&!water.castShadow);
for(let i=0;i<water.geometry.attributes.normal.count;i++)close(water.geometry.attributes.normal.getY(i),1);
const trees=json('precinct-canopy');
for(const tree of trees)assert.ok(!pointInRing(tree,riverRing),'Tree in water');
const walks=riverWalks(data).map((points,i)=>({points,id:'bank walk '+i,width:3}));
const routes=data.features.filter(f=>f.kind==='path'&&!f.layer);
for(const f of [...routes,...walks])for(let i=1;i<f.points.length;i++){
  const a=f.points[i-1],b=f.points[i],dry=outsideRingIntervals(a,b,riverRing);
  assert.ok(dry.length===1&&dry[0][0]===0&&dry[0][1]===1,`Water cuts through ${f.id}`);
  // The dry centreline alone can hide an overhanging path edge or end cap.
  const half=(routeFinish(f)?.width??f.width)/2;
  for(let j=0;j<riverRing.length;j++){
    const p=riverRing[j],q=riverRing[(j+1)%riverRing.length];
    const gap=Math.min(distance(...a,p,q),distance(...b,p,q),distance(...p,a,b));
    assert.ok(gap>=half,`Bank cuts into ${f.id} near ${p}`);
  }
  if(walks.includes(f))for(const [x,z] of trees)assert.ok(distance(x,z,a,b)>half+.2,'Tree obstructs river walk');
}
for(let x=9;x<131;x++)assert.ok(level(x,270-.054*x)>0,'Olympic Boulevard deck must span the river');
close(level(-1.3,167.1),1);
console.log(`AO bridges and Yarra passed, including ${piers.length} supports and ${riverSections.length} bank sections.`);
