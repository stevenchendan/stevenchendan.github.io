import {MathUtils} from 'three';

// Colour and atmospheric visibility only. Geometry, solar bearing and seat
// exposure are owned by solar.ts and the venue's actual shadow map.
export function daylightLook(elevation:number){
  const {smoothstep,lerp}=MathUtils;
  const daylight=smoothstep(elevation,-7,10);
  const warmth=smoothstep(elevation,-6,2)*(1-smoothstep(elevation,11,54));
  const direct=smoothstep(elevation,0,6);
  return {
    daylight,warmth,direct,
    scatter:direct*lerp(.23,.93,warmth),
    exposure:lerp(1.07,1.01,daylight),
    glow:lerp(.13,.041,daylight)+.048*warmth,
  };
}
