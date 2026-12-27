import * as T from 'three'
import {forest,shadowGLSL} from './forest.mjs'
import {tennis,tennisGLSL} from './tennis.mjs'
const params=new URLSearchParams(location.search)
const layer=['base','water','boat','forest','all'].indexOf(params.get('layer')||'all')
const width=1350,height=1080
const canvas=document.getElementById('como-scene')
const studio=params.has('studio')
const renderer=new T.WebGLRenderer({canvas,antialias:true,alpha:false,preserveDrawingBuffer:studio,powerPreference:'high-performance'})
renderer.setSize(width,height,false)
const gl=renderer.getContext(),debug=gl.getExtension('WEBGL_debug_renderer_info')
const camera=new T.OrthographicCamera(0,1402,0,-1122,.1,3000)
camera.position.z=1200
const scene=new T.Scene()
const ctx={scene,renderer,camera,width,height,layer}
window.boot=(async()=>{
  // Use the page's still image as the texture, including on a direct /como visit.
  const image=document.getElementById('como-plate')
  await image.decode()
  const plate=new T.Texture(image)
  plate.needsUpdate=true
  ctx.plate=plate
  const lake=layer>=1?await (await import('./water.mjs')).surface(ctx):null
  const plants=layer>=3?forest(ctx):null
  const birds=layer>=4?(await import('./swifts.mjs')).swifts(ctx):null
  const game=layer>=4&&params.get('tennis')!=='0'?tennis(ctx):null
  let close=params.get('view')==='court'&&!!game
  const frame=new T.Vector4()
  const display=camera.clone()
  function framing(){
    const w=studio?width:Math.max(1,canvas.clientWidth),h=studio?height:Math.max(1,canvas.clientHeight)
    const pixelRatio=studio?1:Math.min(devicePixelRatio,Math.sqrt(2200000/(w*h)))
    const W=Math.round(w*pixelRatio),H=Math.round(h*pixelRatio)
    if(canvas.width!==W||canvas.height!==H)renderer.setSize(W,H,false)
    // One crop shared by the landscape, athletes and free-flying birds.
    // Fit the court and both baselines even on ultrawide displays.
    const aspect=studio?1402/1122:w/h
    const sw=close?Math.min(1402,Math.max(307,259*aspect)):Math.min(1402,1122*aspect)
    const sh=Math.min(1122,sw/aspect)
    const left=close?Math.min(1402-sw,Math.max(0,800-sw/2)):
      Math.min(1402-sw,Math.max(0,Math.min(797-sw/2,(1402-sw)*.62)))
    const top=close?Math.min(1122-sh,Math.max(0,748-sh/2)):
      Math.min(1122-sh,Math.max((1122-sh)*.47,886-sh))
    frame.set(left/1402,1-(top+sh)/1122,sw/1402,sh/1122)
    display.left=left;display.right=left+sw
    display.top=-top;display.bottom=-top-sh
    display.updateProjectionMatrix()
  }
  framing()
  if(!studio){
    const toggle=()=>{if(game){close=!close;framing()}}
    window.addEventListener('resize',framing)
    document.addEventListener('fullscreenchange',framing)
    canvas.addEventListener('dblclick',toggle)
    window.addEventListener('keydown',e=>{
      if(e.repeat||e.ctrlKey||e.metaKey||e.altKey)return
      if(e.code==='KeyC')toggle()
      if(e.code==='KeyF'&&document.fullscreenEnabled){
        const action=document.fullscreenElement?document.exitFullscreen():document.documentElement.requestFullscreen()
        action.catch(()=>{})
      }
    })
  }
  const base=new T.Mesh(new T.PlaneGeometry(2,2),new T.ShaderMaterial({
    uniforms:{photo:{value:plate},water:{value:lake?.texture||null},on:{value:!!lake},trees:{value:!!plants},clock:{value:0},gust:{value:new T.Vector3()},cover:{value:ctx.cover||null}},
    depthTest:false,depthWrite:false,
    vertexShader:`varying vec2 st;uniform vec4 frame; void main(){st=frame.xy+uv*frame.zw;gl_Position=vec4(position.xy,0.,1.);}`,
    fragmentShader:`
      varying vec2 st;
      uniform sampler2D photo,water,cover;
      uniform bool on,trees;
      uniform vec3 gust;
      uniform float clock;
      ${shadowGLSL}
      ${tennisGLSL}
      float shore(vec2 p,vec3 rgb){
        float edge=386.+smoothstep(402.,783.,p.x)*6.;
        if(p.x>780.||p.y<edge||p.y>911.)return 0.;
        float dist=p.y-edge;
        float chroma=smoothstep(-.04,.018,rgb.b-rgb.g+.041);
        float clearWater=chroma*smoothstep(.29,.53,rgb.b);
        float barrier=clamp((p.x+1.45*(p.y-398.)-536.)/48.,0.,1.);
        return smoothstep(3.,20.,dist)*mix(1.,clearWater,barrier);
      }
      void main(){
        vec2 p=vec2(1402.,1122.)*vec2(st.x,1.-st.y);
        vec3 rgb=texture2D(photo,st).rgb;
        if(on && p.x<786. && p.y>385. && p.y<920.){
          float m=shore(p,rgb);
          rgb=mix(rgb,textureLod(water,st,0.).rgb,m);
        }
        if(trees && (p.y>450. || p.x>700.)){
          rgb=filteredLight(p,rgb);
          vec2 d=(.48+.15*smoothstep(772.,1114.,p.y))/vec2(1350.,1080.);
          vec4 leaves=texture2D(cover,st)*.14;
          leaves+=.215*(texture2D(cover,st+d)+texture2D(cover,st-d)+
            texture2D(cover,st+vec2(-d.x,d.y))+texture2D(cover,st+vec2(d.x,-d.y)));
          float f=.73+.24*smoothstep(841.,1052.,p.y);
          rgb=rgb*(1.-leaves.a*f)+leaves.rgb*f;
        }
        gl_FragColor=vec4(matchPlay(p,rgb),1.);
      }`
  }))
  Object.assign(base.material.uniforms,{frame:{value:frame},singles:{value:!!game},gate:{value:new T.Vector4(0,0,1,1)},shadeTex:{value:null},players:{value:null}},game?.uniforms)
  base.renderOrder=-10;base.frustumCulled=false;scene.add(base)
  const seek=window.seek=t=>{
    if(gl.isContextLost())throw Error('WebGL lost')
    const phase=(t%60)*Math.PI/30
    base.material.uniforms.clock.value=phase
    const gust=base.material.uniforms.gust.value
    if(plants)plants(t,phase,gust)
    if(lake)lake.update(t,phase,gust)
    if(birds)birds(t)
    const state=game?.animate(t)
    renderer.render(scene,display)
    return state
  }
  seek(0)
  canvas.style.visibility='visible'
  if(!studio){
    const start=performance.now()
    renderer.setAnimationLoop(now=>seek((Math.max(now-start,0)*.001)%60))
  }
  return {renderer:debug?gl.getParameter(debug.UNMASKED_RENDERER_WEBGL):gl.getParameter(gl.RENDERER),webgl:gl.getParameter(gl.VERSION),samples:gl.getParameter(gl.SAMPLES),width,height}
})()
