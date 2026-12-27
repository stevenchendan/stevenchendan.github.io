import * as T from 'three'
import {stance,smooth} from './rally.mjs'
const V=(x=0,y=0,z=0)=>new T.Vector3(x,y,z)
const Y=V(0,1,0),{sin,cos,PI}=Math
const sphere=new T.SphereGeometry(1,14,10)
const tubes=new Map()
export function solid(color){
  return new T.ShaderMaterial({uniforms:{pigment:{value:new T.Color(color).convertLinearToSRGB()}},
    vertexShader:`varying vec3 normalWS;varying vec3 ws;
      void main(){
        normalWS=normalMatrix*normal;
        vec4 p=modelMatrix*vec4(position,1.);ws=p.xyz;
        gl_Position=projectionMatrix*p;
      }`,
    fragmentShader:`varying vec3 normalWS;varying vec3 ws;uniform vec3 pigment;
      void main(){
        vec3 n=normalize(normalWS);
        float sun=max(0.,dot(n,normalize(vec3(-.81,.67,-.45))));
        vec3 sky=vec3(.65,.689,.736)+.086*n.y;
        float sunlit=.86+.14*sin(.83*ws.x+1.1*ws.z);
        vec3 light=sky+vec3(.61,.524,.393)*sun*sunlit;
        gl_FragColor=vec4(pigment*light+vec3(.018,.019,.011),1.);
      }`})
}
// Two-bone IK, with an independent pole vector for knee or elbow.
function hinge(a,b,pole,upper,lower){
  const direction=b.clone().sub(a),len=Math.max(.00001,direction.length())
  direction.divideScalar(len)
  const u=(len*len+upper*upper-lower*lower)/(2*len)
  const bend=pole.addScaledVector(direction,-pole.dot(direction)).normalize()
  return a.clone().addScaledVector(direction,u).addScaledVector(bend,Math.sqrt(Math.max(0,upper*upper-u*u)))
}
function mixKeys(keys,t){
  if(t<=keys[0][0])return keys[0].slice(1)
  if(t>=keys.at(-1)[0])return keys.at(-1).slice(1)
  let i=0
  while(t>keys[i+1][0])i++
  const a=keys[Math.max(i-1,0)],b=keys[i],c=keys[i+1],d=keys[Math.min(i+2,keys.length-1)]
  const u=(t-b[0])/(c[0]-b[0]),dt=c[0]-b[0]
  return b.slice(1).map((v,j)=>{
    const k=j+1
    const m=dt*(c[k]-a[k])/(c[0]-a[0]),n=dt*(d[k]-b[k])/(d[0]-b[0])
    return v+(c[k]-v)*u*u*(3-2*u)+m*u*(1-u)**2-n*u*u*(1-u)
  })
}
export function player(scene,s){
  const near=s===1
  const group=new T.Group()
  group.rotation.y=near?0:PI
  scene.add(group)
  const skin=solid(near?0xbd7953:0xd89768),hair=solid(0x30221b),sole=solid(0xb9bcc1)
  const white=solid(0xfffcf0),dark=solid(0x1a2a43),coral=solid(0xfa5336)
  const shirt=near?coral:white,shorts=near?white:dark,trim=near?white:coral
  function mesh(geo,mat){
    let m=new T.Mesh(geo,mat)
    m.frustumCulled=false
    group.add(m);return m
  }
  function ellipsoid(mat,sx,sy,sz){
    const m=mesh(sphere,mat)
    m.scale.set(sx,sy,sz)
    return m
  }
  function segment(material,r0,r1=r0){
    const key=r1/r0
    if(!tubes.has(key))tubes.set(key,new T.CylinderGeometry(key,1,1,12,1))
    const m=mesh(tubes.get(key),material)
    return (a,b,wide=1,thick=1)=>{
      let delta=b.clone().sub(a)
      m.position.copy(a).lerp(b,.5)
      m.scale.set(r0*wide,delta.length()+.003,r0*thick)
      m.quaternion.setFromUnitVectors(Y,delta.normalize())
      return m
    }
  }
  const hipCloth=ellipsoid(shorts,.198,.122,.128)
  const torso=segment(shirt,.16,.216),seam=segment(shirt,.16,.177)
  const collar=ellipsoid(trim,.106,.041,.098)
  const neck=segment(skin,.065),head=ellipsoid(skin,.107,.134,.113)
  const hairline=ellipsoid(hair,.116,.099,.124)
  const nose=ellipsoid(skin,.026,.031,.033)
  const band=ellipsoid(white,.118,.029,.123)
  const cap=ellipsoid(white,.123,.085,.135),peak=ellipsoid(white,.105,.014,.104)
  cap.visible=peak.visible=!near
  const pip=ellipsoid(hair,.065,.065,.058)
  pip.visible=near
  const shoes=[],arms=[]
  for(const foot of [-1,1]){
    const thigh=segment(skin,.098,.065),trunks=segment(shorts,.112,.102)
    const kneePad=ellipsoid(skin,.068,.065,.068)
    const calf=segment(skin,.068,.041),socks=segment(white,.054,.049)
    const boot=ellipsoid(white,.076,.069,.148),outsole=ellipsoid(sole,.078,.025,.151)
    const stripe=segment(trim,.056)
    shoes.push((st,pelvis,hipAxis)=>{
      const pin=foot===-1?st.left:st.right
      const ankle=V(pin.x-st.x,.094+pin.lift,pin.z-st.z)
      const joint=pelvis.clone().addScaledVector(hipAxis,foot*.108)
      const toe=pin.angle*.48+st.yaw*.52
      const knee=hinge(joint,ankle,V(-sin(toe)+foot*.17,.015,-cos(toe)),.45,.459)
      const hem=joint.clone().lerp(knee,.59)
      thigh(joint,knee);trunks(joint.clone().add(V(0,.025,0)),hem)
      kneePad.position.copy(knee)
      calf(knee,ankle)
      const rim=ankle.clone().lerp(knee,.36)
      socks(rim,ankle)
      stripe(rim,rim.clone().lerp(ankle,.14))
      const angle=pin.angle-.16*st.active.hand*st.load
      boot.position.copy(ankle).add(V(-.047*sin(angle),-.024,-.053*cos(angle)))
      outsole.position.copy(boot.position);outsole.position.y=.025+pin.lift
      boot.rotation.y=outsole.rotation.y=angle
      boot.rotation.x=outsole.rotation.x=-pin.lift*1.02
    })
    const deltoid=ellipsoid(shirt,.085,.086,.09)
    const sleeve=segment(shirt,.09,.083)
    const humerus=segment(skin,.064,.048)
    const elbowTip=ellipsoid(skin,.052,.052,.052)
    const forearm=segment(skin,.054,.034)
    const wrist=segment(white,.045,.041),hand=ellipsoid(skin,.048,.058,.052)
    arms.push((shoulder,goal,yaw)=>{
      const pole=V(foot*.68,-.61,1.03).applyAxisAngle(Y,yaw)
      const elbow=hinge(shoulder,goal,pole,.322,.347)
      deltoid.position.copy(shoulder)
      sleeve(shoulder,shoulder.clone().lerp(elbow,.5))
      humerus(shoulder,elbow)
      elbowTip.position.copy(elbow)
      forearm(elbow,goal)
      wrist(elbow.clone().lerp(goal,.63),elbow.clone().lerp(goal,.87))
      hand.position.copy(goal)
    })
  }
  const handle=segment(dark,.021),forkA=segment(trim,.014),forkB=segment(trim,.014)
  const hoop=mesh(new T.TorusGeometry(.139,.014,7,36),near?dark:coral)
  hoop.scale.x=1.29
  const racquetNet=mesh(new T.CircleGeometry(.134,36),new T.ShaderMaterial({
    transparent:true,depthWrite:false,side:T.DoubleSide,
    vertexShader:`varying vec2 st;void main(){st=uv;gl_Position=projectionMatrix*modelMatrix*vec4(position,1.);}`,
    fragmentShader:`varying vec2 st;void main(){
      vec2 wire=abs(fract(st*vec2(14.,11.))-.5);
      float lines=1.-smoothstep(.04,.19,min(wire.x,wire.y));
      gl_FragColor=vec4(.85,.87,.8,.12+.27*lines);
    }`}))
  racquetNet.scale.copy(hoop.scale)
  const basis=new T.Matrix4()
  return t=>{
    const st=stance(t,s),{x,z,h,active,elapsed:e,load,drive}=st,r=active.hand
    group.position.set(x*s,0,z*s)
    // A drive is defined around its instant of contact, including the actual
    // sweet spot. A backhand uses the same plane with a second supporting hand.
    const sweet=V(active.x*s-x,active.y,active.z*s-z)
    const blade=V(r,.085,-.07).normalize()
    const hit=sweet.clone().addScaledVector(blade,-.529)
    const ready=[.104,1.147,-.517,-.12,.72,-.82,0]
    const key=mixKeys([
      [-.91,...ready],[-.57,.25*r,1.26,-.356,.51*r,.87,.083,-.54*r],
      [-.31,.435*r,1.145,-.037,.71*r,.46,.68,-1.04*r],
      [-.155,.486*r,.91,.058,.52*r,-.33,.89,-.88*r],
      [-.061,.571*r,hit.y-.097,-.189,.823*r,-.245,.54,-.54*r],
      [0,hit.x,hit.y,hit.z,blade.x,blade.y,blade.z,r<0?.63:-.19],
      [.078,.312*r,hit.y+.218,-.635,.535*r,.393,-.737,r<0?.065:.24],
      [.205,-.197*r,1.523,-.498,-.685*r,.637,-.382,.784*r],
      [.37,-.317*r,1.51,-.184,-.757*r,.306,.626,.91*r],
      [.636,-.131*r,1.277,-.419,-.591*r,.722,-.462,.356*r],
      [.91,...ready]],e)
    const run=st.running,turn=st.yaw,armBeat=run*st.cycle
    const yaw=key[6]*(1-run*.83)+turn*.77-.148*armBeat
    const hipYaw=key[6]*.49*(1-run)+turn+.088*armBeat
    // Limit the hip height by the reach of each supporting leg.
    let hipHeight=h
    for(const side of [-1,1]){
      const pin=side<0?st.left:st.right
      const dx=pin.x-x-side*.108*cos(hipYaw),dz=pin.z-z+side*.108*sin(hipYaw)
      const ceiling=.094+pin.lift+Math.sqrt(Math.max(.01,.907**2-dx*dx-dz*dz))
      hipHeight=(hipHeight+ceiling-Math.hypot(hipHeight-ceiling,.028))*.5
    }
    const pelvis=V(0,hipHeight,0),hipAxis=V(cos(hipYaw),0,-sin(hipYaw))
    const axis=V(cos(yaw),0,-sin(yaw))
    const bend=.12+.073*load-.063*drive
    const shoulders=V(r*((r<0?.146:.07)*load+.012*smooth(.91,.5,Math.abs(e)))+.143*st.lean,hipHeight+.487-load*.033-.027*run,-bend+.047*run)
    const throat=shoulders.clone().add(V(0,.098,-.024))
    const upper=shoulders.clone().add(V(0,.036,0))
    hipCloth.position.copy(pelvis);hipCloth.rotation.y=hipYaw
    torso(pelvis,upper,1,.658).quaternion.multiply(new T.Quaternion().setFromAxisAngle(Y,yaw))
    seam(pelvis,shoulders.clone().lerp(pelvis,.76),1,.767).quaternion.multiply(new T.Quaternion().setFromAxisAngle(Y,hipYaw))
    neck(shoulders,throat)
    collar.position.copy(upper).add(V(0,.015,0))
    const facing=V(-sin(yaw*.46),0,-cos(yaw*.46))
    head.position.copy(throat).add(V(0,.12,-.032))
    hairline.position.copy(head.position).addScaledVector(facing,-.032).add(V(0,.061,0))
    band.position.copy(head.position).add(V(0,.063,0))
    nose.position.copy(head.position).addScaledVector(facing,.102)
    cap.position.copy(hairline.position).add(V(0,.027,0))
    peak.position.copy(head.position).addScaledVector(facing,.133).add(V(0,.073,0))
    pip.position.copy(hairline.position).addScaledVector(facing,-.109).add(V(0,.018,0))
    for(const step of shoes)step(st,pelvis,hipAxis)
    const grip=V(...key.slice(0,3)),ax=V(...key.slice(3,6)).normalize()
    const carry=run*smooth(.18,.48,Math.abs(e))
    const swing=V(.203,-.264-.046*st.cycle,-.324+.222*st.cycle).applyAxisAngle(Y,turn*.84)
    grip.lerp(swing.add(shoulders),carry)
    ax.lerp(V(.41,.59,-.72).applyAxisAngle(Y,turn*.64),carry).normalize()
    const dominant=shoulders.clone().addScaledVector(axis,.2)
    const off=shoulders.clone().addScaledVector(axis,-.2)
    // Bring the wrist in for the transition back to centre and let the
    // shoulder rotate through a backhand, keeping arm extension bounded.
    function reach(point,root){
      const d=point.clone().sub(root),length=d.length()
      if(length>.644)point.copy(root).addScaledVector(d,(.644+.024*Math.tanh((length-.644)/.024))/length)
    }
    const unconstrained=grip.clone()
    reach(grip,dominant)
    grip.lerp(unconstrained,1-smooth(.001,.056,Math.abs(e)))
    // Keep the free hand in front of the turning chest on the take-back.
    // Otherwise the upper arm can align with the elbow pole and flip.
    const support=V(-.128-.173*drive,-.198+.092*load,-.395-.118*load+.31*drive)
      .applyAxisAngle(Y,yaw).add(off)
    const resting=smooth(.06,.71,Math.abs(e))
    const hold=r<0?1-smooth(.13,.3,e)*(1-smooth(.57,.88,e)):resting
    support.lerp(grip.clone().addScaledVector(ax,.11),hold)
    support.lerp(V(-.241,-.245+.079*st.cycle,-.273-.265*st.cycle).applyAxisAngle(Y,turn*.84).add(shoulders),carry)
    reach(support,off)
    arms[0](off,support,yaw)
    arms[1](dominant,grip,yaw)
    const mid=grip.clone().addScaledVector(ax,.529)
    const up=Y.clone().addScaledVector(ax,-ax.y).normalize()
    const normal=ax.clone().cross(up).normalize()
    basis.makeBasis(ax,up,normal)
    hoop.quaternion.setFromRotationMatrix(basis);racquetNet.quaternion.copy(hoop.quaternion)
    racquetNet.position.copy(mid);hoop.position.copy(mid)
    const throatEnd=grip.clone().addScaledVector(ax,.242)
    handle(grip.clone().addScaledVector(ax,-.087),throatEnd)
    const edge=grip.clone().addScaledVector(ax,.395)
    forkA(throatEnd,edge.clone().addScaledVector(up,.091))
    forkB(throatEnd,edge.clone().addScaledVector(up,-.091))
    return V((x+mid.x)*s,mid.y,(z+mid.z)*s)
  }
}
