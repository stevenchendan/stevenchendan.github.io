import * as T from 'three'
const {sin,cos,PI}=Math
const gusts=[[4.7,1.7,.27],[10.4,1.37,.78],[14,1.1,.49],[21.29,2.2,.37],[27.51,1.41,.42],[33.87,2.14,.76],[38.21,1,.28],[42.75,2,.45],[49.92,1.8,.72],[55,1.03,.21]]
function wind(t){
  return gusts.reduce((v,[time,s,w])=>{
    const delta=((t-time+90)%60-30)/s
    return v+w*Math.exp(-.5*delta*delta)
  },.18+.035*sin(t*PI*7/30))
}
export const shadowGLSL=`
float hash(vec2 p){
  vec3 q=fract(p.xyx*vec3(.1031,.103,.0973));
  q+=dot(q,q.yzx+33.33);
  return fract((q.x+q.y)*q.z);
}
float noise(vec2 p){
  vec2 i=floor(p),s=fract(p);s=s*s*(3.-2.*s);
  return mix(mix(hash(i),hash(i+vec2(1,0)),s.x),mix(hash(i+vec2(0,1)),hash(i+1.),s.x),s.y);
}
vec3 filteredLight(vec2 p,vec3 color){
  // A moving patch of canopy modulates irradiance on the court; never
  // resample or displace the white lines, net or masonry.
  float leaf=smoothstep(.0,.07,color.g-color.b)*smoothstep(-.056,.022,color.g-color.r);
  float bend=mix(gust.x,gust.z,smoothstep(60.,1350.,p.x));
  vec2 offset=vec2(sin(clock*12.+p.y*.014)+.46*cos(clock*17.+p.x*.009),.52*sin(clock*14.+p.x*.013));
  vec2 canopy=(p+offset*(3.+bend*10.)+vec2(12.*bend,0.))*.037;
  float mottling=noise(canopy)*.5+noise(canopy*3.1)*.3+noise(canopy*7.9)*.2;
  color*=1.+leaf*(mottling-.5)*(.43+.13*bend)*smoothstep(.04,.23,color.g);
  vec2 d=p-vec2(801.,758.);
  float inside=smoothstep(97.,119.,-abs(d.x-.453*d.y)+233.)*smoothstep(81.,113.,204.-abs(d.y+.11*d.x));
  if(inside>0.){
    vec2 b=vec2(sin(clock*12.+1.4)+.45*sin(clock*28.),cos(clock*11.)*.55);
    vec2 q=vec2(d.x-.88*d.y,d.y*2.25)+b*(2.+gust.y*14.)+vec2(22.,6.)*gust.y;
    float nt=.61*noise(q*.036)+.25*noise(q*.099)+.14*noise(q*.212);
    float leak=smoothstep(.56,.79,nt);
    float band=exp(-pow(abs(q.x-23.)/93.,2.));
    float turf=smoothstep(.006,.044,color.g-color.r)*smoothstep(.017,.09,color.g-color.b);
    color+=vec3(.191,.151,.062)*inside*band*turf*leak;
    color*=1.-.143*inside*band*(1.-smoothstep(.26,.55,nt));
  }
  return color;
}`
const vs=`
attribute vec4 twig;
attribute vec4 tip;
attribute vec3 pigment;
uniform float clock;
uniform vec3 gust;
varying vec3 rgb;
varying vec2 local;
varying vec3 lightInfo;
void main(){
  float a=twig.x;
  float exposed=mix(gust.x,gust.y,smoothstep(100.,720.,position.x));
  exposed=mix(exposed,gust.z,smoothstep(825.,1310.,position.x));
  float wind=exposed*(.78+.4*sin(clock*12.+a)+.119*cos(clock*37.+a*2.));
  float sweep=.43*sin(clock*9.+a)+.23*sin(clock*19.+a*1.3)+.13*cos(clock*29.+a*.94);
  float flutter=sin(clock*tip.w+6.*a)+.5*cos(clock*61.+tip.w);
  float flex=wind+sweep*(.32+exposed*.7);
  vec3 p=position+twig.yzw*flex+tip.xyz*(flutter*(.09+.36*exposed));
  gl_Position=projectionMatrix*modelViewMatrix*vec4(p,1.);
  rgb=pigment*(1.+.098*flutter*exposed+.044*flex);
  local=uv;
  lightInfo=vec3(tip.w+twig.x,flutter*exposed,smoothstep(108.,164.,position.z));
}`
const fs=`
varying vec3 rgb;varying vec2 local;
varying vec3 lightInfo;
void main(){
  float ribs=pow(.5+.5*cos(43.*local.y-6.*abs(local.x)),9.);
  float stripe=1.-smoothstep(.0,.072,abs(local.x));
  float phase=lightInfo.x;
  float facing=.5+.5*sin(phase*3.);
  float x=local.x*sign(sin(phase));
  float fold=x-.24*sin(local.y*3.75+phase)-.16*lightInfo.y;
  float roll=exp(-pow(abs((fold-.67)*4.),2.));
  vec3 col=rgb*(.821+.048*ribs+.123*stripe+.13*local.y+.11*fold);
  float sun=pow(facing,4.);
  float rim=smoothstep(.79,.97,abs(x));
  col+=lightInfo.z*(roll*vec3(.168,.214,.216)*(.13+facing)
     +rim*pow(local.y,1.6)*vec3(.32,.306,.192)
     +vec3(.46,.341,.083)*sun*(rim+.48*roll)*local.y);
  gl_FragColor=vec4(col,1.);
}`
export function forest(ctx){
  let seed=71233
  const rnd=()=>((seed=(Math.imul(seed,1664525)+1013904223)>>>0)/4294967296)
  const R=(a,b)=>a+(b-a)*rnd()
  const palette=document.createElement('canvas')
  palette.width=1402;palette.height=1122
  const image=palette.getContext('2d')
  image.drawImage(ctx.plate.image,0,0)
  const pixels=image.getImageData(0,0,1402,1122).data
  const arrays={position:[],twig:[],tip:[],uv:[],pigment:[]},indices=[]
  function colour(x,y){
    const i=4*(Math.max(0,Math.min(1121,Math.round(y)))*1402+Math.max(0,Math.min(1401,Math.round(x))))
    return [pixels[i]/255,pixels[i+1]/255,pixels[i+2]/255]
  }
  function scale(rgb,w){return rgb.map(c=>c*w)}
  function vertex(x,y,z,a,bend,dy,tx,ty,tz,f,u,v,col){
    arrays.position.push(x,-y,z)
    arrays.twig.push(a,bend,-dy,bend*.15)
    arrays.tip.push(tx,-ty,tz,f)
    arrays.uv.push(u,v)
    arrays.pigment.push(...col)
  }
  function grid(w,h,emit){
    const start=arrays.position.length/3
    for(let j=0;j<=h;j++)for(let i=0;i<=w;i++){
      emit(i/w,j/h)
      const k=start+j*(w+1)+i
      if(i*j)indices.push(k-w-2,k-w-1,k,k,k-1,k-w-2)
    }
  }
  function branch(x,y,z,angle,len,size,C){
    const theta=.009*x+.013*y+R(-.68,.68),dx=len*cos(angle),dy=len*sin(angle)
    const r=R(-.26,.26)*len
    const stem=(v)=>[x+v*dx+v*v*r,y+v*dy,z+v*.23*len]
    const strength=R(.14,.28)*len,tilt=R(-.5,.47)
    const flex=t=>strength*t*t
    const f=R(0,1)
    grid(1,5,(u,v)=>{
      const [X,Y,Z]=stem(v)
      vertex(X+(u*2-1)*(.18+size*.024)*(1-v*.76),Y,Z,theta,flex(v),flex(v)*tilt,0,0,0,46,u*2-1,v,
        [C[0]*.69+.045,C[1]*.47+.026,C[2]*.54+.012])
    })
    const count=size>12?12:9
    for(let k=0;k<count;k++){
      let t=(k+.75)/count
      const [X,Y,Z]=stem(t)
      const az=angle+(k%2?1:-1)*R(.51,1.55)+.21*sin(k)
      const d=size*R(.48,1.1)*(1.18-.35*t),radius=d*R(.105,.208),flick=R(.18,.44)*d
      const lift=R(-.45,.42),freq=Math.floor(R(37,83)),curve=R(-.21,.24)
      const cr=cos(az),sr=sin(az)
      const tint=R(.65,1.19)+.06*cos(k+f),side=rnd()>.5?-1:1
      const blade=scale(C,tint)
      grid(size>=12?4:2,size>=12?7:4,(s,v)=>{
        let u=s*2-1,b=radius*Math.pow(Math.max(0,sin(v*PI)),.81),off=u*b+d*curve*v*v
        const ax=X+d*v*cr-off*sr,ay=Y+d*v*sr+off*cr
        const glint=.76+.22*v+.18*(1-Math.abs(u))+.155*u*side
        const col=scale(blade,glint)
        const frost=(size>11?.087:.044)*Math.pow(v,2)*Math.max(0.,-sr)+.014
        vertex(ax,ay,Z+lift*d*v-.53*b*Math.abs(u)+.11*v*d,theta,flex(t),flex(t)*tilt,
          -sr*v*flick+.13*u*b,cr*v*flick,lift*b*u,freq,u,v,col.map(c=>c+frost))
      })
    }
  }
  // Sample a local foliage palette, then grow individual three-dimensional
  // blades along bendable stems. The background itself is never deformed.
  const clusters=[
    [67,1055,163,78,21,30],[365,1091,144,85,18,27],[717,1103,173,65,18,15],
    [1334,1020,109,121,24,34],[1385,817,105,111,12,26],[1188,1062,92,80,11,22],
    [576,740,103,125,62,12],[302,688,66,66,32,8],[261,923,61,75,21,10],
    [428,585,67,46,32,8],[589,520,59,39,37,8],[835,400,53,47,24,7],
    [884,579,98,66,27,10],[1081,821,73,86,22,11],[1268,397,137,208,64,10],
    [1051,270,61,77,18,8],[1310,133,92,98,24,9],[381,781,70,91,34,10],
    [967,470,53,127,38,8],[142,807,73,63,25,9],[1210,578,87,62,21,12],
    [688,481,32,35,17,7],[935,1050,82,71,19,10],[825,955,93,41,21,12]
  ]
  for(const [cx,cy,rx,ry,n,size] of clusters){
    for(let i=0;i<n;i++){
      const a=R(0,2*PI),r=Math.sqrt(rnd())
      const x=cx+r*rx*cos(a),y=cy+r*ry*sin(a)
      const c=colour(x,y)
      if(c[1]<c[2]*1.11||c[1]<c[0]*.69||c[1]<.093)continue
      const top=Math.min(1,Math.max(.15,c[1]*1.06))
      let pigment=[c[0]*.72+top*.208,c[1]*.84+top*.13,c[2]*.58+top*.14]
      if(size>15) pigment=[.054+.49*top,.105+.52*top,.038+.237*top]
      const angle=-PI*.5+R(-.99,.99)
      branch(x,y,R(20,96)+size*5,angle,R(1.35,2.56)*size,size*(size>15?1:.83),pigment)
    }
  }
  const geo=new T.BufferGeometry()
  for(let [name,data] of Object.entries(arrays))geo.setAttribute(name,new T.Float32BufferAttribute(data,{uv:2,tip:4,twig:4}[name]||3))
  geo.setIndex(indices)
  const uniforms={clock:{value:0},gust:{value:new T.Vector3()}}
  const mesh=new T.Mesh(geo,new T.ShaderMaterial({vertexShader:vs,fragmentShader:fs,uniforms,side:T.DoubleSide}))
  mesh.frustumCulled=false
  const group=new T.Scene(),target=new T.WebGLRenderTarget(ctx.width,ctx.height,{samples:4})
  group.add(mesh)
  ctx.cover=target.texture
  return (t,phase,out)=>{
    out.set(wind(t),wind(t-.79),wind(t-1.44))
    uniforms.clock.value=phase
    uniforms.gust.value.copy(out)
    ctx.renderer.setRenderTarget(target)
    ctx.renderer.setClearAlpha(0);ctx.renderer.render(group,ctx.camera)
    ctx.renderer.setRenderTarget(null);ctx.renderer.setClearAlpha(1)
  }
}
