import { useLayoutEffect, useMemo, useRef, type RefObject } from 'react';
import { useFrame,useThree } from '@react-three/fiber';
import * as T from 'three';
import {mcgTowers,type ContextData} from './model';
import { courtLighting } from './courtLighting';
import { venueVisible } from './venueVisibility';
import { filmLights } from './film';

export default function CourtFloodlights({data,night,covered,venue,surroundings,dusk,flash,storm}:{data:ContextData;night:number;covered:boolean;venue:string;surroundings:boolean;dusk?:RefObject<number>;flash:T.Vector4;storm:boolean}) {
  const scene = useThree(s=>s.scene), invalidate = useThree(s=>s.invalidate);
  const field = useMemo(()=>courtLighting(data),[data]);
  const power = useMemo(()=>({value:new T.Vector2()}),[]);
  power.value.set(night, Math.max(night, covered ? 1 : 0));
  // Install once before the first draw. Switching weather then changes uniforms
  // without replacing the material programs across the entire precinct.
  useLayoutEffect(()=>{
    const cleanups: (()=>void)[] = [];
    const seen = new WeakSet<T.Object3D>(), materials = new WeakSet<T.Material>();
    function patch(material:T.Material) {
      if (materials.has(material) || !(material instanceof T.MeshStandardMaterial || material instanceof T.MeshLambertMaterial)) return;
      materials.add(material);
      const compile = material.onBeforeCompile, cache = material.customProgramCacheKey, oldKey = cache.call(material);
      material.onBeforeCompile = function(shader, renderer) {
        compile.call(this, shader, renderer);
        shader.uniforms.matchLightField = {value:field.texture};
        shader.uniforms.matchLightBounds = {value:field.bounds};
        shader.uniforms.matchLightPower = power;
        shader.uniforms.stormFlash = {value:flash};
        shader.vertexShader = 'varying vec3 matchWorld;\n'+shader.vertexShader.replace('#include <clipping_planes_vertex>',
          '#include <clipping_planes_vertex>\n matchWorld = cameraPosition + mvPosition.xyz * mat3(viewMatrix);');
        // Three still filters the map at zero shadow intensity. Skip those taps
        // in overcast light, leaving any separate night spot shadows intact.
        shader.fragmentShader=shader.fragmentShader.replace('#include <lights_fragment_begin>',`
          #if NUM_DIR_LIGHT_SHADOWS == 1 && NUM_SPOT_LIGHT_SHADOWS == 0 && NUM_POINT_LIGHT_SHADOWS == 0 && defined(USE_SHADOWMAP)
            bool useSunShadow = receiveShadow && directionalLightShadows[0].shadowIntensity > 0.;
            #define receiveShadow useSunShadow
          #endif
          #include <lights_fragment_begin>
          #undef receiveShadow
        `);
        shader.fragmentShader = 'varying vec3 matchWorld; uniform sampler2D matchLightField; uniform vec4 matchLightBounds,stormFlash; uniform vec2 matchLightPower;\n'+shader.fragmentShader.replace('#include <lights_fragment_end>',`
          #include <lights_fragment_end>
          // The same contact point drives the discharge and its pool of
          // light on the roof. Keep the hot reflection above the indoor court.
          if(stormFlash.w>0.){
            vec3 delta=matchWorld-stormFlash.xyz;
            float r2=dot(delta.xz,delta.xz);
            float top=max(0.,(vec4(normal,0.)*viewMatrix).y);
            float pool=exp(-r2/890.)+2.8*exp(-r2/96.);
            vec3 amber=vec3(1.,.29,.065)*stormFlash.w*smoothstep(-7.,-1.,delta.y);
            reflectedLight.indirectDiffuse+=amber*diffuseColor.rgb*(.18+top)*(pool+ .27*exp(-r2/7200.));
            reflectedLight.indirectSpecular+=amber*top*pool*.13;
          }
          if (max(matchLightPower.x,matchLightPower.y)>0.) {
            vec2 uv=(matchWorld.xz-matchLightBounds.xy)/matchLightBounds.zw;
            vec4 lamp=texture2D(matchLightField,clamp(uv,0.,1.));
            vec2 ceiling=lamp.ba*42.5;
            vec2 heightFade=1.-smoothstep(ceiling-1.,ceiling+1.,vec2(matchWorld.y));
            float facing=mix(.26,1.,smoothstep(-.5,.95,(normal * mat3(viewMatrix)).y));
            vec2 lit=lamp.rg*matchLightPower*heightFade;
            reflectedLight.indirectDiffuse+=diffuseColor.rgb*vec3(.91,.97,1.)*max(lit.x,lit.y)*facing*1.55;
          }`);
      };
      material.customProgramCacheKey = ()=>oldKey+'-match-floodlights';
      material.needsUpdate = true;
      cleanups.push(()=>{material.onBeforeCompile=compile;material.customProgramCacheKey=cache;material.needsUpdate=true;});
    }
    function attach(o:T.Object3D) {
      if(seen.has(o))return; seen.add(o);
      if(o instanceof T.Mesh) for (const mat of Array.isArray(o.material)?o.material:[o.material]) patch(mat);
      if(o instanceof T.Group || o instanceof T.Scene){
        const added=(event:{child:T.Object3D})=>event.child.traverse(attach);
        o.addEventListener('childadded',added);
        cleanups.push(()=>o.removeEventListener('childadded',added));
      }
    }
    scene.traverse(attach);invalidate();
    return ()=>{for(const cleanup of cleanups)cleanup();field.texture.dispose();};
  },[scene,field,power,invalidate,flash]);
  // Group the luminous faces by circuit. Stadium clusters sit on the inside
  // of the catwalk, and the outdoor pairs coincide with the mapped sideline masts.
  const groups = useMemo(()=>{
    const groups = new Map<string,typeof field.circuits>();
    for(const circuit of field.circuits) {
      const group=groups.get(circuit.venue)??[];group.push(circuit);groups.set(circuit.venue,group);
    }
    return [...groups].map(([id,list])=>{
      const positions:number[]=[],normals:number[]=[];
      for(const {c,lamps} of list)for(const lamp of lamps){
        const eye=new T.Object3D();eye.position.copy(lamp);eye.lookAt(c.x,c.y,c.z);eye.translateZ(.38);eye.updateMatrix();
        const plane=new T.PlaneGeometry(id==='1573'?.9:1.65,.45).toNonIndexed();plane.applyMatrix4(eye.matrix);
        positions.push(...plane.attributes.position.array);normals.push(...plane.attributes.normal.array);plane.dispose();
      }
      const geometry=new T.BufferGeometry();
      geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));geometry.setAttribute('normal',new T.Float32BufferAttribute(normals,3));
      return {id,indoor:list[0].indoor,geometry};
    });
  },[field]);
  const lamps=useRef<T.Group>(null);
  useLayoutEffect(()=>{
    if(dusk||!lamps.current)return;
    for(const [i,circuit] of groups.entries()){
      const mesh=lamps.current.children[i] as T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>;
      mesh.visible=venueVisible(circuit.id,venue,surroundings)&&(night>.01||covered&&circuit.indoor);
      mesh.material.opacity=1;
    }
  },[dusk,groups,night,covered,venue,surroundings]);
  useFrame(()=>{
    if(!dusk||!lamps.current)return;
    const level=filmLights(dusk.current);
    power.value.set(level,covered?1:level);
    for(const [i,circuit] of groups.entries()){
      const mesh=lamps.current.children[i] as T.Mesh<T.BufferGeometry,T.MeshBasicMaterial>;
      const brightness=circuit.indoor&&covered?1:level;
      mesh.visible=venueVisible(circuit.id,venue,surroundings)&&brightness>.001;
      mesh.material.opacity=brightness;
    }
  });
  return <>{storm&&surroundings&&<TowerLights/>}<group ref={lamps} name="court-floodlights">{groups.map(({id,indoor,geometry})=><mesh key={id} name={id+'-floodlights'} geometry={geometry} visible={venueVisible(id,venue,surroundings)&&(night>.01||covered&&indoor)}>
    <meshBasicMaterial color="#fff9df" transparent={!!dusk} opacity={1} depthWrite={!dusk} side={T.DoubleSide} toneMapped={false}/>
  </mesh>)}</group></>;
}

// Small luminous lenses and red markers on the existing MCG towers. One
// depth-tested draw call, with no additional shadow maps or scene lights.
function TowerLights(){
  const geometry=useMemo(()=>{
    const points:number[]=[],markers:number[]=[];
    for(const {x,z,yaw} of mcgTowers){
      points.push(x,85.2,z);markers.push(1);
      for(let row=0;row<4;row++)for(let col=-3;col<=3;col++){
        const u=col*1.92;
        points.push(x+Math.cos(yaw)*u+Math.sin(yaw),76.7+row*2.16,z-Math.sin(yaw)*u+Math.cos(yaw));
        markers.push(0);
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(points,3));
    g.setAttribute('marker',new T.Float32BufferAttribute(markers,1));
    return g;
  },[]);
  // A soft fan of light catches moisture between each head and the oval.
  // Keep the beam axis in world space and spread its width across the view.
  const beams=useMemo(()=>{
    const positions:number[]=[],uv:number[]=[];
    for(const {x,z,yaw} of mcgTowers){
      for(const [side,t] of [[-1,0],[1,0],[1,1],[-1,0],[1,1],[-1,1]]){
        const reach=2+112*t;
        positions.push(x+Math.sin(yaw)*reach,80-79*t,z+Math.cos(yaw)*reach);
        uv.push(side,t);
      }
    }
    const g=new T.BufferGeometry();
    g.setAttribute('position',new T.Float32BufferAttribute(positions,3));
    g.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
    return g;
  },[]);
  return <><mesh geometry={beams} renderOrder={1}>
    <shaderMaterial transparent depthWrite={false} blending={T.AdditiveBlending} side={T.DoubleSide} forceSinglePass
      vertexShader={`varying vec2 fan;
        void main(){
          fan=uv;
          vec4 eye=modelViewMatrix*vec4(position,1.);
          eye.x+=uv.x*mix(9.,62.,uv.y);
          gl_Position=projectionMatrix*eye;
        }`}
      fragmentShader={`varying vec2 fan;
        void main(){
          float mist=exp(-4.8*fan.x*fan.x)*exp(-3.5*fan.y)*(1.-fan.y);
          gl_FragColor=vec4(1.,.86,.65,.13*mist);
        }`}/>
  </mesh><points geometry={geometry} renderOrder={1}>
    <shaderMaterial transparent depthWrite={false} blending={T.AdditiveBlending}
      vertexShader={`attribute float marker; varying float red;
        void main(){
          red=marker;
          vec4 eye=modelViewMatrix*vec4(position,1.);
          gl_Position=projectionMatrix*eye;
          gl_PointSize=clamp(21000./max(1.,-eye.z),9.,64.);
        }`}
      fragmentShader={`varying float red;
        void main(){
          vec2 d=gl_PointCoord-.5;
          float r=dot(d,d);
          float glow=exp(-r*26.);
          vec3 rgb=mix(vec3(1.,.87,.62),vec3(1.,.08,.025),red);
          gl_FragColor=vec4(rgb,exp(-r*950.)+glow*mix(.024,.22,red));
        }`}/>
  </points></>;
}
