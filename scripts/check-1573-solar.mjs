import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import vm from 'node:vm';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import {loadArenaModule} from './arena-model-fixture.mjs';

const root=path.resolve(path.dirname(fileURLToPath(import.meta.url)),'..');
const source=fs.readFileSync(path.join(root,'site/components/arena1573/solar.ts'),'utf8');
const solarModule={exports:{}};
const dimensions={exports:{}};
vm.runInNewContext(ts.transpileModule(fs.readFileSync(path.join(root,'site/components/arena1573/dimensions.ts'),'utf8'),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{module:dimensions,exports:dimensions.exports});
vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2020}}).outputText,{module:solarModule,exports:solarModule.exports,require:(id)=>{assert.equal(id,'./dimensions');return dimensions.exports;}});
const {summerSun,summerDaylight,sunDirection,clockTime,standSamples,STANDS}=solarModule.exports;
const {isQuietMorning}=loadArenaModule('views');
for(const [minutes,quiet] of [[299.99,false],[300,true],[360,true],[419.99,true],[420,false],[1260,false]]){
  assert.equal(isQuietMorning('solar',minutes),quiet,'Melbourne clock at '+minutes+' minutes');
}
for(const preset of ['day','golden','night','rain'])assert.equal(isQuietMorning(preset,330),false);
const {daylightLook}=loadArenaModule('daylightLook');
for(const month of [1,2])for(let minutes=300;minutes<=1320;minutes++){
  const sun=summerSun({year:2027,month,day:17,minutes});
  const look=daylightLook(sun.elevation);
  assert.equal(look.direct>0,sun.aboveHorizon);
  assert.equal(look.scatter>0,sun.aboveHorizon);
  assert.ok(Object.values(look).every(Number.isFinite));
}
assert.ok(daylightLook(15).warmth>daylightLook(65).warmth);
assert.equal(daylightLook(0).scatter,0);
const close=(a,b,tolerance=1e-9)=>assert.ok(Math.abs(a-b)<tolerance,`${a} != ${b}`);

// Coordinate conventions are critical: east/north directions must be rotated
// exactly like the supplied geographic context, not mirrored with the camera.
close(sunDirection(90,0)[0],Math.cos(.142));
close(sunDirection(90,0)[2],-Math.sin(.142));
close(sunDirection(0,0)[0],-Math.sin(.142));
close(sunDirection(0,0)[2],-Math.cos(.142));
close(sunDirection(0,90)[1],1);
// US Naval Observatory AltAz table for Melbourne Park, 17 January 2027,
// UTC+11, one-hour interval. Bearings are clockwise from true north.
// https://aa.usno.navy.mil/data/AltAz (apparent altitude includes refraction).
for(const [hour,bearing,altitude] of [[9,94.1,30.1],[13,23.0,71.8],[14,337.0,71.8],[17,275.3,41.9],[18,266.0,30.0]]){
  const sun=summerSun({year:2027,month:1,day:17,minutes:hour*60});
  close(sun.azimuth,bearing,.6);
  close(sun.elevation,altitude,.2);
}
// OSM way 1239949234, nodes 11519576540 -> 11519576539, runs toward
// the north baseline. Compare its geographic bearing to the actual scene edge.
const context=JSON.parse(fs.readFileSync(path.join(root,'public/data/1573-context.json'),'utf8'));
const court=context.features.find(feature=>feature.id==='way/1239949234').points;
const rad=Math.PI/180;
const bearing=Math.atan2((144.977573-144.9775118)*Math.cos(-37.821*rad),-37.8208615+37.8211998);
const [x,,z]=sunDirection(bearing/rad,0);
close(Math.atan2(x,-z),Math.atan2(court[1][0]-court[2][0],court[2][1]-court[1][1]),.2*rad);
for(const year of [2027,2028])for(const day of [1,15,31]){
  const events=summerDaylight(year,1,day);
  assert.ok(events.sunrise>350&&events.sunrise<410,'January sunrise should be around 06:00–06:50 AEDT');
  assert.ok(events.sunset>1210&&events.sunset<1290,'January sunset should be around 20:10–21:30 AEDT');
  close(summerSun({year,month:1,day,minutes:events.sunrise}).elevation,-.833,.001);
  close(summerSun({year,month:1,day,minutes:events.sunset}).elevation,-.833,.001);
  const morning=summerSun({year,month:1,day,minutes:540}),afternoon=summerSun({year,month:1,day,minutes:1080}),noon=summerSun({year,month:1,day,minutes:810});
  assert.ok(morning.azimuth>0&&morning.azimuth<180,'Morning sun must be east of north');
  assert.ok(afternoon.azimuth>180&&afternoon.azimuth<360,'Afternoon sun must be west of north');
  assert.ok(noon.elevation>68&&noon.elevation<78,'Solar noon near 13:30 AEDT should be high in the northern sky');
  assert.ok(!summerSun({year,month:1,day,minutes:300}).aboveHorizon);
  assert.ok(!summerSun({year,month:1,day,minutes:1320}).aboveHorizon);
  close(Math.hypot(...noon.direction),1);
}
assert.equal(clockTime(810),'13:30');
for(const year of [2027,2028])for(const day of [1,15,28]){
  const events=summerDaylight(year,2,day);
  assert.ok(events.sunrise>380&&events.sunrise<435);
  assert.ok(events.sunset>1170&&events.sunset<1250);
  close(summerSun({year,month:2,day,minutes:events.sunrise}).elevation,-.833,.001);
  close(summerSun({year,month:2,day,minutes:events.sunset}).elevation,-.833,.001);
}
assert.throws(()=>summerSun({year:2027,month:2,day:29,minutes:720}));
assert.doesNotThrow(()=>summerSun({year:2028,month:2,day:29,minutes:720}));
assert.throws(()=>summerSun({year:2027,month:3,day:1,minutes:720}));
assert.ok(summerDaylight(2027,2,28).sunset<summerDaylight(2027,1,15).sunset);
assert.throws(()=>summerSun({year:2027,month:1,day:32,minutes:600}));
assert.throws(()=>summerSun({year:2027,month:1,day:1,minutes:NaN}));
for(const stand of STANDS)assert.equal(standSamples(stand).length,9);
assert.ok(standSamples('east')[0][1]>4,'Seated shade samples must sit above the raised retaining-wall base');
console.log('Solar checks passed: AEDT day boundaries, January/February dates and leap years, sunrise/sunset crossings, sun bearings and arena alignment.');
for(const minutes of [360,540,810,1080,1260]){
  const sun=summerSun({year:2027,month:1,day:15,minutes});
  console.log(`15 Jan 2027 ${clockTime(minutes)} AEDT: elevation ${sun.elevation.toFixed(1)}°, azimuth ${sun.azimuth.toFixed(1)}°`);
}
