/**
 * Web Mercator projection helpers shared by TacticalMap and its rendering layers.
 */

export const TILE_SIZE = 256;

export function lonToWorldX(lon) {
  return (lon + 180) / 360;
}

export function latToWorldY(lat) {
  const sin = Math.sin((lat * Math.PI) / 180);
  const clamped = Math.max(-0.9999, Math.min(0.9999, sin));
  return 0.5 - Math.log((1 + clamped) / (1 - clamped)) / (4 * Math.PI);
}

export function worldXToLon(wx) {
  return wx * 360 - 180;
}

export function worldYToLat(wy) {
  const n = Math.PI - 2 * Math.PI * wy;
  return (180 / Math.PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n)));
}
