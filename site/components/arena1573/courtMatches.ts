import {compileRally,rallyFrame,RALLY_SECONDS,type ShotSpec} from './rallyMotion';
import {LEG_EXTENSION,serveBall,type StrokeKind} from './strokeContacts';

export const tossTime=1.43;
const clamp=(t:number)=>Math.max(0,Math.min(1,t));
const ease=(t:number)=>t*t*(3-2*t);
const mix=(a:number,b:number,t:number)=>a+(b-a)*t;
const turn=(a:number,b:number)=>Math.atan2(Math.sin(b-a),Math.cos(b-a));

// Contact lanes and depths in metres. Each pattern describes a different way
// to construct a point, including who attacks and whether the ball bounces.
const patterns=[
  [[2.8,12.8],[-3.1,12.3],[3.3,13.1],[-2.9,12.1],[2.5,12.7],[3.3,11.9]],
  [[2.6,13.1],[-1.8,9.2],[3.2,12.7],[1.4,5.8]],
  [[2.7,13.6],[2.1,12.9],[-2.9,12.6],[-3.3,13.4],[2.6,12.9],[3.1,12.4],[-2.4,11.7],[-3.6,12.8]],
  // The approach pulls the defender wide before the put-away volley.
  [[2.5,12.4],[-2.7,12.7],[1.6,9.4],[4.3,13.1],[-.3,5.8]],
  [[2.4,13.1],[-1.8,12.5],[3.2,11.6]],
  [[2.5,12.7],[-2.1,11.7],[2.6,12.3],[1.1,8.8],[-3.3,12.9],[-1.4,4.6]],
];
function seeded(key:string){
  let bits=2166136261;
  for(const ch of key)bits=Math.imul(bits^ch.charCodeAt(0),16777619);
  return ()=>{bits=(Math.imul(1664525,bits)+1013904223)>>>0;return bits/4294967296;};
}
function buildMatch(key:string){
  const random=seeded(key),first=Math.floor(random()*patterns.length);
  const clay=key.startsWith('clay-');
  const points=Array.from({length:4},(_,index)=>{
    const lanes=patterns[(first+index*(index%2?1:2))%patterns.length];
    const sign=index%2?-1:1,flip=index>=2,tempo=(clay?1.13:1)+random()*.12;
    const specs:ShotSpec[]=[[-sign*(1.15+random()*.75),12.1,'serve',(1.065+random()*.08)*tempo,1]];
    for(const [j,[lane,depth]] of lanes.entries()){
      const x=sign*(lane+(random()-.5)*.64),z=(j%2?1:-1)*(depth+(random()-.5)*.48);
      const kind:StrokeKind=depth<7?(x*Math.sign(z)>0?'volley':'backhand-volley'):x*Math.sign(z)>0?'forehand':'backhand';
      const next=lanes[j+1],short=next&&next[1]<7;
      specs.push([x,z,kind,(short?1.02:1.25+random()*.22)*tempo,.96+random()*.13]);
    }
    const last=specs.length-1;
    // A winner has a landing and a run-out beyond the receiver. The last
    // two waypoints supply a recovery path and never trigger another swing.
    const receiver=last%2?1:-1;
    const winnerX=-(Math.sign(specs[last-1][0])||1)*(3.55+random()*.38);
    specs.push([winnerX,receiver*14.2,'forehand',1.55,1]);
    if(specs.length%2)specs.push([0,-receiver*12.2,'forehand',1.5,1]);
    const rally=compileRally(specs,{last,clay}),winner=rally.strokes[last];
    const liveEnd=winner.at+winner.flight;
    const reset=2.9+random()*1.3;
    return {rally,winner,liveEnd,reset,at:0,flip,last};
  });
  function oriented(p:typeof points[number],t:number){
    const f=p.rally.frame(Math.max(0,Math.min(t,p.liveEnd-.000001)));
    const missSide=(p.last+1)%2;
    if(t>=p.winner.at){
      const miss=f.players[missSide],u=clamp((t-p.winner.at)/p.winner.flight);
      // The beaten player slows on the chase, short of the passing ball.
      const reduce=.55*ease(u),prev=p.rally.strokes[p.last-1];
      miss.vx=miss.vx*(1-reduce)+(prev.rootX-miss.x)*.55*6*u*(1-u)/p.winner.flight;
      miss.vz=miss.vz*(1-reduce)+(prev.rootZ-miss.z)*.55*6*u*(1-u)/p.winner.flight;
      miss.x=mix(miss.x,prev.rootX,reduce);miss.z=mix(miss.z,prev.rootZ,reduce);
      miss.relativeTime=3;
    }
    if(t<0){
      f.players[0].relativeTime=t;
      f.players[1].relativeTime=3;
      f.players[1].split=Math.sin(Math.PI*clamp((t+.14)/.24));
      const start=f.players[0],c=Math.cos(start.yaw),s=Math.sin(start.yaw);
      const [x,y,z]=serveBall(t);
      f.ball=[start.x+x*c+z*s,y,start.z-x*s+z*c];
    }
    if(p.flip){
      f.ball[0]*=-1;f.ball[2]*=-1;f.players.reverse();
      for(const a of f.players){a.x*=-1;a.z*=-1;a.vx*=-1;a.vz*=-1;a.yaw+=Math.PI;a.side=a.side===1?-1:1;}
    }
    return f;
  }
  // Give a player who finished at the net enough time to jog back to serve.
  let total=0;
  points.forEach((p,i)=>{
    const end=oriented(p,p.liveEnd),next=oriented(points[(i+1)%points.length],-tossTime);
    p.at=total;
    for(const [side,a] of end.players.entries()){
      const b=next.players[side];
      p.reset=Math.max(p.reset,1.32+Math.hypot(b.x-a.x,b.z-a.z)/2.45);
    }
    total+=tossTime+p.liveEnd+p.reset;
  });
  function frame(seconds:number){
    const time=((seconds%total)+total)%total;
    let i=points.length-1;while(i&&points[i].at>time)i--;
    const p=points[i],t=time-p.at-tossTime,f=oriented(p,t);
    const since=t-p.liveEnd;
    if(since>=0){
      const next=oriented(points[(i+1)%points.length],-tossTime);
      f.players.forEach((a,side)=>{
        const b=next.players[side],dx=b.x-a.x,dz=b.z-a.z;
        const distance=Math.hypot(dx,dz),delay=.16+side*.12;
        const pace=distance>3?2.45:1.65;
        const duration=Math.min(p.reset-delay-.35,Math.max(.62,distance/pace+.54));
        const ramp=Math.min(.54,duration/2),area=duration-ramp;
        const t=Math.max(0,Math.min(duration,since-delay));
        // Integrate acceleration, steady steps and braking on every court.
        const w=t<ramp?t*t/(2*ramp*area):t>duration-ramp?
          1-(duration-t)**2/(2*ramp*area):(t-ramp/2)/area;
        const velocity=Math.min(t/ramp,1,(duration-t)/ramp)/area;
        // Pick a turn direction once. Recomputing the shortest arc mid-turn
        // can flip the body when jogging back from the net.
        const change=turn(a.yaw,b.yaw),facing=a.yaw+change*ease(t/duration);
        const heading=turn(a.yaw+change*.5,Math.atan2(-dx,-dz));
        const pivot=Math.min(.82,duration/2);
        a.turn=ease(clamp(distance/2.6))*ease(clamp(t/pivot))*ease(clamp((duration-t)/pivot));
        const yaw=facing+(heading+change*(.5-ease(t/duration)))*a.turn;
        a.vx=dx*velocity;a.vz=dz*velocity;
        a.travel+=distance*w;
        a.x+=dx*w;a.z+=dz*w;a.yaw=yaw;
        a.relativeTime=3;a.split=0;
      });
      const drift=Math.min(since,.38);
      f.ball[2]+=Math.sign(f.ball[2])*drift*7;
      f.ball[1]=Math.max(.15,f.ball[1]+drift*(.7-4.905*drift));
    }
    for(const a of f.players){
      a.seconds=seconds;a.court=key;
      const live=since<0,dx=live?f.ball[0]-a.x:-a.x,dz=live?f.ball[2]-a.z:-a.z;
      const distance=Math.hypot(dx,dz);
      a.lookYaw=Math.max(-.48,Math.min(.48,turn(a.yaw,Math.atan2(-dx,-dz))));
      a.lookPitch=live?Math.max(-.18,Math.min(.23,Math.atan2(f.ball[1]-1.68-LEG_EXTENSION,distance))):0;
    }
    return {...f,ballVisible:since<.38};
  }
  return {duration:total,points,frame};
}
const matches=new Map<string,ReturnType<typeof buildMatch>>();
export function courtMatch(key:string){
  let match=matches.get(key);
  if(!match){match=buildMatch(key);matches.set(key,match);}
  return match;
}
// Only real swings are seek targets. Preserve the cycle so all other
// courts and the audio clock advance by the same amount.
export function nextImpact(seconds:number,key:string,side?:0|1){
  const match=courtMatch(key),start=Math.floor(seconds/match.duration)*match.duration;
  for(const cycle of [start,start+match.duration]){
    for(const p of match.points)for(let i=0;i<=p.last;i++){
      if(side!==undefined&&((i%2)^Number(p.flip))!==side)continue;
      const at=cycle+p.at+tossTime+p.rally.strokes[i].at;
      if(at>seconds+.00001)return at;
    }
  }
  return seconds;
}
export function courtFrameAt(seconds:number,key?:string){
  return key?courtMatch(key).frame(seconds):{...rallyFrame(seconds),ballVisible:true};
}
export function courtDuration(key?:string){return key?courtMatch(key).duration:RALLY_SECONDS;}

