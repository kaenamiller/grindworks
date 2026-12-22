import assert from 'node:assert/strict';
import { Skater } from '../src/game/skater.js';
import { ladle, ridingSurface } from '../src/world/pieces/drydock-heroes/ladle.js';

const mesh = ridingSurface().attributes.position;
let error = 0;
for (let i = 2; i < mesh.count; i += 2) {
  for (let j = 0; j <= 100; j++) {
    const t = j / 100;
    const x = mesh.getX(i - 2) * (1 - t) + mesh.getX(i) * t;
    const y = mesh.getY(i - 2) * (1 - t) + mesh.getY(i) * t;
    error = Math.max(error, Math.abs(ladle.height(x + 8, 10) - y));
  }
}
assert(error < .01);
for (const { pts } of ladle.grind) for (const [u, v, y] of pts) {
  assert(Math.abs(ladle.height(u, v) - y) < .005);
  assert((y - ladle.height(u + Math.sign(8 - u) * .25, v)) / .25 >= 2.5);
}

const piece = { type: 'ladle', def: ladle, y0: 10 };
const world = {
  pieceAt: (u, v) => u >= 0 && u <= 16 && v >= 0 && v <= 20 ? piece : null,
  heightAt: (u, v) => 10 + (world.pieceAt(u, v) ? ladle.height(u, v) : 0),
  isRampAt: (u, v) => !!world.pieceAt(u, v),
};
for (const b of ladle.solids) {
  assert(b.u1 <= 1.6 || b.u0 >= 14.4, 'obstruction inside the trough');
}
let count = 0, intentional = 0;
function ride(speed, side, degrees, fps, pump = false, entry = false, airOut = false) {
  const a = degrees * Math.PI / 180;
  const tricks = [];
  const sk = new Skater(world, { tally: {}, mult: 1, resetTally() {} }, { onTrick: name => tricks.push(name) });
  let popped = false;
  const input = {
    stick: () => ({ x: 0, y: +pump }), held: key => pump && key === 'up',
    pressed(key) {
      if (!airOut || popped || key !== 'ollie' || sk.pos.y < 12.6) return false;
      popped = true;
      return true;
    },
    manualTap: () => null, manualDir: () => null, manualBuffered: () => null, dirName: () => 'n',
  };
  sk.spawn(8, entry ? (degrees > 0 ? -1 : 21) : 10, side * (Math.PI / 2 - a));
  sk.speed = speed;
  let start, landed = 0;
  const message = JSON.stringify({ speed, side, degrees, fps, pump, entry, airOut });
  for (let i = 0; i < fps * (pump ? 30 : 6); i++) {
    sk.update(1 / fps, input);
    assert(airOut || Math.abs(sk.pos.x - 8) < 6.65, 'vault ' + message);
    if (sk.mode === 'air') {
      if (airOut) {
        assert(!sk.vert && sk.speed > 0 && sk.dir().x * side > 0, message);
        assert(tricks.includes('Air Out'), message);
        intentional++;
        return;
      }
      assert(sk.vert && sk.speed === 0, 'horizontal launch ' + message);
      if (!start) {
        assert((sk.pos.x - 8) * side > 5.8, message);
        start = sk.pos.clone();
        count++;
      }
      if (sk.pos.z >= 0 && sk.pos.z <= 20) assert(Math.abs(start.x - sk.pos.x) < .001, message);
      if (degrees === 0) assert(Math.abs(start.z - sk.pos.z) < .001, message);
    } else if (start) {
      if (sk.pos.z >= 0 && sk.pos.z <= 20) assert(Math.abs(start.x - sk.pos.x) < .001, message);
      if (degrees === 0) assert(Math.abs(start.z - sk.pos.z) < .001, message);
      else assert((sk.pos.z - start.z) * Math.sign(Math.cos(side * (Math.PI / 2 - a))) > 0.05, 'angled vert should drift along coping ' + message);
      assert(sk.mode === 'ground' && sk.dir().x * side < 0, message);
      start = null;
      side *= -1;
      if (sk.pos.z < 0 || sk.pos.z > 20) return; // angled launch arced cleanly out an open end
      if (++landed === (pump ? 6 : 1)) return;
    }
  }
  assert.fail('missed landing ' + message);
}
for (const side of [-1, 1]) for (let tenth = 80; tenth <= 160; tenth++) {
  const speed = tenth / 10;
  for (const fps of [30, 44, 60, 120]) {
    for (const angle of [-50, -30, -15, 0, 15, 30, 50]) ride(speed, side, angle, fps);
    for (const angle of [-67, -60, 60, 67]) ride(speed, side, angle, fps, false, true);
    for (const angle of [-30, 0, 30]) ride(speed, side, angle, fps, true);
    ride(speed, side, 0, fps, true, false, true);
  }
}
console.log(intentional, 'intentional Air Outs,', count, 'vert returns, zero accidental vaults. Max mesh error', (error * 1000).toFixed(2), 'mm');
