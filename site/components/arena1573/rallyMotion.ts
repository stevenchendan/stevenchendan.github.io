import { LEG_EXTENSION, STROKE_CONTACT, type StrokeKind } from './strokeContacts';

export const COURT_FLOOR = .095;
export const BALL_RADIUS = .0335;
export const slideHipHeight=.70+LEG_EXTENSION;
const bounceHeight = .115 + BALL_RADIUS;
type Point = [number,number,number];
export type ShotSpec = [x:number,z:number,kind:StrokeKind,flight:number,pace:number];

// A baseline exchange develops into a short approach and two volleys. The
// final deep return gives the net player time to recover to the baseline.
const exchange: ShotSpec[] = [
  [-2.1,12.9,'forehand',1.36,.99], [2.15,-12.6,'forehand',1.29,1.07],
  [2.65,12.4,'forehand',1.48,.94], [-2.48,-12.8,'forehand',1.41,1.03],
  [-1.36,12.2,'forehand',1.31,1.08], [-.68,-11.8,'forehand',1.25,.97],
  [1.8,8.7,'forehand',1.17,1.08], [2.65,-12.55,'forehand',.86,1.06],
  [2.38,4.9,'volley',1.16,1.10], [-.85,-12.2,'forehand',.87,1.01],
  [-.92,4.2,'backhand-volley',1.32,.96], [-2.5,-12.05,'forehand',1.99,.94],
  [-2.38,11.7,'forehand',1.46,1.02], [2.34,-12.7,'forehand',1.32,1.09],
  [1.36,12.85,'forehand',1.37,1.03], [.72,-12.55,'forehand',1.44,.97],
];
const wrap=(n:number,size:number)=>((n%size)+size)%size;
const lerp=(a:number,b:number,t:number)=>a+(b-a)*t;
const smooth=(t:number)=>t*t*(3-2*t);
const clamp=(value:number)=>Math.max(0,Math.min(1,value));
export function slideProfile(clay:boolean){return {clay,duration:clay?.48:.32};}
export type Slide=ReturnType<typeof slideProfile>;
const runRamp=.4;
const speedArea=(time:number,brake:number)=>time-(runRamp*time+brake)/2;
export function compileRally(exchange:ShotSpec[],point?:{last:number;clay:boolean}){
  let cycleSeconds=0;
  const strokes=exchange.map(([x,z,kind,flight,pace],i)=>{
    const [nextX,nextZ]=exchange[(i+1)%exchange.length];
    const yaw=Math.atan2(x-nextX,z-nextZ);
    const [ox,oy,oz]=STROKE_CONTACT[kind];
    const at=cycleSeconds;cycleSeconds+=flight;
    const rootX=x-(ox*Math.cos(yaw)+oz*Math.sin(yaw));
    const rootZ=z-(-ox*Math.sin(yaw)+oz*Math.cos(yaw));
    return {at,flight,pace,kind,yaw,rootX,rootZ,contact:[x,COURT_FLOOR+oy,z] as Point,slide:undefined as Slide|undefined};
  });
  const RALLY_SECONDS=cycleSeconds;

  const drag=.23, gravity=9.81;
  const horizontalDistance=(t:number)=>(1-Math.exp(-drag*t))/drag;
  const flights=strokes.map((shot,i)=>{
    const next=strokes[(i+1)%strokes.length];
    const bounces=next.kind==='forehand'||next.kind==='backhand';
    const before=shot.flight*(shot.kind==='serve'?.565:i===11?.77:.71+(i%3)*.014);
    const after=shot.flight-before;
    const carry=horizontalDistance(before);
    const reboundSpeed=Math.exp(-drag*before)*.77;
    const distance=bounces?carry+reboundSpeed*horizontalDistance(after):horizontalDistance(shot.flight);
    return {bounces,before,after,carry,reboundSpeed,distance};
  });

  function ballAt(index:number,elapsed:number):Point{
    const shot=strokes[index],a=shot.contact,b=strokes[(index+1)%strokes.length].contact;
    const {bounces,before,after,carry,reboundSpeed,distance}=flights[index];
    const bounced=bounces&&elapsed>before;
    const t=bounced?elapsed-before:elapsed;
    const along=(bounced?carry+reboundSpeed*horizontalDistance(t):horizontalDistance(t))/distance;
    const duration=bounced?after:bounces?before:shot.flight;
    const y0=bounced?bounceHeight:a[1],y1=bounced||!bounces?b[1]:bounceHeight;
    const y=lerp(y0,y1,t/duration)+.5*gravity*t*(duration-t);
    return [lerp(a[0],b[0],along),y,lerp(a[2],b[2],along)];
  }

  // Each player's split step lands around the opponent's strike. Use integrated
  // path distance for the footwork cycle, so slower travel also means fewer steps.
  const metres=[0,0];
  const paths=strokes.map((start,i)=>{
    const end=strokes[(i+2)%strokes.length],sid=i%2;
    // A point's first return starts from the receiving half, independent of
    // the synthetic run-out waypoints at the far end of the loop.
    const returning=strokes[(i+1)%strokes.length].kind==='serve';
    const midX=returning?Math.sign(end.contact[0])*1.28:start.rootX*.48+end.rootX*.12;
    const advancing=Math.abs(end.rootZ)<Math.abs(start.rootZ);
    const midZ=returning?Math.sign(end.rootZ)*13.55:lerp(start.rootZ,end.rootZ,advancing?.54:.24);
    const first=Math.hypot(midX-start.rootX,midZ-start.rootZ);
    const second=Math.hypot(end.rootX-midX,end.rootZ-midZ);
    const base=metres[sid];
    metres[sid]+=first+second;
    return {midX,midZ,first,second,base};
  });

  // Pick the most demanding lateral chase in the live point. A clay court
  // allows a longer skid at a lower approach speed. Never slide on a serve
  // return, a volley or one of the synthetic run-out waypoints.
  if(point){
    const {clay,last}=point;
    const slide=slideProfile(clay);
    let best=clay?2.6:3.65,chosen;
    for(let i=2;i<=last;i++){
      const shot=strokes[i],path=paths[i-2];
      if(shot.kind!=='forehand'&&shot.kind!=='backhand')continue;
      const across=Math.abs(shot.rootX-path.midX);
      const peak=across/speedArea(strokes[i-1].flight,slide.duration);
      if(across<(clay?2.85:3.5)||across<.9*path.second||peak<best)continue;
      best=peak;chosen=shot;
    }
    if(chosen){
      chosen.slide=slide;
      // Hip height at impact in the captured strokes vs the sliding stance.
      const capturedHeight=LEG_EXTENSION+(chosen.kind==='forehand'?.8852:.82429);
      chosen.contact[1]+=slideHipHeight-capturedHeight;
    }
  }

  function playerAt(id:number,shot:number,cycle:number,elapsed:number){
    const previous=shot%2===id?shot:wrap(shot-1,strokes.length);
    const start=strokes[previous],other=strokes[(previous+1)%strokes.length],end=strokes[(previous+2)%strokes.length];
    const sinceHit=shot%2===id?elapsed:start.flight+elapsed;
    const remaining=start.flight+other.flight-sinceHit;
    const nextStroke=remaining<sinceHit;
    const strike=nextStroke?end:start;
    const path=paths[previous];
    const outbound=sinceHit<start.flight;
    const x0=outbound?start.rootX:path.midX, z0=outbound?start.rootZ:path.midZ;
    const x1=outbound?path.midX:end.rootX,z1=outbound?path.midZ:end.rootZ;
    const reaction=other.kind==='serve'?.105:0;
    const slide=outbound?undefined:end.slide;
    const duration=outbound?start.flight-.17:other.flight-(slide?0:.19)-reaction;
    const runTime=outbound?sinceHit-.17:sinceHit-start.flight-reaction;
    const u=clamp(runTime/(duration-(slide?.duration??0)));
    let blend=smooth(u),rate=6*u*(1-u)/duration;
    if(slide){
      // Square up before the skid. Integrate a push-off, full-speed run
      // and constant deceleration so momentum lasts right up to contact.
      const brake=slide.duration,ramp=runRamp*duration,area=speedArea(duration,brake);
      const t=Math.max(0,runTime),left=Math.max(0,duration-t);
      blend=t<ramp?t*t/(2*ramp*area):left<brake?1-left*left/(2*brake*area):(t-ramp/2)/area;
      rate=Math.min(t/ramp,1,left/brake)/area;
    }
    const pathCycle=previous>shot?cycle-1:cycle;
    const travel=pathCycle*metres[id]+path.base+(outbound?path.first*blend:path.first+path.second*blend);
    const side:1|-1=id===0?1:-1;
    const readyYaw=id===0?0:Math.PI;
    const toReady=Math.atan2(Math.sin(readyYaw-start.yaw),Math.cos(readyYaw-start.yaw));
    const fromReady=Math.atan2(Math.sin(end.yaw-readyYaw),Math.cos(end.yaw-readyYaw));
    const facing=outbound?start.yaw+toReady*blend:readyYaw+fromReady*smooth(u);
    const vx=(x1-x0)*rate,vz=(z1-z0)*rate;
    // Shuffle short adjustments facing the net. Turn into a crossover run
    // for the long chase, and face the incoming ball again as the feet set.
    const peakSpeed=1.5*Math.hypot(x1-x0,z1-z0)/duration;
    // Turn the hips into the chase before top speed, leave time to brake
    // and square up. Keep the shoulders open on short lateral steps.
    const turn=smooth(clamp((peakSpeed-1.35)/2.15))*smooth(clamp(u/.36))*smooth(clamp((1-u)/.40));
    const heading=Math.atan2(x0-x1,z0-z1);
    const arc=Math.atan2(Math.sin(heading-readyYaw),Math.cos(heading-readyYaw));
    const yaw=facing+Math.max(-1.38,Math.min(1.38,arc))*turn;
    return {
      court:undefined as string|undefined,x:lerp(x0,x1,blend),z:lerp(z0,z1,blend),side,yaw,lookYaw:0,lookPitch:0,
      vx,vz,travel,turn,seconds:cycle*RALLY_SECONDS+strokes[shot].at+elapsed,
      split:Math.sin(Math.PI*clamp((sinceHit-start.flight+.14)/.24)),
      kind:strike.kind,pace:strike.pace,relativeTime:nextStroke?-remaining:sinceHit,slide:strike.slide,
    };
  }

  function frame(seconds:number){
    const cycle=Math.floor(seconds/RALLY_SECONDS);
    const time=seconds-cycle*RALLY_SECONDS;
    let index=strokes.length-1;
    while(index>0&&strokes[index].at>time)index--;
    const elapsed=time-strokes[index].at;
    return {ball:ballAt(index,elapsed),players:[playerAt(0,index,cycle,elapsed),playerAt(1,index,cycle,elapsed)]};
  }
  return {strokes,duration:RALLY_SECONDS,frame,bounceAfter:flights.map(f=>f.bounces?f.before:null)};
}

const original=compileRally(exchange);
export const {strokes,duration:RALLY_SECONDS,frame:rallyFrame}=original;
