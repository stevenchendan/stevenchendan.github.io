import type {rallyFrame} from './rallyMotion';
import {courtDuration,courtFrameAt} from './courtMatches';

type Actor=ReturnType<typeof rallyFrame>['players'][number];
type Plant={time:number;hold:number;x:number;z:number;yaw:number;phase:number};
const clamp=(x:number)=>Math.max(0,Math.min(1,x));
const smooth=(x:number)=>x*x*(3-2*x);
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const arc=(a:number,b:number)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));
export const readyHalfWidth=.27;

// Plan one sequence of contacts for each push-off, run and brake. Each
// supporting shoe stays at its court-space footprint while the hips travel.
function buildTracks(key?:string){
  const duration=courtDuration(key),count=Math.ceil(duration*100),dt=duration/count;
  const frames=Array.from({length:count+1},(_,i)=>courtFrameAt(i*dt,key));
  const tracks=[0,1].map(side=>{
    const feet:Plant[][]=[[],[]];
    const samples=frames.map(f=>f.players[side]);
    const speeds=samples.map(p=>Math.hypot(p.vx,p.vz));
    function plant(i:number,foot:number,phase:number,hold=0){
      const p=samples[i],sign=foot===0?-1:1;
      const speed=speeds[i],c=Math.cos(p.yaw),s=Math.sin(p.yaw);
      const lateral=Math.abs(c*p.vx-s*p.vz)/Math.max(.01,speed);
      const width=hold?mix(.19,.112,clamp(speed/4))+lateral*(.126+.067*clamp((speed-.6)/.94)):readyHalfWidth;
      const stagger=hold?0:-.075*sign;
      feet[foot].push({time:i*dt,hold,phase,yaw:p.yaw,
        x:p.x+sign*width*c+stagger*s,z:p.z-sign*width*s+stagger*c});
    }
    const stand=(i:number,phase:number)=>{plant(i,0,phase);plant(i,1,phase);};
    stand(0,0);
    for(let i=1;i<count;){
      if(speeds[i]<.04){i++;continue;}
      const start=i-1;
      let peak=i;
      // A split step separates recovery from the next chase, even if
      // neither sampled frame happens to be exactly at zero velocity.
      while(i<count&&speeds[i]>=.04){
        if(i>start+1&&speeds[i]<.18&&speeds[i]<speeds[i-1]&&speeds[i]<speeds[i+1])break;
        if(speeds[i]>speeds[peak])peak=i;
        i++;
      }
      const end=i++,a=samples[start],b=samples[end];
      const span=(end-start)*dt;
      if(span<.14)continue;
      const lead=(b.x-a.x)*Math.cos(a.yaw)-(b.z-a.z)*Math.sin(a.yaw)>0?1:0;
      const cadence=mix(2.5,4.45,clamp((speeds[peak]-.8)/4));
      const steps=Math.max(0,Math.round(span*cadence)-1);
      const interval=span/(steps+1);
      const initial=lead===0?0:-.5;
      stand(start,initial);
      for(let j=1;j<=steps;j++){
        const frame=Math.round(mix(start,end,j/(steps+1)));
        const duty=mix(.47,.235,clamp((speeds[frame]-.75)/2.5));
        plant(frame,(lead+j-1)%2,initial+j*.5,interval*duty);
      }
      stand(end,initial+(steps+1)*.5);
    }
    stand(count,0);
    return feet;
  });
  return {tracks,duration};
}
const cache=new Map<string,ReturnType<typeof buildTracks>>();
export function footwork(actor:Actor){
  const key=actor.court??'';
  let trackSet=cache.get(key);
  if(!trackSet){trackSet=buildTracks(actor.court);cache.set(key,trackSet);}
  const {tracks,duration}=trackSet;
  const track=tracks[actor.side===1?0:1];
  const time=((actor.seconds%duration)+duration)%duration;
  const speed=Math.hypot(actor.vx,actor.vz);
  const c=Math.cos(actor.yaw),s=Math.sin(actor.yaw);
  let phase=0;
  const feet=track.map((plants,index)=>{
    let lo=0,hi=plants.length-1;
    while(hi-lo>1){const mid=(hi+lo)>>1;if(plants[mid].time<=time)lo=mid;else hi=mid;}
    const a=plants[lo],b=plants[hi],span=b.time-a.time;
    // Start with the leading shoe, bring up the trailing one after braking.
    const delay=!a.hold&&b.hold?Math.max(0,span*.5-.095)*Number(b.phase-a.phase>.75):a.hold;
    const brake=a.hold&&!b.hold?Math.max(0,span*.5-.095)*Number(b.phase-a.phase>.75):b.hold;
    const swing=clamp((time-a.time-delay)/Math.max(.01,span-delay-brake));
    if(!index)phase=mix(a.phase,b.phase,clamp((time-a.time)/Math.max(.01,span)));
    const u=smooth(swing);
    const dx=mix(a.x,b.x,u)-actor.x,dz=mix(a.z,b.z,u)-actor.z;
    const stride=Math.hypot(a.x-b.x,a.z-b.z);
    const roll=Math.sin(Math.PI*swing)*clamp(stride/.42);
    const lift=roll*mix(.059,.235,clamp((stride-.55)/1.85))*(1+.22*Math.cos(Math.PI*swing));
    const pitch=roll*mix(-.46,.21,smooth(clamp((swing-.15)/.68)))*clamp(stride/1.32);
    return {x:dx*c-dz*s,z:dx*s+dz*c,y:.074+lift+.038*actor.split,
      yaw:arc(actor.yaw,a.yaw+arc(a.yaw,b.yaw)*u),pitch,
      swing,planted:(swing===0||swing===1)&&actor.split<.01};
  });
  // A side shuffle opens with the outside leg. Make space with the airborne
  // shoe when the other is still bearing the player's weight.
  const [left,right]=feet;
  const adjacent=1-smooth(clamp((Math.abs(left.z-right.z)-.11)/.26));
  const correction=Math.max(0,.084+.116*adjacent-(right.x-left.x));
  const share=smooth(clamp(.5+6*(left.y-right.y)));
  left.x-=correction*share;right.x+=correction*(1-share);
  return {feet,phase,speed};
}
