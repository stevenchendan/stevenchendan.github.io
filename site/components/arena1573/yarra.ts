import * as T from 'three';
import type { ContextData } from './model';
import { riverSections } from './precinctGeometry';

/** The lower walks are missing between the mapped stair landings. Follow
 * the bank up to the Olympic Boulevard approaches, clear of the piers. */
export function riverWalks(data:ContextData){
  const way=(id:number)=>data.features.find(f=>f.id==='way/'+id)!.points;
  return [
    [way(991624386).at(-1)!,[98,230],[101.5,234.5],way(1525009209)[0]],
    [way(264389551).at(-1)!,[-64,199],[-44,219],way(1352849444)[0],[-12,250],[-10,258.3]],
  ];
}

// Use the scene's sun, shadows and fog. Only the river normal and the reflected
// sky vary with the wind, so the water needs no second render of the stadiums.
function riverMaterial(time:{value:number},length:number){
  const material=new T.MeshStandardMaterial({color:'#446458',roughness:.31,transparent:true});
  material.onBeforeCompile=shader=>{
    shader.uniforms.riverSeconds=time;
    shader.uniforms.riverLength={value:length};
    shader.vertexShader='varying vec4 channel;\n'+shader.vertexShader.replace('#include <begin_vertex>',
      '#include <begin_vertex>\n channel=vec4(position.xz,uv);');
    shader.fragmentShader=`
      uniform float riverSeconds,riverLength;
      varying vec4 channel;
      float waterHash(vec2 p){
        vec3 q=fract(vec3(p.xyx)*vec3(.1031,.103,.0973));
        q+=dot(q,q.yzx+33.33);
        return fract((q.x+q.y)*q.z);
      }
      float waterNoise(vec2 p){
        vec2 i=floor(p),f=fract(p);
        f=f*f*(3.-2.*f);
        return mix(mix(waterHash(i),waterHash(i+vec2(1,0)),f.x),
                   mix(waterHash(i+vec2(0,1)),waterHash(i+1.),f.x),f.y);
      }
      // Filter the detail out as it becomes smaller than a pixel.
      float wave(vec2 p){
        float pixel=max(length(dFdx(p)),length(dFdy(p)));
        return (waterNoise(p)-.5)*(1.-smoothstep(.36,1.4,pixel));
      }
    `+shader.fragmentShader.replace('#include <normal_fragment_maps>',`
      #include <normal_fragment_maps>
      vec2 q=channel.xy;
      float t=riverSeconds,bank=82.*min(channel.z,1.-channel.z);
      float gust=waterNoise(q*.041+vec2(t*.035,0.));
      float eddy=waterNoise(q*.23+vec2(.08,-.11)*t);
      vec2 p=q+vec2(2.5*gust+eddy,gust+1.4*eddy);
      vec2 current=mat2(.76,.65,-.65,.76)*p;
      float a=wave(current*vec2(.55,1.87)+vec2(.12,.46)*t);
      float b=wave(p*vec2(1.25,3.6)+vec2(-.17,.72)*t);
      float c=wave(current.yx*vec2(3.2,9.8)-vec2(.51,.95)*t);
      float d=wave(p.yx*vec2(12.,5.8)+vec2(.6,.25)*t);
      vec2 chop=vec2(.64*a+.8*c-.55*b+d,b+.92*a+.65*d-.53*c)*(.15+.18*gust);
      vec3 surface=normalize(vec3(chop.x,1.,chop.y));
      normal=normalize(mat3(viewMatrix)*surface);
      float openWater=smoothstep(.2,10.+6.*gust,bank+eddy);
      diffuseColor.rgb*=mix(vec3(.46,.55,.38),vec3(.94,1.,1.07),openWater);
      diffuseColor.rgb*=.84+.24*gust+.16*a;
      float margin=min(channel.w,riverLength-channel.w);
      diffuseColor.a*=smoothstep(0.,80.,margin);
    `).replace('#include <opaque_fragment>',`
      // Broad sky reflections at grazing angles. Darker broken reflections
      // hug the banks and the underside of the Olympic Boulevard crossing.
      vec3 eye=normalize(cameraPosition-vec3(q.x,-.055,q.y));
      float incidence=clamp(dot(eye,surface),0.,1.);
      float fresnel=.045+.48*pow(1.-incidence,3.);
      vec3 reflected=reflect(-eye,surface);
      vec2 onDeck=q+reflected.xz*2.2/max(.16,reflected.y);
      float bridge=1.-smoothstep(13.,16.,abs(onDeck.y+.054*onDeck.x-270.));
      bridge*=smoothstep(-6.,9.,onDeck.x)*(1.-smoothstep(139.,155.,onDeck.x));
      float shade=1.-smoothstep(12.,17.,abs(q.y+.054*q.x-270.));
      vec3 sky=vec3(.36,.51,.64);
      #if NUM_HEMI_LIGHTS > 0
        sky=hemisphereLights[0].skyColor*mix(vec3(.46,.52,.58),vec3(.15,.25,.39),clamp(reflected.y,0.,1.));
      #endif
      #if NUM_DIR_LIGHTS > 0
        vec3 key=directionalLights[0].color;
        float warmth=smoothstep(.22,.7,(key.r-key.b)/max(key.r,.01));
        sky=mix(sky,sky*vec3(1.7,1.,.54),warmth*(1.-.6*incidence));
      #endif
      float trees=smoothstep(.0,1.,waterNoise(vec2(channel.w*.16+chop.x,bank*.1)));
      float reach=(3.+8.*trees)*(1.-incidence);
      float shore=smoothstep(.0,reach+3.,bank+chop.y*5.);
      sky*=mix(vec3(.12,.17,.09),vec3(1.),shore)*(1.-.84*bridge);
      outgoingLight=mix(outgoingLight,sky,fresnel)*(1.-.45*shade);
      #include <opaque_fragment>
    `);
  };
  material.customProgramCacheKey=()=> 'yarra';
  return material;
}

/** The paired edges also form the polygon used to clip paths. Narrow sloping
 * stone banks hide the cut between the flat terrain and the waterline. */
export function addYarra(group:T.Group){
  const positions:number[]=[],uv:number[]=[],faces:number[]=[];
  const banks:number[]=[],colors:number[]=[],edges:number[]=[];
  const time={value:0};
  let distance=0;
  riverSections.forEach((row,i)=>{
    if(i)distance+=Math.hypot(row[0][0]-riverSections[i-1][0][0],row[0][1]-riverSections[i-1][0][1]);
    for(const side of [0,1]){
      const [x,z]=row[side],[mx,mz]=row[1-side],dx=mx-x,dz=mz-z;
      positions.push(x,-.055,z);uv.push(side,distance);
      const span=Math.hypot(dx,dz),width=side?1.4+.38*Math.sin(distance):.74;
      const base=banks.length/3;
      const rim=[
        [-14,-.061,0x8c926f,0],[-5,-.057,0x7e8b62,.93],[-1.1,-.052,0x6e7753,1],
        [0,-.048,0x626657,1],[.18*width,.045,0x969483,1],[.52*width,.045,0xb6b3a3,1],[width,-.085,0x494f46,1],
      ];
      for(const [u,y,color,alpha] of rim){
        banks.push(x+dx*u/span,y,z+dz*u/span);
        colors.push(...new T.Color(color).multiplyScalar(.91+.09*Math.sin(distance*.38)).toArray(),alpha);
      }
      const stride=rim.length*2;
      if(i)for(let j=base;j<base+rim.length-1;j++)edges.push(j-stride,j,j+1,j-stride,j+1,j+1-stride);
    }
    const n=i*2;
    if(i)faces.push(n-2,n-1,n,n-1,n+1,n);
  });
  const geometry=new T.BufferGeometry();
  geometry.setAttribute('position',new T.Float32BufferAttribute(positions,3));
  geometry.setAttribute('uv',new T.Float32BufferAttribute(uv,2));
  geometry.setIndex(faces);geometry.computeVertexNormals();
  const river=new T.Mesh(geometry,riverMaterial(time,distance));
  river.name='ground-water';river.receiveShadow=true;
  group.userData.riverTime=time;
  const shore=new T.BufferGeometry();
  shore.setAttribute('position',new T.Float32BufferAttribute(banks,3));
  shore.setAttribute('color',new T.Float32BufferAttribute(colors,4));
  shore.setIndex(edges);shore.computeVertexNormals();
  const stone=new T.Mesh(shore,new T.MeshStandardMaterial({vertexColors:true,transparent:true,roughness:.94,side:T.DoubleSide}));
  stone.name='river-banks';stone.receiveShadow=true;
  group.add(river,stone);
}
