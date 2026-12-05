import * as T from 'three';
import {skinHeight} from './roofs';
import {destinations} from './views';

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
  const down=path(trunk[320],uv(844,36),8,.94);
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

// The three shafts meet the closed roof skins in model metres. Keep a
// destination fallback for the initial scene while precinct data loads.
export function stormSites(courts:readonly {key:string;x:number;z:number}[]){
  return (['rla','mca','john'] as const).map(id=>{
    const court=courts.find(c=>c.key===id);
    const fallback=destinations.find(d=>d.id===id)!.target;
    const x=court?.x??fallback[0],z=court?.z??fallback[2];
    return {id,position:new T.Vector3(x,skinHeight(id,0,x),z)};
  });
}
export type StormSites=ReturnType<typeof stormSites>;

// Only the explicit Watch storm camera uses this framing. Changing the
// selected venue or viewport never translates the clouds.
export function stormLayout(sites:StormSites,x:number,z:number,aspect:number){
  const distanceSq=(s:StormSites[number])=>(s.position.x-x)**2+(s.position.z-z)**2;
  const focus=sites.reduce((best,s,i)=>distanceSq(s)<distanceSq(sites[best])?i:best,0);
  const target=sites[focus].position.clone();
  target.y+=18;
  const eye=new T.Vector3(-.9,.38,.44).multiplyScalar(Math.max(218,205/aspect));
  return {focus,target,eye};
}

// Positive cell IDs share the discharge texture. Zero denotes a wisp.
// Mirror and lean the silhouettes while pinning atlas (844,36) to the roof.
export function stormCells(sites:StormSites){
  function cell(position:T.Vector3,left:number,bottom:number,right:number,top:number,
    width:number,height:number,main=0,lean=0){
    const geometry=new T.PlaneGeometry(width,height,1,main?24:1);
    const uv=geometry.attributes.uv,pos=geometry.attributes.position;
    for(let i=0;i<uv.count;i++){
      const u=uv.getX(i),v=uv.getY(i);
      const px=T.MathUtils.lerp(left,right,u);
      uv.setXY(i,px,T.MathUtils.lerp(bottom,top,v));
      if(main)pos.setXYZ(i,(px-844)*width/(right-left)+lean*v*v,v*height,0);
    }
    geometry.setAttribute('primaryCell',new T.Float32BufferAttribute(new Float32Array(uv.count).fill(main),1));
    return {position,geometry};
  }
  const [rla,mca,john]=sites;
  const near=(site:StormSites[number],x:number,y:number,z:number)=>site.position.clone().add(new T.Vector3(x,y,z));
  return [
    cell(rla.position,465,36,1135,490,157,93,1),
    cell(mca.position,465,36,1135,490,-124,78,2,-12),
    cell(john.position,465,36,1135,490,177,88,3,26),
    cell(near(mca,-38,53,-38),312,400,510,582,43,30),
    cell(near(rla,38,49,21),410,280,525,394,32,23),
    cell(near(john,12,60,30),996,339,1302,622,71,45),
    cell(near(john,-48,38,-33),1378,114,1600,414,46,33),
    cell(near(rla,63,42,-96),0,170,260,420,55,38),
  ];
}

export const stormVertex=`
  attribute float primaryCell;
  varying vec2 atlas;
  varying float mainCell;
  void main(){
    atlas=uv;
    mainCell=primaryCell;
    vec3 right=vec3(viewMatrix[0][0],viewMatrix[1][0],viewMatrix[2][0]);
    vec3 up=vec3(viewMatrix[0][1],viewMatrix[1][1],viewMatrix[2][1]);
    // Tilt the cloud tops towards overhead cameras. Rain and the lower
    // discharge stay vertical, so the point of contact never slides.
    float tilt=smoothstep(.06,.63,1.-up.y);
    vec3 vertical=vec3(0.,1.,0.);
    float pivot=step(.5,mainCell)*min(position.y,16.);
    vec3 world=modelMatrix[3].xyz+right*position.x+vertical*pivot
      +mix(vertical,up,tilt)*(position.y-pivot);
    gl_Position=projectionMatrix*viewMatrix*vec4(world,1.);
  }`;

export const stormFragment=`
  varying vec2 atlas;
  varying float mainCell;
  uniform sampler2D noiseMap,boltMap,cloudMap;
  uniform float seconds,pulse,activeCell,ink,cloudReady;
  float noise(vec2 p){
    vec2 f=fract(p);
    f=f*f*(3.-2.*f);
    return texture2D(noiseMap,(floor(p)+f+.5)/128.).r;
  }
  void main(){
    vec2 p=atlas;
    float flutter=noise(p*.019+vec2(seconds*.09,mainCell*13.))-.5;
    p+=vec2(sin(seconds*.049)*5.,flutter*2.5);
    vec4 cloud=texture2D(cloudMap,p/vec2(1600.,704.))*max(cloudReady,0.);
    cloud*=smoothstep(0.,38.,min(atlas.x,1600.-atlas.x));
    // The rectangular crop for the channel overlaps two neighbouring cells.
    if(mainCell>.5 && (p.x<599. || p.x>1030. || p.y>445.))cloud=vec4(0.);
    float moon=min(cloud.a,cloud.r*cloud.r);
    float alpha=cloud.a;
    vec3 colour=vec3(.009,.012,.023)*alpha+vec3(.055,.082,.15)*moon;
    if(mainCell>.5){
      float energy=0.;
      if(abs(mainCell-activeCell)<.5 && pulse>0.){
        energy=pulse*(1.-smoothstep(280.,319.,abs(atlas.x-800.)));
        vec2 uv=vec2((atlas.x-480.)/640.,atlas.y/640.);
        float core=texture2D(boltMap,uv).r;
        float halo=textureLod(boltMap,uv,3.4).r;
        float spill=textureLod(boltMap,uv,5.8).r;
        float fire=min(cloud.a,cloud.g*cloud.g*cloud.g);
        float grain=noise(p*.43)*.32+noise(p*.17)*.31+.68;
        float lit=fire*(1.12+spill*31.)*energy*grain;
        colour+=vec3(1.,.23,.047)*lit+vec3(.22,.48,.5)*lit*lit*.18;
        float visible=1.-smoothstep(.08,.99,min(cloud.a,cloud.b));
        colour+=energy*(.006+.994*visible)*(core*vec3(7.,4.9,4.5)+halo*vec3(1.35,.32,.15));
        colour+=energy*vec3(1.,.21,.05)*spill*(.32+.75*visible);
      }
      // A continuous curtain runs from the belly of the cloud down to the
      // roof. Ambient light reveals the rain even between discharges.
      float dx=atlas.x-844.+(176.-p.y)*.055;
      float fall=seconds*104.+mainCell*157.;
      float rain=noise(vec2(dx*.78+flutter*2.1,(p.y+fall)*.065));
      float veils=noise(vec2(dx*.079+flutter*.35,(p.y+fall*.23)*.014));
      float shaft=(1.-smoothstep(43.,141.,abs(dx)+veils*28.))
        *(1.-smoothstep(172.,249.,p.y))*(1.-cloud.a)*smoothstep(35.,54.+veils*18.,atlas.y);
      float streak=shaft*(.15+rain*rain)*(.25+veils);
      colour+=streak*(vec3(.08,.12,.2)+energy*vec3(.56,.135,.021));
      alpha+=shaft*.30;
    }
    if(alpha<.001 && max(colour.r,colour.b)<.0001)discard;
    float grey=dot(colour,vec3(.21,.72,.07));
    // Premultiplied blending lets the bright channel glow outside opaque
    // vapour while buildings and roofs still occlude the entire effect.
    gl_FragColor=vec4(mix(colour,vec3(.16*alpha+.75*grey),ink),alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
  }`;
