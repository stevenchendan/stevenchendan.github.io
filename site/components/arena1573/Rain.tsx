'use client';

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame } from '@react-three/fiber';
import * as T from 'three';
import type { RoofMotion } from './roofs';
import { filmRain } from './film';

/** A bounded, camera-following shower. One draw call, no per-frame allocations. */
export default function Rain({ ink, distant, roofs,filmTime,reducedMotion }: { ink: boolean; distant:boolean; roofs: RoofMotion;filmTime?:RefObject<number>;reducedMotion:boolean }) {
  const material=useRef<T.LineBasicMaterial>(null);
  const shower = useMemo(() => {
    const count = 1100, seeds = new Float32Array(count * 6);
    const floors = new T.BufferAttribute(new Float32Array(count * 2),1).setUsage(T.DynamicDrawUsage);
    // Stable distribution avoids a different shower on every React render.
    let random = 7919;
    for (let i = 0; i < seeds.length; i+=6) for(let axis=0;axis<3;axis++){
      random = (Math.imul(random, 1664525) + 1013904223) >>> 0;
      seeds[i+axis] = seeds[i+3+axis] = random / 4294967296;
    }
    const geometry = new T.BufferGeometry();
    geometry.setAttribute('position', new T.BufferAttribute(seeds,3));
    geometry.setAttribute('rainFloor',floors);
    const clock={value:0};
    const compile:T.LineBasicMaterial['onBeforeCompile']=shader=>{
      shader.uniforms.rainTime=clock;
      shader.vertexShader='uniform float rainTime; attribute float rainFloor;\n'+shader.vertexShader.replace('#include <begin_vertex>',`
        float span=max(35.,cameraPosition.y*1.6);
        float y=cameraPosition.y+(.45-fract(position.y+rainTime*.32))*span;
        float fall=clamp(y-rainFloor,0.,span*.014)*float(gl_VertexID & 1);
        vec3 transformed=vec3(cameraPosition.x+(position.x-.5)*span+fall*.18,
          max(y,rainFloor)-fall,cameraPosition.z+(position.z-.5)*span);
      `);
    };
    return {count,seeds,geometry,floors,clock,compile,x:NaN,z:NaN,span:0,progress:-1,layout:-1};
  }, []);
  useEffect(() => () => shower.geometry.dispose(), [shower]);
  useFrame(({ camera }, delta) => {
    if(filmTime){
      shower.clock.value=reducedMotion?0:filmTime.current;
      if(material.current)material.current.opacity=.52*filmRain(filmTime.current);
    }else if (!reducedMotion) shower.clock.value += Math.min(delta, .05);
    const span = Math.max(35, camera.position.y * 1.6);
    // The fall changes every frame. The two roof intersections per streak
    // only change when its horizontal footprint or the roofs move.
    const layout=roofs.rainLayout;
    if(shower.x===camera.position.x&&shower.z===camera.position.z&&shower.span===span&&
      shower.progress===roofs.progress&&shower.layout===layout)return;
    shower.x=camera.position.x;shower.z=camera.position.z;shower.span=span;
    shower.progress=roofs.progress;shower.layout=layout;
    for (let i = 0; i < shower.count; i++) {
      const seed = i * 6;
      const x = camera.position.x + (shower.seeds[seed] - .5) * span;
      const z = camera.position.z + (shower.seeds[seed + 2] - .5) * span;
      const drift = span * .014 * .18;
      const floor = Math.max(roofs.rainFloor(x,z), roofs.rainFloor(x+drift,z));
      shower.floors.setX(2*i,floor).setX(2*i+1,floor);
    }
    shower.floors.needsUpdate = true;
  });
  return <lineSegments geometry={shower.geometry} frustumCulled={false}>
    <lineBasicMaterial key={filmTime?'film':'weather'} ref={material} onBeforeCompile={shower.compile} color={ink ? '#657d86' : '#e3f0f5'} transparent opacity={filmTime?0:distant&&!ink ? .105 : .42} depthWrite={false} toneMapped={false} />
  </lineSegments>;
}
