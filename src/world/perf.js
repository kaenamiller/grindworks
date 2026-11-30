// Optional ?perf diagnostics. Count the entire composer frame, including shadows and bloom.
import * as THREE from 'three';

export function measureFrame(game) {
  const { renderer, composer } = game, autoReset = renderer.info.autoReset;
  renderer.info.autoReset = false; renderer.info.reset();
  composer.render();
  const { calls, triangles, lines, points } = renderer.info.render;
  renderer.info.autoReset = autoReset;
  return { calls, triangles, lines, points };
}

export function setPerfView(game, view) {
  // Measure the requested game camera even when the environment has a debug shot pose.
  game.camera.updateMatrixWorld = function (force) { THREE.Camera.prototype.updateMatrixWorld.call(this, force); };
  game.mode = view === 'overview' ? 'build' : 'skate';
  game.modeBlend = view === 'overview' ? 1 : 0;
  game.camYaw = game.skater.spawnPoint.heading; game._camInit = false;
  game.build.target.set(game.skater.pos.x, 0, game.skater.pos.z);
  game.build.dist = 52; game.build.yaw = game.camYaw; game.build.pitch = .98;
  game.camera.fov = view === 'overview' ? 40 : 62;
  game.camera.updateProjectionMatrix();
  game.env.setBuildView?.(view === 'overview');
  game.build.grid.visible = view === 'overview'; game.build.previewRoot.visible = false;
  game.updateCamera(1);
}

export function attachPerf(game) {
  if (!game || game.worldPerf) return;
  const render = game.composer.render.bind(game.composer);
  game.renderer.info.autoReset = false;
  game.worldPerf = {
    last: null,
    measure: () => measureFrame(game),
    view: name => setPerfView(game, name),
  };
  game.composer.render = (...args) => {
    game.renderer.info.reset(); render(...args);
    const { calls, triangles } = game.renderer.info.render;
    game.worldPerf.last = { calls, triangles };
  };
  console.info('World perf: game.worldPerf.last; .view("skate" | "overview"); .measure()');
}
