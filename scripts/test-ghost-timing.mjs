import assert from 'node:assert/strict';
import { Scene } from 'three';
import { Ghost, cloneGhost, ghostConflicts } from '../src/game/ghosts.js';
import { ghostTiming } from '../src/game/saves.js';
import { FRAME_SIZE } from '../src/game/frame.js';
import { RECORD_HZ } from '../src/config.js';

const scene = new Scene();
const recording = duration => ({ frames: new Float32Array(duration * RECORD_HZ * FRAME_SIZE), duration });
const data = recording(6.5);
for (let i = 0; i < data.frames.length; i += FRAME_SIZE) data.frames[i] = i / FRAME_SIZE;
data.events = [{ t: 0, type: 'mult', m: 2 }];
const ghost = new Ghost(scene, data, { waitDelay: 1.5 });
let interactions = 0;
ghost.actor.interact = () => interactions++;
assert.equal(ghost.totalCycle, 8);
for (let frame = 1; frame <= RECORD_HZ * 24; frame++) {
  const tick = frame % (RECORD_HZ * 8);
  const parked = tick < RECORD_HZ * 1.5;
  const previous = interactions;
  ghost.update(1 / RECORD_HZ, {}, {}, null, frame / RECORD_HZ);
  assert.equal(ghost.waiting, parked);
  assert.equal(interactions - previous, parked ? 0 : 1);
  assert.equal(ghost.canCollide, !parked);
  if (frame < RECORD_HZ * 1.5) assert.equal(ghost.actor.mult, 1);
  if (!parked) assert.equal(ghost.actor.mult, 2);
  assert.ok(Math.abs(ghost.model.root.position.x - Math.max(0, tick - RECORD_HZ * 1.5)) < 1e-6);
}
assert.equal(ghost.loops, 3);
ghost.offset = 0.25;
assert.equal(ghost.t, 0.5);
assert.equal(ghost.model.root.position.x, RECORD_HZ / 2);
assert.deepEqual(ghostTiming(ghost.serialize()), { offset: 0.25, waitDelay: 1.5 });
assert.deepEqual(ghostTiming({ duration: 8, offset: 2 }), { offset: 0.25, waitDelay: 0 });
const twin = cloneGhost(scene, ghost, [ghost]);
assert.equal(twin.totalCycle, 8);
assert.equal(twin.cycleT - ghost.cycleT, 4);
ghost.waitDelay = 18;
assert.equal(ghost.waitDelay, 15);
ghost.waitDelay = -1;
assert.equal(ghost.waitDelay, 0);

// Two identical paths are safe if each skater moves only while the other waits.
const pair = [0, 0.5].map(offset => new Ghost(scene, recording(1), { offset, waitDelay: 1 }));
assert.equal(ghostConflicts(pair).length, 0);
pair[1].waitDelay = 0;
assert.equal(ghostConflicts(pair).length, 1);
pair[1].waitDelay = 1;
assert.equal(ghostConflicts(pair).length, 0);
console.log('Ghost timing assertions passed');
