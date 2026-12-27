// Court space in metres. The net lies on Z=0. Near player faces -Z.
// Contact X, distance from the net, time to the following shot (before scaling).
const sequence=[
  [2.7,11.2,1.69],[-3.52,11.1,1.71],[-2.9,10.94,1.59],[2.16,11.4,1.73],
  [3.58,11.74,1.64],[.82,10.2,1.48],[1.91,9.6,1.52],[-3.16,10.6,1.75],
  [-3.74,11.62,1.8],[3.57,11.82,1.63],[-2.2,10.42,1.56],[-2.02,10.75,1.58],
  [2.8,10.88,1.66],[3.69,11.4,1.56],[.42,9.35,1.37],[-2.91,8.73,1.45],
  [3.54,8.96,1.52],[1.73,10.32,1.65],[-2.05,11.2,1.84],[-3.45,11.4,1.67],
  [3.03,11.1,1.68],[-.42,10.1,1.61],[-3.19,10.65,1.74],[3.26,11.62,1.84],
  [3.82,11.71,1.76],[-2.43,11.56,1.69],[.97,10.2,1.51],[3.51,9.4,1.47],
  [-2.24,8.18,1.54],[-3.6,10.21,1.68],[-3.62,11.03,1.91],[1.94,11.68,1.68],
  [2.35,11.36,1.72],[3.61,11.6,1.74],[-3.5,11.44,1.74],[-2.38,11.53,1.75]
]
const scale=60/sequence.reduce((s,k)=>s+k[2],0)
let time=0
const hits=sequence.map(([x,d,dt],i)=>{
  const s=i%2?-1:1,hand=Math.sign(x*s),y=1.04+.11*Math.sin(i*2.18)+.035*Math.cos(i*1.7)
  const hit={x,y,z:d*s,s,hand,t:time,dt:dt*scale,i,
    // Stance in the player's local frame.
    cx:x*s-hand*(hand<0?.924:1.045),cz:d+.47}
  time+=dt*scale
  return hit
})
export const wrap=t=>(t%60+60)%60
export const smooth=(a,b,x)=>{const u=Math.min(1,Math.max(0,(x-a)/(b-a)));return u*u*(3-2*u)}
export function contact(i){
  const index=(i%hits.length+hits.length)%hits.length
  return {...hits[index],t:hits[index].t+60*Math.floor(i/hits.length)}
}
export const count=hits.length
export function previous(t){
  const r=wrap(t)
  let i=0
  while(i<hits.length-1&&hits[i+1].t<=r)i++
  return i
}
const g=9.81,radius=.0335
export function flight(i){
  const a=contact(i),b=contact(i+1),duration=a.dt
  const after=duration*(.244+.027*Math.sin(2.8*i+.34)),before=duration-after
  const k=.775+.035*Math.sin(i*1.348)
  const vz=(b.z-a.z)/(before+k*after)
  const vx=(b.x-a.x)/(before+k*after)
  const vy=(radius-a.y)/before+.5*g*before
  const up=(b.y-radius)/after+.5*g*after
  function position(t){
    const d=t<=before?t:before+k*(t-before)
    const h=t<=before?a.y+vy*t-.5*g*t*t:radius+up*(t-before)-.5*g*(t-before)**2
    return {x:a.x+vx*d,y:h,z:a.z+vz*d}
  }
  return {a,b,before,net:-a.z/vz,restitution:up/(g*before-vy),position}
}
const shots=hits.map((_,i)=>flight(i))
export function ballAt(t){
  const shot=shots[previous(t)]
  return shot.position(wrap(t)-shot.a.t)
}
// Build one alternating footfall schedule per recovery or chase. A planted
// foot remains fixed on the court while the centre of mass passes over it.
const {sin,cos,PI,hypot}=Math
function legPlan(start,end,duration){
  const dx=end.x-start.x,dz=end.z-start.z,length=hypot(dx,dz)
  const turn=-Math.atan2(dx,Math.max(.12,-dz))*smooth(.32,1.67,length)
  const n=Math.max(3,Math.round(duration/.32))
  const fast=smooth(.27,1.8,length)
  function sample(u){
    u=Math.max(0,Math.min(1,u))
    const p=u*u*(3-2*u)
    const flow=sin(u*PI)**2
    const yaw=turn*smooth(0,.34,u)*smooth(1,.66,u)
    return {x:start.x+p*dx,z:start.z+p*dz,yaw,flow}
  }
  function plant(u,side,stance){
    const loc=sample(u)
    const w=stance?stance.width:.119+.035*(1-fast)
    const bias=stance?stance.stagger:0
    return {time:u*duration,x:loc.x+side*(cos(loc.yaw)*w+sin(loc.yaw)*bias),
      z:loc.z+side*(-sin(loc.yaw)*w+cos(loc.yaw)*bias),angle:loc.yaw-side*(stance?.26:.081)}
  }
  const steps=[[],[]]
  const first=(dx>0?-1:1)*(fast>.44?1:-1)
  for(const foot of [-1,1]){
    const queue=steps[(foot+1)/2]
    queue.push(plant(0,foot,start))
    for(let k=1;k<n;k++){
      if(foot===(k%2?first:-first))queue.push(plant(k/n,foot))
    }
    queue.push(plant(1,foot,end))
  }
  function shoe(times,seconds){
    let i=0
    while(i<times.length-2 && seconds>times[i+1].time)i++
    const a=times[i],b=times[i+1],dt=b.time-a.time
    const hold=Math.min(.094-.034*fast,dt*.18)
    const u=smooth(a.time+hold,b.time-hold,seconds)
    const step=hypot(b.x-a.x,b.z-a.z)
    const lift=Math.min(.239,.056+.102*step)*sin(PI*u)*(1+.33*cos(PI*u))
    const angle=a.angle+u*(b.angle-a.angle)
    return {x:a.x+(b.x-a.x)*u+sin(angle)*lift*.43,z:a.z+(b.z-a.z)*u+cos(angle)*lift*.43,angle,lift}
  }
  return seconds=>{
    const u=Math.max(0,Math.min(1,seconds/duration))
    const p=sample(u),left=shoe(steps[0],seconds),right=shoe(steps[1],seconds)
    const running=p.flow*fast
    const cycle=first*cos(PI*(u*n-1))
    const spring=p.flow*(.012-.023*cos(2*PI*n*u))
    return {...p,left,right,running,cycle,spring,lean:running*dx/Math.max(.1,length)}
  }
}
const base=h=>({x:h.cx,z:h.cz,width:.285,stagger:.13*h.hand})
const plans=hits.map(a=>{
  const b=contact(a.i+2)
  // Recover towards the angle bisector, split-step as the opponent hits,
  // and run diagonally towards the next interception.
  const ready={x:.155*a.cx+.064*b.cx,z:Math.min(12.37,.54*a.cz+.46*b.cz+.46),width:.244,stagger:0}
  return {recover:legPlan(base(a),ready,a.dt-.245),chase:legPlan(ready,base(b),b.dt-.177)}
})
export function stance(t,s){
  const i=previous(t),j=i%2===(s===1?0:1)?i:i-1
  const a=contact(j),b=contact(j+2),now=wrap(t)
  const active=now-a.t<b.t-now?a:b
  const elapsed=now-active.t,split=a.t+a.dt
  const plan=plans[a.i]
  const body=now<split?plan.recover(now-a.t-.173):plan.chase(now-split-.041)
  const {left,right}=body
  const hop=.046*Math.exp(-(((now-split+.025)/.093)**2))
  left.lift+=hop;right.lift+=hop
  const load=Math.exp(-(((elapsed+.142)/.24)**2))
  const drive=Math.exp(-(((elapsed-.16)/.19)**2))
  const shift=active.hand*(.063*load-.063*drive)
  const x=body.x+shift
  const z=body.z+.081*load-.112*drive
  const h=.918+body.spring+hop-.085*load+.019*drive-.038*body.running
  return {...body,x,z,h,active,elapsed,load,drive,hop}
}
