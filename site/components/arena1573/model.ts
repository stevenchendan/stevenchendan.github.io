import {pavilionEnvelope} from './RodLaverPavilion';
import {mcaRow,mcaLowerRows} from './mcaProfile';
import {forkBridgeId,forkBridgeParts,currentForkBridgeRing,tennisBridgeId,tennisBridgeParts} from './forkBridge';
import { bridgeSections } from './bridge';
import { grandSlamOval } from './GrandSlamOval';
import { festivalStructures } from './FestivalStructures';
import { outerCourtStands } from './OuterCourtStands';
import { SEATING_LIFT } from './dimensions';
import { seatedCrowd } from './seatedCrowd';
import * as T from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { riverRing, courtFrame, pathIntervals, pointInRing, outsideRingIntervals } from './precinctGeometry';
import { facade, supportBuilding } from './architecture';
import { ArenaRoof, copperRoofHeight, rodLaverAnnexes } from './roofs';
import { rodLaverBowl } from './RodLaverBowl';
import { courtMaterial, precinctMaterial } from './materials';
import { courtElevation } from './courtPlacements';
import { buildingVenue, courtVenue } from './venueVisibility';
import { arenaEntryFacilities, eventFacilities } from './EventFacilities';
import { routeFinish } from './eventLayout';
import { EVENT_CONCOURSE, GROUND, GroundSurfaces } from './ground';
import {arenaEntries,carveEntries,entrance} from './arenaAccess';
import {insidePassage,passage} from './bowlAccess';
import {showCourtEnvelope} from './showCourtEnvelope';

// The structure and the luminous heads must share the same map positions.
export const mcgTowers=[16,76,134,193,254,313].map(degrees=>{
  const a=degrees*Math.PI/180,x=546+155*Math.cos(a),z=-173-145*Math.sin(a);
  return {x,z,yaw:Math.atan2(546-x,-173-z)};
});

export interface ContextData {
  buildings: { id: string; name?: string; ring: number[][]; height: number; base: number; roof: string; structureType?:string }[];
  features: { id: string; name: string; kind: string; width: number; surface?:string; layer?:number; highway?:string; points: number[][] }[];
}

// All dimensions are metres. Court geometry is regulation sized; architecture
// is a visual reconstruction, not a surveyed or as-built model.
const palette = { concrete: '#b3b8b9', edge: '#d8dcd5', steel: '#76838a', dark: '#183b46', blue: '#1665ae', outer: '#338cc1', white: '#fcfcf4' };
class Builder {
  group = new T.Group();
  batches = new Map<string, T.BufferGeometry[]>();
  add(geometry: T.BufferGeometry, color: string) {
    // Extruded shapes are non-indexed; boxes and cylinders are indexed.
    // Normalize before batching so an entire material group is not dropped.
    if (!geometry.index) geometry.setIndex(Array.from({length:geometry.getAttribute('position').count},(_,i)=>i));
    const list = this.batches.get(color) || [];
    list.push(geometry); this.batches.set(color, list);
  }
  box(x: number, y: number, z: number, w: number, h: number, d: number, color: string, rotation = 0) {
    const g = new T.BoxGeometry(w,h,d); g.rotateY(rotation); g.translate(x,y,z); this.add(g,color);
  }
  rod(a: number[], b: number[], radius = .04, color = palette.steel) {
    const start = new T.Vector3(...a), end = new T.Vector3(...b), delta = end.clone().sub(start);
    const g = new T.CylinderGeometry(radius,radius,delta.length(),6);
    g.applyQuaternion(new T.Quaternion().setFromUnitVectors(new T.Vector3(0,1,0),delta.normalize()));
    g.translate(...start.add(end).multiplyScalar(.5).toArray()); this.add(g,color);
  }
  finish() {
    this.batches.forEach((geometries,color) => {
      const merged = mergeGeometries(geometries);
      if (merged) {
        const material = color === palette.blue || color === palette.outer ? courtMaterial(color,merged,color===palette.blue) : precinctMaterial(color,merged);
        if (color === '#a86b49' || color === '#be8059') material.side = T.DoubleSide;
        const mesh = new T.Mesh(merged,material);
        mesh.castShadow = true; mesh.receiveShadow = true; this.group.add(mesh);
      }
      geometries.forEach(g=>g.dispose());
    });
    this.batches.clear(); return this.group;
  }
}

function roundedPath(w: number, d: number, r: number) {
  const p = new T.Shape();
  p.moveTo(-w+r,-d); p.lineTo(w-r,-d); p.absarc(w-r,-d+r,r,-Math.PI/2,0,false);
  p.lineTo(w,d-r); p.absarc(w-r,d-r,r,0,Math.PI/2,false);
  p.lineTo(-w+r,d); p.absarc(-w+r,d-r,r,Math.PI/2,Math.PI,false);
  p.lineTo(-w,-d+r); p.absarc(-w+r,-d+r,r,Math.PI,Math.PI*1.5,false);
  return p;
}
function ring(b: Builder, inner: number, outer: number, bottom: number, height: number, color: string) {
  const s = roundedPath(10.8+outer,19.5+outer,2.8+outer);
  const hole = roundedPath(10.8+inner,19.5+inner,2.8+inner);
  s.holes.push(new T.Path(hole.getPoints(12).reverse()));
  const g = new T.ExtrudeGeometry(s,{depth:height,bevelEnabled:false,curveSegments:10});
  g.rotateX(-Math.PI/2); g.translate(0,bottom,0); b.add(g,color);
}
function label(text: string, w: number, h: number, color = '#eff5ed', background: string | null = '#163945') {
  const canvas = document.createElement('canvas'); canvas.width = 1024; canvas.height = 128;
  const ctx = canvas.getContext('2d')!;
  if(background){ctx.fillStyle = background; ctx.fillRect(0,0,1024,128);}
  ctx.fillStyle=color;ctx.textAlign='center';ctx.textBaseline='middle';ctx.font='600 65px Arial';ctx.fillText(text,512,69);
  const texture = new T.CanvasTexture(canvas);texture.colorSpace = T.SRGBColorSpace;texture.anisotropy=8;
  return new T.Mesh(new T.PlaneGeometry(w,h),new T.MeshStandardMaterial({map:texture,roughness:.8,side:T.DoubleSide,transparent:!background,depthWrite:!!background}));
}
const netTop=(x:number)=>1.03+.156*(x/6.4)**2;
/** Filter the net squares over each pixel, so the mesh stays transparent and
 * flicker-free as the view moves from the seat to the entire precinct. */
function distantNet(){
  const pos:number[]=[],uv:number[]=[],indices:number[]=[];
  for(let i=0;i<=24;i++){
    const x=-6.4+12.8*i/24,high=netTop(x)-.048;
    pos.push(x,.15,0,x,high,0);uv.push(x/.045,0,x/.045,(high-.15)/.045);
    if(i<24){const n=i*2;indices.push(n,n+1,n+2,n+1,n+3,n+2);}
  }
  const g=new T.BufferGeometry();g.setAttribute('position',new T.Float32BufferAttribute(pos,3));
  g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));g.setIndex(indices);
  const material=new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    vertexShader:`varying vec2 cell;
      void main(){cell=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}`,
    fragmentShader:`varying vec2 cell;
      vec2 threadIntegral(vec2 p){return floor(p)*.073+clamp(fract(p),0.0,.073);}
      void main(){
        vec2 pixel=max(fwidth(cell),vec2(.0001));
        vec2 thread=clamp((threadIntegral(cell+pixel*.5)-threadIntegral(cell-pixel*.5))/pixel,0.0,1.0);
        float coverage=1.0-(1.0-thread.x)*(1.0-thread.y);
        gl_FragColor=vec4(.022,.032,.034,coverage*.94);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
  const net=new T.Mesh(g,material);net.name='court-net-mesh';return net;
}
function court(b: Builder, x=0,z=0,rotation=0, detailed=true, footprint?:number[][], clay=false, elevation=0, rodLaver=false) {
  const cb = new Builder();
  const outer=clay?'#bb7250':'#397fac', blue=clay?'#bd6845':'#236598';
  if(rodLaver){
    const runoff=new T.ShapeGeometry(roundedPath(13.15,21.55,6.8),18);
    runoff.rotateX(-Math.PI/2);runoff.translate(0,.095,0);cb.add(runoff,palette.outer);
  }else if(footprint){
    const c=Math.cos(rotation),s=Math.sin(rotation);
    const apron=new T.Shape(footprint.map(p=>{const dx=p[0]-x,dz=p[1]-z;return new T.Vector2(dx*c-dz*s,-(dx*s+dz*c));}));
    const surface=new T.ShapeGeometry(apron);surface.rotateX(-Math.PI/2);surface.translate(0,.095,0);cb.add(surface,outer);
  }else cb.box(0,.035,0,21.2,.12,38.3,palette.outer);
  cb.box(0,.105,0,10.97,.02,23.77,detailed ? palette.blue : blue);
  const line=(x:number,z:number,w:number,d:number)=>cb.box(x,.122,z,w,.015,d,palette.white);
  if(!detailed){
    [-5.485,-4.115,4.115,5.485].forEach(x=>line(x,0,.05,23.77));
    [-11.885,11.885].forEach(z=>{line(0,z,10.97,.065);line(0,z-Math.sign(z)*.15,.05,.3);});
    [-6.4,6.4].forEach(z=>line(0,z,8.23,.05)); line(0,0,.05,12.8);
  }
  [-6.4,6.4].forEach(x=>cb.rod([x,.1,0],[x,1.22,0],.055,palette.dark));
  // Fine net lattice with a visibly lower centre strap.
  if(detailed){
    for(let i=0;i<=160;i++) {
      const x=-6.4+i*.08;
      cb.rod([x,.17,0],[x,netTop(x),0],.006,'#293a3b');
    }
    for(let section=0;section<16;section++){
      const a=-6.4+section*.8, c=a+.8;
      for(let row=1;row<14;row++){
        const y=(x:number)=>.17+(netTop(x)-.17)*row/14;
        cb.rod([a,y(a),0],[c,y(c),0],.005,'#293a3b');
      }
    }
  }
  for(let i=0;i<16;i++){
    const a=-6.4+i*.8,c=a+.8,tape=new T.BoxGeometry(.8,.052,.024);
    tape.rotateZ(Math.atan2(netTop(c)-netTop(a),.8));tape.translate((a+c)/2,(netTop(a)+netTop(c))/2-.026,0);cb.add(tape,palette.white);
  }
  cb.box(0,.57,.016,.045,.91,.025,palette.white);
  const g=cb.finish();g.position.set(x,elevation,z);g.rotation.y=rotation;
  if(!detailed)g.add(distantNet());
  if(detailed&&!rodLaver){
    [-1,1].forEach(s=>{
      const text=label('M E L B O U R N E',6.7,.8,palette.white,null);text.rotation.x=-Math.PI/2;text.rotation.z=s<0?0:Math.PI;text.position.set(0,.105,s*16);g.add(text);
    });
  }
  b.group.add(g);
}

// A continuous pan and backrest. The outer edges curl forward and the profile
// narrows toward the shoulder. Large bowls use a coarser version of the mould.
function mouldedSeatGeometry(close:boolean) {
  const profile = close
    ? [[-.22,.035,.18],[-.19,.055,.213],[-.04,0,.215],[.13,.02,.21],[.185,.10,.21],[.20,.27,.21],[.235,.405,.19],[.24,.426,.165]]
    : [[-.22,.036,.19],[-.035,0,.215],[.16,.04,.21],[.235,.405,.18]];
  const cols=close?5:3,vertices:number[]=[],indices:number[]=[];
  profile.forEach(([z,y,width],row)=>{
    for(let col=0;col<cols;col++){
      const u=2*col/(cols-1)-1,edge=u*u;
      vertices.push(u*width,y+(y<.1?.025*edge:0),z-(y>=.1?.045*edge:0));
      const n=row*cols+col;
      if(row>0&&col>0)indices.push(n-cols-1,n-1,n-cols,n-cols,n-1,n);
    }
  });
  const seat=new T.BufferGeometry();
  seat.setAttribute('position',new T.Float32BufferAttribute(vertices,3));
  seat.setIndex(indices);seat.computeVertexNormals();return seat;
}

function addSeatMounts(group:T.Group,chairs:T.InstancedMesh){
  const pedestal=new T.BoxGeometry(.16,.42,.15);
  pedestal.translate(0,-.20,.025);
  const mounts=new T.InstancedMesh(pedestal,new T.MeshStandardMaterial({color:'#45565c',roughness:.84}),chairs.count);
  mounts.instanceMatrix=chairs.instanceMatrix;mounts.receiveShadow=true;group.add(mounts);
}

// A real interior surface and stepped bowl beneath each open roof, so terrain
// colours and pedestrian paths cannot read as the arena floor.
function arenaBowl(b:Builder,x:number,z:number,w:number,d:number,onlySeats=false,rows=22,drawCourt=true,spectators?:T.Group){
  const passages=b.group.userData.venue==='mca'?[
    {name:'Player entry',x:x+13,z:z-10,yaw:-Math.PI/2,width:3,height:2.8,depth:15},
    ...[-1,1].flatMap(side=>[-12,12].map(dz=>({name:'Concourse passage',x:x+side*26.06,z:z+dz,yaw:-side*Math.PI/2,width:2.8,height:2.6,base:6.59,depth:7}))),
  ]:[];
  const seatPositions:{x:number;y:number;z:number;angle:number}[]=[];
  const indoor=['john','mca','rla'].includes(b.group.userData.venue);
  if(!onlySeats){const floor=new T.ShapeGeometry(roundedPath(w,d,12));floor.rotateX(-Math.PI/2);floor.translate(x,.06,z);b.add(floor,'#394f5b');}
  for(let row=0;row<rows;row++){
    const t=row/rows,u=(row+1)/rows;
    const m=b.group.userData.venue==='mca'?mcaRow(row):null;
    const innerW=m?.innerWidth??13+(w-13)*t,innerD=m?.innerDepth??22+(d-22)*t;
    const outerW=m?innerW+m.run:13+(w-13)*u,outerD=m?innerD+m.depthRun:22+(d-22)*u;
    const innerR=m?.radius??3+8*t,outerR=m?innerR+m.run*8/19:3+8*u;
    const rise=m?.rise??.57,top=m?.top??.83+row*.57;
    const shape=roundedPath(outerW,outerD,outerR);
    shape.holes.push(new T.Path(roundedPath(innerW,innerD,innerR).getPoints(12).reverse()));
    const tier=new T.ExtrudeGeometry(shape,{depth:rise,bevelEnabled:false,curveSegments:12});
    if(!onlySeats){tier.rotateX(-Math.PI/2);tier.translate(x,top-rise,z);b.add(tier,'#77888f');}else tier.dispose();
    const path=roundedPath((innerW+outerW)/2,(innerD+outerD)/2,m?(innerR+outerR)/2:outerR),count=Math.floor(path.getLength()/.57);
    if(m&&row===mcaLowerRows){
      const lower=mcaRow(row-1),edge=roundedPath(innerW,innerD,innerR);
      const landing=roundedPath(innerW+.10,innerD+.10,innerR);
      landing.holes.push(new T.Path(roundedPath(lower.innerWidth+lower.run,lower.innerDepth+lower.depthRun,lower.radius+lower.run*8/19).getPoints(12).reverse()));
      const deck=new T.ExtrudeGeometry(landing,{depth:.23,bevelEnabled:false,curveSegments:12});
      deck.rotateX(-Math.PI/2);deck.translate(x,lower.top-.23,z);b.add(deck,'#b8bfbe');
      // The face below the first upper row encloses the change in level.
      const lip=roundedPath(innerW+.12,innerD+.12,innerR);
      lip.holes.push(new T.Path(edge.getPoints(12).reverse()));
      const face=new T.ExtrudeGeometry(lip,{depth:top-lower.top,bevelEnabled:false,curveSegments:12});
      face.rotateX(-Math.PI/2);face.translate(x,lower.top,z);b.add(face,'#394f5b');
      for(let i=0;i<128;i++){
        if(i%8===0)continue;
        const a=edge.getPointAt(i/128),c=edge.getPointAt((i+1)/128);
        b.rod([x+a.x,top+.73,z-a.y],[x+c.x,top+.73,z-c.y],.035,'#829097');
        b.rod([x+a.x,top,z-a.y],[x+a.x,top+.73,z-a.y],.03,'#829097');
      }
    }
    if(indoor){
      const width=Math.min(1.35,path.getLength()*.073/16);
      for(let section=0;section<16;section++){
        const f=(section+.04)/16,p=path.getPointAt(f),outer=shape.getPointAt(f),v=path.getTangentAt(f);
        const angle=Math.atan2(v.y,v.x),depth=outer.distanceTo(p);
        const px=x+p.x,pz=z-p.y;
        // The aisle climbs two shallow treads for each seating tier.
        b.box(px,top+.012,pz,width,.024,2*depth,'#b8bfbe',angle);
        b.box(x+(p.x+outer.x)/2,top+.15,z-(p.y+outer.y)/2,width,.3,depth,'#cbd0cb',angle);
        if(row%4===1&&section%2===0){
          b.rod([px,top,pz],[px,top+.89,pz],.032,'#8f9ca0');
          b.rod([px,top+.89,pz],[x+outer.x,top+1.16,z-outer.y],.038,'#b1bcbd');
        }
        if(row===rows-1&&section%2===1){
          // The rear concourse doors sit behind each alternate aisle.
          const ox=x+outer.x+v.y*.7,oz=z-outer.y+v.x*.7;
          b.box(ox,top+1.38,oz,2.4,2.75,.22,'#30444e',angle);
          b.box(ox,top+2.8,oz,2.8,.19,1.1,'#b7c2c0',angle);
          for(const side of [-1,1])b.box(ox+v.x*side*1.25,top+1.38,oz-v.y*side*1.25,.14,2.76,.45,'#8d9da1',angle);
        }
      }
    }
    for(let i=0;i<count;i++){
      const f=i/count;if((f*16)%1<.08)continue;
      const p=path.getPointAt(f),v=path.getTangentAt(f);
      if(passages.some(e=>insidePassage(x+p.x,top+.42,z-p.y,e)))continue;
      seatPositions.push({x:x+p.x,y:onlySeats?1.4+row*.48:top+.42,z:z-p.y,angle:Math.atan2(v.y,v.x)});
    }
  }
  carveEntries(b,passages);for(const e of passages)passage(b,e);
  const seat=mouldedSeatGeometry(false),mesh=new T.InstancedMesh(seat,new T.MeshStandardMaterial({roughness:.66,side:T.DoubleSide}),seatPositions.length),o=new T.Object3D();
  const shades=(b.group.userData.venue==='john'?['#5e839d','#648aa2','#7194a7']:['#4286b0','#4e90b7','#609bbd']).map(color=>new T.Color(color));
  seatPositions.forEach((p,i)=>{o.position.set(p.x,p.y,p.z);o.rotation.y=p.angle;o.updateMatrix();mesh.setMatrixAt(i,o.matrix);mesh.setColorAt(i,shades[i%17===0?2:i%5===0?1:0]);});
  mesh.name='arena-bowl-seats';mesh.castShadow=true;mesh.receiveShadow=true;b.group.add(mesh);
  if(!onlySeats) addSeatMounts(b.group,mesh);
  if(spectators) spectators.add(seatedCrowd(seatPositions,b.group.userData.venue==='john'?.87:indoor?.73:.59));
  if(!onlySeats&&drawCourt)court(b,x,z,0,false);
}

export function buildArena() {
  const b = new Builder();
  court(b);
  const stand = new Builder();
  ring(b,0,10.9,.1,SEATING_LIFT,palette.concrete);
  const seats: {x:number;y:number;z:number;angle:number}[]=[];
  for(let row=0;row<12;row++) {
    const offset = row*.79;
    ring(stand,offset,offset+.79,.1,.5+row*.43,palette.concrete);
    ring(stand,offset,offset+.055,.61+row*.43,.025,palette.edge);
    const path=roundedPath(11.2+offset,19.9+offset,3.2+offset);
    const length=path.getLength(), count=Math.floor(length/.52);
    for(let i=0;i<count;i++){
      const t=i/count, p=path.getPointAt(t), tangent=path.getTangentAt(t);
      // Twelve radial aisles retained through every seating tier.
      if ((t*12)%1 < .105 || (t*12)%1 > .94) continue;
      seats.push({x:p.x,y:1.02+row*.43,z:-p.y,angle:Math.atan2(tangent.y,tangent.x)});
    }
  }
  ring(stand,9.48,10.9,.1,5.24,palette.concrete);
  ring(stand,10.7,10.94,5.34,.75,palette.edge);
  // Cast-panel joints, recessed entrance faces and the upper fascia give the
  // outside of the raised bowl a readable scale from the concourse.
  const perimeter=roundedPath(21.75,30.45,13.75);
  const bays=Math.round(perimeter.getLength()/2.65);
  for(let i=0;i<bays;i++){
    const p=perimeter.getPointAt(i/bays),v=perimeter.getTangentAt(i/bays);
    const angle=Math.atan2(v.y,v.x);
    b.box(p.x,3.5,-p.y,.055,6.7,.08,'#94a1a3',angle);
  }
  ring(b,10.9,11.02,6.78,.22,'#778b94');
  // Tall court-facing retaining wall visible in the supplied four photographs.
  // Continuous rounded corners replace the previous low, disconnected boards.
  ring(b,-.32,.02,.1,2.22,palette.edge);
  ring(b,-.34,.025,1.77,.65,palette.dark);
  [-1,1].forEach(s=>{
    b.box(s*10.43,2.095,0,.08,.65,29,palette.dark);
    b.box(0,2.095,s*19.13,15.4,.65,.08,palette.dark);
    const name=label('1573 ARENA',7.4,.52);name.position.set(0,2.08,s*19.075);if(s>0)name.rotation.y=Math.PI;b.group.add(name);
    for(let z=-10;z<=10;z+=10){const ad=label(z===0?'MELBOURNE':'AO   /   1573',6,.5);ad.position.set(s*10.375,2.08,z);ad.rotation.y=-s*Math.PI/2;b.group.add(ad);}
  });
  // Radial stair handrails and guardrails around the outer concourse.
  for(let section=0;section<12;section++) {
    const t=(section+.015)/12;
    const lo=roundedPath(11.05,19.75,3.05).getPointAt(t), hi=roundedPath(20.65,29.35,12.65).getPointAt(t);
    // Half-height treads make the aisles climb in smaller steps than seat tiers.
    for(let row=0;row<11;row++){
      const offset=row*.79+.59;
      const path=roundedPath(11.05+offset,19.75+offset,3.05+offset);
      const p=path.getPointAt(t),tangent=path.getTangentAt(t);
      stand.box(p.x,.7075+row*.43,-p.y,.85,.215,.395,palette.edge,Math.atan2(tangent.y,tangent.x));
    }
    stand.rod([lo.x,1.6,-lo.y],[hi.x,6.5,-hi.y],.043);
    for(let j=0;j<=4;j++){const k=j/4;stand.rod([T.MathUtils.lerp(lo.x,hi.x,k),.65+k*4.9,-T.MathUtils.lerp(lo.y,hi.y,k)],[T.MathUtils.lerp(lo.x,hi.x,k),1.6+k*4.9,-T.MathUtils.lerp(lo.y,hi.y,k)],.035);}
  }
  const rail=roundedPath(21.55,30.25,13.55).getPoints(60);
  rail.forEach((p,i)=>{if(i) stand.rod([rail[i-1].x,6.8,-rail[i-1].y],[p.x,6.8,-p.y],.04);if(i%3===0)stand.rod([p.x,6,-p.y],[p.x,6.8,-p.y],.035);});
  // Lightweight shade hoods at the back of the stands.
  for(const s of [-1,1])for(const z of [-19,-9,3,15]){
    stand.box(s*20,6.8,z,3.3,.16,5.3,'#ece9dd');
    for(const end of [-2.3,2.3]) {
      stand.rod([s*21.15,5.35,z+end],[s*21.15,6.75,z+end],.065);
      stand.rod([s*21.15,5.85,z+end],[s*18.65,6.68,z+end],.045);
    }
  }
  for(const s of [-1,1])for(const x of [-6,3])stand.box(x,6.8,s*29.4,6.5,.18,3,'#ece9dd');
  // Six floodlight masts with cross bracing and individually modelled luminaires.
  const lamps = new T.Group();
  for(const x of [-22.7,22.7])for(const z of [-23,0,23]) {
    b.rod([x,.1,z],[x,19.5,z],.14,'#737d7e');
    b.rod([x-1.7,19.2,z],[x+1.7,19.2,z],.09);
    b.rod([x,17.7,z],[x+1.65,19.2,z],.06);b.rod([x,17.7,z],[x-1.65,19.2,z],.06);
    for(let i=0;i<4;i++){
      b.box(x-1.35+i*.9,19.2,z,.63,.36,.5,'#384449');
      const light = new T.Mesh(new T.BoxGeometry(.52,.07,.42),new T.MeshStandardMaterial({color:'#fff4cf',emissive:'#ffe4a5',emissiveIntensity:.1}));light.position.set(x-1.35+i*.9,18.98,z);lamps.add(light);
    }
  }
  b.group.add(lamps);
  // Umpire chair and access ladder, player benches, umbrellas, bins, camera.
  for(const z of [-.55,.55]){
    b.rod([-8.8,.1,z],[-9.1,2.25,z],.035);b.rod([-9.8,.1,z],[-9.45,2.25,z],.035);
  }
  b.box(-9.24,2.2,0,.72,.14,1.25,palette.dark);b.box(-9.57,2.65,0,.13,.8,1.25,palette.dark);
  for(let y=.35;y<2.1;y+=.3)b.rod([-9.7,y,-.5],[-9.7,y,.5],.035);
  for(const z of [-7,7]){
    b.box(-8.4,.52,z,.72,.14,2.7,palette.white);b.box(-8.75,.9,z,.1,.65,2.7,palette.white);
    [-1,1].forEach(s=>b.box(-8.4,.28,z+s,.45,.5,.15,palette.steel));
    b.rod([-9.2,.1,z],[-9.2,3.3,z],.045,palette.white);
    const umbrella=new T.ConeGeometry(1.9,.58,8);umbrella.translate(-9.2,3.25,z);b.add(umbrella,'#ecdfc2');
    b.box(-9.2,.45,z+2, .65,.7,.65,palette.dark);
  }
  const scoreboard = label('1573     •     MELBOURNE PARK',10.5,1.4,'#c8f586','#122d37');scoreboard.position.set(0,7.7,-29.7);stand.group.add(scoreboard);
  stand.box(0,7.7,-29.86,10.8,1.65,.3,palette.dark);
  stand.rod([-4,5.3,-29.8],[-4,8.5,-29.8],.09);stand.rod([4,5.3,-29.8],[4,8.5,-29.8],.09);

  const seatGeometry=mouldedSeatGeometry(true);
  const seatMesh=new T.InstancedMesh(seatGeometry,new T.MeshStandardMaterial({roughness:.58,side:T.DoubleSide}),seats.length);
  const dummy=new T.Object3D();
  seats.forEach((s,i)=>{dummy.position.set(s.x,s.y,s.z);dummy.rotation.set(0,s.angle,0);dummy.updateMatrix();seatMesh.setMatrixAt(i,dummy.matrix);seatMesh.setColorAt(i,new T.Color(i%13===0?'#86b3d3':i%5===0?'#649fc8':'#5895c4'));});
  seatMesh.castShadow=true;seatMesh.receiveShadow=true;stand.group.add(seatMesh);
  addSeatMounts(stand.group,seatMesh);
  const crowd=seatedCrowd(seats);
  crowd.visible=false;stand.group.add(crowd);
  carveEntries(b,arenaEntries['1573']);
  carveEntries(stand,arenaEntries['1573'].map(e=>({...e,base:-SEATING_LIFT})));
  for(const e of arenaEntries['1573'])entrance(b,e);
  stand.finish();stand.group.position.y=SEATING_LIFT;b.group.add(stand.group);
  return {group:b.finish(),lamps,crowd,seats:seats.length};
}

// Offline checks and sunlight baking request the whole model. The viewer builds
// these same groups separately, in the order needed by its active camera.
export function buildContext(data: ContextData, part?:string) {
  const landscape=!part||part==='landscape';
  const wants=(id:string)=>!part||part===id;
  const environment=new Builder();
  let b=environment;
  const venues=new Map<string,Builder>();
  const venue=(id:string)=>{
    let builder=venues.get(id);
    if(!builder){builder=new Builder();builder.group.name=`venue-${id}`;builder.group.userData.venue=id;venues.set(id,builder);}
    return builder;
  };
  const crowds=new Map<Builder,T.Group>();
  const spectatorsFor=(builder:Builder)=>{
    let group=crowds.get(builder);
    if(!group){group=new T.Group();group.name='precinct-spectators';group.visible=false;builder.group.add(group);crowds.set(builder,group);}
    return group;
  };

  const mappedCourts=data.features.filter(f=>f.kind==='court').map(f=>({feature:f,frame:courtFrame(f.points)}));
  const courtExclusions=mappedCourts.map(c=>c.frame);
  const ground=new GroundSurfaces();
  // Continuous terrain replaces the exposed sides of the old thick base slab.
  if(wants('oval'))grandSlamOval(venue('oval'));
  festivalStructures(venue,id=>spectatorsFor(venue(id)),part);
  if(wants('east')){
    venue('east').box(653,2.85,219,111,5.7,46,'#9babae');
    for(let x=600;x<708;x+=6)venue('east').box(x,2.4,242,.35,4.5,.3,'#c1c8c7');
  }
  const roadNodes=new Map<string,number>();
  if(landscape){
    ground.polygon([[-1500,-1500],[1500,-1500],[1500,1500],[-1500,1500]],-.15,'#758268');
    ground.polygon(EVENT_CONCOURSE,GROUND.concourse,'#b8bcb8');
    // Both Yarra shorelines in the same metre grid as the city orthophoto.
    const riverShape=new T.Shape(riverRing.map(([x,z])=>new T.Vector2(x,-z)));
    const riverGeometry=new T.ShapeGeometry(riverShape);riverGeometry.rotateX(-Math.PI/2);riverGeometry.translate(0,-.06,0);
    const river=new T.Mesh(riverGeometry,new T.MeshStandardMaterial({color:'#547d80',roughness:.55,metalness:.03}));river.name='ground-water';river.receiveShadow=true;b.group.add(river);
    const apronRing=(w:number,d:number,r:number)=>roundedPath(w,d,r).getPoints(12).map(p=>[p.x,-p.y]);
    ground.polygon(apronRing(33,41.5,13),GROUND.apron,'#cccac2');
    ground.polygon(apronRing(25,34,14),GROUND.path-.013,'#a4adae',apronRing(24.2,33.2,13.2));
    ground.polygon(apronRing(24.2,33.2,13.2),GROUND.path-.012,'#536066',apronRing(24.05,33.05,13.05));
    for(const feature of data.features){
      if(feature.kind!=='path'||!routeFinish(feature)?.road)continue;
      feature.points.forEach((p,i)=>{
        const key=p.join(','),links=i===0||i===feature.points.length-1?1:2;
        roadNodes.set(key,(roadNodes.get(key)??0)+links);
      });
    }
  }
  for(const f of data.features){
    if(!landscape && f.kind!=='court')continue;
    b=environment;
    if(f.kind==='green'&&f.points.length>3){
      ground.polygon(f.points,GROUND.lawn,'#829078');
    }
    if(f.kind==='rail')for(let i=1;i<f.points.length;i++){
      const a=f.points[i-1],c=f.points[i],dx=c[0]-a[0],dz=c[1]-a[1],len=Math.hypot(dx,dz),angle=Math.atan2(dx,dz);
      b.box((a[0]+c[0])/2,-.01,(a[1]+c[1])/2,2.7,.06,len,'#77736c',angle);
      for(const side of [-1,1]){const nx=dz/len*.72*side,nz=-dx/len*.72*side;b.rod([a[0]+nx,.12,a[1]+nz],[c[0]+nx,.12,c[1]+nz],.055,'#a8abaa');}
      for(let d=0;d<len;d+=2)b.box(a[0]+dx*d/len,.07,a[1]+dz*d/len,2,.08,.18,'#585955',angle);
    }
    if(f.kind==='path'){
      const finish=routeFinish(f);
      if(!finish)continue;
      if(f.name==='Tanderrum Bridge'){
        const sections=bridgeSections(f.points);
        for(let i=1;i<sections.length;i++){
          const a=sections[i-1],c=sections[i],g=new T.BoxGeometry(2,1,2);
          const pos=g.attributes.position;
          for(let j=0;j<pos.count;j++){
            const end=pos.getZ(j)>0?c:a,side=pos.getX(j)*3;
            pos.setXYZ(j,end.x+end.nx*side,end.h+(pos.getY(j)-.5)*.48,end.z+end.nz*side);
          }
          g.computeVertexNormals();b.add(g,'#d7d4c5');
          for(const side of [-2.9,2.9]){
            const ax=a.x+a.nx*side,az=a.z+a.nz*side,cx=c.x+c.nx*side,cz=c.z+c.nz*side;
            for(const rail of [.58,1.1])b.rod([ax,a.h+rail,az],[cx,c.h+rail,cz],.04,'#818984');
            b.rod([ax,a.h,az],[ax,a.h+1.1,az],.04);
            if(i===sections.length-1)b.rod([cx,c.h,cz],[cx,c.h+1.1,cz],.04);
          }
          if(c.h>1.5&&Math.floor(a.station/22)!==Math.floor(c.station/22))
            b.box(c.x,(c.h-.48)/2,c.z,1.1,c.h-.48,1.1,'#aeb2a9');
        }
        continue;
      }
      const width=finish.width;
      const y=finish.road?GROUND.road:finish.color==='#828988'?GROUND.path-.006:GROUND.path;
      let distance=0;
      for(let i=1;i<f.points.length;i++){
        const a=f.points[i-1], c=f.points[i], dx=c[0]-a[0],dz=c[1]-a[1];
        const len=Math.hypot(dx,dz),start=distance;
        distance+=len;
        if(len<.001)continue;
        if(Math.abs((a[0]+c[0])/2)<24&&Math.abs((a[1]+c[1])/2)<33)continue;
        const dry=outsideRingIntervals(a,c,riverRing);
        const clipped=pathIntervals(a,c,courtExclusions,width/2+(finish.road?.4:.15)).flatMap(([lo,hi])=>dry.map(([u,v])=>[Math.max(lo,u),Math.min(hi,v)]).filter(([u,v])=>v-u>1e-5));
        for(const [lo,hi] of clipped){
            const left=[a[0]+dx*lo,a[1]+dz*lo],right=[a[0]+dx*hi,a[1]+dz*hi];
            // All carriageways sit above their kerb bands. Joining streets
            // naturally cut through those bands and leave a continuous junction.
            if(finish.road)ground.strip(left,right,width+.52,y-.009,'#a8aca8',lo<1e-8,hi>1-1e-8);
            ground.strip(left,right,width,y,finish.color,lo<1e-8,hi>1-1e-8);
        }
        if(!finish.arterial)continue;
        const entry=(roadNodes.get(a.join(','))??0)>2?4/len:0;
        const exit=(roadNodes.get(c.join(','))??0)>2?1-4/len:1;
        // Place lamps on the verge, clear of junctions and clipped court edges.
        for(let station=Math.ceil((start+1)/32)*32;station<distance-1;station+=32){
          const t=(station-start)/len;
          if(t<entry||t>exit||!clipped.some(([u,v])=>t>u&&t<v))continue;
          const side=(station/32)%2?1:-1,nx=dz/len*side,nz=-dx/len*side;
          const x=a[0]+dx*t+nx*(width/2+.72),z=a[1]+dz*t+nz*(width/2+.72);
          b.rod([x,0,z],[x,5.3,z],.09,'#687577');
          b.rod([x,4.97,z],[x-nx*1.3,5.5,z-nz*1.3],.065,'#687577');
          b.box(x-nx*1.32,5.48,z-nz*1.32,.65,.13,.29,'#536066',Math.atan2(dx,dz));
          b.box(x-nx*1.32,5.40,z-nz*1.32,.55,.025,.22,'#e4e5dc',Math.atan2(dx,dz));
        }
        // Carry the dash rhythm around bends and leave intersecting roads clear.
        for(let d=Math.floor(start/9)*9;d<distance;d+=9)for(const [u,v] of clipped){
          const lo=Math.max(u,entry,(d-start)/len),hi=Math.min(v,exit,(d+2.8-start)/len);
          if(hi>lo)ground.strip([a[0]+dx*lo,a[1]+dz*lo],[a[0]+dx*hi,a[1]+dz*hi],.11,GROUND.markings,'#eef0e7');
        }
      }
    }
    if(f.kind==='court'&&f.id!=='way/126844352'){
      const {x,z,rotation,width,depth}=courtFrame(f.points);
      if(x < -260 || x > 910 || z < -310 || z > 330)continue;
      const id=courtVenue(f.id,x);
      if(!wants(id))continue;
      b=venue(id);
      // Landmark interiors are constructed once, with their own floor and bowl.
      if(data.buildings.some(building=>building.name&&pointInRing([x,z],building.ring)))continue;
      if(f.id==='way/126844350'){
        arenaBowl(b,x,z,22,31,false,12,true,spectatorsFor(b));
        showCourtEnvelope(b,x,z,roundedPath);
        continue;
      }
      const elevation=courtElevation(x,f.layer);
      court(b,x,z,rotation,false,f.points,f.surface==='clay',elevation);
      if(f.id!=='way/1239949236')outerCourtStands(b,{x,z,rotation,width,depth},f.name,spectatorsFor(b),elevation);
      if(f.id==='way/1239949236'){
        const floor=new T.ShapeGeometry(roundedPath(12.4,22.1,3));floor.rotateX(-Math.PI/2);floor.translate(x,.075,z);b.add(floor,'#397fac');
        continue;
      }
      const transform=(u:number,v:number,h:number)=>[x+u*Math.cos(rotation)+v*Math.sin(rotation),h+elevation,z-u*Math.sin(rotation)+v*Math.cos(rotation)];
      for(const s of [-1,1]){
        const u=s*(width/2-.25),v=depth/2-3.5;
        b.rod(transform(u,-v,.1),transform(u,-v,2.8),.055);b.rod(transform(u,v,.1),transform(u,v,2.8),.055);
        b.rod(transform(u,-v,2.8),transform(u,v,2.8),.04);
      }
      // Complete perimeter screens and regularly spaced fence posts.
      const fence=new T.BufferGeometry(),vertices:number[]=[];
      for(let i=1;i<f.points.length;i++){
        const a=f.points[i-1],c=f.points[i],len=Math.hypot(c[0]-a[0],c[1]-a[1]);
        for(let t=0;t<1;t+=3/len)b.rod([a[0]+(c[0]-a[0])*t,elevation,a[1]+(c[1]-a[1])*t],[a[0]+(c[0]-a[0])*t,elevation+3,a[1]+(c[1]-a[1])*t],.035,'#394d50');
        vertices.push(a[0],elevation+.15,a[1],c[0],elevation+.15,c[1],c[0],elevation+2.9,c[1],a[0],elevation+.15,a[1],c[0],elevation+2.9,c[1],a[0],elevation+2.9,a[1]);
        b.rod([a[0],elevation+3,a[1]],[c[0],elevation+3,c[1]],.035,'#536469');
      }
      fence.setAttribute('position',new T.Float32BufferAttribute(vertices,3));fence.computeVertexNormals();
      b.group.add(new T.Mesh(fence,new T.MeshStandardMaterial({color:'#31474c',transparent:true,opacity:.23,side:T.DoubleSide,depthWrite:false})));
      for(const side of [-1,1]){const p=transform(side*(width/2+.7),0,0);b.rod(p,[p[0],p[1]+12,p[2]],.08,'#829198');b.box(p[0],p[1]+12,p[2],1.6,.3,.6,'#dae0dc');}
    }
  }
  if(wants('kia')){
    b=venue('kia');
    arenaBowl(b,344.8375,78.58,30,40,true,22,false,spectatorsFor(b));
  }
  data.buildings.forEach(building=>{
    const id=buildingVenue(building);
    if(part && (id??'landscape')!==part)return;
    b=id?venue(id):environment;
    if(building.id==='805343-2-0')return; // Duplicate Olympic Boulevard bridge tier.
    if(building.id.startsWith('806665-')){
      if(building.id!=='806665-1-0')return;
      // AAMI is peripheral context, but its open field must not be a solid slab.
      const cx=654,cz=391,outer=roundedPath(97,103,32),inner=roundedPath(49,70,12);
      const wall=roundedPath(94,100,30);wall.holes.push(new T.Path(roundedPath(81,88,23).getPoints(48).reverse()));
      const shell=new T.ExtrudeGeometry(wall,{depth:15,bevelEnabled:false});shell.rotateX(-Math.PI/2);shell.translate(cx,0,cz);b.add(shell,'#93a8ac');
      const pitch=new T.PlaneGeometry(81,119);pitch.rotateX(-Math.PI/2);pitch.translate(cx,.18,cz);
      const turf=new T.Mesh(pitch,new T.MeshStandardMaterial({color:'#507f50',roughness:.94}));turf.name='ortho-aami';turf.receiveShadow=true;b.group.add(turf);
      // The lower seating banks join the field apron to the shaded canopy.
      const bowlEdge=roundedPath(40.8,60,7),seatVertices:number[]=[],seatColors:number[]=[];
      function seatVertex(p:T.Vector2,q:T.Vector2,t:number,shade:T.Color){
        seatVertices.push(cx+p.x+(q.x-p.x)*t,.45+17*t,cz-p.y-(q.y-p.y)*t);
        seatColors.push(shade.r,shade.g,shade.b);
      }
      const seats=new T.Color(),aisle=new T.Color('#849395');
      for(let i=0;i<128;i++)for(let tier=0;tier<15;tier++){
        const near=bowlEdge.getPointAt(i/128),next=bowlEdge.getPointAt((i+1)/128);
        const far=inner.getPointAt(i/128),end=inner.getPointAt((i+1)/128),lo=tier/15,hi=(tier+1)/15;
        seats.set(tier%2?'#487a72':'#609085');
        const shade=i%9===0?aisle:seats;
        seatVertex(near,far,lo,shade);seatVertex(next,end,lo,shade);seatVertex(near,far,hi,shade);
        seatVertex(next,end,lo,shade);seatVertex(next,end,hi,shade);seatVertex(near,far,hi,shade);
      }
      const bank=new T.BufferGeometry();
      bank.setAttribute('position',new T.Float32BufferAttribute(seatVertices,3));bank.setAttribute('color',new T.Float32BufferAttribute(seatColors,3));bank.computeVertexNormals();
      const seating=new T.Mesh(bank,new T.MeshStandardMaterial({vertexColors:true,roughness:.88,side:T.DoubleSide}));seating.receiveShadow=true;b.group.add(seating);
      const vertices:number[]=[],indices:number[]=[];
      for(let i=0;i<=144;i++)for(let j=0;j<=6;j++){
        const t=i/144,u=j/6,a=inner.getPointAt(t),c=outer.getPointAt(t);
        vertices.push(cx+a.x+(c.x-a.x)*u,18+Math.sin(Math.PI*u)*7+Math.pow(Math.sin(t*Math.PI*12),2)*3,cz-a.y-(c.y-a.y)*u);
        if(i<144&&j<6){const n=i*7+j;indices.push(n,n+7,n+1,n+1,n+7,n+8);}
      }
      const roof=new T.BufferGeometry();roof.setAttribute('position',new T.Float32BufferAttribute(vertices,3));roof.setIndex(indices);roof.computeVertexNormals();
      const canopy=new T.Mesh(roof,new T.MeshStandardMaterial({color:'#e0e4e1',side:T.DoubleSide,roughness:.75}));canopy.name='ortho-aami';canopy.castShadow=true;canopy.receiveShadow=true;b.group.add(canopy);
      return;
    }
    if(building.id.startsWith('819103-')){
      if(building.id!=='819103-1-0')return;
      // Peripheral MCG: preserve the visible oval void rather than a city-data box.
      const ellipse=(w:number,d:number)=>{const s=new T.Shape();s.absellipse(546,173,w,d,0,Math.PI*2,false,0);return s;};
      const shell=ellipse(150,140);shell.holes.push(new T.Path(ellipse(116,108).getPoints(96).reverse()));
      const walls=new T.ExtrudeGeometry(shell,{depth:32,bevelEnabled:false,curveSegments:48});walls.rotateX(-Math.PI/2);b.add(walls,'#8f9da3');
      const roof=ellipse(153,143);roof.holes.push(new T.Path(ellipse(121,113).getPoints(96).reverse()));
      const surface=(geometry:T.BufferGeometry,color:string)=>{
        const mesh=new T.Mesh(geometry,new T.MeshStandardMaterial({color,roughness:.86,side:T.DoubleSide}));
        mesh.name='ortho-mcg';mesh.receiveShadow=true;b.group.add(mesh);
      };
      const cap=new T.ShapeGeometry(roof);cap.rotateX(-Math.PI/2);cap.translate(0,34,0);surface(cap,'#d3d7d3');
      const grass=new T.ShapeGeometry(ellipse(91,81),64);grass.rotateX(-Math.PI/2);grass.translate(0,.1,0);surface(grass,'#64864e');
      const bank:number[]=[];
      for(let i=0;i<128;i++){
        const a=i*Math.PI/64,c=(i+1)*Math.PI/64;
        const p=(t:number,outer:boolean)=>[546+Math.cos(t)*(outer?124:89),outer?31.5:.5,-173-Math.sin(t)*(outer?117:79)];
        bank.push(...p(a,false),...p(c,false),...p(a,true),...p(c,false),...p(c,true),...p(a,true));
      }
      const stands=new T.BufferGeometry();stands.setAttribute('position',new T.Float32BufferAttribute(bank,3));stands.computeVertexNormals();surface(stands,'#85929a');
      for(let i=0;i<96;i++){const a=i*Math.PI/48,x=546+151*Math.cos(a),z=-173-141*Math.sin(a);b.rod([x,1,z],[x,33,z],.25,'#b7c2c6');}
      // The six 75 m masts carry a further ten metres of head frame (MCC).
      for(const {x,z,yaw} of mcgTowers){
        const mast=new T.CylinderGeometry(1,2.1,75,12);mast.translate(x,37.5,z);b.add(mast,'#a9b1b1');
        b.box(x,79.9,z,14.5,9.5,1.2,'#727d80',yaw);
        for(let row=0;row<4;row++)for(let col=0;col<7;col++){
          const u=(col-3)*1.92;
          b.box(x+Math.cos(yaw)*u+Math.sin(yaw)*.7,76.7+row*2.16,z-Math.sin(yaw)*u+Math.cos(yaw)*.7,1.46,1.42,.18,'#ced2c8',yaw);
        }
      }
      return;
    }
    // This footprint is the elevated bridge, rebuilt as an open deck above.
    if(building.id==='810459-2-0')return;
    if(building.structureType==='Bridge'){
      if(building.id===forkBridgeId)building={...building,ring:currentForkBridgeRing(building.ring)};
      // The city data describes the full bridge elevation envelope, not a solid
      // building. Keep open clearance under its deck instead of extruding a wall.
      const top=building.base+building.height,fork=building.id===forkBridgeId,tennis=building.id===tennisBridgeId;
      const parts=fork?forkBridgeParts(building.ring,top):tennis?tennisBridgeParts(building.ring,top):[{ring:building.ring,height:(_x:number,_z:number)=>top}];
      for(const part of parts){
        const deck=new T.Shape(part.ring.map(p=>new T.Vector2(p[0],-p[1])));
        const geometry=new T.ExtrudeGeometry(deck,{depth:.65,bevelEnabled:false});
        geometry.rotateX(-Math.PI/2);
        const pos=geometry.attributes.position;
        for(let i=0;i<pos.count;i++)pos.setY(i,pos.getY(i)+part.height(pos.getX(i),pos.getZ(i))-.65);
        geometry.computeVertexNormals();b.add(geometry,'#b6beb7');
      }
      const xs=building.ring.map(p=>p[0]),zs=building.ring.map(p=>p[1]);
      for(let x=Math.min(...xs)+2;x<Math.max(...xs);x+=12)for(let z=Math.min(...zs)+2;z<Math.max(...zs);z+=24){
        const part=parts.find(p=>pointInRing([x,z],p.ring));
        const h=part?part.height(x,z)-.65:0;
        if(h>.15)b.box(x,h/2,z,1.1,h,1.1,'#929f98');
      }
      let railDistance=0;
      building.ring.forEach((p,i)=>{
        if(!i)return;
        const a=building.ring[i-1],dx=p[0]-a[0],dz=p[1]-a[1],span=Math.hypot(dx,dz);
        if(span<.02)return;
        // Leave both street-level mouths open. The original ring closes across each one.
        if(fork&&(i===97||i===241))return;
        if(tennis&&(i===1||i===25))return;
        const part=tennis?(parts.find(part=>part.ring.some(v=>v[0]===a[0]&&v[1]===a[1])&&part.ring.some(v=>v[0]===p[0]&&v[1]===p[1]))??parts[2]):fork&&i>27&&i<=161?parts[0]:fork&&i>162&&i<=294?parts[1]:parts[parts.length-1];
        const ha=part.height(a[0],a[1]),hp=part.height(p[0],p[1]);
        b.rod([a[0],ha+1.05,a[1]],[p[0],hp+1.05,p[1]],.07,'#667b78');
        if(fork||tennis){
          b.rod([a[0],ha+.55,a[1]],[p[0],hp+.55,p[1]],.055,'#97a6a5');
          b.rod([a[0],ha-.23,a[1]],[p[0],hp-.23,p[1]],.09,'#536b74');
          for(let d=Math.ceil(railDistance/2.2)*2.2;d<railDistance+span;d+=2.2){
            const t=(d-railDistance)/span;b.box(a[0]+dx*t,ha+(hp-ha)*t+.52,a[1]+dz*t,.075,1.04,.075,'#62787e');
          }
          railDistance+=span;
        }
      });
      return;
    }
    if(building.name==='Margaret Court Arena')return;
    if(building.id==='812707-1-0'){
      // COX Eastern Pavilion: a single elevated volume, not a generic solid
      // building covering a second annex. Preserve the surveyed footprint.
      const shape=new T.Shape(building.ring.map(p=>new T.Vector2(p[0],-p[1])));
      for(const y of [5.2,10.8]){
        const slab=new T.ExtrudeGeometry(shape,{depth:.32,bevelEnabled:false});
        slab.rotateX(-Math.PI/2);slab.translate(0,y-.32,0);b.add(slab,y===17?'#d6d9d4':'#aab7b8');
      }
      pavilionEnvelope(b);
      facade(b,[[216,44.15],[216.12,104.92]],5.2,11.5,'#52707d');
      for(const z of [46,60,88,102])b.box(241,2.55,z,.65,5.1,.65,'#a6b1b0');
      // Recessed ticket counter and lobby glazing beneath the upper pavilion.
      for(const z of [49,99]){
        b.box(238,2,z,1,4,12,'#31454d');
        b.box(238.6,1.15,z,.45,.24,10,'#c0c7c0');
      }
      for(const y of [5.2,10.8])for(const z of [55,94]){
        b.box(212.5,y-.15,z,15,.3,6,'#aebbbd');
        b.box(212.5,y+3.3,z,15,.18,6,'#c6d0cd');
        for(const side of [-1,1])b.box(212.5,y+1.6,z+side*3,15,3.2,.1,'#55747f');
      }
      const sign=label('ROD LAVER ARENA',30,1.5,'#dcebe5','#243f48');
      sign.rotation.y=Math.PI/2;sign.position.set(245.2,16.1,74.3);b.group.add(sign);
      return;
    }
    if(building.name==='John Cain Arena'){
      const ring=building.ring.slice(0,-1);
      const cx=ring.reduce((s,p)=>s+p[0],0)/ring.length,cz=ring.reduce((s,p)=>s+p[1],0)/ring.length;
      const outline=new T.Shape(ring.map(p=>new T.Vector2(p[0],-p[1])));
      outline.holes.push(new T.Path(ring.map(p=>new T.Vector2(cx+(p[0]-cx)*.92,-cz-(p[1]-cz)*.92)).reverse()));
      const walls=new T.ExtrudeGeometry(outline,{depth:24,bevelEnabled:false});walls.rotateX(-Math.PI/2);b.add(walls,'#788f98');
      const roof=new T.Shape(ring.map(p=>new T.Vector2(p[0],-p[1])));
      roof.holes.push(new T.Path(roundedPath(33,36,2).getPoints(24).map(p=>new T.Vector2(p.x+cx,p.y-cz)).reverse()));
      const canopy=new T.ExtrudeGeometry(roof,{depth:1.6,bevelEnabled:false});canopy.rotateX(-Math.PI/2);canopy.translate(0,25,0);b.add(canopy,'#cbd1cd');
      for(let i=0;i<ring.length;i++){
        const p=ring[i],q=ring[(i+1)%ring.length],length=Math.hypot(q[0]-p[0],q[1]-p[1]);
        for(let d=0;d<length;d+=5){const t=d/length,x=p[0]+(q[0]-p[0])*t,z=p[1]+(q[1]-p[1])*t;b.rod([x,0,z],[x,25,z],.18,'#d2d6ca');}
      }
      arenaBowl(b,cx,cz,40,48,false,22,true,spectatorsFor(b));
      facade(b,building.ring,1.2,12,'#536b78');
      b.group.add(new ArenaRoof('john',cx,cz,ring,()=>new Builder()));
      for(const x of [cx-36,cx+36]){
        b.rod([x,27,cz-77],[x,27,cz+77],.3,'#a9b8bd');
        for(let z=cz-60;z<cz+65;z+=12)b.rod([x,18,z],[x,27,z],.17,'#d5dcda');
      }
      return;
    }
    if(building.name==='Rod Laver Arena'){
      const shell=roundedPath(55,64,30);shell.holes.push(new T.Path(roundedPath(49,58,26).getPoints(32).reverse()));
      const wall=new T.ExtrudeGeometry(shell,{depth:22,bevelEnabled:false,curveSegments:24});wall.rotateX(-Math.PI/2);wall.translate(154,0,72);b.add(wall,'#8b9799');
      const roofShape=roundedPath(56,65,31);roofShape.holes.push(new T.Path(roundedPath(35,35,3).getPoints(32).reverse()));
      const roof=new T.ExtrudeGeometry(roofShape,{depth:.55,bevelEnabled:false,curveSegments:36});
      roof.rotateX(-Math.PI/2);
      const pos=roof.getAttribute('position');
      for(let i=0;i<pos.count;i++){
        const x=pos.getX(i),z=pos.getZ(i);
        const top=23+5*(1-Math.min(1,Math.max(Math.abs(x)/56,Math.abs(z)/65)));
        pos.setXYZ(i,x+154,top-.55+pos.getY(i),z+72);
      }
      roof.computeVertexNormals();b.add(roof,'#e4e5dc');
      // Suspended soffit panels have a cooler, darker underside than the
      // daylight roof. Their joints and hangers are visible from the seats.
      const soffit=new T.ShapeGeometry(roofShape,36);soffit.rotateX(Math.PI/2);
      const lining=soffit.getAttribute('position');
      const ceiling=(x:number,z:number)=>22.27+5*(1-Math.min(1,Math.max(Math.abs(x)/56,Math.abs(z)/65)));
      for(let i=0;i<lining.count;i++){
        const x=lining.getX(i),z=lining.getZ(i);lining.setXYZ(i,x+154,ceiling(x,z),z+72);
      }
      soffit.computeVertexNormals();b.add(soffit,'#7c8a90');
      const eave=roundedPath(35.15,35.15,3),rim=roundedPath(55.65,64.65,30.8);
      for(let i=0;i<92;i++){
        const a=eave.getPointAt(i/92),c=rim.getPointAt(i/92);
        b.rod([154+a.x,ceiling(a.x,-a.y)-.075,72-a.y],[154+c.x,ceiling(c.x,-c.y)-.075,72-c.y],.072,'#67757c');
      }
      // Keep roof seams on the solid bays rather than stretching across the opening.
      for(let z=-42;z<=42;z+=14){
        b.rod([103,24,72+z],[128,24,72+z],.10,'#bfc5c3');
        b.rod([180,24,72+z],[205,24,72+z],.10,'#bfc5c3');
      }
      const interior=new Builder();
      rodLaverBowl(interior,roundedPath,mouldedSeatGeometry(false));
      court(interior,0,0,0,true,undefined,false,0,true);
      const seating=interior.finish();seating.name='rod-laver-interior';seating.position.set(154,0,72);b.group.add(seating);
      const perimeter=roundedPath(55.15,64.15,30).getPoints(48).map(p=>[p.x+154,72-p.y]);
      facade(b,perimeter,2.2,9);
      b.group.add(new ArenaRoof('rla',154,72,perimeter,()=>new Builder()));
      for(const x of [116,192]){
        b.rod([x,28,2],[x,28,142],.25,'#87999f');
        b.box(x,26.04,72,.94,3.49,120,'#839096');
        for(let dz=-65;dz<=65;dz+=10)b.rod([x,23.25,72+dz*.91],[x,27.85,72+dz],.15,'#9eaaaa');
      }
      for(const [x,z,w,d] of rodLaverAnnexes){
        const height=7;
        const pod=roundedPath(w,d,6),shell=roundedPath(w,d,6);
        shell.holes.push(new T.Path(roundedPath(w-.4,d-.4,5.6).getPoints(24).reverse()));
        const g=new T.ExtrudeGeometry(shell,{depth:height,bevelEnabled:false});g.rotateX(-Math.PI/2);g.translate(x,.2,z);b.add(g,'#bcc8c9');
        facade(b,pod.getPoints(24).map(p=>[x+p.x,z-p.y]),.3,height-1.2);
        const roof=new T.ShapeGeometry(pod);roof.rotateX(-Math.PI/2);roof.translate(x,height+.3,z);b.add(roof,'#e0e3df');

      }
      return;
    }
    supportBuilding(b,building);
  });
  // Clip each roof fold to the OSM footprint, so the copper roof's sawtooth
  // silhouette follows the irregular building without floating geometry.
  const mca=data.buildings.find(building=>building.name==='Margaret Court Arena');
  if(mca&&wants('mca')){
    b=venue('mca');
    const pitch=data.features.find(f=>f.id==='way/1239949234');
    if(pitch){const frame=courtFrame(pitch.points);arenaBowl(b,frame.x,frame.z,32,36,false,22,false,spectatorsFor(b));court(b,frame.x,frame.z,frame.rotation,false,pitch.points);}
    const clip=(polygon:number[][],boundary:number,keepAbove:boolean)=>{
      const result:number[][]=[];
      for(let i=0;i<polygon.length;i++){
        const a=polygon[i],c=polygon[(i+1)%polygon.length];
        const inside=(p:number[])=>keepAbove?p[1]>=boundary:p[1]<=boundary;
        if(inside(a))result.push(a);
        if(inside(a)!==inside(c)){const t=(boundary-a[1])/(c[1]-a[1]);result.push([a[0]+(c[0]-a[0])*t,boundary]);}
      }return result;
    };
    // Separate roof bays and lower perimeter skirts, clipped to the footprint.
    const clipX=(poly:number[][],value:number,above:boolean)=>clip(poly.map(p=>[p[1],p[0]]),value,above).map(p=>[p[1],p[0]]);
    // Populous aerial reference: two pleated leaves parked beyond the baselines.
    // Include aperture edges in the tessellation so no partial bay bridges it.
    const xs=[...new Set([...Array.from({length:35},(_,i)=>5+i*4),38,93])].sort((a,c)=>a-c);
    const zs=[...new Set([...Array.from({length:31},(_,i)=>-50+i*5.5),-22,0,45,67])].sort((a,c)=>a-c);
    for(let zi=0;zi<zs.length-1;zi++)for(let xi=0;xi<xs.length-1;xi++){
      const z=zs[zi],zh=zs[zi+1],xl=xs[xi],xh=xs[xi+1];
      if(xl>=38&&xh<=93&&z>=0&&zh<=45)continue;
      const polygon=clipX(clipX(clip(clip(mca.ring.slice(0,-1),z,true),zh,false),xl,true),xh,false);
      if(polygon.length<3)continue;
      const g=new T.ShapeGeometry(new T.Shape(polygon.map(p=>new T.Vector2(p[0],-p[1]))));g.rotateX(-Math.PI/2);
      const pos=g.getAttribute('position');for(let i=0;i<pos.count;i++)pos.setY(i,copperRoofHeight(pos.getX(i)));g.computeVertexNormals();
      b.add(g,Math.round((xl-5)/4)%2===0?'#a86b49':'#be8059');
      polygon.forEach((p,i)=>{const q=polygon[(i+1)%polygon.length];b.rod([p[0],copperRoofHeight(p[0])+.04,p[1]],[q[0],copperRoofHeight(q[0])+.04,q[1]],.045,'#d3ad89');});
    }
    b.group.add(new ArenaRoof('mca',65.5,22.5,mca.ring,()=>new Builder()));
    for(const x of [38,93]){
      b.box(x,18.8,22.5,.3,.25,89,'#aeb7b3');
      for(const z of [-22,0,45,67])b.box(x,18.2,z,.8,.6,1.2,'#45545b');
    }
    const fasciaParts:T.BufferGeometry[]=[];
    mca.ring.forEach((p,i)=>{
      if(!i)return;const a=mca.ring[i-1],dx=p[0]-a[0],dz=p[1]-a[1],len=Math.hypot(dx,dz),angle=Math.atan2(dx,dz);
      for(let d=0;d<len;d+=1.5){
        const t=d/len,u=Math.min(1,(d+1.5)/len),x=a[0]+dx*t,z=a[1]+dz*t,xx=a[0]+dx*u,zz=a[1]+dz*u;
        const h=copperRoofHeight(x),hh=copperRoofHeight(xx);
        const fascia=new T.BufferGeometry();fascia.setAttribute('position',new T.Float32BufferAttribute([x,10.2,z,xx,10.2,zz,xx,hh,zz,x,10.2,z,xx,hh,zz,x,h,z],3));fascia.computeVertexNormals();
        fasciaParts.push(fascia);
      }
      b.box((p[0]+a[0])/2,5.1,(p[1]+a[1])/2,.24,10.2,len,'#425b62',angle);
      for(let d=0;d<len;d+=2.5){const t=d/len,x=a[0]+dx*t,z=a[1]+dz*t;b.rod([x,0,z],[x,10.4,z],.065,'#bdc3bc');}
      for(const y of [1.1,4.8,8.4,10.3])b.rod([a[0],y,a[1]],[p[0],y,p[1]],.075,'#aeb7b3');
    });
    const fasciaGeometry=mergeGeometries(fasciaParts);fasciaParts.forEach(g=>g.dispose());
    if(fasciaGeometry){const face=new T.Mesh(fasciaGeometry,new T.MeshStandardMaterial({color:'#aa7657',roughness:.8,side:T.DoubleSide}));face.castShadow=true;face.receiveShadow=true;b.group.add(face);}
    for(const z of [-26,-23,20,23])b.box(25.3,5.3,z,.55,10.6,1.25,'#c8c8b9');

  }

  for(const [id,builder] of venues){
    const entries=arenaEntries[id];if(!entries)continue;
    carveEntries(builder,entries);for(const e of entries)entrance(builder,e);
  }
  if(part && !landscape)return venue(part).finish();
  b=environment;
  arenaEntryFacilities(b);
  eventFacilities(environment,ground,data);
  ground.finish(environment.group);
  for(const builder of venues.values())environment.group.add(builder.finish());
  return b.finish();
}

export function disposeModel(group: T.Group) {
  const geometries=new Set<T.BufferGeometry>(),materials=new Set<T.Material>(),textures=new Set<T.Texture>();
  group.traverse(obj=>{
    if(!(obj instanceof T.Mesh))return;
    if(obj instanceof T.InstancedMesh)obj.dispose();
    geometries.add(obj.geometry);
    for(const material of Array.isArray(obj.material)?obj.material:[obj.material]){
      materials.add(material);
      if('map' in material&&material.map instanceof T.Texture&&!material.map.userData.sharedSpectatorAtlas)textures.add(material.map);
      if('envMap' in material&&material.envMap instanceof T.Texture)textures.add(material.envMap);
    }
  });
  geometries.forEach(g=>g.dispose());materials.forEach(m=>m.dispose());textures.forEach(t=>t.dispose());
}


