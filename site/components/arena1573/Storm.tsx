import {useEffect,useLayoutEffect,useMemo,useRef,type RefObject} from 'react';
import {useFrame,useThree} from '@react-three/fiber';
import * as T from 'three';
import type {MatchAudio} from './useMatchSound';
import {drawStrike,stormCells,stormFragment,stormVertex,stormTextures,strikePulse,type StormSites} from './stormSky';

export default function Storm({audio,active,reducedMotion,ink,light,fill,night,sites,focus,overview,flash}:{
  audio:MatchAudio|null;active:boolean;reducedMotion:boolean;ink:boolean;night:boolean;
  sites:StormSites;focus:number;overview:boolean;flash:T.Vector4;
  light:RefObject<T.DirectionalLight|null>;fill:RefObject<T.HemisphereLight|null>;
}){
  const textures=useMemo(stormTextures,[]);
  const invalidate=useThree(state=>state.invalidate);
  const cells=useMemo(()=>stormCells(sites),[sites]);
  const initial=useMemo(()=>({
    noiseMap:{value:textures.noise},boltMap:{value:textures.bolt},
    cloudMap:{value:null as T.Texture|null},cloudReady:{value:0},
    seconds:{value:0},pulse:{value:0},activeCell:{value:1},ink:{value:0},
  }),[textures]);
  const material=useMemo(()=>new T.ShaderMaterial({
    uniforms:initial,vertexShader:stormVertex,fragmentShader:stormFragment,
    transparent:true,premultipliedAlpha:true,depthWrite:false,side:T.DoubleSide,forceSinglePass:true,
  }),[initial]);
  useEffect(()=>()=>{material.dispose();for(const cell of cells)cell.geometry.dispose();},[cells,material]);
  const timing=useRef({age:0,index:0,next:0});
  const stop=useRef<(()=>void)|null>(null);
  useEffect(()=>()=>{textures.bolt.dispose();textures.noise.dispose();},[textures]);
  useEffect(()=>{
    // Start the first discharge when the cloud is visible, even on a slow
    // connection. If the atlas fails, still show the procedural lightning.
    let disposed=false;
    const clouds=new T.TextureLoader().load('/data/ao-storm-clouds.webp',texture=>{
      if(disposed)return;
      texture.wrapS=T.RepeatWrapping;
      texture.colorSpace=T.NoColorSpace;
      material.uniforms.cloudMap.value=texture;
      material.uniforms.cloudReady.value=1;
      invalidate();
    },undefined,()=>{
      if(disposed)return;
      material.uniforms.cloudReady.value=-1;
      invalidate();
    });
    return ()=>{disposed=true;clouds.dispose();};
  },[invalidate,material]);
  useEffect(()=>()=>{stop.current?.();stop.current=null;},[audio,active,reducedMotion]);
  useLayoutEffect(()=>{
    const reset=()=>{
      timing.current={age:0,index:0,next:0};
      stop.current?.();stop.current=null;
    };
    reset();
    document.addEventListener('visibilitychange',reset);
    return ()=>document.removeEventListener('visibilitychange',reset);
  },[reducedMotion]);

  useLayoutEffect(()=>()=>{flash.w=-1;},[flash]);
  useFrame((_,delta)=>{
    const uniforms=material.uniforms;
    uniforms.ink.value=Number(ink);
    const state=timing.current;
    if(document.hidden||!active||uniforms.cloudReady.value===0)return;
    const dt=reducedMotion?0:Math.min(delta,.25);
    uniforms.seconds.value+=dt;
    state.age+=dt;
    if(state.age>=state.next){
      drawStrike(textures.canvas,412+state.index*67);
      textures.bolt.needsUpdate=true;
      state.age=reducedMotion ? .24 : 0;
      state.next=[6.8,8.1,5.9,9.2][state.index++%4];
      stop.current?.();
      stop.current=reducedMotion?null:audio?.thunder()??null;
    }
    const pulse=strikePulse(state.age);
    uniforms.pulse.value=pulse;
    // One illuminated shaft, reflection and thunder per event. Across the
    // grounds the next strike moves on only after the previous glow fades.
    const index=overview ? (focus+state.index-1)%sites.length : focus;
    uniforms.activeCell.value=index+1;
    const strike=sites[index].position;
    flash.set(strike.x,strike.y,strike.z,ink ? -1 : pulse);
    // Reuse the overcast lights. A roof still occludes the sky itself.

    if(light.current)light.current.intensity=night ? .045+.045*pulse : .4+(reducedMotion?0:1.9*pulse);
    if(fill.current)fill.current.intensity=night ? .24 : 1.35+(reducedMotion?0:.62*pulse);
  });
  return <group name="precinct-storm">
    {cells.map(({geometry,position},i)=><mesh key={i} position={position} geometry={geometry}
      material={material} frustumCulled={false} renderOrder={2} dispose={null}/>)}
  </group>;
}
