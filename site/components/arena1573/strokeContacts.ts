export type StrokeKind = 'forehand' | 'volley' | 'backhand-volley' | 'backhand' | 'serve';
export const impactTime = (kind:StrokeKind) => kind==='serve'?1.26:kind==='backhand'?.72:.60;

// Added hip height in metres, split equally between the femur and shin.
export const LEG_EXTENSION=.10;

// Centre of the strung face, in metres from the actor's root on the court.
// These are measured on the deployed skinned rig at each clip’s impact time.
export const STROKE_CONTACT: Record<StrokeKind, readonly [number, number, number]> = {
  forehand: [1.003895, .815854+LEG_EXTENSION, -.227508],
  backhand: [-.693112, .943457+LEG_EXTENSION, -.463416],
  serve: [.178397, 2.490058+LEG_EXTENSION, -.064881],
  volley: [.927518, 1.284905+LEG_EXTENSION, -.402681],
  'backhand-volley': [-.579022, 1.470381+LEG_EXTENSION, -.552939],
};

// Centre of a ball cradled in LeftHand at (0, .089, .045) metres, sampled
// at 50 Hz on the blended serve. Millimetres in local court coordinates.
// Sampling here also works for distant courts without a live skeleton.
const palmStart=impactTime('serve')+.16;
const palm=[
  [47,1036,-458],[51,1030,-457],[61,1018,-452],[76,1010,-441],
  [91,1013,-429],[98,1027,-423],[97,1043,-426],[91,1054,-433],
  [88,1058,-436],[88,1051,-431],[89,1034,-415],[92,1013,-389],
  [98,997,-356],[108,995,-318],[126,1018,-278],[153,1073,-238],
  [188,1162,-199],[220,1281,-163],[234,1416,-135],[225,1538,-121],
] as const;
const release=palmStart-(palm.length-1)/50;
export function serveBall(t:number):[number,number,number]{
  if(t < -release){
    const frame=Math.max(0,(t+palmStart)*50);
    const i=Math.min(palm.length-2,Math.floor(frame)),u=frame-i;
    const sample=(k:number)=>(palm[i][k]*(1-u)+palm[i+1][k]*u)/1000;
    return [sample(0),sample(1)+LEG_EXTENSION,sample(2)];
  }
  const u=1+t/release,start=palm[palm.length-1];
  const axis=(k:number)=>(start[k]/1000+(k===1?LEG_EXTENSION:0))*(1-u)+STROKE_CONTACT.serve[k]*u;
  return [axis(0),axis(1)+.095*u-4.905*t*(release+t),axis(2)];
}
