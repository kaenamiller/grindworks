// Run from the repository root with Node 22+ and Chrome installed:
//   CHROME_BIN=google-chrome node scripts/test-broadcast-audio.mjs
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { setTimeout as delay } from 'node:timers/promises';
import { createServer } from 'vite';

async function waitFor(label, fn, timeout = 30000) {
  const deadline = Date.now() + timeout;
  do {
    const result = await fn();
    if (result) return result;
    await delay(50);
  } while (Date.now() < deadline);
  throw new Error('Timed out: ' + label);
}

async function installFixture() {
  const { Ghost, b64FromF32 } = await import('/src/game/ghosts.js');
  const { FLAG, POSE, FRAME_SIZE } = await import('/src/game/frame.js');
  const { RECORD_HZ } = await import('/src/config.js');
  const saves = await import('/src/game/saves.js');
  const g = window.game;
  const ship = g.world.machinePieces.find((p) => p.machine.kind === 'ship');
  // Use the real grind path so world validation accepts the restored tape.
  const rail = ship.def.grind[0].pts;
  const [u, v, height] = rail[Math.floor(rail.length / 2)];
  const { x, z } = g.world.toWorld(ship, u, v);
  const y = ship.y0 + height;
  if (!g.world.machinesAt(x, y, z).includes(ship)) throw new Error('fixture misses Dispatch');
  const frames = new Float32Array(RECORD_HZ * FRAME_SIZE);
  for (let i = 0; i < RECORD_HZ; i++) frames.set([x, y, z, 0, POSE.grind, 0, 0, 0, FLAG.grinding], i * FRAME_SIZE);
  if (g.world.validateFrames(frames) >= 0) throw new Error('fixture has an invalid grind path');

  const snapshot = g.snapshot();
  snapshot.stats.shipped.plate = 11;
  // Leave the tape paused in the save so the live title backdrop cannot ship the plate before Continue.
  snapshot.ghosts = [{ id: 1, frames: b64FromF32(frames), events: [], duration: 1, enabled: false, bag: ['plate'] }];
  if (!saves.writeSlot('slot-1', snapshot).ok) throw new Error('fixture save failed');
  g.stats.shipped.plate = 11;

  window.audioTest = {
    fixture: () => g.loadFromSlot('slot-1'),
    armGhost() {
      if (g.stats.shipped.plate !== 11 || g.ghosts.length !== 1 || !(g.ghosts[0] instanceof Ghost)) {
        throw new Error('fixture was not restored');
      }
      g.ghosts[0].enabled = true;
    },
    shipPlayer() {
      g.actor.bag.push('plate');
      g.actor.interact(g.world, x, y, z, true, g.stats, g.fx);
      if (g.stats.shipped.plate !== 12) throw new Error('player did not ship');
    },
    prepare() {
      // Keep the normal frame, camera, UI and world simulation. Avoid rerasterizing the 3D scene under SwiftShader.
      g.renderScene = () => {};
    },
    async rms() {
      const bc = g.broadcast;
      const voice = bc._voice;
      const samples = new Float32Array(bc.analyser.fftSize);
      let peak = 0, voiced = 0;
      const deadline = performance.now() + 7000;
      while (performance.now() < deadline && bc._voice === voice) {
        // Test speech after the squelch, through the actual post-volume analyser.
        if (bc.audioOk && bc.ctx.state === 'running' && bc._audioPosition() > 0.24) {
          bc.analyser.getFloatTimeDomainData(samples);
          const rms = Math.sqrt(samples.reduce((sum, sample) => sum + sample * sample, 0) / samples.length);
          peak = Math.max(peak, rms);
          if (rms > 0.001 && ++voiced >= 5) return { peak, voiced };
        }
        await new Promise((resolve) => setTimeout(resolve, 30));
      }
      throw new Error(JSON.stringify({ peak, voiced, t: bc.t, heard: bc.audioOk, ctx: bc.ctx?.state,
        native: bc._voice?.media?.error?.message, at: bc._audioPosition(), clip: bc.clipId }));
    },
  };
}

const profile = await mkdtemp(join(tmpdir(), 'gw-audio-chrome-'));
let server, chrome, socket;
const errors = [], diagnostics = [];
try {
  server = await createServer({ server: { host: '127.0.0.1', port: 0, hmr: false, watch: null }, logLevel: 'error' });
  await server.listen();
  const url = `http://127.0.0.1:${server.httpServer.address().port}/`;
  chrome = spawn(process.env.CHROME_BIN || 'google-chrome', [
    '--headless=new', '--mute-audio', `--user-data-dir=${profile}`, '--remote-debugging-port=0',
    '--remote-debugging-address=127.0.0.1', '--no-first-run', '--no-default-browser-check',
    '--use-angle=swiftshader', '--enable-unsafe-swiftshader', '--window-size=800,600', 'about:blank',
  ], { detached: true, stdio: ['ignore', 'ignore', 'pipe'] });
  chrome.stderr.on('data', (data) => {
    if (errors.length < 10) errors.push(String(data).trim());
  });
  chrome.on('error', (err) => errors.push(err.message));
  const port = await waitFor('Chrome DevTools', async () => {
    if (chrome.exitCode !== null) throw new Error(errors.join('\n'));
    const active = await readFile(join(profile, 'DevToolsActivePort'), 'utf8').catch(() => '');
    return active.split('\n')[0];
  });
  assert.notEqual(port, '9333');
  const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`)).json();
  socket = new WebSocket(pages.find((page) => page.type === 'page').webSocketDebuggerUrl);
  await once(socket, 'open');
  let nextId = 0;
  const pending = new Map();
  socket.addEventListener('message', ({ data }) => {
    const msg = JSON.parse(data);
    if (msg.id) {
      const req = pending.get(msg.id);
      if (!req) return;
      pending.delete(msg.id);
      clearTimeout(req.timer);
      if (msg.error) req.reject(new Error(msg.error.message));
      else req.resolve(msg.result);
    } else if (msg.method === 'Runtime.exceptionThrown') {
      errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    } else if (msg.method === 'Runtime.consoleAPICalled') {
      const [message, details] = msg.params.args;
      if (msg.params.type === 'error') errors.push(message?.value ?? message?.description);
      if (message?.value?.startsWith('[GW broadcast]') || message?.value?.startsWith('[GW radio]')) {
        diagnostics.push({ message: message.value, detail: details?.preview?.properties });
      }
    }
  });
  const cdp = (method, params = {}) => new Promise((resolve, reject) => {
    const id = ++nextId;
    const timer = setTimeout(() => { pending.delete(id); reject(new Error(`CDP timeout: ${method}`)); }, 45000);
    pending.set(id, { resolve, reject, timer });
    socket.send(JSON.stringify({ id, method, params }));
  });
  const js = async (expression) => {
    const r = await cdp('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true, userGesture: false });
    if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text);
    return r.result.value;
  };
  const click = async (selector) => {
    const { x, y } = await js(`(() => {
      const r = document.querySelector(${JSON.stringify(selector)}).getBoundingClientRect();
      return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
    })()`);
    await cdp('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1 });
    await cdp('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1 });
  };
  const boot = async () => {
    await cdp('Page.navigate', { url });
    try {
      await waitFor('title ready', () => js('window.game && !game._booting').catch(() => false), 45000);
    } catch (err) {
      console.error(await js('({ url: location.href, ready: document.readyState, game: !!window.game, booting: window.game?._booting })'));
      throw err;
    }
  };
  const east = 'game.broadcast.active && game.broadcast.clipId === "east_bay"';
  const results = [];
  const confirmRms = async (name, ghost = true, stop = true) => {
    await waitFor(name + ' unlock', () => js(east));
    assert.equal(await js('game.stats.shipped.plate'), 12, name);
    if (ghost) assert.equal(await js('game.stats.ghostShipped'), 1, name);
    assert.equal(await js('game.broadcast.ctx === game.sfx.ctx && game.bgm.ctx === game.sfx.ctx'), true, name);
    const { peak, voiced } = await js('audioTest.rms()');
    results.push(peak);
    console.log(`PASS ${name} | peak RMS ${peak.toFixed(5)} (${voiced} speech samples)`);
    if (stop) await js('game.broadcast.skip()');
  };

  await cdp('Runtime.enable');
  await cdp('Page.enable');
  await boot();
  await click('#start-btn');
  await waitFor('New Game intro', () => js('game.broadcast.clipId === "intro" && game.broadcast.canSkip'));
  await click('#bc-skip');
  assert.equal(await js('game.broadcast.active'), false);
  assert.equal(await js('game.bgm.playlist[0]'), 'I Mine Ore at the Factory.m4a');
  await js(`(${installFixture})()`);
  await js('audioTest.prepare(); audioTest.shipPlayer()');
  await confirmRms('New Game, trusted intro skip, player Dispatch', false);

  await js(`localStorage.removeItem('grindworks-v3:slot:auto'); game._live = false`);
  await boot();
  assert.equal(await js('document.getElementById("start-btn").dataset.mode'), 'continue');
  await click('#start-btn');
  await waitFor('Continue started', () => js('game.started'));
  await js(`(${installFixture})()`);
  await js('audioTest.prepare()');
  // Let transient user activation expire before passive shipping (as when a gamepad-only player waits).
  await waitFor('transient activation expires', () => js('!navigator.userActivation.isActive'));
  await js('audioTest.armGhost()');
  await confirmRms('Continue, passive saved Ghost Dispatch');

  const run = async (name, before = 'void 0', after = 'void 0', stop = true) => {
    await js('audioTest.fixture()');
    await js(before);
    await js('audioTest.armGhost()');
    await waitFor(name + ' cutscene start', () => js(east));
    await js(after);
    await confirmRms(name, true, stop);
  };

  await run('playing ad-lib preempted',
    `game.radio.play('adlib_weather'); new Promise((resolve, reject) => {
       const timer = setInterval(() => { if (game.radio.current?.src) { clearInterval(timer); resolve(); } }, 20);
       setTimeout(() => { clearInterval(timer); reject(new Error('ad-lib did not start')); }, 4000);
     })`);
  await run('ad-lib fade and unlock in the same frame',
    `(async () => {
      game.radio.play('adlib_weather');
      const deadline = performance.now() + 4000;
      while (!game.radio.current?.src && performance.now() < deadline) await new Promise(resolve => setTimeout(resolve, 20));
      if (!game.radio.current?.src) throw new Error('ad-lib fade fixture timed out');
      const bc = game.broadcast;
      const play = bc.play.bind(bc);
      bc.play = (...args) => {
        delete bc.play;
        game.radio._end(game.radio.current);
        return play(...args);
      };
    })()`,
    'if (game.radio.current || game.radio._finishFade) throw new Error("stale ad-lib after unlock")');
  await run('suspended context deferred until after unlock',
    `(async () => {
      const c = game.sfx.ctx;
      await c.suspend();
      const resume = c.resume.bind(c);
      c.resume = () => new Promise(() => {});
      window.restoreResume = () => { delete c.resume; return resume(); };
    })()`,
    'new Promise(resolve => setTimeout(() => resolve(restoreResume()), 320))');
  await run('interrupted state before unlock, pending auto-resume',
    `(async () => {
      const c = game.sfx.ctx;
      await c.suspend();
      Object.defineProperty(c, 'state', { configurable: true, get: () => 'interrupted' });
      const resume = c.resume.bind(c);
      c.resume = () => new Promise(() => {});
      window.restoreResume = () => { delete c.state; delete c.resume; return resume(); };
    })()`,
    'new Promise(resolve => setTimeout(() => resolve(restoreResume()), 340))');
  await run('rapid replay, double trigger, and skip fade', 'void 0',
    `(() => {
       const bc = game.broadcast;
       bc.play('east_bay'); bc.play('east_bay');
       return new Promise(resolve => setTimeout(() => {
         bc.skip(); bc.play('east_bay'); bc.play('east_bay'); resolve();
       }, 180));
     })()`);
  await run('transient mute restored during the cutscene',
    'game.broadcast.setVoiceVolume(0)',
    'new Promise(resolve => setTimeout(() => { game.broadcast.setVoiceVolume(1); resolve(); }, 160))');

  await run('transient fetch rejection recovers',
    `(() => {
       const bc = game.broadcast, url = '/audio/vo/t2_bowl_yard.m4a';
       bc._buffers.delete(url);
       const fetchReal = window.fetch;
       window.fetch = (name, options) => {
         if (name !== url) return fetchReal(name, options);
         window.fetch = fetchReal;
         return Promise.reject(new TypeError('injected transient fetch failure'));
       };
     })()`);
  await run('callback-only decodeAudioData',
    `(() => {
       const bc = game.broadcast;
       bc._buffers.delete('/audio/vo/t2_bowl_yard.m4a');
       const c = game.sfx.ctx, decode = c.decodeAudioData.bind(c);
       c.decodeAudioData = (data, ok, fail) => { delete c.decodeAudioData; decode(data).then(ok, fail); };
     })()`);
  await run('AAC decode rejected, MP3 decoded through the analyser',
    `(() => {
       const bc = game.broadcast;
       bc._buffers.delete('/audio/vo/t2_bowl_yard.m4a');
       const c = game.sfx.ctx;
       c.decodeAudioData = (data, ok, fail) => {
         delete c.decodeAudioData;
         const error = new DOMException('injected AAC decode rejection', 'EncodingError');
         fail(error);
         return Promise.reject(error);
       };
     })()`);
  await run('late ad-lib load canceled by unlock',
    `(() => {
      const bc = game.broadcast, load = bc.loadBuffer.bind(bc);
      bc.loadBuffer = (...args) => args[0].includes('/adlibs/')
        ? new Promise((resolve, reject) => setTimeout(() => load(...args).then(resolve, reject), 1900))
        : load(...args);
      game.radio.play('adlib_suits');
      window.restoreLoader = () => { delete bc.loadBuffer; };
    })()`, 'void 0', false);
  await delay(700);
  assert.equal(await js('game.radio.current'), null);
  await js('restoreLoader(); game.broadcast.skip()');

  await run('mid-clip suspension', 'void 0', 'void 0', false);
  await js(`(async () => {
    const c = game.sfx.ctx;
    await c.suspend();
    const resume = c.resume.bind(c);
    c.resume = () => new Promise(() => {});
    const t = game.broadcast.t;
    await new Promise(resolve => setTimeout(resolve, 300));
    if (game.broadcast.t - t > 0.06) throw new Error('cutscene advanced through interruption');
    delete c.resume;
    await resume();
  })()`);
  await confirmRms('mid-clip resume', true);

  await js('audioTest.fixture()');
  await js(`(async () => {
    const c = game.sfx.ctx;
    await c.suspend();
    c.resume = () => new Promise(() => {});
    audioTest.armGhost();
  })()`);
  await waitFor('native fallback advances', () => js(`${east} && game.broadcast._voice?.media?.currentTime > 0.4`), 9000);
  assert.equal(await js('game.broadcast.audioOk'), false);
  assert.equal(await js('game.broadcast._voice.media.src.endsWith(".mp3")'), true);
  console.log('PASS stalled context: native MP3 played and advanced with Web Audio suspended');
  await js('game.broadcast.skip(); delete game.sfx.ctx.resume; game.sfx.ctx.resume()');

  await js(`(async () => {
    audioTest.fixture();
    const c = game.sfx.ctx;
    await c.suspend();
    c.resume = () => new Promise(() => {});
    const play = HTMLMediaElement.prototype.play;
    HTMLMediaElement.prototype.play = function () {
      if (this.src.endsWith('/t2_bowl_yard.mp3') && !navigator.userActivation.isActive) {
        return Promise.reject(new DOMException('injected autoplay rejection', 'NotAllowedError'));
      }
      return play.call(this);
    };
    audioTest.armGhost();
  })()`);
  await waitFor('foreground activation button', () => js('!!game.broadcast._audioButton'), 9000);
  // Exercise touchend activation with Chrome's touch input path.
  await cdp('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 });
  const point = await js(`(() => {
    const r = game.broadcast._audioButton.getBoundingClientRect();
    return { x: r.x + r.width / 2, y: r.y + r.height / 2 };
  })()`);
  await cdp('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] });
  await cdp('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] });
  await waitFor('native playback after tap', () => js(`game.broadcast._voice?.media?.currentTime > 0.4 && !game.broadcast._audioButton`), 6000);
  console.log('PASS both paths blocked: visible activation control and trusted touch recovered playback');
  await js('game.broadcast.skip(); delete game.sfx.ctx.resume; game.sfx.ctx.resume()');

  assert.ok(results.length >= 10);
  console.log(`${results.length} analyser checks passed, 0 silent failures; minimum peak RMS ${Math.min(...results).toFixed(5)}`);
} catch (err) {
  console.error(err);
  console.error('Radio diagnostics:', JSON.stringify(diagnostics));
  console.error('Recent browser errors:', errors.slice(-6));
  process.exitCode = 1;
} finally {
  socket?.close();
  if (chrome?.pid) {
    const killGroup = (signal) => {
      try { process.kill(-chrome.pid, signal); } catch (err) { if (err.code !== 'ESRCH') throw err; }
    };
    const exited = chrome.exitCode !== null || chrome.signalCode ? Promise.resolve() : once(chrome, 'exit');
    killGroup('SIGTERM');
    await Promise.race([exited, delay(1500)]);
    killGroup('SIGKILL');
    await exited;
  }
  await server?.close();
  await rm(profile, { recursive: true, force: true, maxRetries: 5 });
}
