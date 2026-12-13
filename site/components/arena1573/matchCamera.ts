import {MathUtils,Vector3} from 'three';
import {playerEntry} from './bowlAccess';
import {courtFrameAt} from './courtMatches';
import type {courtDirectory} from './courtPlacements';
import type {MatchView} from './views';

type Court=ReturnType<typeof courtDirectory>[number];
const up=new Vector3(0,1,0);
export function matchFov(view:MatchView,aspect:number){
  if(view==='walk'||view==='tunnel')return 68;
  const portrait=MathUtils.smoothstep(1-aspect,0,.55);
  return view==='baseline'?51+24*portrait:39+19*portrait;
}

// The camera samples the same local clock as the rig, including when paused.
// Only the sight line tracks the player closely. The dolly follows a fraction
// of each run so there is still a sense of movement against the court.
export function matchCamera(court:Court,view:MatchView,seconds:number,walk:number,
  aspect:number,fov:number,eye:Vector3,target:Vector3,faces:Vector3[]){
  if((view==='walk'||view==='tunnel')&&(court.key==='rla'||court.key==='mca')){
    const e=playerEntry(court.key,court.x,court.z);
    const u=MathUtils.smoothstep(walk,0,1);
    const v=MathUtils.lerp(1.6-e.depth,3.2,u),turn=MathUtils.smoothstep(v,-1.5,3.2);
    eye.set(e.x+v*Math.sin(e.yaw),1.72+court.y,e.z);
    target.set(court.x,1.47+court.y,MathUtils.lerp(e.z,court.z,turn));
    return;
  }
  const frame=courtFrameAt(seconds+court.phase,court.key);
  if(view==='near'||view==='far'){
    const a=frame.players[view==='near'?0:1],side=a.side;
    const serve=a.kind==='serve'?MathUtils.smoothstep(a.relativeTime,-1.22,-.73)*
      (1-MathUtils.smoothstep(a.relativeTime,0,.5)):0;
    const wide=matchFov(view,aspect);
    const close=1-MathUtils.smoothstep(fov,13,wide);
    // Widen through the toss, and raise the aim point for a portrait zoom.
    const distance=(3.85+1.05*serve)*(1+.24*MathUtils.smoothstep(1-aspect,0,.55));
    eye.set(a.x*.86+side*distance*.56,1.48+.38*serve,
      a.z*.94-side*(distance*.80-.64));
    target.set(a.x,1.06+.47*serve+close*(.42-.22*serve),a.z);
  }else{
    const near=frame.players[0];
    const pan=MathUtils.smoothstep(1.45-aspect,0,1);
    eye.set(near.x*(.16+.64*pan),3.92,18.15);
    target.set(near.x*.12,.85,6.8);
  }
  for(const p of [eye,target]){
    p.applyAxisAngle(up,court.rotation);
    p.x+=court.x;p.y+=court.y;p.z+=court.z;
  }
  if(view==='near'||view==='far'){
    const face=faces[view==='near'?0:1];
    // Follow the actual head on a tight zoom, even during a lunge.
    if(face.y>court.y+.35)target.lerp(face,1-MathUtils.smoothstep(fov,14,matchFov(view,aspect)));
  }
}
