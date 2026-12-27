import * as T from 'three'
import {ballAt,wrap} from './rally.mjs'
import {player,solid} from './players.mjs'

// Map metres to the four corners of the court in the photograph. One
// metre above the centre line corresponds to the height of the net band.
const gate=[625,612,350,280]
function courtLens(){
  const camera=new T.Camera()
  const [x,y,w,h]=gate,cx=x+.5*w,cy=y+.5*h
  const sx=.001604785,sz=-.013320119
  camera.projectionMatrix.set(
    2*(14.13226955-cx*sx)/w,0,2*(-7.22009448-cx*sz)/w,2*(794.40566788-cx)/w,
    2*(.48556528+cy*sx)/h,2*12.04/h,2*(4.26192349+cy*sz)/h,2*(cy-749.61460743)/h,
    .009,-.024,-.034,0,
    sx,0,sz,1)
  camera.projectionMatrixInverse.copy(camera.projectionMatrix).invert()
  return camera
}
export function tennis(ctx){
  const stage=new T.Scene(),camera=courtLens(),renderer=ctx.renderer
  const players=[player(stage,1),player(stage,-1)]
  const ball=new T.Mesh(new T.SphereGeometry(1,14,10),solid(0xedff2c))
  ball.scale.setScalar(.077)
  ball.frustumCulled=false
  stage.add(ball)
  const shaded=new T.ShaderMaterial({
    vertexShader:`void main(){
      vec4 p=modelMatrix*vec4(position,1.);
      p.xz+=vec2(1.08,.756)*p.y;
      p.y=0.;
      gl_Position=projectionMatrix*p;
    }`,
    fragmentShader:`void main(){gl_FragColor=vec4(.034,.053,.043,.48);}`,
    depthTest:false,depthWrite:false,side:T.DoubleSide
  })
  const silhouettes=new T.WebGLRenderTarget(525,420,{samples:4,depthBuffer:false})
  const people=new T.WebGLRenderTarget(1400,1120,{samples:4})
  people.texture.generateMipmaps=true
  people.texture.minFilter=T.LinearMipmapLinearFilter
  const uniforms={players:{value:people.texture},shadeTex:{value:silhouettes.texture},gate:{value:new T.Vector4(...gate)}}
  function animate(t){
    t=wrap(t)
    const points=players.map(update=>update(t))
    const p=ballAt(t)
    ball.position.set(p.x,p.y,p.z)
    renderer.setClearAlpha(0)
    stage.overrideMaterial=shaded
    renderer.setRenderTarget(silhouettes)
    renderer.render(stage,camera)
    stage.overrideMaterial=null
    renderer.setRenderTarget(people)
    renderer.render(stage,camera)
    renderer.setRenderTarget(null)
    renderer.setClearAlpha(1)
    return {points,ball:ball.position}
  }
  return {uniforms,animate}
}
export const tennisGLSL=`
  uniform vec4 gate;
  uniform sampler2D players,shadeTex;
  uniform bool singles;
  vec3 matchPlay(vec2 p,vec3 rgb){
    vec2 uv=(p-gate.xy)/gate.zw;
    uv.y=1.-uv.y;
    if(singles && all(greaterThan(uv,vec2(0.))) && all(lessThan(uv,vec2(1.)))){
      vec2 d=.64/vec2(textureSize(shadeTex,0));
      float shade=.25*(texture2D(shadeTex,uv+d).a+texture2D(shadeTex,uv-d).a+
        texture2D(shadeTex,uv+vec2(d.x,-d.y)).a+texture2D(shadeTex,uv+vec2(-d.x,d.y)).a);
      rgb=mix(rgb,vec3(.039,.066,.052),shade);
      vec4 m=texture2D(players,uv);
      rgb=rgb*(1.-m.a)+m.rgb;
    }
    return rgb;
  }`
