import * as T from 'three';
import type { Batch } from './architecture';
import type { Point2 } from './precinctGeometry';

export const landing=.025;
type Level=number|((x:number,z:number)=>number);
const depth=.65;
const at=(level:Level,p:Point2)=>typeof level==='number'?level:level(p[0],p[1]);

/** Interpolate between two transverse joints, including skew abutments. */
export function slope(a:Point2,b:Point2,start:number,c:Point2,d:Point2,end:number){
  const distance=(x:number,z:number,p:Point2,q:Point2)=>
    Math.abs((x-p[0])*(q[1]-p[1])-(z-p[1])*(q[0]-p[0]))/Math.hypot(q[0]-p[0],q[1]-p[1]);
  return (x:number,z:number)=>{
    const u=distance(x,z,a,b),v=distance(x,z,c,d);
    return start+(end-start)*u/Math.max(.001,u+v);
  };
}

export function guard(b:Batch,a:Point2,c:Point2,ha:number,hc:number,endPost=true){
  const dx=c[0]-a[0],dz=c[1]-a[1],span=Math.hypot(dx,dz);
  if(span<.02)return;
  for(const h of [.55,1.08]){
    b.rod([a[0],ha+h,a[1]],[c[0],hc+h,c[1]],.055,'#536b74');
  }
  b.rod([a[0],ha-.16,a[1]],[c[0],hc-.16,c[1]],.09,'#667b78');
  const n=Math.ceil(span/2.4);
  for(let i=0;i<n+Number(endPost);i++){
    const t=i/n;
    b.box(a[0]+dx*t,ha+(hc-ha)*t+.53,a[1]+dz*t,.085,1.06,.085,'#536b74');
  }
}

export function pier(b:Batch,x:number,z:number,top:number,width=1.05){
  // Sink through the lowest terrain finish and seat the cap inside the slab.
  const h=top-depth+.16;
  if(h<.25)return;
  b.box(x,h/2-.16,z,width,h,width,'#929f98');
  b.box(x,top-depth-.09,z,width+.32,.36,width+.32,'#667b78');
}

/** One span per grade. An opening is the edge from ring[i] to ring[i+1].
 * Subdivide at changes of slope so a triangulated face cannot shortcut a crest. */
export function deck(b:Batch,ring:Point2[],level:Level,open:number[],supports:Point2[]=[],color='#d7d4c5'){
  const shape=new T.Shape(ring.map(([x,z])=>new T.Vector2(x,-z)));
  const slab=new T.ExtrudeGeometry(shape,{depth,bevelEnabled:false});
  slab.rotateX(-Math.PI/2);
  const p=slab.attributes.position;
  for(let i=0;i<p.count;i++)p.setY(i,p.getY(i)+at(level,[p.getX(i),p.getZ(i)])-depth);
  slab.computeVertexNormals();
  ring.forEach((a,i)=>{
    const c=ring[(i+1)%ring.length];
    if(!open.includes(i))guard(b,a,c,at(level,a),at(level,c),open.includes((i+1)%ring.length));
  });
  // On a skew ramp, interpolation inside a triangulated face differs from
  // the edge profile. Seat each cap on the actual (non-indexed) deck mesh.
  if(supports.length){
    const ray=new T.Ray(),a=new T.Vector3(),c=new T.Vector3(),d=new T.Vector3(),hit=new T.Vector3();
    ray.direction.set(0,-1,0);
    for(const [x,z] of supports){
      ray.origin.set(x,100,z);
      for(let i=0;i<p.count;i+=3){
        if(ray.intersectTriangle(a.fromBufferAttribute(p,i),c.fromBufferAttribute(p,i+1),d.fromBufferAttribute(p,i+2),true,hit)){
          pier(b,x,z,hit.y);
          break;
        }
      }
    }
  }
  b.add(slab,color);
}

/** A straight flight between mapped landings. The treads sit on a sloped waist. */
export function stairs(b:Batch,foot:Point2,a:Point2,c:Point2,y:number){
  // Use the actual opening as the top tread. Project the mapped foot onto
  // its perpendicular so the flight and both rails meet the landing exactly.
  const width=Math.hypot(c[0]-a[0],c[1]-a[1]),x=(a[0]+c[0])/2,z=(a[1]+c[1])/2;
  const nx=(c[1]-a[1])/width,nz=(a[0]-c[0])/width;
  const distance=(x-foot[0])*nx+(z-foot[1])*nz,dx=nx*distance,dz=nz*distance;
  const n=Math.ceil((y-landing)/.175),run=Math.abs(distance)/n,rise=(y-landing)/n;
  const ring=[[a[0]-dx,a[1]-dz],[c[0]-dx,c[1]-dz],c,a];
  deck(b,ring,slope(ring[0],ring[1],landing,ring[2],ring[3],y),[0,2]);
  for(let i=0;i<n;i++){
    const t=(i+.5)/n;
    b.box(x-dx*(1-t),landing+rise*(i+.5),z-dz*(1-t),width,rise,run,'#d7d4c5',Math.atan2(dx,dz));
  }
}
