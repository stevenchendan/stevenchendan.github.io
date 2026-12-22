import * as T from 'three';
import {slideTrace} from './footwork';
import type {rallyFrame} from './rallyMotion';

/** Local ambient occlusion underneath the soles. The directional light can be
 * hundreds of metres away on the outer courts. Airborne feet cast a softer patch. */
export function playerContactShadows(group:T.Group,body:T.Object3D){
  const geometry=new T.PlaneGeometry(1,1);geometry.rotateX(-Math.PI/2);
  const shadow=(side:string)=>{
    const heel=body.getObjectByName(side+'Foot')!,toe=body.getObjectByName(side+'ToeBase')!;
    const material=new T.ShaderMaterial({transparent:true,depthWrite:false,uniforms:{strength:{value:.28}},
      vertexShader:'varying vec2 tex; void main(){tex=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
      fragmentShader:`uniform float strength;varying vec2 tex;
        void main(){
          vec2 p=tex*2.-1.;float opacity=pow(max(0.,1.-dot(p,p)),2.)*strength;
          gl_FragColor=vec4(.035,.052,.06,opacity);
          #include <colorspace_fragment>
        }`});
    const mesh=new T.Mesh(geometry,material);mesh.name=side+' shoe contact';mesh.renderOrder=1;group.add(mesh);
    return {heel,toe,mesh,material};
  };
  const feet=[shadow('Left'),shadow('Right')],a=new T.Vector3(),b=new T.Vector3(),inv=new T.Matrix4();
  const scuff=new T.Mesh(geometry,new T.ShaderMaterial({
    transparent:true,depthWrite:false,uniforms:{progress:{value:0},opacity:{value:0}},
    vertexShader:'varying vec2 tex;void main(){tex=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}',
    fragmentShader:`varying vec2 tex;
      uniform float progress,opacity;
      void main(){
        float grain=fract(sin(dot(floor(tex*vec2(220.,56.)),vec2(12.9898,78.233)))*43758.5453);
        float edge=abs(2.*tex.y-1.)+.25*grain;
        float mask=(1.-smoothstep(.53,1.,edge))*smoothstep(0.,.09,tex.x)
          *(1.-smoothstep(progress-.08,progress,tex.x));
        float tread=.64+.36*sin(tex.y*71.+.7*sin(tex.x*11.));
        gl_FragColor=vec4(.24,.072,.032,opacity*mask*tread*(.4+.6*grain));
        #include <colorspace_fragment>
      }`
  }));
  scuff.name='Clay slide';scuff.visible=false;group.add(scuff);
  function update(actor:ReturnType<typeof rallyFrame>['players'][number]){
    const {x,z,yaw,slide,relativeTime:t}=actor;
    inv.copy(group.matrixWorld).invert();
    const c=Math.cos(yaw),s=Math.sin(yaw);
    scuff.visible=!!(actor.court&&slide?.clay&&t>-slide.duration&&t<.55);
    if(scuff.visible&&slide){
      const trace=slideTrace(actor);
      // Counter the player's motion so the tread stays fixed on the clay.
      const dx=trace.x+trace.dx/2-x,dz=trace.z+trace.dz/2-z;
      scuff.position.set(dx*c-dz*s,.001,dx*s+dz*c);
      scuff.rotation.y=Math.atan2(-trace.dz,trace.dx)-yaw;
      scuff.scale.set(Math.hypot(trace.dx,trace.dz),1,.24);
      scuff.material.uniforms.progress.value=1-(Math.min(0,t)/slide.duration)**2;
      scuff.material.uniforms.opacity.value=.47*(1-T.MathUtils.smoothstep(t,.08,.55));
    }
    for(const {heel,toe,mesh,material} of feet){
      heel.getWorldPosition(a).applyMatrix4(inv);toe.getWorldPosition(b).applyMatrix4(inv);
      const angle=Math.atan2(b.x-a.x,b.z-a.z),lift=Math.max(0,Math.min(a.y-.06,b.y));
      a.lerp(b,.48);const onCourt=Math.abs(x+a.x*c+a.z*s)<=5.51&&Math.abs(z-a.x*s+a.z*c)<=11.93;
      mesh.position.set(a.x,onCourt?.0218:.0018,a.z);mesh.rotation.y=angle;
      mesh.scale.set(.185+lift*.28,1,.354+lift*.35);
      material.uniforms.strength.value=.33*Math.exp(-6.5*lift);
    }
  }
  return {update,dispose(){geometry.dispose();scuff.material.dispose();feet.forEach(f=>f.material.dispose());}};
}
