import * as T from 'three';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import {slideHipHeight,type rallyFrame} from './rallyMotion';
import {playerContactShadows} from './playerContactShadows';
import {footwork} from './footwork';
import {fabricSlot,portraits,skinTones,wearsDress} from './athleteKits';
import {impactTime,type StrokeKind} from './strokeContacts';

type Actor = ReturnType<typeof rallyFrame>['players'][number];
const smooth = (value:number) => T.MathUtils.smoothstep(value,0,1);

type Step=ReturnType<typeof footwork>['feet'][number];

// Rotate a bone about its joint, preserving its length and captured twist.
function makeAim(){
  const current=new T.Vector3(),desired=new T.Vector3(),axis=new T.Vector3();
  const original=new T.Quaternion(),rot=new T.Quaternion(),parentRot=new T.Quaternion();
  return (bone:T.Object3D,child:T.Object3D,goal:T.Vector3)=>{
    bone.getWorldPosition(current);
    desired.copy(goal).sub(current).normalize();
    child.getWorldPosition(axis).sub(current).normalize();
    rot.setFromUnitVectors(axis,desired).multiply(bone.getWorldQuaternion(original));
    bone.quaternion.copy(bone.parent!.getWorldQuaternion(parentRot).invert().multiply(rot));
    bone.updateWorldMatrix(false,false);
  };
}

// The right hand owns the racket. Solve the other arm against the moving
// handle after all pose blending, including at fractional animation frames.
function supportHand(body:T.Object3D,root:T.Group,figure:T.SkinnedMesh){
  const arm=body.getObjectByName('LeftArm')!,forearm=body.getObjectByName('LeftForeArm')!;
  const hand=body.getObjectByName('LeftHand')!,racket=body.getObjectByName('Stringbed')!;
  const grip=figure.morphTargetDictionary!.Grip,aim=makeAim();
  const shoulder=new T.Vector3(),elbow=new T.Vector3(),wrist=new T.Vector3(),target=new T.Vector3();
  const axis=new T.Vector3(),palm=new T.Vector3(),side=new T.Vector3(),bend=new T.Vector3();
  const q=new T.Quaternion(),rotation=new T.Quaternion(),basis=new T.Matrix4();
  const capturedArm=new T.Quaternion(),capturedForearm=new T.Quaternion(),capturedHand=new T.Quaternion();
  // Mirrored shaft and palm centre of the Blender Grip shape.
  const socket=new T.Vector3(0,.069,.024);
  axis.set(.823275,.440949,-.357467).normalize();
  palm.copy(socket).projectOnPlane(axis).normalize();
  const inverse=new T.Quaternion().setFromRotationMatrix(basis.makeBasis(axis,palm,side.crossVectors(axis,palm))).invert();
  return (actor:Actor,speed:number)=>{
    const t=actor.relativeTime*actor.pace;
    const backhand=actor.kind==='backhand'?smooth((t+.81)/.28)*smooth((.425-t)/.175):0;
    // Rest the second hand on the grip in the split step. Release it
    // for arm drive, single-handed strokes and the service toss.
    const release=actor.kind==='backhand'?.53:impactTime(actor.kind);
    const ready=smooth(Math.max((-release-t)/.16,(t-.64)/.17));
    const hold=backhand+(1-backhand)*ready*(1-smooth((speed-.92)/1.72));
    figure.morphTargetInfluences![grip]=hold;
    if(!hold)return;
    capturedArm.copy(arm.quaternion);capturedForearm.copy(forearm.quaternion);capturedHand.copy(hand.quaternion);
    arm.getWorldPosition(shoulder);forearm.getWorldPosition(elbow);hand.getWorldPosition(wrist);
    const upper=elbow.distanceTo(shoulder),lower=wrist.distanceTo(elbow);
    // Stack the palms 94 mm apart and let the left forearm roll around the
    // shaft as the racket drops. The wrist is offset from the grip centre.
    racket.localToWorld(target.set(0,-.303,0));
    axis.set(0,1,0).applyQuaternion(racket.getWorldQuaternion(q));
    palm.copy(target).sub(shoulder).projectOnPlane(axis).normalize();
    rotation.setFromRotationMatrix(basis.makeBasis(axis,palm,side.crossVectors(axis,palm))).multiply(inverse);
    target.sub(side.copy(socket).applyQuaternion(rotation));
    axis.copy(target).sub(shoulder);
    const reach=T.MathUtils.clamp(axis.length(),Math.abs(upper-lower)+.001,upper+lower-.001);
    axis.normalize();
    const along=(upper*upper-lower*lower+reach*reach)/(2*reach);
    // Ease toward a stable elbow plane as the arm extends through contact.
    bend.set(-.16,-.245,.04).applyQuaternion(root.getWorldQuaternion(q));
    elbow.sub(shoulder).lerp(bend,smooth((t+.14)/.18)*.76*backhand).projectOnPlane(axis).normalize();
    elbow.multiplyScalar(Math.sqrt(Math.max(0,upper*upper-along*along))).addScaledVector(axis,along).add(shoulder);
    aim(arm,forearm,elbow);aim(forearm,hand,target);
    // Share pronation with the forearm instead of twisting the wrist
    // through a half-turn when the racket comes back to centre.
    forearm.rotateY(1.25*(1-backhand));
    hand.quaternion.copy(forearm.getWorldQuaternion(q).invert().multiply(rotation));
    arm.quaternion.slerp(capturedArm,1-hold);
    forearm.quaternion.slerp(capturedForearm,1-hold);
    hand.quaternion.slerp(capturedHand,1-hold);
    arm.updateWorldMatrix(false,true);
  };
}

function recoveryLeg(body:T.Object3D,root:T.Group,side:'Left'|'Right'){
  const thigh=body.getObjectByName(side+'UpLeg')!, shin=body.getObjectByName(side+'Leg')!, foot=body.getObjectByName(side+'Foot')!;
  const hip=new T.Vector3(), knee=new T.Vector3(), ankle=new T.Vector3(), target=new T.Vector3(), kneeTarget=new T.Vector3();
  const axis=new T.Vector3(), pole=new T.Vector3(), bend=new T.Vector3(),aim=makeAim();
  const rot=new T.Quaternion(),parentRot=new T.Quaternion(),flat=new T.Quaternion(),orientation=new T.Quaternion();
  const flatFoot=new T.Quaternion().fromArray(foot.userData.plantedQuaternion);
  const lateral=side==='Left'?-1:1;
  const tile=new T.Quaternion(),roll=new T.Euler();

  return (step:Step,weight:number,plant:readonly number[]|undefined,drop:number,skid:number)=>{
    if(weight>=1&&!plant&&!drop)return;
    target.set(step.x,step.y,step.z);
    root.localToWorld(target);
    thigh.getWorldPosition(hip);shin.getWorldPosition(knee);foot.getWorldPosition(ankle);
    foot.getWorldQuaternion(orientation);
    const upper=hip.distanceTo(knee),lower=knee.distanceTo(ankle);
    if(plant&&weight>0){
      // Lock the loaded foot under the lead hip. The capture has several
      // centimetres of vertical drift, particularly on the two-hander.
      const depth=root.position.z-plant[0]*Math.sin(root.rotation.y)+plant[1]*Math.cos(root.rotation.y);
      const courtHeight=.02*smooth((11.96-Math.abs(depth))/.15);
      root.localToWorld(ankle.set(plant[0],.064+courtHeight,plant[1]));
    }else if(drop){
      ankle.y+=drop;
    }
    target.lerp(ankle,weight);
    axis.copy(target).sub(hip);
    const reach=T.MathUtils.clamp(axis.length(),Math.abs(upper-lower)+.001,upper+lower-.002);
    axis.normalize();
    target.copy(hip).addScaledVector(axis,reach);
    const along=(upper*upper-lower*lower+reach*reach)/(2*reach);
    const height=Math.sqrt(Math.max(0,upper*upper-along*along));
    // Blend the knee plane into the captured plane as the player plants.
    root.getWorldQuaternion(parentRot);
    pole.set(lateral*.10-skid*Math.sin(step.yaw),0,-1).applyQuaternion(parentRot).projectOnPlane(axis).normalize();
    bend.copy(knee).sub(hip).projectOnPlane(axis).normalize();
    pole.lerp(bend,weight).normalize();
    kneeTarget.copy(hip).addScaledVector(axis,along).addScaledVector(pole,height);
    aim(thigh,shin,kneeTarget);aim(shin,foot,target);
    // Keep the shoe pointing along the planted step as the pelvis turns.
    // Extend the ankle at toe-off and bring the toe up ahead of landing.
    tile.setFromEuler(roll.set(step.pitch,step.yaw,0,'YXZ'));
    flat.copy(root.getWorldQuaternion(rot)).multiply(tile).multiply(flatFoot);
    if(plant)orientation.copy(rot).multiply(tile.setFromEuler(roll.set(0,plant[2],0))).multiply(flatFoot);
    flat.slerp(orientation,weight);
    foot.quaternion.copy(shin.getWorldQuaternion(parentRot).invert().multiply(flat));
  };
}

// Lead ankle X/Z, foot yaw and hip compression in the stroke's local frame.
const stance={
  forehand:[-.137,-.153,-.67,.049],backhand:[-.074,-.232,.89,.023],
  volley:[-.089,-.153,-.61,.024],'backhand-volley':[.116,-.108,.65,.067],
} as const;

export function makeAthlete(source:T.Group,clips:T.AnimationClip[],shirt:string,cap:boolean){
  const body=clone(source),group=new T.Group(), ownedGeometry:T.BufferGeometry[]=[];
  group.add(body);
  const heads=portraits.map(name=>body.getObjectByName(name) as T.Mesh);
  let activeHead=heads[0];
  const figure=body.getObjectByName('Human_Mesh') as T.SkinnedMesh;
  const dress=body.getObjectByName('TourDress') as T.SkinnedMesh;
  // The two cuts use the same skeleton, bind matrix and build morph. Keep one
  // live skinned body per player and only allocate a cut when it is worn.
  dress.removeFromParent();
  const templates=[figure.geometry,dress.geometry];
  function prepareKit(template:T.BufferGeometry,capOnly=false){
    const geometry=template.clone(),colors=geometry.getAttribute('color');
    const slots:number[][]=Array.from({length:6},()=>[]);
    for(let i=0;i<colors.count;i++){
      const id=fabricSlot(colors.getX(i),colors.getY(i),colors.getZ(i),capOnly);
      if(id)slots[id].push(i);
    }
    ownedGeometry.push(geometry);
    return {geometry,colors,slots};
  }
  const cuts=new Map<number,ReturnType<typeof prepareKit>>();
  const capMesh=heads[0] as T.Mesh;
  const capFabric=prepareKit(capMesh.geometry,true);
  capMesh.geometry=capFabric.geometry;
  function setKit(hex:string,portrait=cap?0:1,shorts='#213944',build=0,accent?:string){
    heads.forEach((h,i)=>h.visible=i===portrait);
    activeHead=heads[portrait];
    const cut=wearsDress(portrait)?1:0;
    let kit=cuts.get(cut);
    if(!kit){kit=prepareKit(templates[cut]);cuts.set(cut,kit);}
    figure.geometry=kit.geometry;
    if(figure.morphTargetInfluences)figure.morphTargetInfluences[0]=build;
    const shirt=new T.Color(hex),woven=new T.Color(shorts);
    const palette=[shirt,accent?new T.Color(accent):shirt.clone().multiplyScalar(.74),new T.Color(skinTones[portrait]),woven,woven.clone().lerp(shirt,.23)];
    for(const {colors,slots} of portrait===0?[kit,capFabric]:[kit]){
      palette.forEach((c,index)=>{
        for(const i of slots[index+1])colors.setXYZ(i,c.r,c.g,c.b);
      });
      colors.needsUpdate=true;
    }
  }
  body.traverse(o=>{
    if(o instanceof T.Mesh){o.castShadow=true;o.receiveShadow=true;}
  });
  figure.frustumCulled=false;
  setKit(shirt);
  const shadows=playerContactShadows(group,body);
  const hips=body.getObjectByName('Hips')!;
  const hipRest=hips.position.clone(),readyHeight=hips.getWorldPosition(new T.Vector3()).y;
  const q=new T.Quaternion(),pos=new T.Vector3();
  const poseBones:T.Bone[]=[];
  body.traverse(o=>{if(o instanceof T.Bone)poseBones.push(o);});
  const rest=poseBones.map(b=>b.quaternion.clone());
  const library=new Map(clips.map(clip=>{
    const samplers=clip.tracks.map(track=>{
      const binding=T.PropertyBinding.parseTrackName(track.name);
      const bone=body.getObjectByName(binding.nodeName)!;
      const interpolant=track.InterpolantFactoryMethodLinear();
      return {index:poseBones.indexOf(bone as T.Bone),position:binding.propertyName==='position',interpolant};
    });
    return [clip.name as StrokeKind|'run',{duration:clip.duration,samplers}] as const;
  }));
  const left=recoveryLeg(body,group,'Left'),right=recoveryLeg(body,group,'Right');
  const support=supportHand(body,group,figure);
  const head=body.getObjectByName('Head')!,neck=body.getObjectByName('Neck')!;
  const spine=body.getObjectByName('Spine')!;
  const look=new T.Quaternion(),parentQ=new T.Quaternion(),around=new T.Vector3(),across=new T.Vector3();
  const pitchQ=new T.Quaternion(),forward=new T.Vector3();
  // Convert a metre along the actor's up axis to the imported armature units.
  const up=new T.Vector3(0,1,0).applyQuaternion(hips.parent!.getWorldQuaternion(q).invert())
    .divide(hips.parent!.getWorldScale(new T.Vector3()));
  function pose(actor:Actor,gait=footwork(actor)){
    group.position.set(actor.x,.095,actor.z);group.rotation.y=actor.yaw;
    const clip=library.get(actor.kind)!;
    const t=impactTime(actor.kind)+actor.relativeTime*actor.pace;
    const weight=smooth(Math.min(t/.22,(clip.duration-t)/.23));
    // Close quickly, reopen slowly and keep eyes open through impact.
    // Derive the expression from match time so pauses freeze the lids too.
    const blink=activeHead.morphTargetDictionary?.Blink;
    if(blink!==undefined&&activeHead.morphTargetInfluences){
      const phase=T.MathUtils.euclideanModulo(actor.seconds+(cap?.7:2.3),cap?4.37:3.89);
      activeHead.morphTargetInfluences[blink]=smooth(Math.min(phase/.055,(.17-phase)/.115))*(1-weight);
    }
    const run=library.get('run');
    const moving=smooth(gait.speed/1.85);
    const swingTime=actor.relativeTime*actor.pace;
    const grounded=weight*smooth(Math.min((swingTime+.49)/.30,(.48-swingTime)/.31))*(1-smooth((gait.speed-.4)/1.48));
    const legWeight=actor.kind==='serve'?weight:grounded;
    for(let i=0;i<poseBones.length;i++)poseBones[i].quaternion.copy(rest[i]);
    hips.position.copy(hipRest);
    if(run&&moving>0){
      // The CC0 running cycle was authored on this skeleton. Give a sprint its
      // arm drive and trunk counterrotation, then settle into the incoming shot.
      // Opposite arm leads at foot strike in the source cycle.
      const time=T.MathUtils.euclideanModulo(gait.phase+.60,1)*run.duration;
      for(const {index,position,interpolant} of run.samplers){
        const sample=interpolant.evaluate(time);
        const influence=moving*(.21+.68*actor.turn);
        if(position)hips.position.lerp(pos.fromArray(sample),influence);
        else {
          const bone=poseBones[index];
          const arm=/Arm|Shoulder/.test(bone.name);
          bone.quaternion.slerp(q.fromArray(sample).normalize(),influence*(arm?.67:1));
        }
      }
    }
    if(weight>0){
      for(const {index,position,interpolant} of clip.samplers){
        const sample=interpolant.evaluate(t);
        if(position)hips.position.lerp(pos.fromArray(sample),Math.max(legWeight,weight*.42));
        else {
          const bone=poseBones[index],lower=/Leg|Foot|Toe/.test(bone.name);
          bone.quaternion.slerp(q.fromArray(sample).normalize(),lower?legWeight:weight);
        }
      }
    }
    const waiting=(1-weight)*(1-moving*(.46+.54*actor.turn));
    const shuffle=moving*(1-actor.turn);
    const compression=.5+.5*Math.cos(4*Math.PI*gait.phase);
    const vertical=.047*actor.split-(.015+.032*compression)*shuffle-.025*waiting-.012*moving;
    const plant=actor.kind==='serve'?undefined:stance[actor.kind];
    const drop=plant?plant[3]*legWeight:0;
    hips.position.addScaledVector(up,vertical*(1-legWeight)-drop);
    const skid=gait.skid;
    if(skid){
      // Sink into the brake, then drive up through contact. Keep the captured
      // trunk and arms together so both hands retain their grip.
      const rise=smooth((actor.relativeTime+.19)/.19);
      const height=slideHipHeight-readyHeight-.065*(1-rise);
      hips.position.lerp(pos.copy(hipRest).addScaledVector(up,height),skid);
    }
    group.updateWorldMatrix(true,true);
    // Receive with the chest over the balls of the feet. The captured swing
    // takes over as its preparation starts, including the service toss.
    if(waiting>0||moving>0&&weight<1){
      across.set(1,0,0).applyQuaternion(group.getWorldQuaternion(q))
        .applyQuaternion(spine.parent!.getWorldQuaternion(parentQ).invert());
      spine.quaternion.premultiply(pitchQ.setFromAxisAngle(across,-.21*waiting-.12*moving*(1-weight)));
      const lateralSpeed=actor.vx*Math.cos(actor.yaw)-actor.vz*Math.sin(actor.yaw);
      around.set(0,0,1).applyQuaternion(q).applyQuaternion(parentQ);
      spine.quaternion.premultiply(pitchQ.setFromAxisAngle(around,-.064*lateralSpeed*(1-weight)));
      spine.updateWorldMatrix(false,true);
    }
    // The captured ready pose already looks across the body. Measure the
    // portrait's +Z axis in court space before adding any eye-line correction.
    // Preserve the upward service gaze and most of the turn through contact.
    if(actor.court){
      group.getWorldQuaternion(q);
      forward.set(0,0,1).applyQuaternion(activeHead.getWorldQuaternion(parentQ)).applyQuaternion(look.copy(q).invert());
      const yawError=actor.lookYaw-Math.atan2(-forward.x,-forward.z);
      const follow=1-weight*(actor.kind==='serve'?1:.46);
      const yaw=T.MathUtils.clamp(Math.atan2(Math.sin(yawError),Math.cos(yawError)),-.87,.87)*follow;
      const pitch=T.MathUtils.clamp(actor.lookPitch-Math.asin(T.MathUtils.clamp(forward.y,-1,1)),-.41,.41)*follow;
      for(const joint of [neck,head]){
        const share=joint===neck?.42:.58;
        joint.parent!.getWorldQuaternion(parentQ).invert();
        around.set(0,1,0).applyQuaternion(q).applyQuaternion(parentQ);
        across.set(Math.cos(actor.lookYaw),0,-Math.sin(actor.lookYaw)).applyQuaternion(q).applyQuaternion(parentQ);
        look.setFromAxisAngle(around,yaw*share);
        pitchQ.setFromAxisAngle(across,pitch*share);
        joint.quaternion.premultiply(look.multiply(pitchQ));
        joint.updateWorldMatrix(false,false);
      }
    }
    support(actor,gait.speed);
    const leadRight=actor.kind==='backhand'||actor.kind==='backhand-volley';
    // Go straight from the skid to recovery without planting the opposite foot.
    const stanceWeight=actor.slide?0:legWeight;
    left(gait.feet[0],stanceWeight,leadRight?undefined:plant,drop,skid);
    right(gait.feet[1],stanceWeight,leadRight?plant:undefined,drop,skid);
    shadows.update(actor);
  }
  return {group,pose,setKit,faceCentre(out:T.Vector3){
    // All portraits share this eye line in the Blender bind pose.
    return activeHead.localToWorld(out.set(0,1.624,.069));
  },dispose(){
    shadows.dispose();
    ownedGeometry.forEach(g=>g.dispose());
    body.traverse(o=>{if(o instanceof T.SkinnedMesh)o.skeleton.dispose();});
  }};
}
