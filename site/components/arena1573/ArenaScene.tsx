'use client';

import { Canvas, useFrame, useLoader, useThree } from '@react-three/fiber';
import { Html, OrbitControls, useGLTF } from '@react-three/drei';
import * as T from 'three';
import { type ComponentRef, Suspense, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildArena, buildContext, type ContextData, disposeModel } from './model';
import styles from './arena.module.css';
import { getTranslator, type Language } from './i18n';
import { InkLandscape, SceneEffects } from './InkWash';
import { eveningSky, eveningSun, SunAtmosphere } from './SunAtmosphere';
import { daylightLook } from './daylightLook';
import CourtStaff from './CourtStaff';
import TennisRally from './TennisRally';
import CourtSounds from './CourtSounds';
import type {MatchAudio} from './useMatchSound';
import PrecinctRallies from './PrecinctRallies';
import PrecinctAssets from './PrecinctAssets';
import Rain from './Rain';
import Storm from './Storm';
import {stormLayout,stormSites} from './stormSky';
import CourtFloodlights from './CourtFloodlights';
import { athleteModelUrl, athleteMotionUrl, courtCrewUrl } from './athleteKits';
import { bindSpectators, spectatorImagesSettled } from './seatedCrowd';
import { addGroundPhotography, addParkTrees } from './PrecinctLandscape';
import Visitors from './Visitors';
import { venueVisible } from './venueVisibility';
import { cameraFootprints, trackCameraFocus } from './cameraFocus';
import {nextImpact} from './courtMatches';
import {matchCamera,matchFov} from './matchCamera';
import { presetCamera } from './cameraFraming';
import { courtDirectory,venueCourts } from './courtPlacements';
import { RoofMotion,type RoofStatus } from './roofs';
import { film,filmDusk,filmRoof,filmFieldOfView,filmPosition } from './film';
import { cameras, homeCamera, standCameras, destinations, isRoofed,sectionEye,type Shot, type Light, type Theme } from './views';
import { ARENA_LOCATION, summerSun, type ShadeResult, standSamples, STANDS } from './solar';

type Sun = ReturnType<typeof summerSun> | null;

type FilmTrack={seconds:React.RefObject<number>;cue:(typeof film)[number]['cue']};
const daylightColours={
  horizon:['#172b38','#d6c5ab','#cbdde9'].map(c=>new T.Color(c)),
  zenith:['#101c38','#8daabd','#70abd7'].map(c=>new T.Color(c)),
  sunlight:['#acbfdf','#ffd4a0','#fff0d8'].map(c=>new T.Color(c)),
};
function skyColour(out:T.Color,colours:T.Color[],elevation:number){
  return out.lerpColors(colours[0],colours[1],T.MathUtils.smoothstep(elevation,-6,6))
    .lerp(colours[2],T.MathUtils.smoothstep(elevation,6,21));
}
function Sky({horizon,zenith,dusk,elevation,axis,look}:{horizon:string;zenith:string;dusk?:React.RefObject<number>;elevation?:number;axis?:T.Vector3;look?:ReturnType<typeof daylightLook>}){
  const uniforms=useMemo(()=>({horizon:{value:new T.Color(horizon)},zenith:{value:new T.Color(zenith)},sunDir:{value:new T.Vector3()},phase:{value:new T.Vector3()}}),[horizon,zenith]);
  const sky=useMemo(()=>[new T.Color(horizon),new T.Color('#172b38'),new T.Color(zenith),new T.Color('#101c38')],[horizon,zenith]);
  useFrame(()=>{
    if(axis){
      uniforms.sunDir.value.copy(axis);
      uniforms.phase.value.set(look?.warmth??1,look?.daylight??1,look?.direct??1);
    }
    if(elevation!==undefined){
      skyColour(uniforms.horizon.value,daylightColours.horizon,elevation);
      skyColour(uniforms.zenith.value,daylightColours.zenith,elevation);return;
    }
    if(!dusk)return;
    const t=filmDusk(dusk.current);
    uniforms.horizon.value.lerpColors(sky[0],sky[1],t);uniforms.zenith.value.lerpColors(sky[2],sky[3],t);
  });
  return <mesh frustumCulled={false} renderOrder={-1000}>
    <sphereGeometry args={[1,24,12]}/>
    <shaderMaterial side={T.BackSide} depthWrite={false} uniforms={uniforms}
      vertexShader={`varying vec3 direction; void main(){
        direction=position;
        vec4 clip=projectionMatrix*vec4(mat3(viewMatrix)*position,1.);
        gl_Position=clip.xyww;
      }`}
      fragmentShader={`uniform vec3 horizon,zenith,sunDir,phase; varying vec3 direction;
        ${axis?eveningSky:''}
        void main(){
          float h=smoothstep(-.02,.65,normalize(direction).y);
          vec3 base=mix(horizon,zenith,h);
          gl_FragColor=vec4(${axis?'litSky(normalize(direction),sunDir,base,phase)':'base'},1.);
          #include <tonemapping_fragment>
          #include <colorspace_fragment>
        }`}/>
  </mesh>;
}

export type RallySeek=(step:-1|1|'hit')=>void;
export type LoadProgress = {done:number;total:number;stage:'geometry'|'imagery'};
type LoadingProps = {onProgress:(progress:LoadProgress)=>void;onFailure:()=>void};

function World({data,light,context,crowd,quietMorning,crowdMoving,closedStudyRoof,compareStands,onReady,onProgress,onFailure,panorama,sun,onShade,selectedVenue,roofs,reducedMotion,onRoof,track}:LoadingProps&{track?:FilmTrack;panorama:boolean;quietMorning:boolean;crowdMoving:boolean;closedStudyRoof:boolean;compareStands:boolean;selectedVenue:string;data:ContextData;light:Light;context:boolean;crowd:boolean;onReady:(seats:number)=>void;sun:Sun;onShade:(result:ShadeResult|null)=>void;roofs:RoofMotion;reducedMotion:boolean;onRoof:(status:RoofStatus)=>void}) {
  const root=useRef<T.Group>(null);
  const invalidate=useThree(state=>state.invalidate);
  const model=useMemo(()=>({
    groups:new Map<string,T.Group>(),arena:null as ReturnType<typeof buildArena>|null,
    audiences:new Map<T.Group,ReturnType<typeof bindSpectators>>(),
    treesReady:false,groundReady:false,releaseGround:()=>{},releaseTrees:()=>{},
  }),[data]);
  const [revision,refresh]=useState(0);
  useLayoutEffect(()=>{if(root.current)roofs.bind(root.current);},[roofs]);
  const lastRoof=useRef<RoofStatus>('open');
  const selected=selectedVenue==='all'?'rla':selectedVenue;
  const preparingFilm=!!track;
  const plan=useMemo(()=>{
    if(preparingFilm)return ['landscape',...destinations.map(d=>d.id)];
    if(!context && selectedVenue!=='all')return [selected];
    return [...new Set([selected,...(context?['landscape']:[]),'mca','1573','kia','west',...destinations.map(d=>d.id)])];
  },[context,selected,selectedVenue,preparingFilm]);
  useFrame((state,delta)=>{
    const river=model.groups.get('landscape')?.userData.riverTime;
    if(river&&!reducedMotion&&context)river.value=track?track.seconds.current:river.value+Math.min(delta,.1);
    if(crowd)for(const [group,tick] of model.audiences)if(group.visible)tick(state.camera,delta,crowdMoving&&!document.hidden);
    const status=track
      ?roofs.setFilmClosure(filmRoof(track.cue,track.seconds.current),track.cue==='nightfall'?'opening':'closing')
      :roofs.advance(light==='rain'||closedStudyRoof,reducedMotion,delta);
    if(status!==lastRoof.current){lastRoof.current=status;onRoof(status);}
    if(!track&&roofs.moving)invalidate();
  },-1);
  useEffect(()=>{
    const parent=root.current!;
    return ()=>{
      model.releaseGround();model.releaseTrees();
      for(const group of model.groups.values()){parent.remove(group);disposeModel(group);}
      model.groups.clear();model.audiences.clear();model.arena=null;model.groundReady=false;model.treesReady=false;
    };
  },[model]);

  // One venue per browser task lets input and the progress bar paint between
  // builds. A camera change reprioritises pending venues and reuses finished ones.
  useEffect(()=>{
    const parent=root.current!;
    let frame=0,timer=0,cancelled=false,presented=false;
    const required=panorama?plan:[selected];
    const nextFrame=()=>{frame=requestAnimationFrame(()=>{timer=window.setTimeout(step,0);});};
    function step(){
      if(cancelled)return;
      try {
        const pending=plan.find(id=>!model.groups.has(id));
        const done=required.filter(id=>model.groups.has(id)).length;
        if(!presented){
          if(done<required.length)onProgress({stage:'geometry',done,total:required.length});
          else if(required.includes('landscape')&&(!model.groundReady||(preparingFilm&&!model.treesReady)))onProgress({stage:'imagery',done,total:done});
          else {
            presented=true;
            onReady(model.arena?.seats??0);
          }
        }
        if(pending){
          let group:T.Group;
          if(pending==='1573'){
            model.arena=buildArena();group=model.arena.group;
          }else group=buildContext(data,pending);
          model.groups.set(pending,group);
          if(pending==='landscape'){
            model.releaseGround=addGroundPhotography(group,invalidate,()=>{model.groundReady=true;invalidate();});
            model.releaseTrees=addParkTrees(group,invalidate,()=>{model.treesReady=true;invalidate();});
          }
          parent.add(group);
          model.audiences.set(group,bindSpectators(group,invalidate));
          roofs.bind(parent);refresh(n=>n+1);invalidate();
        }
        if(pending||!presented)nextFrame();
      } catch {onFailure();}
    }
    nextFrame();
    return ()=>{cancelled=true;cancelAnimationFrame(frame);clearTimeout(timer);};
  },[model,plan,selected,panorama,data,roofs,onReady,onProgress,onFailure,invalidate,preparingFilm]);
  const lampPower=quietMorning?0:light==='night'||(sun&&!sun.aboveHorizon)?5:light==='golden'?1:.08;
  useLayoutEffect(()=>{
    for(const [id,group] of model.groups){
      if(id==='landscape'){
        for(const child of group.children)child.visible=!!child.userData.alwaysVisible||context;
      }else group.visible=venueVisible(id,selectedVenue,context);
      group.traverse(child=>{
        if(child.name==='precinct-spectators')child.visible=crowd;
        // Leave the physical screen housings and dim the unlit printed graphics.
        if(child instanceof T.Mesh&&child.userData.printedIndices!==undefined){
          child.geometry.setDrawRange(0,quietMorning?child.userData.printedIndices:Infinity);
          child.material.color.setScalar(quietMorning ? .1 : 1);
        }
      });
    }
    if(model.arena){
      model.arena.crowd.visible=crowd;
      model.arena.lamps.traverse(o=>{if(o instanceof T.Mesh)(o.material as T.MeshStandardMaterial).emissiveIntensity=lampPower;});
    }
    invalidate();
  },[revision,model,lampPower,context,crowd,quietMorning,selectedVenue,invalidate]);
  useEffect(()=>{
    if(!compareStands||!sun||!sun.aboveHorizon||!model.arena){onShade(null);return;}
    // Structural geometry only. Tiny seat/crowd
    // details are excluded from the coarse head-height shade comparison.
    const arena=model.arena;
    const frame=requestAnimationFrame(()=>{
      const blockers:T.Object3D[]=[];
      root.current?.updateWorldMatrix(true,true);
      (context?[...model.groups.values()]:[arena.group]).forEach(group=>group.traverse(obj=>{
        if(obj instanceof T.Mesh&&obj.castShadow&&!(obj instanceof T.InstancedMesh))blockers.push(obj);
      }));
      const ray=new T.Raycaster();ray.near=.06;ray.far=700;
      const direction=new T.Vector3(...sun.direction);
      const result={} as ShadeResult;
      for(const stand of STANDS){
        result[stand]=standSamples(stand).filter(position=>{ray.set(new T.Vector3(...position),direction);return ray.intersectObjects(blockers,false).length>0;}).length;
      }
      onShade(result);
    });
    return()=>cancelAnimationFrame(frame);
  },[sun,context,model,revision,onShade,compareStands]);
  return <group ref={root}/>;
}

function PrepareFilm({onPrepared}:{onPrepared:()=>void}){
  // Read the same decoded resources used by the actors. Suspense waits for all
  // of them even when an individual court is outside the opening camera shot.
  useGLTF(athleteModelUrl);
  useGLTF(courtCrewUrl);
  useLoader(T.FileLoader,athleteMotionUrl,loader=>loader.setResponseType('arraybuffer'));
  const {gl,scene,camera,invalidate}=useThree();
  useEffect(()=>{
    let current=true,frame=0;
    async function prepare(){
      await spectatorImagesSettled();
      if(!current)return;
      // The renderer falls back to ordinary program compilation if needed.
      try{await gl.compileAsync(scene,camera);}catch{/* The next render compiles on drivers without async support. */}
      if(!current)return;
      invalidate();frame=requestAnimationFrame(()=>{if(current)onPrepared();});
    }
    void prepare();
    return ()=>{current=false;cancelAnimationFrame(frame);};
  },[gl,scene,camera,invalidate,onPrepared]);
  return null;
}

type FilmProps={chapter:number|null;playing:boolean;onCut:()=>void};
type Court=ReturnType<typeof courtDirectory>[number];
type FocusProps={onFocus:(court:string|null|undefined)=>void};
function Rig({time,reducedMotion,ready,faces,storm,areas,data,selectedVenue,context,onFocus,shot,rotate,rain,language,onInteract,canvasRef,compassRef,chapter,playing,onCut,featured,filmTime}:FocusProps&{time:React.RefObject<number>;reducedMotion:boolean;ready:boolean;faces:T.Vector3[];storm:ReturnType<typeof stormLayout>;data:ContextData;areas:ReturnType<typeof cameraFootprints>;selectedVenue:string;context:boolean;filmTime:React.RefObject<number>;shot:Shot;rotate:boolean;rain:boolean;language:Language;onInteract:()=>void;compassRef:React.RefObject<HTMLElement|null>;canvasRef:React.RefObject<HTMLCanvasElement|null>;featured?:Court}&FilmProps) {
  const {camera,gl,scene,invalidate,size}=useThree();
  const controls=useRef<ComponentRef<typeof OrbitControls>>(null);
  const match=chapter===null&&featured?shot.match:undefined;
  const seated=chapter===null&&(!!match||shot.section!==undefined||shot.view==='seat'&&shot.preset===true);
  const gaze=useRef({yaw:0,pitch:0,fov:55});
  const walk=useRef(0);
  const aspect=size.width/Math.max(size.height,1);
  const minFov=match?12:30;
  useLayoutEffect(()=>{
    if(match!=='walk'&&match!=='tunnel')walk.current=0;
    if(!seated)return;
    gaze.current={yaw:0,pitch:0,fov:match?matchFov(match,aspect):shot.destination==='rla'?56:51};
    invalidate();
  },[shot,seated,match,aspect,invalidate]);
  const [transitioning,setTransitioning]=useState(true);
  const manual=useRef(false);
  const readFocus=useMemo(()=>trackCameraFocus(areas,selectedVenue,context),[areas,selectedVenue,context]);
  const lastFocus=useRef<string|null|undefined>(undefined);
  useEffect(()=>{lastFocus.current=undefined;onFocus(undefined);},[shot,chapter,onFocus]);
  useEffect(()=>{if(!manual.current)setTransitioning(true);},[size.width,size.height]);
  useEffect(()=>{canvasRef.current=gl.domElement;return()=>{canvasRef.current=null;};},[gl,canvasRef]);
  useEffect(()=>{
    const element=gl.domElement;
    element.tabIndex=0;
    element.setAttribute('aria-label',getTranslator(language)('三维球场。方向键旋转，加减键缩放。'));
    let pointer:number|null=null,x=0,y=0;
    const sensitivity=.004;
    const down=(e:PointerEvent)=>{if(!seated||pointer!==null)return;pointer=e.pointerId;x=e.clientX;y=e.clientY;element.setPointerCapture(pointer);};
    const move=(e:PointerEvent)=>{
      if(e.pointerId!==pointer)return;
      gaze.current.yaw-=(e.clientX-x)*sensitivity;
      gaze.current.pitch=T.MathUtils.clamp(gaze.current.pitch+(e.clientY-y)*sensitivity,-1.1,1.48);
      x=e.clientX;y=e.clientY;invalidate();
    };
    const release=(e:PointerEvent)=>{if(e.pointerId===pointer)pointer=null;};
    const wheel=(e:WheelEvent)=>{if(seated){e.preventDefault();gaze.current.fov=T.MathUtils.clamp(gaze.current.fov+e.deltaY*.033,minFov,78);invalidate();}};
    function keyboard(event:KeyboardEvent){
      const orbit=controls.current;
      if(chapter!==null || event.ctrlKey || event.metaKey || event.altKey || !orbit || !['ArrowLeft','ArrowRight','ArrowUp','ArrowDown','+','=','-'].includes(event.key))return;
      event.preventDefault();manual.current=true;setTransitioning(false);onInteract();
      if(seated){
        if(event.key==='ArrowLeft')gaze.current.yaw+=.12;
        if(event.key==='ArrowRight')gaze.current.yaw-=.12;
        if(event.key==='ArrowUp'||event.key==='ArrowDown')gaze.current.pitch=T.MathUtils.clamp(gaze.current.pitch+(event.key==='ArrowUp'?.1:-.1),-1.1,1.48);
        if('+=-'.includes(event.key))gaze.current.fov=T.MathUtils.clamp(gaze.current.fov+(event.key==='-'?4:-4),minFov,78);
        invalidate();return;
      }
      const offset=camera.position.clone().sub(orbit.target),sphere=new T.Spherical().setFromVector3(offset);
      if(event.key==='ArrowLeft')sphere.theta-=.12;
      if(event.key==='ArrowRight')sphere.theta+=.12;
      if(event.key==='ArrowUp')sphere.phi=Math.max(.01,sphere.phi-.10);
      if(event.key==='ArrowDown')sphere.phi=Math.min(orbit.maxPolarAngle,sphere.phi+.10);
      if('+=-'.includes(event.key))sphere.radius=T.MathUtils.clamp(sphere.radius*(event.key==='-'?1.2:1/1.2),orbit.minDistance,orbit.maxDistance);
      camera.position.copy(orbit.target).add(offset.setFromSpherical(sphere));orbit.update();invalidate();
    }
    element.addEventListener('keydown',keyboard);
    element.addEventListener('pointerdown',down);element.addEventListener('pointermove',move);
    element.addEventListener('pointerup',release);element.addEventListener('pointercancel',release);
    element.addEventListener('wheel',wheel,{passive:false});
    return ()=>{element.removeEventListener('keydown',keyboard);element.removeEventListener('pointerdown',down);element.removeEventListener('pointermove',move);element.removeEventListener('pointerup',release);element.removeEventListener('pointercancel',release);element.removeEventListener('wheel',wheel);};
  },[camera,gl,language,onInteract,invalidate,seated,chapter,minFov]);
  const destination=useMemo(()=>{
    if(shot.storm){
      return {target:storm.target,offset:new T.Spherical().setFromVector3(storm.eye)};
    }
    if(shot.home){
      const {target,offset}=homeCamera(size.width/size.height,window.matchMedia('(orientation: portrait)').matches);
      return {target:new T.Vector3(...target),offset:new T.Spherical().setFromVector3(new T.Vector3(...offset))};
    }
    const venue=shot.stand?undefined:destinations.find(d=>d.id===shot.destination);
    if(shot.section!==undefined&&isRoofed(shot.destination)&&featured){
      const eye=sectionEye(shot.destination,shot.section);
      if(eye){
        const targetY=shot.destination==='rla'?3.7:1.9;
        const target=new T.Vector3(featured.x,targetY,featured.z);
        return {target,offset:new T.Spherical().setFromVector3(new T.Vector3(eye[0],eye[1]-targetY,eye[2]))};
      }
    }
    if(shot.preset){
      const {target,offset}=presetCamera(shot.view,shot.destination,featured,data,size.width/size.height);
      return {target,offset:new T.Spherical().setFromVector3(offset)};
    }
    if(shot.court&&featured){
      const target=new T.Vector3(featured.x,featured.y+1,featured.z);
      const offset=new T.Vector3(-11,21,28).applyAxisAngle(new T.Vector3(0,1,0),featured.rotation);
      return {target,offset:new T.Spherical().setFromVector3(offset)};
    }
    const target=new T.Vector3(...(venue?.target ?? (shot.stand ? [0,1,0] as const : cameras[shot.view].target)));
    const offset=venue ? new T.Vector3(...venue.offset) : new T.Vector3(...(shot.stand ? standCameras[shot.stand] : cameras[shot.view].position)).sub(target);
    if(shot.view!=='seat'){
      const fit=shot.view==='ao'&&!venue?1.68:1.23;
      offset.multiplyScalar(Math.max(1,Math.min(2.9,fit*size.height/size.width)));
    }
    return {target,offset:new T.Spherical().setFromVector3(offset)};
  },[shot,featured,data,size.width,size.height,storm]);
  const scratch=useMemo(()=>({offset:new T.Vector3(),sphere:new T.Spherical()}),[]);
  const firstFrame=useRef(true);
  const cut=useRef(false);
  useLayoutEffect(()=>{cut.current=false;invalidate();},[chapter,invalidate]);
  useLayoutEffect(()=>{firstFrame.current=true;setTransitioning(true);invalidate();},[shot.section,shot.storm,match,chapter,invalidate]);
  // A shared storm link opens a temporary view. A preset cannot reproduce
  // an orbit the visitor has panned, rotated or zoomed. Seats keep their gaze
  // separately and an explicit navigation always wins over the saved orbit.
  const previousShot=useRef(shot);
  const savedOrbit=useRef<{position:T.Vector3;target:T.Vector3;manual:boolean}|null>(null);
  const placeOrbit=useCallback((position:T.Vector3,target:T.Vector3)=>{
    const orbit=controls.current;
    if(!orbit)return;
    // Consume any remaining drag or pan inertia before restoring the pose.
    const damping=orbit.enableDamping;
    orbit.enableDamping=false;
    orbit.update();
    orbit.enableDamping=damping;
    camera.position.copy(position);
    orbit.target.copy(target);
    orbit.update();
    invalidate();
  },[camera,invalidate]);
  const wasRaining=useRef(rain);
  useLayoutEffect(()=>{
    const starting=rain&&!wasRaining.current;
    wasRaining.current=rain;
    const orbit=controls.current;
    if(starting&&chapter===null&&!seated&&orbit){
      placeOrbit(camera.position.clone(),orbit.target.clone());
      setTransitioning(false);
    }
  },[rain,chapter,seated,camera,placeOrbit]);
  useLayoutEffect(()=>{
    const previous=previousShot.current,orbit=controls.current;
    previousShot.current=shot;
    if(previous.serial!==shot.serial)savedOrbit.current=null;
    else if(shot.storm&&!previous.storm&&orbit){
      savedOrbit.current={position:camera.position.clone(),target:orbit.target.clone(),manual:manual.current};
    }
    const restore=previous.storm&&!shot.storm&&!seated&&orbit?savedOrbit.current:null;
    if(!shot.storm)savedOrbit.current=null;
    if(restore){
      firstFrame.current=false;
      placeOrbit(restore.position,restore.target);
    }
    manual.current=restore?.manual??false;
    setTransitioning(!restore);
    invalidate();
  },[shot,seated,camera,invalidate,placeOrbit]);
  useEffect(()=>{if(chapter===null&&camera instanceof T.PerspectiveCamera){camera.fov=shot.storm?49:43;camera.updateProjectionMatrix();invalidate();}},[camera,chapter,seated,shot.storm,invalidate]);
  useFrame((_,delta)=>{
    const orbit=controls.current;
    if(!orbit)return;
    if(chapter!==null){
      const take=film[chapter];
      const u=T.MathUtils.clamp(filmTime.current/take.seconds,0,1);
      const ease=u*u*(3-2*u);
      const {offset}=scratch;
      orbit.target.fromArray(take.look).lerp(offset.fromArray(take.lookTo),ease);
      camera.position.fromArray(filmPosition(take,ease));
      if(camera instanceof T.PerspectiveCamera){
        const fov=filmFieldOfView(take,size.width/Math.max(1,size.height));
        if(camera.fov!==fov){camera.fov=fov;camera.updateProjectionMatrix();}
      }
      orbit.update();
      if(playing&&u>=1&&!cut.current){cut.current=true;onCut();}
    }else if(seated){
      const {sphere,offset}=scratch;
      if(match&&featured){
        const goal=match==='walk'?1:0;
        if(reducedMotion)walk.current=goal;
        else if(ready&&walk.current!==goal){
          const step=Math.min(delta,.1)/5;
          walk.current+=T.MathUtils.clamp(goal-walk.current,-step,step);
          invalidate();
        }
        matchCamera(featured,match,time.current,walk.current,aspect,gaze.current.fov,camera.position,orbit.target,faces);
        offset.copy(camera.position).sub(orbit.target);
      }else{
        offset.setFromSpherical(destination.offset);
        camera.position.copy(destination.target).add(offset);
      }
      sphere.setFromVector3(offset.negate());
      sphere.theta+=gaze.current.yaw;
      sphere.phi=T.MathUtils.clamp(sphere.phi-gaze.current.pitch,.06,Math.PI-.10);
      orbit.target.copy(camera.position).add(offset.setFromSpherical(sphere));
      camera.lookAt(orbit.target);
      if(camera instanceof T.PerspectiveCamera&&camera.fov!==gaze.current.fov){camera.fov=gaze.current.fov;camera.updateProjectionMatrix();}
    }else if(transitioning){
      const {offset,sphere}=scratch;
      sphere.setFromVector3(offset.copy(camera.position).sub(orbit.target));
      const end=destination.offset;
      const angle=Math.atan2(Math.sin(end.theta-sphere.theta),Math.cos(end.theta-sphere.theta));
      const snap=firstFrame.current || window.matchMedia('(prefers-reduced-motion: reduce)').matches;
      const a=snap ? 1 : 1-Math.exp(-Math.min(delta,.35)*6.5);
      firstFrame.current=false;
      sphere.theta+=angle*a;
      sphere.phi=T.MathUtils.lerp(sphere.phi,end.phi,a);
      sphere.radius=T.MathUtils.lerp(sphere.radius,end.radius,a);
      orbit.target.lerp(destination.target,a);
      camera.position.copy(orbit.target).add(offset.setFromSpherical(sphere));
      orbit.update();
      if(a===1 || (Math.abs(angle)<.001 && Math.abs(sphere.phi-end.phi)<.001 && Math.abs(sphere.radius-end.radius)<.025 && orbit.target.distanceTo(destination.target)<.025))setTransitioning(false);
      else invalidate();
    }
    if(compassRef.current){
      const bearing=Math.round(T.MathUtils.radToDeg(orbit.getAzimuthalAngle()-ARENA_LOCATION.rotation));
      const transform=`rotate(${bearing}deg)`;
      if(compassRef.current.style.transform!==transform)compassRef.current.style.transform=transform;
    }
    if(camera instanceof T.PerspectiveCamera){
      const distance=camera.position.distanceTo(orbit.target);
      if(!seated&&chapter===null&&!transitioning&&(manual.current||rotate||shot.home||shot.preset&&shot.view==='ao')){
        const focus=readFocus(camera);
        if(focus!==lastFocus.current){lastFocus.current=focus;onFocus(focus);}
      }
      const near=T.MathUtils.clamp(distance*.01,.1,12);
      const far=shot.storm&&chapter===null?distance+1400:4000;
      if(Math.abs(camera.near-near)>.01||Math.abs(camera.far-far)>.1){
        camera.near=near;camera.far=far;camera.updateProjectionMatrix();
      }
      if(scene.fog instanceof T.Fog){
        scene.fog.near=distance+(rain?18:65);
        scene.fog.far=scene.fog.near+(shot.storm?820:rain?210:450)+distance*.65;
      }
    }
  });
  // A preset owns the camera until it settles; orbit must not keep nudging its
  // position away from the completion threshold. Disable residual damping too.
  return <OrbitControls ref={controls} enabled={chapter===null&&!seated} makeDefault zoomToCursor screenSpacePanning={false} enableDamping={!transitioning&&chapter===null} dampingFactor={.075} minDistance={1.5} maxDistance={2700} maxPolarAngle={Math.PI*.488} autoRotate={rotate&&!transitioning&&chapter===null&&!seated} autoRotateSpeed={.45} zoomSpeed={.7} target={cameras.hero.target} onStart={()=>{manual.current=true;setTransitioning(false);onInteract();}}/>;
}

function Scene({seek,halfSpeed,matchAudio,quietMorning,movingSun,shadowCourt,onFilmPrepared,onFocus,data,shot,light:atlasLight,compareStands,closedStudyRoof:atlasRoof,rotate,context,crowd,markers,rally,ready,onProgress,onFailure,onSelect,onReady,onInteract,canvasRef,compassRef,language,theme,sun:atlasSun,onShade,onRoof,reducedMotion,chapter,playing,onCut}:FocusProps&LoadingProps&{seek:React.RefObject<RallySeek|null>;halfSpeed:boolean;matchAudio:MatchAudio|null;quietMorning:boolean;movingSun:boolean;shadowCourt?:string|null;onFilmPrepared:()=>void;ready:boolean;compareStands:boolean;closedStudyRoof:boolean;data:ContextData;shot:Shot;light:Light;rotate:boolean;context:boolean;crowd:boolean;markers:boolean;rally:boolean;onSelect:(id:string,court?:string)=>void;onReady:(seats:number)=>void;onInteract:()=>void;compassRef:React.RefObject<HTMLElement|null>;canvasRef:React.RefObject<HTMLCanvasElement|null>;language:Language;theme:Theme;sun:Sun;onShade:(result:ShadeResult|null)=>void;reducedMotion:boolean;onRoof:(status:RoofStatus)=>void}&FilmProps){
  const compactViewport=useThree(s=>s.size.width<800);
  const filmTime=useRef(0),filmTick=useRef<number|null>(null);
  const take=chapter!==null?film[chapter]:undefined;
  const track=useMemo(()=>take?{seconds:filmTime,cue:take.cue}:undefined,[take]);
  const dusk=track?.cue==='nightfall'?filmTime:undefined;
  const light=take?(take.cue==='rain'?'rain':'golden'):atlasLight;
  const sun=take?null:atlasSun,closedStudyRoof=!take&&atlasRoof;
  useLayoutEffect(()=>{filmTime.current=0;},[chapter]);
  useLayoutEffect(()=>{
    const reset=()=>{filmTick.current=null;};
    reset();document.addEventListener('visibilitychange',reset);
    return ()=>document.removeEventListener('visibilitychange',reset);
  },[playing,chapter]);
  useFrame(()=>{
    if(!take||!playing||document.hidden)return;
    const now=performance.now();
    if(filmTick.current!==null)filmTime.current=Math.min(take.seconds,filmTime.current+(now-filmTick.current)/1000);
    filmTick.current=now;
  },-4);
  const night=light==='night'||!!sun&&!sun.aboveHorizon,golden=light==='golden'||!!sun&&sun.aboveHorizon&&sun.elevation<15;
  const selectedVenue=chapter!==null?film[chapter].venue:shot.destination??(shot.view==='ao'?'all':shot.view==='precinct'?'mca':'1573');
  const inBowl=!!take?.interior||(chapter===null&&(shot.section!==undefined||!!shot.match&&isRoofed(selectedVenue)));
  const showPrecinct=(context||!!shot.storm)&&!inBowl;
  const atlasRoofs=useMemo(()=>new RoofMotion(),[]),filmRoofs=useMemo(()=>new RoofMotion(),[]);
  const roofs=take?filmRoofs:atlasRoofs;
  const courts=useMemo(()=>courtDirectory(data),[data]);
  const [kiaSettled,setKiaSettled]=useState(false);
  const areas=useMemo(()=>cameraFootprints(data,courts),[data,courts]);
  const atVenue=useMemo(()=>venueCourts(courts,selectedVenue),[courts,selectedVenue]);
  const featured=atVenue.find(c=>c.key===shot.court)??(atVenue.length===1||shot.match?atVenue[0]:undefined);
  const faces=useMemo(()=>[new T.Vector3(),new T.Vector3()],[featured]);
  const courtside=!!shot.match&&!take;
  const flash=useMemo(()=>new T.Vector4(0,0,0,-1),[]);
  const aspect=useThree(s=>s.size.width/Math.max(1,s.size.height));
  const sites=useMemo(()=>stormSites(courts),[courts]);
  const storm=useMemo(()=>{
    const centre=destinations.find(d=>d.id===selectedVenue)?.target??cameras.hero.target;
    const {x,z}=selectedVenue==='all'?sites[0].position:featured??{x:centre[0],z:centre[2]};
    return stormLayout(sites,x,z,aspect);
  },[sites,featured,selectedVenue,aspect]);
  const away=featured&&featured.venue!=='1573'?featured:undefined;
  const audibleCourts=useMemo(()=>courts.filter(c=>venueVisible(c.venue,selectedVenue,showPrecinct)),[courts,selectedVenue,showPrecinct]);
  const time=useRef(-.16),previous=useRef<number|null>(null);
  const invalidate=useThree(s=>s.invalidate);
  useLayoutEffect(()=>{
    if(!featured||!shot.match||take||rally)return;
    const side=shot.match==='near'?0:shot.match==='far'?1:undefined;
    seek.current=step=>{
      time.current=step==='hit'?nextImpact(time.current+featured.phase,featured.key,side)-featured.phase:time.current+step*.02;
      invalidate();
    };
    return()=>{seek.current=null;};
  },[featured,shot.match,take,rally,seek,invalidate]);
  useEffect(()=>{
    const reset=()=>{previous.current=null;};reset();
    document.addEventListener('visibilitychange',reset);
    return()=>document.removeEventListener('visibilitychange',reset);
  },[rally]);
  useFrame(()=>{
    if(!rally||document.hidden)return;
    const now=performance.now();
    if(previous.current!==null)time.current+=(now-previous.current)/(halfSpeed&&!take&&shot.match?2000:1000);
    previous.current=now;
  },-3);
  // The grounds camera can cross several venue focus boundaries in one drag.
  // Its sunlight covers Melbourne Park in world coordinates throughout the orbit.
  const groundsShadow=!take&&(shot.home||shot.view==='ao'||shot.view==='precinct');
  const shadowExtent=groundsShadow?860:courtside?42:105;
  const lightingCourt=groundsShadow?undefined:shadowCourt;
  const lightTarget=useMemo(()=>{
    const target=new T.Object3D();
    if(groundsShadow){target.position.set(320,0,55);return target;}
    const court=courts.find(c=>c.key===lightingCourt);
    const venue=destinations.find(d=>d.id===(lightingCourt??selectedVenue));
    if(court)target.position.set(court.x,court.y,court.z);
    else if(venue)target.position.set(venue.target[0],0,venue.target[2]);
    return target;
  },[courts,lightingCourt,selectedVenue,groundsShadow]);
  const ink=!take&&theme==='ink', rain=light==='rain';
  const stormNight=rain&&!ink&&!take&&(!!shot.storm||!!shot.home||shot.view==='ao'||shot.view==='precinct');
  const evening=!take&&!ink&&light==='golden'&&selectedVenue==='rla'&&shot.section!==undefined;
  const atmosphere=!take&&!ink&&(!!sun||light==='golden');
  const look=sun?daylightLook(sun.elevation):undefined;
  const floodPower=quietMorning?0:light==='night'?1:sun?1-T.MathUtils.smoothstep(sun.elevation,-1,7):0;
  const bg=rain?(ink?'#dde3df':stormNight?'#171e30':'#485769'):ink?'#f3f0e6':night?'#172b38':golden?'#d6c5ab':'#cbdde9';
  const fill=useRef<T.HemisphereLight>(null),keyLight=useRef<T.DirectionalLight>(null);
  const shadowSize=groundsShadow?(compactViewport?2048:4096):sun?(movingSun?(compactViewport?1024:2048):(compactViewport?2048:4096)):2048;
  const sunPosition=useMemo(()=>{
    const distance=groundsShadow?1000:sun?300:golden?Math.hypot(65,24,38):Math.hypot(40,80,30);
    const axis=sun?new T.Vector3(...sun.direction):evening?eveningSun:new T.Vector3(golden?-65:-40,golden?24:80,golden?38:-30);
    return lightTarget.position.clone().addScaledVector(axis.clone().normalize(),distance);
  },[groundsShadow,sun,golden,evening,lightTarget]);
  const skyAxis=useMemo(()=>sunPosition.clone().sub(lightTarget.position).normalize(),[sunPosition,lightTarget]);
  useLayoutEffect(()=>{
    // Three allocates the shadow target once. Resize it with the texture sampling grid.
    const shadow=keyLight.current?.shadow;
    if(!shadow)return;
    // Keep the light layout stable in rain. A new light still needs one valid
    // depth texture, but the overcast sky casts no directional shadows.
    if(!rain){
      shadow.mapSize.set(shadowSize,shadowSize);
      shadow.map?.setSize(shadowSize,shadowSize);
    }else if(!shadow.map)shadow.mapSize.set(1,1);
    if(!shadow.map)shadow.needsUpdate=true;
  },[shadowSize,rain,groundsShadow,dusk,sun!==null]);
  const palette=useMemo(()=>['#e4eff8','#8299c3','#b1a788','#26362e','#ffd4a0','#acbfdf','#d6c5ab','#172b38','#b9cdfb','#ffb467'].map(c=>new T.Color(c)),[]);
  useFrame(({scene})=>{
    if(sun&&look&&!ink&&fill.current&&keyLight.current){
      const daylight=T.MathUtils.smoothstep(sun.elevation,-6,8);
      fill.current.color.lerpColors(palette[1],palette[0],daylight).lerp(palette[8],look.warmth*.7);
      fill.current.groundColor.lerpColors(palette[3],palette[2],daylight);
      fill.current.intensity=T.MathUtils.lerp(.7,1,daylight);
      skyColour(keyLight.current.color,daylightColours.sunlight,sun.elevation);
      keyLight.current.color.lerp(palette[9],look.warmth*.65);
      // While the roof travels the moving geometry casts its own shadows.
      // Once sealed, exclude sunlight leaking through seams in the model.
      const sheltered=closedStudyRoof&&inBowl&&roofs.status==='closed';
      keyLight.current.intensity=sheltered?0:Math.max(0,Math.sin(T.MathUtils.degToRad(sun.elevation))*3.3);
      if(scene.background instanceof T.Color)skyColour(scene.background,daylightColours.horizon,sun.elevation);
      if(scene.fog instanceof T.Fog)skyColour(scene.fog.color,daylightColours.horizon,sun.elevation);
      return;
    }
    if(!dusk||!fill.current||!keyLight.current)return;
    const t=filmDusk(dusk.current);
    fill.current.color.lerpColors(palette[0],palette[1],t);
    fill.current.groundColor.lerpColors(palette[2],palette[3],t);
    fill.current.intensity=T.MathUtils.lerp(1.35,.68,t);
    keyLight.current.color.lerpColors(palette[4],palette[5],t);
    keyLight.current.intensity=T.MathUtils.lerp(2.6,.09,t);
    if(scene.background instanceof T.Color)scene.background.lerpColors(palette[6],palette[7],t);
    if(scene.fog instanceof T.Fog)scene.fog.color.lerpColors(palette[6],palette[7],t);
  });
  return <>
    <color key={dusk?'dusk-bg':sun?'solar-bg':'bg'} attach="background" args={[bg]}/><fog key={dusk?'dusk-fog':sun?'solar-fog':'fog'} attach="fog" args={[bg,120,650]}/>
    {ink&&<InkLandscape/>}
    {ink ? <SceneEffects/> : <Sky key={sun?'solar-sky':atmosphere?'evening-sky':dusk?'dusk-sky':'sky'} axis={atmosphere?skyAxis:undefined} look={look} elevation={sun?.elevation} dusk={dusk} horizon={bg} zenith={rain?(stormNight?'#030712':'#283847'):night?'#101c38':golden?'#8daabd':'#70abd7'}/>}
    {atmosphere&&<SunAtmosphere sun={keyLight} look={look} compact={compactViewport} reducedMotion={reducedMotion}/>}
    <hemisphereLight ref={fill} key={dusk?'dusk-fill':sun?'solar-fill':'fill'} args={[stormNight?'#879ed0':night?'#8299c3':evening?'#b9cdfb':'#e4eff8',night?'#26362e':rain?'#81959b':evening?'#c19b89':'#b1a788',night?.85:rain?1.8:sun?1.0:evening?1.55:golden?1.35:1.75]}/>
    <directionalLight ref={keyLight} target={lightTarget} key={groundsShadow?'grounds-sun':dusk?'dusk-key':sun?'solar':'mood'} position={sunPosition} color={rain?(stormNight?'#a3c6ff':'#c5dcf2'):evening?'#ffb467':golden?'#ffd4a0':'#fff0d8'} intensity={rain?.4:sun?(sun.aboveHorizon?Math.max(.3,Math.sin(sun.elevation*Math.PI/180)*3.3):0):night?.1:evening?4.3:golden?2.6:2.05} castShadow shadow-intensity={rain?0:1} shadow-autoUpdate={!rain} shadow-mapSize={[shadowSize,shadowSize]} shadow-camera-left={-shadowExtent} shadow-camera-right={shadowExtent} shadow-camera-top={shadowExtent} shadow-camera-bottom={-shadowExtent} shadow-camera-far={groundsShadow?2000:700} shadow-normalBias={courtside?.012:.04} shadow-bias={courtside?-.000016:-.00005}/>
    {!quietMorning&&night&&selectedVenue==='1573'&&shot.view==='seat'&&<><pointLight position={[lightTarget.position.x-18,18,lightTarget.position.z]} intensity={shot.destination&&shot.destination!=='1573'?560:1600} distance={85} decay={2} color="#e7f2ff"/><pointLight position={[lightTarget.position.x+18,18,lightTarget.position.z]} intensity={shot.destination&&shot.destination!=='1573'?560:1600} distance={85} decay={2} color="#fff0d6"/><pointLight position={[lightTarget.position.x,17,lightTarget.position.z-22]} intensity={shot.destination&&shot.destination!=='1573'?385:1100} distance={65} decay={2}/><pointLight position={[lightTarget.position.x,17,lightTarget.position.z+22]} intensity={shot.destination&&shot.destination!=='1573'?385:1100} distance={65} decay={2}/></>}
    {!quietMorning&&featured&&inBowl&&(floodPower>0||closedStudyRoof)&&<spotLight target={lightTarget} position={[featured.x+12,14,featured.z+8]} angle={1.06} penumbra={.56} color="#f4f5ec" intensity={1700*(closedStudyRoof?1:floodPower)} distance={75} decay={2} castShadow shadow-mapSize={[1024,1024]} shadow-normalBias={.025}/>}
    <World {...{track,selectedVenue,data,light,crowd,quietMorning,closedStudyRoof,onReady,onProgress,onFailure,sun,onShade,roofs,reducedMotion,onRoof}} panorama={!!shot.home||(!shot.destination&&(shot.view==='ao'||shot.view==='precinct'))||chapter!==null} crowdMoving={!reducedMotion&&(chapter===null||playing)} compareStands={compareStands&&selectedVenue==='1573'} context={showPrecinct}/>
    <CourtFloodlights flash={flash} storm={rain&&!ink&&!take} dusk={dusk} data={data} night={rain&&!ink&&!take ? .24 : floodPower} covered={!quietMorning&&(!!dusk||rain||closedStudyRoof)} venue={selectedVenue} surroundings={showPrecinct}/>
    {courtside&&featured&&!quietMorning&&<pointLight position={[featured.x,4.2+featured.y,featured.z]} intensity={38} distance={27} color="#fff3e1" decay={1.55}/>}
    <primitive object={lightTarget}/>
    {(take||(ready&&venueVisible('kia',selectedVenue,showPrecinct)))&&<PrecinctAssets visible={venueVisible('kia',selectedVenue,showPrecinct)} onSettled={setKiaSettled}/>}
    {ready&&take&&kiaSettled&&<Suspense fallback={null}><PrepareFilm onPrepared={onFilmPrepared}/></Suspense>}
    {ready&&<Suspense fallback={null}><CourtStaff courts={courts} venue={selectedVenue} surroundings={showPrecinct} staffed={!quietMorning}/></Suspense>}
    {ready&&showPrecinct&&crowd&&<Visitors data={data} visible/>}
    {markers&&courts.filter(c=>venueVisible(c.venue,selectedVenue,showPrecinct)).map(c=>{
      const name=language==='zh'?c.zh:c.en;
      return <Html key={c.key} position={[c.x,c.y+3,c.z-10]} center zIndexRange={[10,0]}>
        <button className={styles.venuePin} onClick={()=>onSelect(c.venue,c.key)}>{name}</button>
      </Html>;
    })}
    {ready&&!quietMorning&&venueVisible('1573',selectedVenue,showPrecinct)&&<Suspense fallback={null}><TennisRally active={rally} time={time} court="1573" faces={featured?.key==='1573'?faces:undefined}/></Suspense>}
    {ready&&!quietMorning&&!take&&away&&<group position={[away.x,away.y,away.z]} rotation={[0,away.rotation,0]}><Suspense fallback={null}><TennisRally active={rally} time={time} phase={away.phase} court={away.key} faces={faces}/></Suspense></group>}
    {ready&&!quietMorning&&(take||!inBowl)&&<Suspense fallback={null}><PrecinctRallies data={data} time={time} surroundings={showPrecinct} selectedVenue={selectedVenue} excludeCourt={take?undefined:away?.id}/></Suspense>}
    {ready&&rally&&matchAudio&&audibleCourts.length>0&&<Suspense fallback={null}>
      <CourtSounds audio={matchAudio} time={time} courts={audibleCourts} halfSpeed={halfSpeed&&courtside}
        focus={take?take.venue:shadowCourt===undefined?featured?.key:shadowCourt}/>
    </Suspense>}
    <Rig time={time} faces={faces} ready={ready} reducedMotion={reducedMotion} storm={storm} context={showPrecinct} {...{data,areas,selectedVenue,onFocus,shot,rotate,rain,language,onInteract,canvasRef,compassRef,featured,chapter,playing,onCut,filmTime}}/>
    {rain&&<Rain ink={ink} distant={stormNight} roofs={roofs} reducedMotion={reducedMotion} filmTime={track?.seconds}/>}
    {rain&&<Storm sites={sites} focus={storm.focus} overview={shot.view==='ao'&&showPrecinct&&!take} flash={flash} light={keyLight} fill={fill} audio={matchAudio} active={ready&&(chapter===null||playing)}
      reducedMotion={reducedMotion} ink={ink} night={stormNight}/>}
  </>;
}

type ArenaSceneProps = Parameters<typeof Scene>[0] & {onFailure:()=>void;reducedMotion:boolean};

export default function ArenaScene({onFailure,reducedMotion,...props}:ArenaSceneProps){
  const connect=useCallback((node:HTMLCanvasElement|null)=>{
    if(!node)return;
    if(!node.getContext('webgl2',{alpha:true,antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'})){onFailure();return;}
    node.addEventListener('webglcontextlost',onFailure);
    return ()=>node.removeEventListener('webglcontextlost',onFailure);
  },[onFailure]);
  const animated=props.chapter!==null?props.playing:props.rally||props.rotate||(!reducedMotion&&(props.light==='rain'||props.crowd));
  const rainy=props.chapter===null&&props.light==='rain';
  return <Canvas ref={connect} frameloop={animated?'always':'demand'} shadows="percentage" camera={{position:cameras.hero.position,fov:43,near:.1,far:4000}} dpr={props.movingSun?1:[1,rainy?1.25:1.5]}
    gl={{antialias:true,preserveDrawingBuffer:true,powerPreference:'high-performance'}}
    onCreated={({gl})=>{gl.toneMapping=T.ACESFilmicToneMapping;gl.toneMappingExposure=1.03;}}>
    <Scene {...props} onFailure={onFailure} reducedMotion={reducedMotion}/>
  </Canvas>;
}
