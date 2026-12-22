import type {Slide} from './rallyMotion';

export const slideSampleRate=24000;

// A heel strike excites the sole, followed by grains rubbing past the tread.
// On hard court the rubber catches and releases in two short voiced bursts.
export function slideSound({duration,clay}:Slide,variant:number){
  const samples=new Float32Array(Math.round(duration*slideSampleRate));
  let seed=73471+variant*197;
  function noise(){
    seed=(Math.imul(1664525,seed)+1013904223)>>>0;
    return seed/2147483648-1;
  }
  const tau=2*Math.PI,dt=1/slideSampleRate;
  const pitch=1160+noise()*170,breakAt=.49+noise()*.11;
  let low=0,mid=0,high=0,grain=0,pressure=0,jitter=0,phase=0;
  let sole=0,velocity=0;
  for(let i=0;i<samples.length;i++){
    const t=i*dt,u=t/duration,speed=1-u;
    const envelope=Math.min(1,t/.004)*Math.pow(speed,.68);
    // Sparse impacts become less frequent as the shoe slows down.
    grain*=.98;
    if(noise()<-.977-.019*u)grain+=Math.abs(noise());
    pressure+=.008*(noise()-pressure);
    const excitation=noise()*(.32+grain*(clay?1.55:.86));
    low+=.036*(excitation-low);
    mid+=(.14-.055*u)*(excitation-mid);
    high+=.62*(excitation-high);
    // A damped resonance under the granular scrape gives the shoe weight.
    velocity+=.004*(excitation-sole)-.031*velocity;
    sole+=velocity;
    const scrape=.35*sole+.38*(mid-low)+.074*(high-mid);
    const plant=Math.exp(-t*50)*(.27*Math.sin(tau*t*(138-830*t))+.21*mid);
    let squeak=0;
    if(!clay){
      const first=u<breakAt,v=first?u/breakAt:(u-breakAt)/(1-breakAt);
      const grip=Math.sin(Math.PI*v)**1.1;
      jitter+=.14*(noise()-jitter);
      const hz=pitch*(first?1.07-.21*v:.76+.19*grip)+530*jitter+800*pressure;
      phase+=tau*hz*dt;
      const chatter=.66+.34*Math.sin(tau*(45*t+64*t*t));
      squeak=grip*chatter*(.14*Math.sin(phase)+.065*Math.sin(2*phase)+.032*Math.sin(3*phase));
    }
    const sound=plant+(scrape+squeak)*Math.max(.3,1+3*pressure);
    // Two quiet early reflections soften the dry edge.
    const echo=.19*(samples[i-379]??0)+.11*(samples[i-883]??0);
    samples[i]=envelope*Math.tanh(sound)+Math.min(1,speed*12)*echo;
  }
  return samples;
}
