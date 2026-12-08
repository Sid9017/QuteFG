// The 16:9 camera sees ~11.1 units across at the fighting lane. The deck
// extends beyond the playable walls so a grounded fighter never floats over its rim.
export const deckHalfWidth = 6.85;
export const wall = deckHalfWidth - .52;
export const maxFighterGap = 8.1;

// When both players retreat, stop only the outward movement. Never pull the
// stationary opponent along, and allow either player to walk back in immediately.
export function limitRetreat(a,b,oldA,oldB){
  const excess=b.x-a.x-maxFighterGap;
  if(excess<=0)return;
  const left=Math.max(0,oldA-a.x),right=Math.max(0,b.x-oldB);
  const share=left+right>0?left/(left+right):.5;
  a.x+=excess*share;b.x-=excess*(1-share);
}
