// Things on the desk that can be pushed around: outline (circle r, or w x d turned by yaw) and height, cm.
// workshop.js draws an object with the same id at the same place.
export const deskObjects = () => [
  { id: 'box', x: 21, z: -35, yaw: 0.5, w: 17.5, d: 12.5, h: 9.75 },
  { id: 'jarBrass', x: -33, z: -27, yaw: 0, r: 3.5, h: 8.8 },
  { id: 'jarSteel', x: -24.5, z: -31, yaw: 0, r: 3, h: 7.4 },
  { id: 'pencils', x: -14, z: -33, yaw: 0, r: 4.4, h: 17.6 },
  { id: 'spool', x: -44, z: -12, yaw: -0.45, w: 19.3, d: 6.7, h: 19.2 },
  { id: 'books', x: -38, z: 14, yaw: 0.38, w: 25.5, d: 18, h: 6.5 },
  { id: 'lineRobot', x: 49.6, z: -23.2, yaw: 0.41, w: 11.6, d: 9.4, h: 4.1 },
  { id: 'screwdriver', x: -21, z: 34.8, yaw: 0.35, w: 20, d: 2.5, h: 2.35 },
  { id: 'nut0', x: 3.5, z: 17.5, yaw: 0.2, r: 1, h: 0.75 },
  { id: 'nut1', x: 7.4, z: 19.2, yaw: 0.9, r: 1, h: 0.75 },
  { id: 'nut2', x: 2.2, z: 21.6, yaw: 0.5, r: 1, h: 0.75 },
  { id: 'nut3', x: -11, z: 15, yaw: 0.1, r: 1, h: 0.75 },
].map((o) => ({ y: 0, ...o }));
