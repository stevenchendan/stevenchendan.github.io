// Bake the distant thunderhead and its internal lighting for stormSky.ts.
import sharp from 'sharp';
import {fileURLToPath} from 'node:url';

const W=1600,H=704,D=224, plane=W*H;
const atlas=Buffer.alloc(plane*4);
let seed=915731;
const rand=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296);
const noise=Float32Array.from({length:64**3},()=>rand()-.5);
const mix=(a,b,t)=>a+(b-a)*t;
const smooth=t=>t*t*(3-2*t);
const clamp=t=>Math.min(1,Math.max(0,t));
function sample(x,y,z){
  const i=Math.floor(x),j=Math.floor(y),k=Math.floor(z);
  const u=smooth(x-i),v=smooth(y-j),w=smooth(z-k);
  const a=i&63,b=(i+1)&63,c=(j&63)*64,d=((j+1)&63)*64,e=(k&63)*4096,f=((k+1)&63)*4096;
  return mix(mix(mix(noise[e+c+a],noise[e+c+b],u),mix(noise[e+d+a],noise[e+d+b],u),v),
    mix(mix(noise[f+c+a],noise[f+c+b],u),mix(noise[f+d+a],noise[f+d+b],u),v),w);
}

// Coordinates are measured up from the horizon, with the viewer at z=0.
// Leave open sky around the main cell. Smaller lobes in front of the
// discharge hide parts of the arc and cast shadows into the rain shaft.
const cell=[
  [790,322,134,113,67,68],[832,367,133,55,52,50],
  [715,307,116,67,48,58],[910,309,121,75,51,59],
  [980,300,114,38,29,37],[673,273,125,48,32,41],
  [789,246,126,86,39,49],[867,245,120,65,43,50],
  [838,195,115,45,50,41],[859,158,118,26,27,30],
  [726,338,63,49,32,36],[897,346,68,48,36,38],
  [685,252,53,47,31,33],[769,221,58,40,24,29],
  [828,239,52,30,25,25],[908,252,60,25,27,25],
  [946,314,64,22,27,24],[859,199,48,30,29,24],
];
const satellites=[
  [1155,472,120,105,90,75],[1083,521,117,76,57,52],
  [1190,417,92,70,57,61],[1114,405,96,43,32,39],
  [422,504,103,62,49,47],[374,467,108,35,44,35],
  [469,342,126,39,28,30],[444,322,119,18,23,22],
  [91,295,119,104,84,69],[173,259,105,67,47,47],
  [1507,249,109,68,100,62],[1452,353,112,51,34,41],
];

function bake(){
  // Signed distance in quarter-voxel units, then extinction in bytes.
  const density=new Int8Array(plane*D).fill(-127);
  function lobe(x,y,z,rx,ry,rz,level){
    const r=Math.min(rx,ry,rz),pad=Math.min(20,r*.65);
    for(let k=Math.max(0,Math.floor(z-rz-pad));k<Math.min(D,z+rz+pad);k++){
      const dz=((k-z)/rz)**2;
      for(let j=Math.max(0,Math.floor(y-ry-pad));j<Math.min(H,y+ry+pad);j++){
        const yz=dz+((j-y)/ry)**2;
        for(let i=Math.floor(x-rx-pad);i<x+rx+pad;i++){
          const n=k*plane+j*W+(i+W)%W;
          const distance=r*(1-Math.sqrt(yz+((i-x)/rx)**2));
          density[n]=Math.max(density[n],Math.min(127,Math.round(distance*4)));
        }
      }
    }
    if(!level)return;
    for(let i=0;i<(level===2?27:12);i++){
      const a=rand()*Math.PI*2,b=rand()*2-1,s=Math.sqrt(1-b*b);
      const radius=r*(.18+.27*rand());
      lobe(x+Math.cos(a)*s*rx*.85,y+b*ry*.86,z+Math.sin(a)*s*rz*.85,
        radius*(.86+.38*rand()),radius*(.8+.4*rand()),radius,level-1);
    }
  }
  for(const shape of [...cell,...satellites])lobe(...shape,2);

  for(let k=0;k<D;k++)for(let j=0;j<H;j++)for(let i=0;i<W;i++){
    const n=k*plane+j*W+i;
    let d=density[n]*.25;
    if(d < -17){density[n]=0;continue;}
    if(d<20){
      // Periodic noise keeps the cylindrical seam continuous.
      let x=i/40,y=j/40,z=k/40;
      let erosion=0,amp=15;
      for(let octave=0;octave<6;octave++){
        const f=sample(x,y,z);
        erosion+=amp*f;
        x=x*2+3.4;y=y*2+11.1;z=z*2+7.3;amp*=.60;
      }
      d+=erosion-2;
    }
    density[n]=Math.round(127*smooth(clamp((d+2.8)/7)));
  }

  // The discharge runs through the cloud. Integrate attenuation back to
  // samples along it, so overlapping lobes can cast shadows on one another.
  // Light travelling through dense vapour scatters further than a clear
  // sightline. Store that soft component alongside the sharper direct light.
  const lamps=[[660,287,85],[743,278,82],[817,289,85],[887,282,78],[964,296,85],[842,193,85]];
  function depth(x,y,z,dx,dy,dz,length){
    let sum=0;
    const steps=Math.ceil(length/2.5),step=1/steps;
    dx*=step;dy*=step;dz*=step;
    for(let n=0;n<steps;n++){
      x+=dx;y+=dy;z+=dz;
      if(z<0||z>=D||y<0||y>=H||x<0||x>=W)break;
      sum+=density[(z|0)*plane+(y|0)*W+(x|0)];
      if(sum>8500)break;
    }
    return sum*length*step/127;
  }
  for(let j=0;j<H;j++)for(let i=0;i<W;i++){
    const p=j*W+i;
    let trans=1,moon=0,fire=0,cover=0;
    for(let k=0;k<D&&trans>.002;k++){
      const mass=density[k*plane+p]/127;
      if(!mass)continue;
      const weight=trans*(1-Math.exp(-mass*.22));
      trans-=weight;
      // The arc weaves in and out of the nearer folds.
      if(k<60+9*Math.sin(i*.05)+6*Math.cos(j*.07))cover+=weight;
      if(weight<.0002)continue;
      const top=depth(i,j,k,36,90,-28,101);
      moon+=weight*(.82*Math.exp(-.14*top)+.18*Math.exp(-.035*top));
      if(i<545||i>1040||j>455)continue;
      for(const [x,y,z] of lamps){
        const dx=x-i,dy=y-j,dz=z-k,r2=dx*dx+dy*dy+dz*dz;
        if(r2>42025)continue;
        const tau=depth(i,j,k,dx,dy,dz,Math.sqrt(r2));
        const light=Math.exp(-tau*.115)+.085*Math.exp(-tau*.038);
        fire+=weight*light*(1-r2/42025)**2/(1+r2/1500);
      }
    }
    const out=((H-1-j)*W+i)*4;
    atlas[out]=Math.round(255*Math.sqrt(clamp(moon)));
    atlas[out+1]=Math.round(255*Math.cbrt(clamp(fire)));
    atlas[out+2]=Math.round(255*cover);
    atlas[out+3]=Math.round(255*(1-trans));
  }
}
bake();
await sharp(atlas,{raw:{width:W,height:H,channels:4}})
  .webp({lossless:true}).toFile(fileURLToPath(new URL('../public/data/ao-storm-clouds.webp',import.meta.url)));
