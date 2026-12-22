import assert from 'node:assert/strict';
import fs from 'node:fs';
import * as T from 'three';
import {loadModule,loadAthlete} from './rally-fixture.mjs';

const {courtDirectory}=loadModule('courtPlacements');
const {courtMatch,nextImpact,tossTime}=loadModule('courtMatches');
const {makeAthlete}=loadModule('athleteRig');
const {COURT_FLOOR,slideHipHeight}=loadModule('rallyMotion');
const {footwork}=loadModule('footwork');
const {matchPair}=loadModule('athleteKits');
const data=JSON.parse(fs.readFileSync(new URL('../public/data/1573-context.json',import.meta.url)));
const {scene,animations}=await loadAthlete();
const rig=makeAthlete(scene,animations,'#fff',true);
const bone=name=>rig.group.getObjectByName(name);
const position=o=>o.getWorldPosition(new T.Vector3());
const rotation=o=>o.getWorldQuaternion(new T.Quaternion());
const left=bone('LeftHand'),right=bone('RightHand'),bed=bone('Stringbed'),body=bone('Human_Mesh');
const palm=(y,z)=>new T.Vector3(0,y,z).applyQuaternion(rotation(left)).add(position(left));
const localLag=()=>position(bed).sub(position(right)).applyQuaternion(rig.group.quaternion.clone().invert());
let gap=0,toss=0,backhands=0;
for(const {key} of courtDirectory(data)){
  const match=courtMatch(key),kits=matchPair(key);
  const hits=[];
  for(const p of match.points){
    for(let i=0;i<=p.last;i++){
      const stroke=p.rally.strokes[i],time=p.at+tossTime+stroke.at,side=(i%2)^Number(p.flip);
      hits.push({time,side});
      const kit=kits[side];
      rig.setKit(kit.shirt,kit.portrait,kit.shorts,kit.build);
      function pose(t){
        const frame=match.frame(time+t/stroke.pace);
        rig.pose(frame.players[side]);
        return frame;
      }
      if(stroke.slide){
        const mark=bone('Clay slide');
        const outside=bone(stroke.kind==='forehand'?'RightFoot':'LeftFoot');
        let prior=Infinity,first,markCentre;
        for(let j=0;j<=16;j++){
          const t=stroke.slide.duration*(j/16-1);
          const frame=pose(t*stroke.pace),actor=frame.players[side];
          const speed=Math.hypot(actor.vx,actor.vz),ankle=position(outside);
          assert.ok(speed<prior,'The player brakes into contact');
          assert.ok(ankle.y>.15&&ankle.y<.185,'The sliding foot stays on the surface');
          if(j){
            assert.equal(mark.visible,stroke.slide.clay);
            if(mark.visible){
              markCentre??=position(mark);
              assert.ok(position(mark).distanceTo(markCentre)<.001,'The scuff stays fixed on the clay');
            }
          }else first=ankle;
          prior=speed;
        }
        assert.ok(prior<.001&&position(outside).distanceTo(first)>.45);
        assert.ok(Math.abs(position(bone('Hips')).y-COURT_FLOOR-slideHipHeight)<.001,'Calibrated sliding stance at contact');
        pose(.56*stroke.pace);
        assert.ok(!mark.visible,'Clear the scuff after recovery');
      }
      if(stroke.kind==='serve'){
        for(let j=-71;j<=-52;j++){
          const frame=pose(j/50);
          toss=Math.max(toss,palm(.089,.045).distanceTo(new T.Vector3(...frame.ball)));
        }
      }
      if(stroke.kind==='forehand'||stroke.kind==='backhand'){
        pose(-.09);
        const lag=localLag();
        assert.ok(lag.z>.26&&lag.y<-.12,'Racket head trails below the wrist during acceleration');
        pose(0);
        assert.ok(localLag().z<0,'The racket head catches up at impact');
      }
      if(stroke.kind==='backhand'){
        backhands++;
        for(const t of [-.53,-.41,-.275,-.16,-.045,0,.075,.19,.25]){
          pose(t);
          const socket=bed.localToWorld(new T.Vector3(0,-.303,0));
          gap=Math.max(gap,palm(.069,.024).distanceTo(socket));
          assert.ok(body.morphTargetInfluences[body.morphTargetDictionary.Grip]>.999);
          assert.ok(position(left).distanceTo(position(right))>.065,'Separate the wrists');
        }
      }
    }
  }
  for(const side of [undefined,0,1]){
    const targets=hits.filter(hit=>side===undefined||hit.side===side);
    let now=-.16;
    for(const {time} of targets){
      now=nextImpact(now,key,side);
      assert.ok(Math.abs(now-time)<1e-6,'Seek to the next real impact');
    }
    assert.ok(Math.abs(nextImpact(now,key,side)-match.duration-targets[0].time)<1e-6);
  }
}
assert.ok(backhands>0&&gap<.001&&toss<.001);
console.log('Verified',backhands,'two-handed backhands. Peak palm errors in mm', (gap*1000).toFixed(3),(toss*1000).toFixed(3));

// Sample both complete performances, including the recovery after the last
// point. Measure the animated bones in court space at 60 frames per second.
const feet=['LeftFoot','RightFoot'].map(bone),slip=[];
let peakTurn=0,peakWrist=0;
for(const key of ['1573','rla','mca']){
  const match=courtMatch(key);
  for(const side of [0,1]){
    let previous;
    for(let j=0;j<=match.duration*60;j++){
      const a=match.frame(j/60).players[side],g=footwork(a);
      rig.pose(a,g);
      const shoes=feet.map(position),wrist=rotation(left);
      if(previous){
        const delta=a.yaw-previous.yaw;
        peakTurn=Math.max(peakTurn,Math.abs(Math.atan2(Math.sin(delta),Math.cos(delta)))*60);
        peakWrist=Math.max(peakWrist,wrist.angleTo(previous.wrist)*60);
        if(g.speed>1.9&&Math.abs(a.relativeTime)>.55){
          for(const [k,shoe] of shoes.entries()){
            if(!g.feet[k].planted||!previous.g.feet[k].planted)continue;
            const other=previous.shoes[k];
            slip.push(Math.hypot(shoe.x-other.x,shoe.z-other.z));
          }
        }
      }
      previous={g,shoes,yaw:a.yaw,wrist};
    }
  }
}
slip.sort((a,b)=>a-b);
const p95=slip[Math.floor(.95*slip.length)];
assert.ok(slip.length>300&&p95<.005,'The supporting foot stays in place during recovery');
assert.ok(peakTurn<7&&peakWrist<40,'No sudden half-turns at changes of direction or grip');
console.log('Running support samples',slip.length,'95th percentile drift in mm',(p95*1000).toFixed(3),'peak turn in rad/s',peakTurn.toFixed(2));
rig.dispose();
