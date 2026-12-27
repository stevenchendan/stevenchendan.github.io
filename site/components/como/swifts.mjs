import * as T from 'three'
const {sin,cos,PI}=Math
function swift(scene,n){
  const bird=new T.Group()
  const feathers=new T.ShaderMaterial({side:T.DoubleSide,uniforms:{mist:{value:n?.124:.047}},
    vertexShader:`varying vec3 N;void main(){
      N=normalMatrix*normal;
      gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);
    }`,
    fragmentShader:`varying vec3 N;uniform float mist;
      void main(){
        vec3 normal=normalize(N);
        float l=abs(dot(normal,normalize(vec3(-.48,.78,.39))));
        gl_FragColor=vec4(vec3(.131,.147,.154)+mist+vec3(.139,.121,.096)*l*l,1.);
      }`})
  function body(x,y,rx,ry,rz){
    const p=new T.Mesh(new T.SphereGeometry(1,12,8),feathers)
    p.scale.set(rx,ry,rz);p.position.set(x,y,0);bird.add(p)
  }
  body(0,0,4.1,.99,.98)
  body(3.26,.25,1.2,.87,.85)
  body(4.08,.2,.98,.26,.31)
  const wings=[]
  for(const side of [-1,1]){
    const tail=new T.BufferGeometry()
    tail.setAttribute('position',new T.Float32BufferAttribute([-2,.17,0,-2,.17,side*.7,-7,.04,side*2.04,-5.2,.08,0],3))
    tail.setIndex([0,1,2,0,2,3]);tail.computeVertexNormals()
    bird.add(new T.Mesh(tail,feathers))
    const geom=new T.PlaneGeometry(1,1,3,13)
    const mesh=new T.Mesh(geom,feathers)
    mesh.frustumCulled=false
    bird.add(mesh);wings.push({side,geom})
  }
  scene.add(bird)
  return t=>{
    const sec=t-(39.45+1.08*n),u=sec/(11.8-.45*n)
    bird.visible=u>=0&&u<=1
    if(!bird.visible)return
    const x=-51+1510*u+26*sin(7*u)
    const y=286-191*u+47*sin(PI*u*2.74+.45*n)+24*sin(4*PI*u+.69*n)-29*n
    const vy=-191+47*PI*2.74*cos(PI*u*2.74+.45*n)+24*4*PI*cos(4*PI*u+.69*n)
    const burst=T.MathUtils.smoothstep(sin(sec*3.93+n+.37*cos(sec*2.53)),-.11,.78)
    const stroke=2*PI*(6.65+n*.91)*sec+.68*sin(3*sec+n)
    bird.position.set(x,-y+.6*burst*sin(stroke+.8),450)
    bird.scale.setScalar((.69-.2*n)*(.82+.54*sin(PI*u)))
    bird.rotation.set(.67*sin(9*u+n+.43)+.27*sin(5*PI*u),-.47+.17*sin(12*u+n),-Math.atan(vy/1510),'ZYX')
    for(const {side,geom} of wings){
      const pos=geom.attributes.position,uv=geom.attributes.uv
      for(let i=0;i<pos.count;i++){
        const s=uv.getY(i),a=uv.getX(i)
        const angle=.091+.146*sin(s*3.91)+burst*.76*sin(stroke-s*.92)
        const front=2.1+1.39*sin(3.83*s)-5.13*s*s
        const chord=(2.98+.73*sin(s*PI))*(1-Math.pow(s,2.41))
        pos.setXYZ(i,front-chord*a,.45*sin(PI*s)+13.8*s*sin(angle)+.31*sin(a*PI),side*13.8*s*cos(angle))
      }
      pos.needsUpdate=true;geom.computeVertexNormals()
    }
  }
}
export function swifts(ctx){
  const pair=[swift(ctx.scene,0),swift(ctx.scene,1)]
  return t=>pair.forEach(update=>update(t))
}
