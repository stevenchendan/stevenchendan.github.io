import assert from 'node:assert/strict';
import fs from 'node:fs';
import {loadModule} from './rally-fixture.mjs';

const {courtDirectory}=loadModule('courtPlacements');
const {courtMatch,tossTime}=loadModule('courtMatches');
const {matchSoundCues,visitMatchCues}=loadModule('matchSoundCues');
const {slideSound,slideSampleRate}=loadModule('slideSound');
const {footwork}=loadModule('footwork');
const data=JSON.parse(fs.readFileSync(new URL('../public/data/1573-context.json',import.meta.url)));
let hits=0,slides=0;
const surfaces=new Set(),skiddingCourts=new Set();
for(const court of courtDirectory(data)){
  const {cues,duration}=matchSoundCues(court.key),match=courtMatch(court.key);
  assert.equal(duration,match.duration);
  assert.ok(cues.every((cue,i)=>!i||cue.at>cues[i-1].at));
  for(const point of match.points){
    const start=point.at+tossTime,end=start+point.liveEnd;
    const live=cues.filter(cue=>cue.at>=start&&cue.at<end);
    const contacts=live.filter(cue=>cue.kind==='hit');
    const skids=live.filter(cue=>cue.kind==='slide');
    assert.ok(contacts.every(cue=>[0,1,2,3,4].includes(cue.sample)));
    assert.equal(skids.length,point.rally.strokes.filter(s=>s.slide).length);
    assert.ok(skids.length<=1);
    for(const cue of skids){
      const i=point.rally.strokes.findIndex(s=>s.slide===cue.slide);
      const stroke=point.rally.strokes[i],side=(i%2)^Number(point.flip);
      assert.ok(i>=2&&i<=point.last&&['forehand','backhand'].includes(stroke.kind));
      assert.equal(cue.slide.clay,court.key.startsWith('clay-'));
      assert.ok(Math.abs(cue.at+cue.slide.duration-contacts[i].at)<1e-6);
      const player=match.frame(cue.at).players[side],gait=footwork(player);
      const foot=gait.feet[stroke.kind==='forehand'?1:0];
      const dx=cue.x-player.x,dz=cue.z-player.z,c=Math.cos(player.yaw),s=Math.sin(player.yaw);
      assert.ok(Math.hypot(dx*c-dz*s-foot.x,dx*s+dz*c-foot.z)<.09,'The scrape starts at the outside shoe');
      const samples=slideSound(cue.slide,cue.variant);
      assert.equal(samples.length,Math.round(cue.slide.duration*slideSampleRate));
      assert.ok(samples.every(x=>Number.isFinite(x)&&Math.abs(x)<1));
      assert.ok(samples.some(x=>Math.abs(x)>.1)&&Math.abs(samples.at(-1))<.005);
      surfaces.add(cue.slide.clay);skiddingCourts.add(court.key);slides++;
    }
    assert.equal(contacts.length,point.last+1,'One impact per real swing');
    assert.ok([3,4].includes(contacts[0].sample),'Serve uses a serve recording');
    contacts.forEach((cue,i)=>assert.equal(cue.at,start+point.rally.strokes[i].at));
    for(const cue of contacts){
      const [x,,z]=match.frame(cue.at).ball;
      assert.ok(Math.hypot(cue.x-x,cue.z-z)<.00001,'Sound originates at the visible ball');
      hits++;
    }
    const reaction=cues.filter(cue=>cue.at>=end&&cue.at<end+point.reset);
    assert.equal(reaction.length,0,'Recovery stays silent');
  }
  const actual=[];
  for(let from=0;from<2*duration;from+=.07){
    visitMatchCues(court.key,from,Math.min(from+.07,2*duration),cue=>actual.push(cue));
  }
  assert.equal(actual.length,cues.length*2,'Emit each sound once across repeat playback');
  actual.forEach((cue,i)=>assert.equal(cue,cues[i%cues.length]));
  const first=cues[0],emitted=[];
  visitMatchCues(court.key,first.at,first.at,cue=>emitted.push(cue));
  assert.equal(emitted.length,0,'Paused playback stays silent');
  visitMatchCues(court.key,0,8*duration+first.at+.01,cue=>emitted.push(cue));
  assert.equal(emitted.length,1,'Resuming after a long gap skips old sounds');
  assert.equal(emitted[0],first);
}
assert.equal(surfaces.size,2);
assert.ok(skiddingCourts.has('1573')&&skiddingCourts.size<courtDirectory(data).length);
console.log(`Verified ${hits} racket hits, ${slides} shoe slides on ${skiddingCourts.size} courts and silent point endings.`);
