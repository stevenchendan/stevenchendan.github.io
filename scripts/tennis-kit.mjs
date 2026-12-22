// Tailor the neutral skinned athlete in bind space. Cut the mesh at garment hems
// so jersey, skin and shorts keep distinct edges as joints bend.
import * as T from 'three';
import {mergeVertices} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

const skinTone=new T.Color('#c89779'),jersey=new T.Color('#277b9a'),shorts=new T.Color('#213944');
const trim=new T.Color('#cee3db'),sock=new T.Color('#e4e9e3');
const jerseyPanel=new T.Color('#206980'),shortsPanel=new T.Color('#334954');
const smooth=T.MathUtils.smoothstep;
const key=p=>[p.x,p.y,p.z].map(n=>Math.round(n*1e5)).join('/');

function blend(a,b,t){
  const influence=new Map();
  for(const [v,f] of [[a,1-t],[b,t]])for(let j=0;j<v.joints.length;j++){
    if(!v.weights[j])continue;
    influence.set(v.joints[j],(influence.get(v.joints[j])??0)+v.weights[j]*f);
  }
  const top=[...influence].sort((a,b)=>b[1]-a[1]).slice(0,4),sum=top.reduce((s,v)=>s+v[1],0);
  return {p:a.p.clone().lerp(b.p,t),n:a.n.clone().lerp(b.n,t).normalize(),joints:top.map(v=>v[0]),weights:top.map(v=>v[1]/sum)};
}

function measure(p,axis){
  if(axis==='wrist')return Math.abs(p.x);
  if(axis==='neckline')return p.y-1.439-1.12*p.x*p.x-.19*(.078-p.z);
  if(axis==='raglan')return Math.abs(p.x)-.124-(1.416-p.y)*.73;
  if(axis==='sidePanel')return Math.abs(p.x)-.127-Math.abs(p.z)*.48;
  if(axis==='shortHem')return p.y-.69-.018*smooth(Math.abs(p.x),.145,.216);
  if(axis==='shirtHem')return p.y-.962-.021*smooth(Math.abs(p.x),.10,.175)-.009*smooth(p.z,-.08,.10);
  if(axis==='shortStripe')return Math.abs(p.x)-.154-.055*(.93-p.y)-.41*Math.abs(p.z);
  if(axis==='armhole')return Math.abs(p.x)-.245+.086*smooth(p.y,1.205,1.325)
    +.014*smooth(p.z,-.08,.09)+.021*smooth(p.y,1.32,1.43);
  if(axis==='scoop')return p.y-1.445+.088*smooth(p.z,-.065,.09)*(1-smooth(Math.abs(p.x),.025,.115));
  if(axis==='placket')return Math.abs(p.x)-.011;
  return p[axis];
}
function divide(polygon,axis,level){
  let below=false,above=false;
  for(const v of polygon){below ||= measure(v.p,axis)<level-1e-8;above ||= measure(v.p,axis)>level+1e-8;}
  if(!below||!above)return [polygon];
  const first=[],second=[];
  for(const [i,a] of polygon.entries()){
    const b=polygon[(i+1)%polygon.length],da=measure(a.p,axis)-level,db=measure(b.p,axis)-level;
    if(da<=0)first.push(a);if(da>=0)second.push(a);
    if(da*db<0){const cross=blend(a,b,da/(da-db));first.push(cross);second.push(cross);}
  }
  return [first,second];
}

export function tailorAthlete(mesh,models,dress=false){
  const attr=mesh.geometry.attributes,world=mesh.matrixWorld,local=world.clone().invert();
  const normalToWorld=new T.Matrix3().getNormalMatrix(world),normalToLocal=new T.Matrix3().getNormalMatrix(local);
  const source=[],normals=new Map();
  for(let i=0;i<attr.position.count;i++){
    const p=new T.Vector3().fromBufferAttribute(attr.position,i).applyMatrix4(world);
    const n=new T.Vector3().fromBufferAttribute(attr.normal,i).applyNormalMatrix(normalToWorld);
    const code=key(p);if(!normals.has(code))normals.set(code,new T.Vector3());normals.get(code).add(n);
    source.push({p,n,joints:[0,1,2,3].map(k=>attr.skinIndex.getComponent(i,k)),weights:[0,1,2,3].map(k=>attr.skinWeight.getComponent(i,k))});
  }
  for(const v of source)v.n.copy(normals.get(key(v.p))).normalize();
  const pos=[],normal=[],colors=[],joints=[],weights=[],gripDelta=[];
  const origin=new T.Vector3(),direction=new T.Vector3();
  // A relaxed cut hangs from the shoulder and hip. Low folds gather above
  // each hem, with the outer thigh lifted slightly at the side vent.
  function drape(p,garment){
    const x=p.x,y=p.y;
    if(garment==='shorts'){
      const h=measure(p,'shortHem'),w=measure(p,'shirtHem');
      const easing=smooth(h,0,.007)*smooth(-w,0,.018);
      const flute=.5+.5*Math.cos(88*Math.abs(x)+16*y+7*p.z);
      return easing*(.012+(.016+.008*flute)*(1-smooth(h,.012,.22)));
    }
    const h=measure(p,'shirtHem'),collar=-measure(p,'neckline');
    const easing=smooth(h,0,.009)*smooth(collar,0,.022)*smooth(.34-Math.abs(x),0,.009);
    const front=smooth(Math.abs(p.z),.032,.105);
    const pleat=.5+.5*Math.sin(75*x+12*y+9*p.z);
    const diagonal=.5+.5*Math.cos(115*(h+.31*x)+Math.sin(25*x));
    return easing*(.009+.010*(1-smooth(h,.025,.28))*(pleat+front*.50*diagonal));
  }
  const sample=new T.Vector3(),slope=new T.Vector3(),surfaceNormal=new T.Vector3();
  const boneIndex=name=>mesh.skeleton.bones.findIndex(b=>b.name===name);
  const leftThigh=boneIndex('LeftUpLeg'),rightThigh=boneIndex('RightUpLeg');
  function vertex(v,color,offset=0,garment){
    const lateral=Math.abs(v.p.x);
    const athletic= .010*Math.exp(-((lateral-.235)**2/.008+(v.p.y-1.365)**2/.012))
      + .006*Math.exp(-((lateral-.435)**2/.021+(v.p.y-1.335)**2/.009))
      + .006*Math.exp(-((v.p.y-.58)**2/.017))*(lateral<.2?1:0);
    const hemDistance=Math.min(...[.215,.697,.93,1.443].map(h=>Math.abs(h-v.p.y)),
      ...[.34,.69,.735].map(x=>Math.abs(lateral-x)),Math.abs(measure(v.p,'neckline')));
    surfaceNormal.copy(v.n);
    let lift=offset*smooth(hemDistance,0,.012);
    if(garment){
      lift=drape(v.p,garment);
      for(const axis of ['x','y','z']){
        sample.copy(v.p);sample[axis]+=.001;
        const above=drape(sample,garment);
        sample[axis]-=.002;slope[axis]=(above-drape(sample,garment))/.002;
      }
      surfaceNormal.sub(slope.addScaledVector(v.n,-slope.dot(v.n))).normalize();
    }
    // The cut and the skin bridge share a ring. Fade out the offset at
    // that exact boundary so lifted shoulder panels cannot open a hole.
    const collarFade=1-smooth(v.p.y,1.435,1.455);
    origin.copy(v.p).addScaledVector(v.n,v.clothShell?0:athletic+lift*collarFade);
    if(dress){
      // Fit the torso between the existing neck, wrists and hip sockets.
      // The running and striking skeleton remains at the captured landmarks.
      const y=v.p.y,torso=1-smooth(lateral,.18,.35);
      const waist=Math.exp(-((y-1.05)**2/.012)),rib=Math.exp(-((y-1.225)**2/.009));
      origin.x*=1-torso*(.145*waist+.035*rib);
      origin.z+=torso*(.025*rib*smooth(v.p.z,.015,.085)-.10*waist*v.p.z);
    }
    // The original inner thigh includes weights from the opposite leg.
    // Keep those at the inseam, away from the free thigh during a lunge.
    const thighJoint=v.p.x>0?leftThigh:rightThigh;
    const thighSlot=v.joints.indexOf(thighJoint);
    const free=thighSlot>=0&&!v.clothShell?1-smooth(v.p.y,.675,.78):0;
    if(free){
      const cx=Math.sign(v.p.x)*.096;
      const a=Math.atan2((origin.x-cx)/.081,origin.z/.09);
      const shape=free*(1-smooth(v.p.y,.65,.692));
      origin.x=T.MathUtils.lerp(origin.x,cx+.081*Math.sin(a),shape);
      origin.z=T.MathUtils.lerp(origin.z,.09*Math.cos(a),shape);
      surfaceNormal.lerp(sample.set(Math.sin(a),-.15,Math.cos(a)).normalize(),shape).normalize();
    }
    origin.applyMatrix4(local).toArray(pos,pos.length);
    if(v.grip)v.grip.toArray(gripDelta,gripDelta.length);
    else gripDelta.push(0,0,0);
    direction.copy(surfaceNormal).applyNormalMatrix(normalToLocal).toArray(normal,normal.length);
    color.toArray(colors,colors.length);
    for(let i=0;i<4;i++){
      joints.push(v.joints[i]??0);
      weights.push((v.weights[i]??0)*(1-free)+(i===thighSlot?free:0));
    }
  }
  const upperThigh=.65,thighEdges={Left:new Map(),Right:new Map()};
  const collarEdge=new Map(),wristEdges={Left:new Map(),Right:new Map()};
  const indices=mesh.geometry.index?.array??source.map((_,i)=>i);
  const triangles=[];
  function splitChest(tri,depth){
    if(depth===0 || Math.max(...tri.map((v,i)=>v.p.distanceToSquared(tri[(i+1)%3].p)))<.001){triangles.push(tri);return;}
    const [a,b,c]=tri,ab=blend(a,b,.5),bc=blend(b,c,.5),ca=blend(c,a,.5);
    for(const part of [[a,ab,ca],[ab,b,bc],[ca,bc,c],[ab,bc,ca]])splitChest(part,depth-1);
  }
  for(let i=0;i<indices.length;i+=3){
    const tri=[source[indices[i]],source[indices[i+1]],source[indices[i+2]]];
    if(tri.some(v=>v.p.y>1.28&&v.p.y<1.49&&Math.abs(v.p.x)<.32))splitChest(tri,3);
    else if(tri.some(v=>v.p.y>.64&&v.p.y<1.28&&Math.abs(v.p.x)<.28))splitChest(tri,2);
    else triangles.push(tri);
  }
  for(const tri of triangles){
    const levels=[upperThigh,1.455].map(v=>['y',v]);
    if(tri.some(v=>v.p.y>.60&&v.p.y<1.01))levels.push(['shortHem',0],['shortHem',.009],['shortStripe',0],['shirtHem',0],['shirtHem',.012]);
    if(tri.some(v=>v.p.y>1.2 && Math.abs(v.p.x)>.29))for(const v of [-.735,-.69,-.34,-.330, .330,.34,.69,.735])levels.push(['x',v]);
    if(tri.some(v=>v.p.y>.91&&v.p.y<1.51)){
      if(dress)levels.push(['scoop',0],['scoop',-.008],['armhole',0],['armhole',-.009],['sidePanel',0]);
      else levels.push(['neckline',0],['neckline',-.009],['raglan',0],['raglan',.004],['sidePanel',0],['placket',0],['y',1.335]);
    }
    if(dress&&tri.some(v=>v.p.y>.66&&v.p.y<.85))levels.push(['y',.751]);
    if(tri.some(v=>Math.abs(v.p.x)>.73))levels.push(['wrist',.745]);
    let polygons=[tri];
    for(const [axis,value] of levels)polygons=polygons.flatMap(poly=>divide(poly,axis,value));
    for(const poly of polygons){
      if(poly.length<3)continue;
      const p=poly.reduce((v,u)=>v.add(u.p),new T.Vector3()).divideScalar(poly.length);
      if(p.y<upperThigh || p.y>1.455 || Math.abs(p.x)>.745)continue;
      for(const v of poly)if(Math.abs(v.p.y-upperThigh)<1e-6)thighEdges[v.p.x>0?'Left':'Right'].set(key(v.p),v);
      for(const v of poly)if(Math.abs(v.p.y-1.455)<1e-6)collarEdge.set(key(v.p),v);
      for(const v of poly)if(Math.abs(Math.abs(v.p.x)-.745)<1e-6)wristEdges[v.p.x>0?'Left':'Right'].set(key(v.p),v);
      let color=skinTone,offset=0,garment;
      if((dress?p.y>=.751:measure(p,'shortHem')>=0) && measure(p,'shirtHem')<0){
        if(dress){color=shorts;offset=.003;}
        else {garment='shorts';color=measure(p,'shortStripe')>0 || measure(p,'shortHem')<.009?shortsPanel:shorts;}
      }
      if(!dress && measure(p,'shirtHem')>=0 && Math.abs(p.x)<.34){
        garment='jersey';
        const seam=measure(p,'raglan'),side=measure(p,'sidePanel');
        color=(side>0 && p.y<1.26)||(p.y>1.27&&seam>.004)?jerseyPanel:jersey;
        if(measure(p,'neckline')>-.009 || Math.abs(p.x)>.330 || (p.y>1.27&&seam>=0&&seam<.004))color=trim;
        if(measure(p,'shirtHem')<.012)color=jerseyPanel;
        if(p.z>.04 && p.y>1.335 && measure(p,'placket')<0)color=jerseyPanel;
      }
      if(dress && measure(p,'shirtHem')>=0 && measure(p,'scoop')<0 && measure(p,'armhole')<0){
        offset=.004;
        color=measure(p,'sidePanel')>0?shorts:jersey;
        if(measure(p,'scoop')>-.008 || measure(p,'armhole')>-.009)color=shorts;
      }
      if(p.y>1.23 && p.y<1.385 && Math.abs(p.x)>.69 && Math.abs(p.x)<.735){color=sock;offset=.0035;}
      for(let j=1;j<poly.length-1;j++)for(const v of [poly[0],poly[j],poly[j+1]])vertex(v,color,offset,garment);
    }
  }
  // Sew the free garment surfaces to the same joints as their attachment.
  // Build quads in metres, then feed the existing bind-space vertex pipeline.
  function fabricQuad(a,b,c,d,color){
    for(const tri of [[a,b,d],[b,c,d]]){
      const n=tri[1].p.clone().sub(tri[0].p).cross(tri[2].p.clone().sub(tri[0].p)).normalize();
      for(const v of tri)vertex({...v,n:v.n??n,clothShell:true},color);
    }
  }
  if(dress){
    const hip=boneIndex('Hips'),left=boneIndex('LeftUpLeg'),right=boneIndex('RightUpLeg');
    // A continuous waist and hem, with two inset box pleats on each side.
    // The hem follows the nearer thigh and blends between legs at the centre.
    const rows=[[1.007,.174,.140],[.980,.180,.146],[.902,.203,.157],[.813,.229,.169],[.734,.250,.182],[.727,.250,.182]];
    const segments=64;
    function hem(row,j){
      const [y,rx,rz]=rows[row],a=2*Math.PI*j/segments,s=Math.sin(a),c=Math.cos(a);
      const drop=(rows[0][0]-y)/.28,pleat=.010*Math.cos(12*a)*drop**1.45;
      const x=(rx+pleat)*s,weight=.84*smooth(drop,.10,.95),side=smooth(x,-.11,.11);
      const p=new T.Vector3(x,y+.014*Math.abs(s)*drop,(rz+pleat)*c-.010);
      // Keep both sides of each pleat on the same normal at a shared seam.
      // The build morph displaces along that normal even during wide strides.
      const slope=-.12*Math.sin(12*a)*drop**1.45;
      const n=new T.Vector3((rz+pleat)*s-slope*c,.045,(rx+pleat)*c+slope*s).normalize();
      return {p,n,joints:[hip,left,right],weights:[1-weight,weight*side,weight*(1-side)]};
    }
    for(let row=0;row<rows.length-1;row++)for(let j=0;j<segments;j++){
      const flank=Math.abs(Math.sin((j+.5)*2*Math.PI/segments));
      const insert=row>0 && flank>.79 && flank<.94;
      fabricQuad(hem(row,j),hem(row+1,j),hem(row+1,j+1),hem(row,j+1),insert?shorts:jersey);
    }
  }else{
    const spine=boneIndex('Spine2'),neck=boneIndex('Neck');
    // The folded collar opens at the placket. Its two tips turn down onto the chest.
    function collar(row,j){
      const u=j/48,a=.115+u*(2*Math.PI-.230),s=Math.sin(a),c=Math.cos(a);
      const tip=Math.exp(-((Math.min(u,1-u)-.082)**2/.0019));
      const rx=[.102,.084,.124][row],rz=[.108,.092,.129][row];
      const y=[1.450,1.490,1.424][row]-.009*c-(row===2?.032*tip:0);
      const p=new T.Vector3((rx+(row===2?.017*tip:0))*s,y,rz*c-.015+(row===2?.019*tip:0));
      return {p,joints:[spine,neck],weights:row===1?[.25,.75]:[.92,.08]};
    }
    for(let j=0;j<48;j++){
      fabricQuad(collar(0,j),collar(0,j+1),collar(1,j+1),collar(1,j),jerseyPanel);
      fabricQuad(collar(1,j),collar(2,j),collar(2,j+1),collar(1,j+1),jersey);
    }
    for(const y of [1.356,1.379]){
      const button=new T.SphereGeometry(.0038,8,5).scale(1,1,.48);
      // Place the button on the front surface of the finished placket.
      let front=-Infinity;
      for(let i=0;i<pos.length;i+=3){
        origin.fromArray(pos,i).applyMatrix4(world);
        if(Math.abs(origin.x)<.018 && Math.abs(origin.y-y)<.013)front=Math.max(front,origin.z);
      }
      if(Number.isFinite(front))for(const i of button.index.array){
        const p=new T.Vector3().fromBufferAttribute(button.attributes.position,i).add(new T.Vector3(0,y,front+.002));
        const n=new T.Vector3().fromBufferAttribute(button.attributes.normal,i);
        vertex({p,n,joints:[spine],weights:[1]},sock);
      }
      button.dispose();
    }
  }
  // Both laced Blender shoes are rigidly weighted to their matching foot.
  function graft(part,boneName,matrix=part.matrixWorld){
    const norm=new T.Matrix3().getNormalMatrix(matrix);
    const joint=mesh.skeleton.bones.findIndex(b=>b.name===boneName);
    const g=part.geometry,indices=g.index?.array??Array.from({length:g.attributes.position.count},(_,i)=>i);
    const gripShape=g.morphAttributes.position?.[0];
    const toMesh=new T.Matrix3().setFromMatrix4(new T.Matrix4().multiplyMatrices(local,matrix));
    for(const i of indices){
      const p=new T.Vector3().fromBufferAttribute(g.attributes.position,i).applyMatrix4(matrix);
      const n=new T.Vector3().fromBufferAttribute(g.attributes.normal,i).applyNormalMatrix(norm);
      const grip=gripShape?new T.Vector3().fromBufferAttribute(gripShape,i).applyMatrix3(toMesh):undefined;
      vertex({p,n,grip,joints:[joint],weights:[1]},boneName.endsWith('Hand')?skinTone:new T.Color().fromBufferAttribute(g.attributes.color,i));
    }
  }
  // Connect the original forearm boundary to the Blender wrist in bind space.
  // Each side of the seam retains its own skin weights as the wrist extends.
  function joinRings(arm,palm,axis,color=skinTone){
    const ring=list=>{
      const centre=list.reduce((p,v)=>p.add(v.p),new T.Vector3()).divideScalar(list.length);
      return list.map(v=>({v,angle:T.MathUtils.euclideanModulo(Math.atan2(v.p.z-centre.z,v.p[axis]-centre[axis]),2*Math.PI)})).sort((a,b)=>a.angle-b.angle);
    };
    const a=ring([...arm.values()]),b=ring([...palm.values()]);
    if(a.length<3||b.length<3)throw new Error('Missing anatomical attachment ring');
    function face(v,u,w){
      const normal=u.p.clone().sub(v.p).cross(w.p.clone().sub(v.p));
      const out=normal.dot(v.n.clone().add(u.n).add(w.n))>=0?[v,u,w]:[v,w,u];
      for(const e of out)vertex(e,color);
    }
    let i=0,j=0;
    while(i<a.length||j<b.length){
      const n=i+1<a.length?a[i+1].angle:a[0].angle+2*Math.PI,m=j+1<b.length?b[j+1].angle:b[0].angle+2*Math.PI;
      const v=a[i%a.length].v,u=b[j%b.length].v;
      if(j===b.length||i<a.length&&n<m){face(v,u,a[++i%a.length].v);}
      else {face(v,u,b[++j%b.length].v);}
    }
  }
  models.updateMatrixWorld(true);
  // Replace the sparse lower-body cage with shaped cross sections. The
  // front of the knee follows the kneecap while the calf swells behind it.
  // Rows give height, lateral centre, width radius, back and front in metres.
  const sections=[
    [.060,.114,.040,-.073,.024],[.095,.114,.041,-.071,.024],
    [.133,.114,.039,-.063,.022],[.165,.113,.040,-.060,.026],
    [.190,.113,.043,-.062,.031],[.199,.113,.044,-.064,.033],
    [.205,.113,.044,-.065,.034],[.208,.113,.042,-.064,.033],
    [.244,.113,.048,-.073,.039],[.287,.112,.056,-.083,.046],
    [.328,.111,.060,-.086,.050],[.365,.110,.058,-.077,.052],
    [.394,.108,.055,-.062,.053],[.419,.106,.053,-.052,.057],
    [.441,.105,.054,-.050,.063],[.462,.103,.055,-.052,.068],
    [.482,.102,.056,-.055,.068],[.503,.101,.056,-.060,.066],
    [.527,.101,.059,-.066,.069],[.557,.100,.065,-.071,.076],
    [.593,.099,.071,-.078,.082],[.628,.097,.079,-.086,.087],
  ];
  for(const [side,sign] of [['Left',1],['Right',-1]]){
    const leg=boneIndex(side+'Leg'),thigh=boneIndex(side+'UpLeg'),ankle=boneIndex(side+'Foot');
    const count=24;
    const rings=sections.map(([y,cx,rx,back,front])=>Array.from({length:count},(_,j)=>{
      const a=2*Math.PI*j/count,s=Math.sin(a),c=Math.cos(a);
      const p=new T.Vector3(sign*cx+rx*s,y,(front+back+(front-back)*c)/2);
      const knee=smooth(y,.404,.525),foot=.38*(1-smooth(y,.06,.115));
      return {p,n:new T.Vector3(),clothShell:true,joints:[leg,thigh,ankle],weights:[1-knee-foot,knee,foot]};
    }));
    for(const [i,ring] of rings.entries())for(const [j,v] of ring.entries()){
      const along=rings[Math.min(i+1,rings.length-1)][j].p.clone().sub(rings[Math.max(0,i-1)][j].p);
      const across=ring[(j+1)%count].p.clone().sub(ring[(j+count-1)%count].p);
      v.n.crossVectors(across,along).normalize();
    }
    for(let i=1;i<rings.length;i++)for(let j=0;j<count;j++){
      const k=(j+1)%count,a=rings[i-1],b=rings[i];
      const color=b[j].p.y<=.199?sock:b[j].p.y<=.208?trim:skinTone;
      fabricQuad(a[j],a[k],b[k],b[j],color);
    }
    joinRings(thighEdges[side],rings.at(-1),'x');
  }
  // The nape, jaw and throat come from the same sculpt. Anchor the clavicle
  // end to the neck joint and the shared jaw edge to the skull during rotation.
  const head=mesh.skeleton.bones.findIndex(b=>b.name==='Head');
  const neck=mesh.skeleton.bones.findIndex(b=>b.name==='Neck');
  const throat=models.getObjectByName('NeckSkin').geometry;
  const throatRing=new Map(),baseHeight=1.483;
  const vertices=Array.from({length:throat.attributes.position.count},(_,i)=>{
    const p=new T.Vector3().fromBufferAttribute(throat.attributes.position,i);
    const n=new T.Vector3().fromBufferAttribute(throat.attributes.normal,i);
    // The source sculpt includes part of the trapezius. Ease it into the
    // shirt opening instead of rigidly raising the shoulders with the head.
    const fit=1-smooth(p.y,baseHeight,1.515);
    const radial=new T.Vector3(p.x,0,p.z+.022).normalize();
    p.x=T.MathUtils.lerp(p.x,.069*radial.x,fit);
    p.z=T.MathUtils.lerp(p.z,.074*radial.z-.019,fit);
    n.lerp(radial,fit).normalize();
    const w=smooth(p.y,baseHeight,1.515);
    return {p,n,joints:[neck,head],weights:[1-w,w]};
  });
  for(let i=0;i<throat.index.count;i+=3){
    const tri=[0,1,2].map(j=>vertices[throat.index.getX(i+j)]);
    for(const poly of divide(tri,'y',baseHeight)){
      if(!poly.some(v=>v.p.y>baseHeight+1e-7))continue;
      for(const v of poly)if(Math.abs(v.p.y-baseHeight)<1e-6)throatRing.set(key(v.p),v);
      for(let j=1;j<poly.length-1;j++)for(const v of [poly[0],poly[j],poly[j+1]])vertex(v,skinTone);
    }
  }
  joinRings(collarEdge,throatRing,'x',dress?skinTone:jersey);
  for(const side of ['Left','Right']){
    graft(models.getObjectByName('Shoe'+side),side+'Foot');
    const hand=mesh.skeleton.bones.find(b=>b.name===side+'Hand');
    const socket=new T.Matrix4().compose(hand.getWorldPosition(new T.Vector3()),hand.getWorldQuaternion(new T.Quaternion()),new T.Vector3(1,1,1));
    const part=models.getObjectByName('Hand'+side),g=part.geometry.attributes,palm=new Map();
    const joint=mesh.skeleton.bones.indexOf(hand),normals=new T.Matrix3().getNormalMatrix(socket);
    for(let i=0;i<g.position.count;i++){
      const p=new T.Vector3().fromBufferAttribute(g.position,i);
      if(Math.abs(p.y)>1e-6)continue;
      p.applyMatrix4(socket);
      const n=new T.Vector3().fromBufferAttribute(g.normal,i).applyNormalMatrix(normals);
      palm.set(key(p),{p,n,joints:[joint],weights:[1]});
    }
    joinRings(wristEdges[side],palm,'y');
    graft(part,side+'Hand',socket);
  }
  const geometry=new T.BufferGeometry();
  for(const [name,data,size] of [['position',pos,3],['normal',normal,3],['color',colors,3],['skinWeight',weights,4]])geometry.setAttribute(name,new T.Float32BufferAttribute(data,size));
  geometry.setAttribute('skinIndex',new T.Uint16BufferAttribute(joints,4));
  geometry.setAttribute('gripDelta',new T.Float32BufferAttribute(gripDelta,3));
  mesh.geometry=mergeVertices(geometry,1e-5);
  // One relative shape changes the shoulder, ribcage and leg silhouette in
  // bind space. Keeping the joints fixed preserves shoe and grip contacts.
  const fitted=mesh.geometry,build=[],bindNormal=new T.Vector3(),delta=new T.Vector3();
  const toLocal=new T.Matrix3().setFromMatrix4(local);
  for(let i=0;i<fitted.attributes.position.count;i++){
    origin.fromBufferAttribute(fitted.attributes.position,i).applyMatrix4(world);
    bindNormal.fromBufferAttribute(fitted.attributes.normal,i).applyNormalMatrix(normalToWorld);
    const x=Math.abs(origin.x),y=origin.y;
    const shoulder=.025*Math.exp(-((x-.23)**2/.012+(y-1.34)**2/.010));
    const chest=.018*Math.exp(-((y-1.22)**2/.019))*(1-smooth(x,.17,.29));
    const thigh=.010*Math.exp(-((y-.64)**2/.010));
    const calf=.006*Math.exp(-((y-.33)**2/.004));
    const extent=(shoulder+chest+thigh+calf)*smooth(y,.20,.28)*(1-smooth(y,1.41,1.455))*(1-smooth(x,.38,.54));
    delta.copy(bindNormal).multiplyScalar(extent);
    delta.y=0;
    delta.applyMatrix3(toLocal).toArray(build,build.length);
  }
  fitted.morphTargetsRelative=true;
  fitted.morphAttributes.position=[new T.Float32BufferAttribute(build,3),fitted.getAttribute('gripDelta')];
  fitted.deleteAttribute('gripDelta');
  fitted.morphAttributes.position[0].name='AthleticBuild';
  fitted.morphAttributes.position[1].name='Grip';
  mesh.updateMorphTargets();
  mesh.material.name='Athlete kit';
}
