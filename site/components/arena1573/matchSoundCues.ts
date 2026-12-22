import {courtMatch,tossTime} from './courtMatches';
import {slideTrace} from './footwork';
import type {Slide} from './rallyMotion';

export type MatchCue={at:number;x:number;z:number;gain:number} & (
  {kind:'hit';sample:number;rate:number} | {kind:'slide';slide:Slide;variant:number}
);
const cache=new Map<string,{duration:number;cues:MatchCue[]}>();

export function matchSoundCues(key:string){
  const saved=cache.get(key);
  if(saved)return saved;
  const match=courtMatch(key),cues:MatchCue[]=[];
  for(const [index,point] of match.points.entries()){
    const start=point.at+tossTime,sign=point.flip?-1:1;
    // The final waypoints move players back into position and have no hitter.
    for(let i=0;i<=point.last;i++){
      const stroke=point.rally.strokes[i],serve=stroke.kind==='serve',volley=stroke.kind.includes('volley');
      const sample=serve?3+index%2:(i+index)%3;
      const at=start+stroke.at;
      if(stroke.slide){
        const onset=at-stroke.slide.duration;
        const player=match.frame(onset).players[(i%2)^Number(point.flip)];
        const speed=Math.hypot(player.vx,player.vz);
        const {x,z}=slideTrace(player);
        cues.push({kind:'slide',at:onset,x,z,slide:stroke.slide,
          variant:(index+i)%4,gain:Math.min(.68,.36+.055*speed)});
      }
      cues.push({kind:'hit',at,sample,x:sign*stroke.contact[0],z:sign*stroke.contact[2],
        gain:serve ? .96 : volley ? .57 : .80,rate:stroke.pace*(volley?1.09:1)});
    }
  }
  const result={duration:match.duration,cues};
  cache.set(key,result);
  return result;
}

/** Advance from the last rendered pose. Drop stale impacts after a slow frame. */
export function visitMatchCues(key:string,previous:number,now:number,emit:(cue:MatchCue,late:number)=>void){
  if(now<=previous)return;
  const {duration,cues}=matchSoundCues(key);
  const from=Math.max(previous,now-.35),cycle=Math.floor(from/duration);
  for(let lap=cycle;lap<=Math.floor(now/duration);lap++){
    const offset=lap*duration;
    for(const cue of cues){
      const at=cue.at+offset;
      if(at>now)break;
      if(at>from)emit(cue,now-at);
    }
  }
}
