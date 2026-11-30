// Recorded ghost frame layout (Float32 packed).
export const FRAME_SIZE = 9;
export const F = { x: 0, y: 1, z: 2, yaw: 3, pose: 4, p1: 5, p2: 6, boardYaw: 7, flags: 8 };
export const FLAG = { grinding: 1, airborne: 2, manual: 4, blend: 8, wall: 16, lip: 32, special: 64 };
export const POSE = { roll: 0, air: 1, grind: 2, manual: 3, grab: 4, flip: 5, bail: 6, push: 7, charge: 8, wallride: 9, plant: 10, revert: 11, lip: 12, specialFlip: 13, specialGrab: 14, specialGrind: 15 };

/** Reusable interpolation target; t is the caller's loop phase, in seconds. */
export function sampleFrame(frames, n, t, hz, out) {
  const fi = Math.max(0, Math.min(n - 1, t * hz)), i = Math.floor(fi), j = (i + 1) % n, a = fi - i;
  const p = i * FRAME_SIZE, q = j * FRAME_SIZE, pose = frames[p + F.pose];
  out.x = frames[p] + (frames[q] - frames[p]) * a;
  out.y = frames[p + 1] + (frames[q + 1] - frames[p + 1]) * a;
  out.z = frames[p + 2] + (frames[q + 2] - frames[p + 2]) * a;
  let d = frames[q + F.yaw] - frames[p + F.yaw];
  d = ((d + Math.PI) % (Math.PI * 2) + Math.PI * 2) % (Math.PI * 2) - Math.PI;
  out.yaw = frames[p + F.yaw] + d * a;
  out.pose = pose;
  out.p1 = pose !== POSE.specialGrab && pose !== POSE.specialGrind && pose === frames[q + F.pose] && Math.abs(frames[q + F.p1] - frames[p + F.p1]) < 3 ? frames[p + F.p1] + (frames[q + F.p1] - frames[p + F.p1]) * a : frames[p + F.p1];
  out.p2 = pose !== POSE.specialFlip && pose === frames[q + F.pose] ? frames[p + F.p2] + (frames[q + F.p2] - frames[p + F.p2]) * a : frames[p + F.p2];
  out.boardYaw = frames[p + F.boardYaw]; out.flags = frames[p + F.flags];
  return out;
}
