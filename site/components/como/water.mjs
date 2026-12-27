import * as T from 'three'
// The film gate is 1402 x 1122. A shifted perspective lens places the horizon
// above centre. All hull, water, reflection and wake coordinates use this plane.
export const F=1680,H=250,horizon=307
export function at(x,y){
  const depth=F*H/(y-horizon)
  return new T.Vector3((x-701)*depth/F,0,-depth)
}
const vs=`
  uniform float phase;
  varying vec3 world;
  varying vec2 chop;
  void swell(inout vec3 h, vec2 dir, float k, float a, float freq){
    float v=dot(position.xz,dir)*k-phase*freq;
    h+=vec3(dir*k*cos(v),sin(v))*a;
  }
  void main(){
    vec3 waves=vec3(0.);
    swell(waves,vec2(.22,.977),.055,.152,15.);
    swell(waves,vec2(-.376,.926),.080,.092,19.);
    swell(waves,vec2(.08,.997),.121,.087,23.);
    swell(waves,vec2(.602,.8),.146,.045,26.);
    world=position+vec3(0.,waves.z,0.);
    chop=waves.xy;
    gl_Position=projectionMatrix*modelViewMatrix*vec4(world,1.);
  }`
const fs=`
  uniform vec2 res;
  uniform vec2 hull;
  uniform vec2 aft;
  uniform float phase;
  uniform float trail;
  varying vec2 chop;
  varying vec3 world;
  float hash(vec2 p){
    vec3 q=fract(vec3(p.xyx)*vec3(.1031,.1030,.0973));
    q+=dot(q,q.yzx+33.33);
    return fract((q.x+q.y)*q.z);
  }
  float noise(vec2 p) {
    vec2 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);
    return mix(mix(hash(i),hash(i+vec2(1,0)),f.x),mix(hash(i+vec2(0,1)),hash(i+1.),f.x),f.y);
  }
  float sq(float a){return a*a;}
  float gauss(float a){return exp(-a*a);}
  float harmonic(vec2 p,vec2 d,float freq,float seed){
    float arg=dot(p,d)+seed-phase*freq;
    float dw=max(abs(dFdy(arg)),abs(dFdx(arg)));
    return sin(arg)*(1.-smoothstep(1.35,3.6,dw));
  }
  void main(){
    vec2 p=gl_FragCoord.xy/res*vec2(1402.,-1122.)+vec2(0.,1122.);
    vec2 q=world.xz;
    float near=clamp((p.y-408.)/453.,0.,1.);
    // Patchy wind produces bands of long waves, short ripples and cat's paws.
    float gust=noise(q*vec2(.004,.012)+vec2(1.5*cos(phase*3.),.7*sin(phase*4.)));
    float warp=noise(q*vec2(.029,.036)+vec2(.71*sin(phase*7.),.76*cos(phase*4.)));
    float ruffle=noise(q*vec2(.061,.075)+vec2(sin(phase*14.),cos(phase*12.)));
    vec2 k=q+vec2(5.*warp,9.*warp+3.*ruffle+4.*gust);
    float a=harmonic(k,vec2(.008,.112),23.,1.6)
         +.73*harmonic(k,vec2(-.047,.151),27.,3.5)
         +.9*harmonic(k,vec2(.059,.196),31.,2.2)
         +.61*harmonic(k,vec2(.013,.263),34.,1.3)
         +.72*harmonic(k,vec2(-.083,.32),38.,2.8)
         +.93*harmonic(k,vec2(.105,.405),43.,.2);
    float b=harmonic(k,vec2(.061,.613),51.,4.)
         +.95*harmonic(k,vec2(-.18,.79),57.,2.5)
         +.8*harmonic(k,vec2(.22,.939),66.,5.)
         +.8*harmonic(k,vec2(.17,1.39),80.,2.6)
         +.64*harmonic(k,vec2(-.32,1.84),92.,4.);
    float micro=noise(q*vec2(.178,.376)+vec2(.62*cos(phase*13.),.48*sin(phase*16.)));
    vec2 fine=vec2((p.x-701.)/(4.+near*3.5),p.y*.915);
    fine.y+=warp*1.27+ruffle*.88;
    float film=noise(fine+vec2(1.34*cos(phase*12.),.96*sin(phase*15.)));
    float capillary=noise(fine*vec2(2.91,1.73)+vec2(.87*sin(phase*8.),.7*cos(phase*11.)));
    float slope=a*.37+b*.37+chop.y*17.+(ruffle-.5)*.71+(micro-.5)*1.06+(film-.5)*1.32+(capillary-.5)*.655;
    float crossSlope=chop.x*36.+(warp-.5)*1.44+(ruffle-.5);
    float sun=gauss((p.x-12.+near*54.)/(139.+46.*near))*(1.-.92*smoothstep(460.,776.,p.y));
    vec3 lake=mix(vec3(.664,.713,.76),vec3(.441,.553,.614),near);
    lake+=vec3(.011,.017,.021)*gauss((p.x-558.)/142.);
    lake+=vec3(.314,.183,.049)*sun;
    lake+=vec3(.022,.012,.001)*gauss((p.x-202.)/125.);
    lake+=vec3(.011,.01,.009)*(gust-.5);
    float chopStrength=(.068+.064*near)*(.79+.49*gust)*(.26+.74*smoothstep(395.,520.,p.y));
    float refl=tanh(slope*1.24);
    vec3 light=mix(vec3(.83,1.,1.091),vec3(1.17,.97,.743),sun);
    lake+=light*chopStrength*(refl+.22*slope);
    float shard=smoothstep(.71,1.63,slope)*gauss((crossSlope+.27)/.5);
    lake+=vec3(1.,.89,.7)*shard*(.035+.53*sun)*(.33+film)*smoothstep(395.,452.,p.y);
    lake+=vec3(.12,.095,.042)*sun*gauss((p.x-39.)/70.)*smoothstep(.52,.83,film);
    // Kelvin wake in the launch's moving frame. The displaced ridges spread
    // outwards, followed by the aerated water at the propeller.
    if(trail>0.){
      vec2 delta=q-hull;
      float u=dot(delta,aft),v=dot(delta,vec2(-aft.y,aft.x));
      float x=max(0.,u+28.),r=abs(v+1.4*(micro-.5)+.9*a);
      float bow=x*.327+2.-r;
      float f=smoothstep(0.,22.,x)*exp(-x*.00296);
      float wave=gauss(bow/(5.+.023*x))-1.19*gauss((bow-12.)/(5.+.025*x));
      wave+=.49*cos(.37*bow+.024*x+1.7*warp)*gauss((bow-18.)/(17.+.023*x));
      float foam=(gauss(bow/(7.+.024*x))*.97+.21*gauss((bow-7.)/4.))*f;
      float wash=max(0.,u-20.);
      float churn=gauss(v/(12.+.107*wash))*smoothstep(19.,36.,u)*exp(-wash*.0052);
      float resid=gauss(v/(3.+.054*wash))*smoothstep(20.,70.,u)*exp(-wash*.0028);
      vec3 colour=lake+light*(wave*f*.211-.157*resid-.078*f*gauss((bow+13.)/7.));
      float white=(foam*1.07+churn*1.55)*(.54+.71*micro+.15*a);
      colour=mix(colour,vec3(.972,.982,.983),min(1.,max(0.,white)));
      float contact=gauss((v-10.)/12.)*exp(-pow(abs(u)/31.,4.));
      colour=mix(colour,vec3(.125,.183,.18),.65*contact*(.76+.46*micro));
      float ghost=gauss((v-27.-slope*10.)/17.)*exp(-pow(abs(u+2.+crossSlope*6.)/25.,4.));
      colour=mix(colour,vec3(.22,.182,.152),.56*ghost*(.78+.22*cos(1.05*v)));
      float lip=gauss((u+21.)/12.)*gauss((v-12.)/6.)*(.68+.29*film);
      colour=mix(colour,vec3(1.,.98,.94),lip);
      lake=mix(lake,colour,trail);
    }
    gl_FragColor=vec4(lake,1.);
  }`
export async function surface(ctx){
  const scene=new T.Scene(),camera=new T.PerspectiveCamera(2*Math.atan(561/F)*180/Math.PI,1402/1122,10,10000)
  camera.position.y=H
  camera.projectionMatrix.elements[9]=(horizon-561)/561
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  const rt=new T.WebGLRenderTarget(ctx.width,ctx.height,{samples:4})
  const geo=new T.PlaneGeometry(1,1,220,286)
  const pos=geo.attributes.position,uv=geo.attributes.uv
  for(let i=0;i<pos.count;i++){
    const p=at(-8+uv.getX(i)*824,369+(1-uv.getY(i))*572)
    pos.setXYZ(i,p.x,p.y,p.z)
  }
  const U={phase:{value:0},res:{value:new T.Vector2(ctx.width,ctx.height)},trail:{value:0},
    hull:{value:new T.Vector2()},aft:{value:new T.Vector2(1,0)}}
  const water=new T.Mesh(geo,new T.ShaderMaterial({uniforms:U,vertexShader:vs,fragmentShader:fs,side:T.DoubleSide}))
  water.frustumCulled=false;scene.add(water)
  const boat=ctx.layer>=2?(await import('./launch.mjs')).createLaunch(scene,U):null
  return {texture:rt.texture,update(t,phase){
    U.phase.value=phase
    if(boat)boat(t)
    ctx.renderer.setRenderTarget(rt)
    ctx.renderer.render(scene,camera)
    ctx.renderer.setRenderTarget(null)
  }}
}
