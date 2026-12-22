import type {Slide} from './rallyMotion';
import {impactTime,type StrokeKind} from './strokeContacts';

export const strokeOrder:StrokeKind[]=['forehand','backhand','volley','backhand-volley','serve'];
export const samplesPerStroke=98;
export const gaitSamples=32;
// At 25 Hz the impact is an exact sample and all four slide variants fit
// alongside the original poses in a texture below 2048 rows.
export const slideVariants=['forehand','backhand'] as const;
export const slideSamples=29,slideImpact=18;
const slideBase=strokeOrder.length*samplesPerStroke+gaitSamples+1;
export const extraPoseRows=slideBase+2*slideVariants.length*slideSamples;

export function matchPoseRow(actor:{kind:StrokeKind;relativeTime:number;pace:number;vx:number;vz:number;travel:number;slide?:Slide},base:number){
  if(actor.slide){
    const row=slideImpact+actor.relativeTime*actor.pace*25;
    const variant=(actor.slide.clay?2:0)+(actor.kind==='backhand'?1:0);
    if(row>=0&&row<=slideSamples-1)return base+slideBase+variant*slideSamples+row;
  }
  const t=impactTime(actor.kind)+actor.relativeTime*actor.pace;
  const duration=impactTime(actor.kind)+.64;
  if(t>=0&&t<=duration)return base+strokeOrder.indexOf(actor.kind)*samplesPerStroke+t*50;
  const speed=Math.hypot(actor.vx,actor.vz),gait=base+strokeOrder.length*samplesPerStroke;
  return speed>.6?gait+((actor.travel/1.65%1+1)%1)*(gaitSamples-1):gait+gaitSamples;
}
