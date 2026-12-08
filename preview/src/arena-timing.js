export const duration = {light:24, heavy:40, kick:32, skill:56, jump:42, hurt:18, airLight:16, airHeavy:25};
export const takeoff = 3, touchdown = 40;
const peak = {link:1.66,luffy:1.74,pikachu:1.86,bowser:1.43};
export function jumpHeight(id,frame) {
  const t=Math.max(0,Math.min(1,(frame-takeoff)/(touchdown-takeoff)));
  return 4*peak[id]*t*(1-t);
}
export const isAirKick = action => action==='airLight'||action==='airHeavy';
