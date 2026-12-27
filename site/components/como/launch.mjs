import * as T from 'three'
const V=(...a)=>new T.Vector3(...a)
const smooth=x=>T.MathUtils.smoothstep(x,0,1)
const paint=hex=>new T.ShaderMaterial({
  uniforms:{pigment:{value:new T.Color(hex).convertLinearToSRGB()}},side:T.DoubleSide,
  vertexShader:`varying vec3 n; varying vec3 toEye;
    void main(){vec4 p=modelViewMatrix*vec4(position,1.);
    n=normalMatrix*normal;toEye=-p.xyz;gl_Position=projectionMatrix*p;}`,
  fragmentShader:`uniform vec3 pigment;varying vec3 n;varying vec3 toEye;
    void main(){
      vec3 N=normalize(n),V=normalize(toEye),L=normalize(vec3(-.75,.48,-.28));
      if(dot(N,V)<0.)N=-N;
      float front=max(0.,dot(N,L));
      float glint=pow(max(dot(N,normalize(L+V)),0.),31.);
      gl_FragColor=vec4(pigment*(.73+front*.51)+.066+glint*.29,1.);
    }`})
// Boat local -X is the stem, +X is the transom; +Z is the near side.
export function createLaunch(scene,U){
  const boat=new T.Group()
  scene.add(boat)
  const ivory=paint(0xffefd4),hull=paint(0x743a20),wood=paint(0xab5932),navy=paint(0x18202a),
    silver=paint(0xd7dadd),tint=paint(0x44535b),crimson=paint(0xbd3223),sea=paint(0x096354)
  function put(g,m,p){
    const o=new T.Mesh(g,m);o.position.copy(p);boat.add(o);return o
  }
  const box=(m,x,y,z,a,b,c)=>put(new T.BoxGeometry(a,b,c),m,V(x,y,z))
  const rod=(m,a,b,r)=>{
    let v=b.clone().sub(a)
    const o=put(new T.CylinderGeometry(r,r,v.length(),8),m,a.clone().lerp(b,.5))
    o.quaternion.setFromUnitVectors(V(0,1,0),v.normalize())
  }
  // Loft sections with a rising sheer line at the bow and a broad, flat stern.
  const stations=[[-37,.22,9.2],[-33,3.4,8.1],[-27,6.7,6.9],[-21,8.85,6.34],[-14,10.2,6.1],
    [-6,11,5.86],[4,11.1,5.7],[14,10.9,5.58],[24,10.2,5.36],[32,9.4,5.27]]
  function loft(m,section){
    let coords=[],index=[]
    for(const [i,[x,w,h]] of stations.entries()){
      const row=section(x,w,h),n=row.length
      for(let j=0;j<n;j++){
        coords.push(...row[j])
        const k=i*n+j
        if(i*j)index.push(k-n-1,k-n,k,k,k-1,k-n-1)
      }
    }
    const g=new T.BufferGeometry()
    g.setAttribute('position',new T.Float32BufferAttribute(coords,3));g.setIndex(index)
    g.computeVertexNormals()
    put(g,m,V(0,0,0))
  }
  loft(hull,(x,w,h)=>[[x+Math.max(0,8-w),-.8,-w*.91],[x,h,-w],[x,h,w],[x+Math.max(0,8-w),-.8,w*.91]])
  loft(wood,(x,w,h)=>[[x,h+.06,w],[x,h+.36,0],[x,h+.06,-w]])
  for(const sign of [-1,1]){
    loft(ivory,(x,w,h)=>[[x,h-.89,sign*(w+.06)],[x,h+.46,sign*(w+.17)]])
    loft(navy,(x,w)=>[[x+Math.max(0,8-w),-.3,sign*(w*.943+.1)],[x+Math.max(0,6-w),1.32,sign*(w*.943+.1)]])
    rod(silver,V(-11,6,sign*9),V(-6,11,sign*8),.34)
    rod(silver,V(-6,11,sign*8),V(17,11,sign*8),.26)
    rod(silver,V(16,6,sign*8),V(17,11,sign*8),.32)
  }
  box(hull,31.8,2,0,.6,6.4,18.5)
  box(navy,4,6.22,0,30,.52,17)
  for(const x of [-5,5,14])box(ivory,x,7.17,0,2.45,2.1,14.6)
  box(tint,-8,8.7,0,.72,6.67,16).rotation.z=-.77
  rod(silver,V(-5.8,11,-8.4),V(-5.8,11,8.4),.37)
  box(ivory,6,11.7,0,24,1.51,17.6)
  box(wood,23.3,5.7,0,9,.42,14)
  for(const z of [-4,4])box(ivory,23,6.35,z,9,1.05,7.73)
  rod(silver,V(29.2,5.8,0),V(31.8,12.68,0),.23)
  for(const [i,m] of [sea,ivory,crimson].entries())box(m,32.4+1.23*i,11.93,0,1.26,2.25,.36)
  box(silver,-30,7.7,0,1.9,.97,1.33)
  return t=>{
    const x=356-38.4*t,z=-2520+9.2*t
    const pitch=Math.sin(t*4.15)+.48*Math.sin(t*5.66+2.7)
    boat.position.set(x,.57+.22*pitch,z)
    boat.rotation.set(.029*Math.sin(t*3.81),Math.atan2(9.2,38.4),-.021+.009*pitch,'YXZ')
    U.hull.value.set(x,z)
    U.aft.value.set(38.4,-9.2).normalize()
    U.trail.value=smooth((t-1)/6)*smooth((59-t)/12)
    boat.visible=t>=1&&t<55
  }
}
