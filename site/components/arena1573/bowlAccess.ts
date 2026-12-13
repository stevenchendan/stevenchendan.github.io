import type {Batch} from './architecture';
import type {ArenaEntry} from './arenaAccess';

// The tunnel camera and the cut through the seating share this centre line.
export function playerEntry(venue:'rla'|'mca',x=0,z=0){
  const rod=venue==='rla';
  return {name:'Player entry',x:x+(rod?-13.1:13),z:z-(rod?10.2:10),
    yaw:rod?Math.PI/2:-Math.PI/2,width:3,height:rod?3.05:2.8,depth:rod?13:15};
}

/** True passages: the opening faces the court, with its corridor behind it.
 * AO25 floor plans establish player-entry sides; dimensions are approximate. */
export function insidePassage(x:number,y:number,z:number,e:ArenaEntry){
  const dx=x-e.x,dz=z-e.z,c=Math.cos(e.yaw),s=Math.sin(e.yaw);
  const u=dx*c-dz*s,v=dx*s+dz*c;
  return Math.abs(u)<e.width/2+.3&&v<.7&&v>-(e.depth??4)&&y>(e.base??0)&&y<(e.base??0)+e.height+.35;
}
export function passage(b:Batch,e:ArenaEntry){
  const c=Math.cos(e.yaw),s=Math.sin(e.yaw),y=e.base??0,d=e.depth??4;
  const box=(u:number,h:number,v:number,w:number,hh:number,dd:number,color:string)=>
    b.box(e.x+u*c+v*s,h,e.z-u*s+v*c,w,hh,dd,color,e.yaw);
  const player=e.name==='Player entry';
  box(0,y+.055,-d/2,e.width,.11,d,player?'#254563':'#59666a');
  for(const side of [-1,1])box(side*(e.width/2+.12),y+e.height/2,-d/2,.24,e.height,d,'#44535c');
  box(0,y+e.height+.12,-d/2,e.width+.48,.24,d,'#65747b');
  box(0,y+e.height/2,-d,e.width,e.height,.14,'#101d26');
  const half=e.width/2;
  for(const side of [-1,1]){
    box(side*(half-.04),y+e.height*.5,0,.1,e.height,.18,'#172731');
    box(side*(half-.05),y+1,-d/2,.075,.065,d,'#b4bfc2');
    box(side*(half-.04),y+.18,-d/2,.08,.12,d,'#25343b');
    if(player){
      box(side*(half-.02),y+1.81,-d/2,.05,1.46,d,'#0a3660');
      box(side*(half-.05),y+1.26,-d/2,.02,.045,d,'#2ab6d8');
      box(side*(half-.28),y+.113,-d/2,.035,.005,d,'#b1d6e4');
    }
  }
  for(let v=-1;v>-d;v-=2.4){
    box(0,y+e.height-.04,v,e.width,.08,.14,'#25343b');
    box(0,y+e.height-.09,v,e.width*.63,.04,.115,'#f6f9e8');
    if(player)for(const side of [-1,1]){
      box(side*(half-.05),y+e.height/2,v,.085,e.height,.065,'#27394b');
      box(side*(half-.10),y+2.10,v,.02,1.04,.046,'#e1f9ff');
    }
  }
}
