import { landing, slope } from './bridgeDeck';

export const forkBridgeId='806910-1-0';
export const tennisBridgeId='809687-1-0';
type Point=number[];

// Survey footprint order runs out along one rail, across the nose and back
// along the opposite rail of each approach.
const arms=[[27,96,97,161],[162,240,241,294]] as const;

/** Stage 3 removed the southern tubular bridge before Kia was built.
 * Keep the northern crossing and both ground approaches, ending at their fork.
 * Development Victoria: Melbourne Park redevelopment, Stage 3. */
export function currentForkBridgeRing(ring:Point[]){
  const a=ring[457],b=ring[458],z=ring[294][1];
  const t=(z-a[1])/(b[1]-a[1]);
  return [...ring.slice(0,295),[a[0]+(b[0]-a[0])*t,z],...ring.slice(458)];
}
export function forkBridgeParts(ring:Point[],top:number){
  const spine=ring.filter((_,i)=>!arms.some(([first,,,last])=>i>first&&i<last));
  const ramps=arms.map(([first,tipA,tipB,last])=>({
    ring:ring.slice(first,last+1),
    height:slope(ring[tipA],ring[tipB],landing,ring[first],ring[last],top),
    openings:[tipA-first,last-first],
  }));
  return [...ramps,{ring:spine,height:()=>top,openings:arms.map(([first])=>spine.indexOf(ring[first]))}];
}

/** Both southern arms meet the elevated concourse beside John Cain Arena. */
export function tennisBridgeParts(ring:Point[],top:number,plaza:number){
  const stem=[...ring.slice(3,23),...ring.slice(29,136)];
  return [
    {ring:[ring[135],ring[136],...ring.slice(0,4)],height:slope(ring[135],ring[3],top,ring[0],ring[1],plaza),openings:[2,5]},
    {ring:ring.slice(22,30),height:slope(ring[22],ring[29],top,ring[24],ring[25],plaza),openings:[2,7]},
    {ring:stem,height:()=>top,openings:[stem.indexOf(ring[22]),stem.indexOf(ring[69]),stem.length-1]},
  ];
}
