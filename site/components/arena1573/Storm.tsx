import {useEffect,useLayoutEffect,useMemo,useRef,type RefObject} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import * as T from 'three';
import type {MatchAudio} from './useMatchSound';
import {drawStrike,stormFragment,stormTextures,strikePulse} from './stormSky';

export default function Storm({audio,active,reducedMotion,ink,light,fill,view}:{
  audio:MatchAudio|null;active:boolean;reducedMotion:boolean;ink:boolean;view:boolean;
  light:RefObject<T.DirectionalLight|null>;fill:RefObject<T.HemisphereLight|null>;
}){
  const textures=useMemo(stormTextures,[]);
  const invalidate=useThree(state=>state.invalidate);
  const material=useRef<T.ShaderMaterial>(null);
  const initial=useMemo(()=>({
    noiseMap:{value:textures.noise},boltMap:{value:textures.bolt},
    cloudMap:{value:null as T.Texture|null},cloudReady:{value:0},
    scale:{value:1},nightView:{value:0},
    seconds:{value:0},pulse:{value:0},ink:{value:0},bearing:{value:new T.Vector3()},
  }),[textures]);
  const timing=useRef({age:0,index:0,next:0});
  const stop=useRef<(()=>void)|null>(null);
  useEffect(()=>()=>{textures.bolt.dispose();textures.noise.dispose();},[textures]);
  useEffect(()=>{
    // Start the first discharge when the cloud is visible, even on a slow
    // connection. If the atlas fails, still show the procedural lightning.
    let disposed=false;
    const clouds=new T.TextureLoader().load('/data/ao-storm-clouds.webp',texture=>{
      if(disposed||!material.current)return;
      texture.wrapS=T.RepeatWrapping;
      texture.colorSpace=T.NoColorSpace;
      material.current.uniforms.cloudMap.value=texture;
      material.current.uniforms.cloudReady.value=1;
      invalidate();
    },undefined,()=>{
      if(disposed||!material.current)return;
      material.current.uniforms.cloudReady.value=-1;
      invalidate();
    });
    return ()=>{disposed=true;clouds.dispose();};
  },[invalidate]);
  useEffect(()=>()=>{stop.current?.();stop.current=null;},[audio,active,reducedMotion]);
  useLayoutEffect(()=>{
    const reset=()=>{
      timing.current={age:0,index:0,next:0};
      stop.current?.();stop.current=null;
    };
    reset();
    document.addEventListener('visibilitychange',reset);
    return ()=>document.removeEventListener('visibilitychange',reset);
  },[view,reducedMotion]);

  useFrame(({camera,size},delta)=>{
    if(!material.current)return;
    // Fiber copies uniform wrappers when applying props. Animate the actual
    // shader uniforms, including the scalar clock and flash strength.
    const uniforms=material.current.uniforms;
    uniforms.ink.value=Number(ink);
    uniforms.nightView.value=Number(view&&!ink);
    uniforms.scale.value=view?Math.min(1,1.3*size.width/size.height):1;
    if(document.hidden||!active||uniforms.cloudReady.value===0)return;
    const state=timing.current;
    const dt=reducedMotion?0:Math.min(delta,.25);
    uniforms.seconds.value+=dt;
    state.age+=dt;
    if(state.age>=state.next){
      // Anchor the whole cell once. Subsequent discharges stay inside it.
      if(!state.index){
        const direction=uniforms.bearing.value;
        camera.getWorldDirection(direction);direction.y=0;
        if(direction.lengthSq()<.001)direction.set(0,0,-1);
        direction.normalize();
      }
      drawStrike(textures.canvas,412+state.index*67);
      textures.bolt.needsUpdate=true;
      state.age=reducedMotion ? .24 : 0;
      state.next=[6.8,8.1,5.9,9.2][state.index++%4];
      stop.current?.();
      stop.current=reducedMotion?null:audio?.thunder()??null;
    }
    const pulse=strikePulse(state.age);
    uniforms.pulse.value=pulse;
    // Reuse the overcast lights. A roof still occludes the sky itself.
    const dark=view&&!ink;
    if(light.current)light.current.intensity=dark ? .035+.17*pulse : .4+(reducedMotion?0:1.9*pulse);
    if(fill.current)fill.current.intensity=dark ? .14 : 1.35+(reducedMotion?0:.62*pulse);
  });
  // Draw at far depth after opaque geometry. A closed roof or a down-facing
  // map camera can reject the expensive sky fragments before shading them.
  return <mesh frustumCulled={false} renderOrder={10000}>
    <sphereGeometry args={[1,24,12]}/>
    <shaderMaterial ref={material} side={T.BackSide} depthWrite={false} uniforms={initial}
      vertexShader={`varying vec3 direction;void main(){
        direction=position;
        vec4 p=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=p.xyww;
      }`} fragmentShader={stormFragment}/>
  </mesh>;
}
