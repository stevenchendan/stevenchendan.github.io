import * as T from 'three';

// Inspired by akella's Bolt (Codevember 2026, day 21). The cloud and its shadows
// are integrated through 3D density in scripts/bake-storm-clouds.mjs.
// Mip levels of the discharge give us the narrow channel and its wider glow.
function random(seed:number) {
  return () => ((seed = (Math.imul(1664525,seed)+1013904223)>>>0) / 4294967296);
}

type Point = [number,number];
export function channels(seed:number) {
  const rand=random(seed);
  const paths:{points:Point[];strength:number}[]=[];
  function split(a:Point,b:Point,depth:number,out:Point[]){
    if(!depth){out.push(b);return;}
    const dx=b[0]-a[0],dy=b[1]-a[1],bend=(rand()-.5)*.52;
    const mid:Point=[(a[0]+b[0])*.5-dy*bend,(a[1]+b[1])*.5+dx*bend];
    split(a,mid,depth-1,out);split(mid,b,depth-1,out);
  }
  function path(a:Point,b:Point,depth:number,strength:number){
    const points=[a];split(a,b,depth,points);
    paths.push({points,strength});return points;
  }
  // Match the embedded emitters in bake-storm-clouds.mjs. Coordinates here
  // are in the same sky plane, with a 640-wide crop for the live discharge.
  const uv=(x:number,y:number):Point=>[(x-480)/640,1-y/640];
  const jitter=(r:number)=>(rand()-.5)*r;
  const knots=[[523,211],[572,271],[660,287],[713,298],[761,264],
    [822,307],[887,264],[963,302],[1062,374]];
  const trunk:Point[]=[];
  for(const [x,y] of knots){
    const end=uv(x+jitter(25),y+jitter(23));
    if(trunk.length)split(trunk[trunk.length-1],end,6,trunk);
    else trunk.push(end);
  }
  paths.push({points:trunk,strength:1});
  const down=path(trunk[320],uv(844+jitter(34),36),8,.94);
  path(trunk[128],uv(546+jitter(32),420),7,.49);
  for(let i=0;i<24;i++){
    const parent=i%4===0?down:trunk;
    const a=parent[Math.floor((.06+rand()*.83)*parent.length)];
    const side=rand()<.5?-1:1,spread=.022+.095*rand();
    const b:Point=[a[0]+side*spread,a[1]+spread*(rand()<.22?-1:1)*(.4+rand())];
    const branch=path(a,b,6,.26+.44*rand());
    for(let j=0;j<3;j++){
      const p=branch[8+Math.floor(rand()*44)];
      path(p,[p[0]+side*rand()*.052,p[1]+rand()*.067],4,.16+.22*rand());
    }
  }
  return paths;
}

export function drawStrike(canvas:HTMLCanvasElement,seed:number){
  const ctx=canvas.getContext('2d')!;
  ctx.fillStyle='#000';ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.lineJoin=ctx.lineCap='round';
  const paths=channels(seed);
  for(const {points,strength} of paths){
    ctx.beginPath();
    for(const [x,y] of points)ctx.lineTo(x*canvas.width,y*canvas.height);
    // The main channel stays hot. The much finer forks die out at their tips.
    const last=points[points.length-1],first=points[0];
    const fade=ctx.createLinearGradient(first[0]*canvas.width,first[1]*canvas.height,last[0]*canvas.width,last[1]*canvas.height);
    fade.addColorStop(0,`rgba(255,255,255,${strength})`);
    fade.addColorStop(1,`rgba(255,255,255,${strength>.9?strength*.88:strength*.12})`);
    ctx.lineWidth=.36+strength*.92;
    ctx.strokeStyle=fade;ctx.stroke();
  }
}

export function stormTextures(){
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=1024;
  const bolt=new T.CanvasTexture(canvas);
  bolt.minFilter=T.LinearMipmapLinearFilter;
  const rand=random(2026),pixels=new Uint8Array(128*128);
  for(let i=0;i<pixels.length;i++)pixels[i]=rand()*256;
  const noise=new T.DataTexture(pixels,128,128,T.RedFormat);
  noise.wrapS=noise.wrapT=T.RepeatWrapping;
  noise.magFilter=T.LinearFilter;noise.minFilter=T.LinearMipmapLinearFilter;
  noise.generateMipmaps=true;noise.needsUpdate=true;
  return {bolt,noise,canvas};
}

// A single soft rise and a long decay. No rapid repeat flashes.
export function strikePulse(age:number){
  if(age<0||age>=4.6)return 0;
  if(age<.24)return T.MathUtils.smoothstep(age,0,.24);
  return Math.exp(-.65*(age-.24))*(1-T.MathUtils.smoothstep(age,3.7,4.6));
}

export const stormFragment=`
  varying vec3 direction;
  uniform sampler2D noiseMap,boltMap,cloudMap;
  uniform vec3 bearing;
  uniform float seconds,pulse,ink,cloudReady;
  float noise(vec2 p){
    vec2 f=fract(p);
    f=f*f*(3.-2.*f);
    return texture2D(noiseMap,(floor(p)+f+.5)/128.).r;
  }
  uniform float scale,nightView;
  void main(){
    vec3 ray=normalize(direction);
    float angle=atan(dot(ray,vec3(-bearing.z,0.,bearing.x)),dot(ray,bearing));
    // Keep the storm fixed in the world as the camera turns. One quarter
    // turn spans the baked panorama. Only the main cell carries a discharge.
    float wind=10.*sin(seconds*.049);
    // Wrap at the back of the panorama, including on narrow portrait views.
    float x=angle*1018.5916;
    float y=asin(clamp(ray.y,-1.,1.))*1018.5916;
    float repeats=floor(4./scale+.5);
    // Lower the whole cell by about seven degrees at landscape scale.
    // Move the channel and rain with it so their registration stays exact.
    vec2 p=vec2(x*repeats*.25-wind,y/scale+128.);
    float flutter=noise(p*.019+vec2(seconds*.09,0.))-.5;
    p.y+=flutter*2.4;
    vec2 cloudUV=vec2(.5+p.x/1600.,p.y/704.);
    vec4 cloud=texture2D(cloudMap,cloudUV)*max(cloudReady,0.);
    cloud*=step(0.,cloudUV.y)*step(cloudUV.y,1.);
    float moon=min(cloud.a,cloud.r*cloud.r);
    float fire=min(cloud.a,cloud.g*cloud.g*cloud.g);
    float cover=min(cloud.a,cloud.b);
    vec3 horizon=mix(vec3(.065,.095,.14),vec3(.004,.006,.012),nightView);
    // Let the lower channel reach the stadium skyline before fading out.
    float mist=mix(1.-smoothstep(-.025,.105,ray.y),
      1.-smoothstep(-.115,.015,ray.y/scale),nightView);
    vec3 sky=mix(vec3(.005,.009,.02),vec3(.00055,.0007,.0015),nightView);
    // Keep the silhouette legible between flashes, especially on dim screens.
    vec3 ambient=vec3(.009,.011,.021)*cloud.a+vec3(.035,.055,.105)*moon;
    float distanceToArc=length((p-vec2(18.,284.))*vec2(.65,1.));
    float bounce=exp(-distanceToArc*.007)*pulse;
    ambient+=vec3(.053,.015,.004)*bounce*(cloud.a-.65*moon);
    sky+=vec3(.013,.003,.001)*bounce;
    sky=sky*(1.-cloud.a)+ambient;
    if(abs(p.x)<390. && p.y<500. && p.y>0. && pulse>0.){
      vec2 uv=vec2(.5+p.x/640.,p.y/640.);
      float core=texture2D(boltMap,uv).r;
      float halo=textureLod(boltMap,uv,3.4).r;
      float spill=textureLod(boltMap,uv,5.8).r;
      float mask=1.-smoothstep(280.,319.,abs(p.x));
      float energy=pulse*mask;
      // Occluded sections heat the surrounding vapour. The hottest folds
      // approach white, while the thicker and more distant folds stay amber.
      float grain=noise(p*.43)*.32+noise(p*.17)*.31+.68;
      float lit=fire*(1.12+spill*31.)*energy*grain;
      sky+=vec3(1.,.23,.047)*lit+vec3(.22,.48,.5)*lit*lit*.18;
      float visible=1.-smoothstep(.08,.99,cover);
      sky+=energy*(.006+.994*visible)*(core*vec3(7.,4.9,4.5)+halo*vec3(1.35,.32,.15));
      sky+=energy*vec3(1.,.21,.05)*spill*(.32+.75*visible);
      // A narrow, wind-sheared rain shaft catches light under the cell.
      float dx=p.x-41.+(176.-p.y)*.055;
      float fall=seconds*95.;
      float rain=noise(vec2(dx*.68+flutter*2.1,(p.y+fall)*.082));
      float veils=noise(vec2(dx*.079+flutter*.35,(p.y+fall*.23)*.014));
      float shaft=(1.-smoothstep(53.,138.,abs(dx)+veils*28.))
        *smoothstep(8.,78.,p.y)*(1.-smoothstep(162.,237.,p.y));
      sky+=vec3(.12,.032,.006)*energy*shaft*(.1+rain*rain)*veils*(1.-cloud.a);
    }
    float grey=dot(sky,vec3(.21,.72,.07));
    gl_FragColor=vec4(mix(sky,vec3(.16+.75*grey),ink),1.);
    #include <tonemapping_fragment>
    gl_FragColor.rgb=mix(gl_FragColor.rgb,mix(horizon,vec3(.73,.77,.74),ink),mist);
    #include <colorspace_fragment>
  }`;
