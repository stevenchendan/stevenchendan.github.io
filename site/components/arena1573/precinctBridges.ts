import type { Batch } from './architecture';
import { deck, guard, landing, pier, slope, stairs } from './bridgeDeck';
import { bridgeSections } from './bridge';
import { easternPlazaHeight } from './courtPlacements';
import { currentForkBridgeRing, forkBridgeId, forkBridgeParts, tennisBridgeId, tennisBridgeParts } from './forkBridge';
import type { ContextData } from './model';
import { pointInRing, type Point2 } from './precinctGeometry';

type Way=(id:number)=>Point2[];

/** The survey stops at a skew joint above the car park. The mapped footway
 * continues down to the path behind the clay courts. Keep the underpass at
 * x=723 clear and leave the stair opening on the south side of the landing. */
function easternWalk(b:Batch,r:Point2[],way:Way){
  const h=easternPlazaHeight;
  const west=[[708.5,r[2][1]],[708.5,r[3][1]]];
  const span=[r[0],r[1],...west,r[4],[r[5][0],200.4],[r[6][0],202.6],[746,202.6],r[11],r[12]];
  deck(b,span,h,[1,2,5,7],[[715.5,198.4],[731,198.4],[744,199]]);
  const steps=way(1228606769);
  stairs(b,steps[0],span[5],span[6],h);

  const end=way(750941778).at(-1)!;
  const north=[end[0],end[1]-1.6],south=[end[0],end[1]+1.6];
  const ramp=[span[7],r[7],r[8],south,north,r[9],r[10],r[11]];
  deck(b,ramp,slope(span[7],r[11],h,north,south,landing),[3,7],[[761,199],[777,199.5],[793,200.5],[804,201.3]]);
}

/** The narrow cycle crossing continues past both ends of the city footprint.
 * Hold the crown over Barassi Way and the railway, then descend beside the NTC. */
function cycleBridge(b:Batch,r:Point2[],way:Way){
  const route=way(8037666),start=route[0],end=route.at(-1)!;
  const h=8.1,west=[start[0]-1.6,start[1]],east=[start[0]+1.6,start[1]];
  const a=[709.72,42],c=[713.1,42],d=[710.92,128],e=[714.37,128];
  deck(b,[west,east,r[6],c,a,r[7]],slope(west,east,landing,a,c,h),[0,3],[[711.25,13],[711.35,34]]);
  deck(b,[a,c,...r.slice(3,6).reverse(),e,d,...r.slice(9,11).reverse(),r[8]],h,[0,5],[[711.8,61],[712,82],[712.6,116]]);
  const left=[end[0]-1.6,end[1]],right=[end[0]+1.6,end[1]];
  deck(b,[d,e,r[2],r[1],right,left,r[0],r[13],r[12],r[11]],slope(d,e,h,left,right,landing),[0,4],
    [[713,133],[717.8,156],[720.6,174]]);
}

function northernFork(b:Batch,ring:Point2[],north:Point2[],way:Way){
  // The separate city Ramp shares its whole first edge with the fork.
  const h=8.5;
  const [upper,lower,stem]=forkBridgeParts(currentForkBridgeRing(ring),h);
  for(const part of [upper,lower]){
    const r=part.ring;
    const supports:Point2[]=[];
    for(const x of [225,248,271,294,312]){
      const zs:number[]=[];
      r.forEach(([ax,az],i)=>{
        const [bx,bz]=r[(i+1)%r.length];
        if((ax<x)!==(bx<x))zs.push(az+(x-ax)*(bz-az)/(bx-ax));
      });
      if(zs.length===2)supports.push([x,(zs[0]+zs[1])/2]);
    }
    deck(b,r,part.height,part.openings,supports);
  }
  const openings=[...stem.openings,...[502,503,504].map(i=>stem.ring.indexOf(ring[i]))];
  deck(b,stem.ring,h,openings,[[320,-65],[323,-87],[326.5,-115],[331,-130],[331,-151]]);
  stairs(b,way(45366800)[1],ring[504],ring[505],h);
  stairs(b,way(49747756)[1],ring[502],ring[503],h);
  deck(b,north,slope(north[0],north[1],h,north[5],north[6],landing),[0,5],[[339,-174],[342,-191],[345,-207]]);
}


// The model's AAMI wall is farther north than the surveyed bridge end.
// Stop at a recessed portal in that wall, clear of the seating bowl.
export const flackEntry={name:'AAMI PARK',x:579.4,z:291,yaw:Math.PI,width:8.5,
  base:easternPlazaHeight-.12,height:3.6,depth:5.7,canopy:true};

function tennisCentre(b:Batch,r:Point2[],ntc:Point2[],flack:Point2[],way:Way){
  const plaza=easternPlazaHeight,h=7.6;
  const [west,east,stem]=tennisBridgeParts(r,h,plaza);
  deck(b,west.ring,west.height,west.openings,[[552,128]]);
  deck(b,east.ring,east.height,east.openings,[[566,129]]);
  deck(b,stem.ring,h,stem.openings,[[567,-1],[567,19],[567,46],[567,70],[567,90],[567,108]]);
  const foot=way(8037603).at(-3)!;
  const side=[[foot[0]-5,r[69][1]],[foot[0]+5,r[69][1]]];
  guard(b,r[70],side[0],h,h);
  guard(b,side[1],r[69],h,h);
  stairs(b,[foot[0],foot[1]-3],side[0],side[1],h);

  // These two closed pedestrian ways describe the *areas* of the landings.
  // Share the join with each ramp, the NTC facade and the raised court slab.
  const gate=way(320312270),walk=way(1020996667);
  const forecourt=[...gate.slice(0,5),r[0],r[1],r[24],...gate.slice(10,14),gate[28],[534,222.7],[524.25,219.45],...gate.slice(39,-1)];
  const gateEdge=forecourt.indexOf(gate[44]);
  const openings=[5,7,8,9,10,11,13,...forecourt.slice(gateEdge).map((_,i)=>gateEdge+i)];
  deck(b,forecourt,plaza,openings,[[525,148],[543,151],[558,151],[525,174],[543,174],[558,174],
    [525,196],[543,196],[558,196],[531,216],[556,215]]);
  const steps=way(721761346),other=way(721761343);
  stairs(b,[(steps[1][0]+other[1][0])/2,234.4],forecourt[13],forecourt[14],plaza);

  const landingRing=[r[24],r[25],ntc[9],ntc[10],[597.5,197.42],[597.5,201.68],
    walk[10],[579.7,237.4],[579.7,241.85],flack[59],flack[60],walk[16],gate[28],gate[13],...gate.slice(10,13).reverse()];
  deck(b,landingRing,plaza,[0,1,2,3,4,7,9,12,13,14,15,16],
    [[566,144],[566,196],[586,199.6],[575,215],[576,247]]);
  stairs(b,way(1020986201)[0],landingRing[7],landingRing[8],plaza);
  const span=[...flack.slice(60,88),[575.45,flackEntry.z],[583.34,flackEntry.z],...flack.slice(30,60)];
  deck(b,span,plaza,[28,span.length-1],[[580,285]]);
}

function barakBridge(b:Batch,r:Point2[],way:Way){
  const h=8.4;
  const a=r[4],c=r[47],d=r[19],e=r[27];
  deck(b,[...r.slice(0,5),...r.slice(47,-1)],slope(r[0],r[1],landing,a,c,h),[0,4],
    [[-216,-228],[-196,-233],[-182,-236.5]]);
  const middle=[...r.slice(4,20),...r.slice(27,48)];
  deck(b,middle,h,[middle.length-1,middle.indexOf(d),middle.indexOf(r[41])],
    [[-146.5,-247.5],[-123.5,-254],[-95,-264],[-77,-267],[-52,-267],[-27,-267],[-2,-267],[22,-267],[51,-267],[80,-267],[105,-267]]);
  const lift=way(1207444110);
  b.box((lift[0][0]+lift[2][0])/2,h/2+1.5,-267.9,3.5,h+3,3.4,'#536b78');
  b.box(-145.6,h+3,-267.9,4,.24,3.8,'#bbc9c9');
  deck(b,r.slice(19,28),slope(d,e,h,r[23],r[24],landing),[4,8],[[136,-267],[158,-267],[180,-267],[197,-267]]);
}

/** Join both legs of the diagonal approach to a single level landing on
 * Tanderrum. Snap their seams to cross sections inside the surveyed overlap. */
function tanderrum(b:Batch,r:Point2[],path:Point2[]){
  const sections=bridgeSections(path);
  const sides=[3,-3].map(side=>sections.map(p=>[p.x+p.nx*side,p.z+p.nz*side]));
  const joints=sides.map(edge=>{
    const inside=edge.map((p,i)=>pointInRing(p,r)?i:-1).filter(i=>i>=0);
    return [inside[0],inside.at(-1)!];
  });
  const first=joints[0][0],last=joints[1][1],h=5.5;
  for(const s of sections){
    if(s.station<=sections[first].station)s.h=landing+(h-landing)*s.station/sections[first].station;
    else if(s.station<=sections[last].station)s.h=h;
    else s.h=Math.min(s.h,h+(s.station-sections[last].station)*.08);
  }
  for(let i=1;i<sections.length;i++){
    const a=sections[i-1],c=sections[i];
    const [p,q]=sides;
    const open=[0,2];
    if(i>joints[0][0]&&i<=joints[0][1])open.push(3);
    if(i>joints[1][0]&&i<=joints[1][1])open.push(1);
    deck(b,[p[i-1],q[i-1],q[i],p[i]],slope(p[i-1],q[i-1],a.h,p[i],q[i],c.h),open);
    // Move the eastern pier back from the Batman Avenue kerb.
    if(c.h>1.5&&Math.floor(a.station/22)!==Math.floor(c.station/22)){
      const support=c.x>-70&&c.x<-67?sections[i+2]:c;
      pier(b,support.x,support.z,support.h);
    }
  }
  const [a,c]=joints[0].map(i=>sides[0][i]),[d,e]=joints[1].map(i=>sides[1][i]);
  deck(b,[r[0],r[12],r[11],r[10],c,a,r[1]],slope(r[0],r[12],landing,a,c,h),[0,4],[[-262,-156]]);
  deck(b,[d,e,r[7],r[6],r[5],r[4],r[3],r[2]],slope(d,e,h,r[4],r[5],landing),[0,4],[[-226,-117],[-216,-106]]);
}

function jetty(b:Batch,r:Point2[],pontoon:Point2[]){
  const height=1;
  // Open the end facing the gangway. Edge timbers and mooring piles follow
  // the long sides of the pontoon, leaving the centre clear for boarding.
  deck(b,pontoon,height,[0,1,2,3,4,5],[],'#9b836a');
  for(const [a,c] of [[pontoon[0],pontoon[5]],[pontoon[3],pontoon[4]]]){
    b.rod([a[0],.79,a[1]],[c[0],.79,c[1]],.15,'#536b74');
    for(const t of [.07,.5,.93]){
      const x=a[0]+(c[0]-a[0])*t,z=a[1]+(c[1]-a[1])*t;
      b.rod([x,-.2,z],[x,1.52,z],.2,'#536b74');
      b.rod([x,1.41,z],[x,1.56,z],.21,'#eee9d9');
    }
  }
  // The approximate bank lies inland of the surveyed gangway mouth.
  const shore=[[10.8,144.5],[9.1,143]];
  deck(b,[...shore,r[2],r[3],r[6],r[7]],slope(shore[0],shore[1],landing,r[3],r[6],height),[0,3],[[-6.8,161.5]]);
}

/** Olympic Boulevard has two near-identical survey tiers. Use the outer one
 * for a single road deck, with a footpath on each side and paired piers. */
function olympicBridge(b:Batch,r:Point2[]){
  // Each row runs from the upstream edge to the downstream edge. The skew
  // follows the banks, with the two road approaches meeting dry ground.
  const sections=[
    [[-9,256.6],[20,283.4]],
    [r[29],[65,281]],
    [r[28],[92,279.5]],
    [r[27],[117.3,278.1]],
    [[120.5,249.7],[151.5,276.2]],
  ];
  const levels=[landing,2.65,3.05,2.65,landing];
  for(let i=1;i<sections.length;i++){
    const [a,c]=sections[i-1],[d,e]=sections[i];
    const start=levels[i-1],end=levels[i];
    const across=(p:Point2,q:Point2,t:number)=>[p[0]+(q[0]-p[0])*t,p[1]+(q[1]-p[1])*t];
    // Partition the carriageway, edge lines and footpaths at shared seams.
    // Stacking painted slabs causes the road to flicker in the overview.
    const strip=(u:number,v:number,color:string)=>{
      const corners=[across(a,c,u),across(a,c,v),across(d,e,v),across(d,e,u)];
      deck(b,corners,slope(a,c,start,d,e,end),[0,1,2,3],[],color);
    };
    strip(0,.22,'#d7d4c5');
    strip(.22,.23,'#eee9d9');
    strip(.23,.76,'#636a6b');
    strip(.76,.77,'#eee9d9');
    strip(.77,1,'#d7d4c5');
    guard(b,a,d,start,end);
    guard(b,c,e,start,end);
    const from=across(a,c,.49),to=across(d,e,.49);
    const n=Math.ceil((to[0]-from[0])/9);
    for(let j=0;j<n;j++){
      const dash=(t:number)=>[from[0]+(to[0]-from[0])*t,start+(end-start)*t+.015,from[1]+(to[1]-from[1])*t];
      b.rod(dash((j+.2)/n),dash((j+.54)/n),.055,'#eee9d9');
    }
    if(i<sections.length-1)for(const t of [.2,.8]){
      const [x,z]=across(d,e,t);
      pier(b,x,z,end,2);
    }
  }
}

/** Return the routes represented by the decks so the ground renderer does
 * not paint a second copy across the streets, rail lines or water below. */
export function buildBridges(b:Batch,data:ContextData){
  const rings=new Map(data.buildings.map(o=>[o.id,o.ring]));
  const paths=new Map(data.features.map(f=>[f.id,f.points]));
  const way:Way=id=>paths.get('way/'+id)!;
  const crossing=data.features.find(f=>f.name==='Tanderrum Bridge');
  if(crossing)tanderrum(b,rings.get('810459-1-0')!,crossing.points);
  easternWalk(b,rings.get('806894-1-0')!,way);
  cycleBridge(b,rings.get('816698-1-0')!,way);
  northernFork(b,rings.get(forkBridgeId)!,rings.get('803375-1-0')!,way);
  tennisCentre(b,rings.get(tennisBridgeId)!,rings.get('810422-1-0')!,rings.get('816739-1-0')!,way);
  barakBridge(b,rings.get('815626-1-0')!,way);
  jetty(b,rings.get('810639-2-0')!,rings.get('810639-1-0')!);
  olympicBridge(b,rings.get('805343-2-0')!);
  const covered=new Set([
    750941778,1228606769,1228606767,8037666,
    24531042,24531043,45304077,45366309,45366800,49747756,496659075,1364895119,
    665218021,45762322,45762332,1466660697,320312270,1020996667,721761349,985401446,
    714104017,714104018,714104019,721761338,721761339,721761344,721761343,721761346,
    739670211,783618882,1020986190,1020986201,1020986202,1020996659,1020996665,1020996666,1020996668,1228606771,
    8038239,539618555,539618556,45762751,721761330,721761331,728956523,728956524,
    172409707,670842907,670842918,670842921,985383986,985383990,985383991,985383992,985383998,
  ].map(id=>'way/'+id));
  if(crossing)covered.add(crossing.id);
  return covered;
}
