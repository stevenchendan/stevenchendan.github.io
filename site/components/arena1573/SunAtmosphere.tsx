import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame, useThree } from '@react-three/fiber';
import * as T from 'three';
import { FullScreenQuad } from 'three/examples/jsm/postprocessing/Pass.js';
import type {daylightLook} from './daylightLook';

// Only the Rod Laver artistic preset uses this direction. The date/time mode
// always takes its bearing from the Melbourne solar calculation.
export const eveningSun = new T.Vector3(-65, 51, 38).normalize();

export const eveningSky = `
  vec3 sunsetSky(vec3 ray, vec3 sun) {
    float h = max(ray.y, 0.);
    float alignment = max(dot(ray, sun), 0.);
    float facing = pow(alignment, 5.);
    vec3 horizon = mix(vec3(.89,.33,.23), vec3(2.4,.69,.15), facing);
    vec3 sky = mix(horizon, vec3(.35,.27,.55), smoothstep(.02,.57,h));
    sky = mix(sky, vec3(.06,.17,.42), smoothstep(.35,.91,h));
    return sky + vec3(1.1,.32,.045)*facing + vec3(3.,1.38,.31)*pow(alignment,90.);
  }
  vec3 litSky(vec3 ray,vec3 sun,vec3 base,vec3 phase){
    float alignment=max(dot(ray,sun),0.);
    float warmth=phase.x,day=phase.y,direct=phase.z;
    vec3 sky=mix(base,sunsetSky(ray,sun)*mix(.26,1.,day),warmth);
    sky+=vec3(1.,.91,.74)*direct*(1.-warmth)*(.28*pow(alignment,12.)+2.*pow(alignment,200.));
    // Approximate the half-degree solar disc. It disappears below the horizon.
    float radius=length(ray-sun);
    float edge=max(fwidth(radius),.0002);
    float disc=1.-smoothstep(.00465-edge,.00465+edge,radius);
    return sky+vec3(10.,8.,5.)*disc*direct*step(0.,ray.y);
  }`;

const vertexShader = `
  varying vec2 vUv;
  void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }`;

const depth = `
  varying vec2 vUv;
  uniform sampler2D sceneDepth;
  uniform float reach;
  uniform mat4 inverseProjection, eyeWorld;
  vec3 eyePoint(vec2 uv){
    vec4 p=inverseProjection*vec4(uv*2.-1.,texture2D(sceneDepth,uv).r*2.-1.,1.);
    return p.xyz/p.w;
  }`;

// Integrate only up to the visible surface. The sun's existing orthographic
// shadow map includes the moving roof. No second geometry pass is needed.
const airShader = depth + `
  uniform highp sampler2DShadow sunDepth;
  uniform mat4 sunMatrix;
  uniform float scatterStrength;
  uniform sampler2D sceneColour;
  uniform vec2 pixel;
  void main(){
    vec3 eye=eyePoint(vUv);
    float distanceM=min(length(eye),reach);
    vec3 dir=mat3(eyeWorld)*normalize(eye);
    vec3 start=(sunMatrix*eyeWorld[3]).xyz;
    vec3 stepRay=mat3(sunMatrix)*dir;
    float jitter=fract(52.982*fract(dot(gl_FragCoord.xy,vec2(.06711,.00584))));
    float lit=0.;
    if(scatterStrength>0.)for(int i=0;i<STEPS;i++){
      float t=(float(i)+jitter)*distanceM/float(STEPS);
      vec3 p=start+stepRay*t;
      if(all(greaterThan(p,vec3(0.))) && all(lessThan(p,vec3(1.))))
        lit+=texture(sunDepth,p)*smoothstep(3.,12.,t);
    }
    // Gather only highlights for a small optical glow, independent of air depth.
    vec3 c=(texture2D(sceneColour,vUv+pixel).rgb+texture2D(sceneColour,vUv-pixel).rgb+
      texture2D(sceneColour,vUv+vec2(pixel.x,-pixel.y)).rgb+
      texture2D(sceneColour,vUv-vec2(pixel.x,-pixel.y)).rgb)*.25;
    float bright=smoothstep(1.1,3.8,dot(c,vec3(.21,.72,.07)));
    gl_FragColor=vec4(lit/float(STEPS),distanceM/reach,bright,1.);
  }`;

const compositeShader = depth + `
  uniform sampler2D sceneColour,air;
  uniform vec2 airPixel;
  uniform vec3 sunDir;
  uniform float exposure,scatterStrength,warmth,daylight,glowStrength;
  void main(){
    vec3 eye=eyePoint(vUv);
    float d=min(length(eye),reach)/reach;
    vec3 ray=mat3(eyeWorld)*normalize(eye);
    float toward=max(dot(ray,sunDir),0.);
    float light=0.,weight=0.,glow=0.;
    // Depth-aware reconstruction keeps foreground heads, the ball and net sharp.
    for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){
      vec2 off=vec2(float(i),float(j));
      vec3 tap=texture2D(air,vUv+off*airPixel).rgb;
      float w=(3.-dot(off,off))/(1.+180.*abs(tap.g-d));
      light+=tap.r*w;
      weight+=w;
      glow+=texture2D(air,vUv+off*airPixel*4.).b;
    }
    vec3 colour=texture2D(sceneColour,vUv).rgb;
    float haze=smoothstep(.05,1.,d);
    colour=mix(colour,vec3(.19,.25,.43),.055*haze*daylight);
    float scatter=d*light/weight*(.045+.39*pow(toward,6.)+1.12*pow(toward,40.));
    colour+=mix(vec3(1.,.94,.84),vec3(1.,.44,.11),warmth)*scatter*scatterStrength;
    colour+=mix(vec3(.87,.93,1.),vec3(1.,.66,.36),warmth)*glowStrength*glow/9.;
    gl_FragColor=vec4(colour*exposure,1.);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;

function makePasses(gl:T.WebGLRenderer, compact:boolean){
  const hdr=gl.extensions.has('EXT_color_buffer_float');
  const frame=new T.WebGLRenderTarget(1,1,{
    type:hdr?T.HalfFloatType:T.UnsignedByteType, depthTexture:new T.DepthTexture(1,1),
    // Preserve the thin court markings even when the air pass runs at 1/3 size.
    samples:Math.min(compact?2:4,gl.capabilities.maxSamples),
  });
  const air=new T.WebGLRenderTarget(1,1,{depthBuffer:false});
  const uniforms={
    sceneColour:{value:frame.texture},sceneDepth:{value:frame.depthTexture},air:{value:air.texture},
    sunDepth:{value:null as T.Texture|null},sunMatrix:{value:new T.Matrix4()},
    inverseProjection:{value:new T.Matrix4()},eyeWorld:{value:new T.Matrix4()},
    pixel:{value:new T.Vector2()},airPixel:{value:new T.Vector2()},sunDir:{value:new T.Vector3()},exposure:{value:1},
    reach:{value:110},scatterStrength:{value:1},warmth:{value:1},daylight:{value:1},glowStrength:{value:.11},
  };
  const common={uniforms,vertexShader,depthTest:false,depthWrite:false};
  const march=new FullScreenQuad(new T.ShaderMaterial({...common,fragmentShader:airShader,defines:{STEPS:compact?16:32}}));
  const finish=new FullScreenQuad(new T.ShaderMaterial({...common,fragmentShader:compositeShader}));
  return {frame,air,uniforms,march,finish,size:new T.Vector2(),dispose(){
    frame.dispose();air.dispose();march.material.dispose();finish.material.dispose();march.dispose();finish.dispose();
  }};
}

export function SunAtmosphere({sun,compact,reducedMotion,look}:{
  sun:RefObject<T.DirectionalLight|null>;compact:boolean;reducedMotion:boolean;look?:ReturnType<typeof daylightLook>;
}){
  const gl=useThree(s=>s.gl);
  const passes=useMemo(()=>makePasses(gl,compact),[gl,compact]);
  const entered=useRef<number|null>(null);
  useEffect(()=>()=>passes.dispose(),[passes]);
  useFrame(({scene,camera,invalidate,clock})=>{
    const {frame,air,uniforms:u,march,finish,size}=passes;
    gl.getDrawingBufferSize(size);
    const limit=Math.min(1,(compact?1440:2560)/Math.max(size.x,size.y));
    size.multiplyScalar(limit).floor();
    const scale=Math.min(compact ? .33 : .5,900/Math.max(size.x,size.y));
    frame.setSize(size.x,size.y);
    air.setSize(Math.max(1,Math.round(size.x*scale)),Math.max(1,Math.round(size.y*scale)));
    gl.setRenderTarget(frame);
    gl.render(scene,camera);
    const key=sun.current,shadow=key?.shadow;
    if(!key||!shadow?.map?.depthTexture?.compareFunction){
      gl.setRenderTarget(null);gl.render(scene,camera);return;
    }
    u.sunDepth.value=shadow.map.depthTexture;
    u.sunMatrix.value.copy(shadow.matrix);
    u.sunDir.value.subVectors(key.position,key.target.position).normalize();
    // Scale the march for aerial views without strengthening the haze.
    u.reach.value=T.MathUtils.clamp(camera.position.distanceTo(key.target.position)*1.5,110,1600);
    u.scatterStrength.value=key.intensity>0?(look?.scatter??1):0;
    u.warmth.value=look?.warmth??1;
    u.daylight.value=look?.daylight??1;
    u.glowStrength.value=look?.glow??.11;
    u.inverseProjection.value.copy(camera.projectionMatrixInverse);
    u.eyeWorld.value.copy(camera.matrixWorld);
    u.pixel.value.set(1/frame.width,1/frame.height);
    u.airPixel.value.set(1/air.width,1/air.height);
    entered.current??=clock.elapsedTime;
    const settle=reducedMotion||look?1:T.MathUtils.smoothstep(clock.elapsedTime-entered.current,0,.65);
    u.exposure.value=look?.exposure??(1.12-.16*settle);
    if(settle<1)invalidate();
    gl.setRenderTarget(air);march.render(gl);
    gl.setRenderTarget(null);finish.render(gl);
  },1);
  return null;
}
