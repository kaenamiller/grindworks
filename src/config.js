// Global tuning + palette. Everything gameplay-feel related lives here so it can be tweaked in one place.

export const CELL = 2;            // world units per grid cell
export const GRID_W = 160;        // world size in cells (320 x 320 m open-air waterfront)
export const GRID_H = 160;
export const HALF_W = (GRID_W * CELL) / 2;
export const HALF_H = (GRID_H * CELL) / 2;

export const RAIL_Y = 0.7;        // grind height of placed rails
export const LEDGE_Y = 0.9;       // grind height of the Ship Ledge

export const PHYS = {
  gravity: 24,
  pushAccel: 14,
  maxPushSpeed: 15,
  maxSpeed: 26,
  brake: 18,
  friction: 0.35,
  turnRate: 2.6,
  airSpinRate: 7.5,
  ollieVel: 8.5,
  grindMinSpeed: 9,
  grindSnapDist: 1.35,
  stepUp: 0.35,
  launchBoost: 1.05,
  comboGrace: 0.85,
  bailTime: 1.1,
  // charged ollie (hold to crouch, release to pop)
  chargeTime: 0.7,      // seconds to full charge
  ollieMin: 0.65,       // pop strength for a tap (x ollieVel)
  ollieMax: 1.3,        // pop strength at full charge
  chargeSteer: 0.3,     // steering multiplier while crouched
  lipWindow: 0.18,      // release this close to a ramp lip for the launch bonus
  lipBonus: 0.75,       // extra pop at a lip at full charge (x ollieVel)
  manualMinSpeed: 1.5,  // need at least this much roll to start a manual; dropping below ends it cleanly
  // forgiving landings: bail only when truly sideways (band half-width around 90deg); the wider ring around it is a sketchy save
  landYawBail: 0.35,    // rad (~20deg) either side of perfectly sideways that still bails
  landYawSketchy: 1.0,  // (~57deg) rad: off-axis beyond this (but not in the bail band) lands as a wobbly save, with a small speed hit
  flipSaveWindow: 0.14, // fraction of the flip's remaining rotation that can still be saved on touchdown (sketchy)
  sketchySpeed: 0.8,    // speed multiplier on a sketchy save
};

// THPS Boneless: while charging an Ollie, double-tap Up (D-pad / W / ArrowUp / stick flick) then release Ollie
export const BONELESS = {
  tapWindow: 0.32,      // max seconds between the two Up presses
  armWindow: 0.5,       // the double-tap stays armed this long while Ollie is held
  ollieGrace: 0.12,     // Ollie pressed this soon after the double-tap still counts as "held"
  popMult: 1.34,        // vertical pop x a normal ollie at the same charge
  minCharge: 0.5,       // charge floor, so a quick crouch still gets a real Boneless
  lipMult: 1.34,        // lip pop (PHYS.lipBonus part) x this off a ramp / quarter lip
  lipExtra: 0.22,       // plus this x ollieVel on top at the lip
  points: 250,
  poseTime: 0.3,        // brief grab-style tuck after the pop
};

export const REVERT = {
  window: 0.42,        // trigger timing either side of vert touchdown
  duration: 0.24,      // stance pivot animation
  manualWindow: 0.95,  // seconds to link a manual after a scoring revert
};

// THPS-style Up-Down / Down-Up manual taps (stick, d-pad, W/S, arrows)
export const MANUAL_TAP = {
  window: 0.42,         // max seconds between the two taps
  threshold: 0.45,      // stick deflection that counts as a tap
  airBuffer: 0.48,      // a tap this long before landing rolls straight into the manual
};

// Off-board Walk / Caveman mode (THUG)
export const WALK = {
  maxSpeed: 9.2,        // brisk run
  accel: 46,
  bodyRadius: 0.47,     // collision radius for walls / scenery (ground, walk, air)
  turnRate: 9,          // rad/s: tight, near-instant pivots
  stepUp: 1.15,         // hop up curbs / stairs this tall without stopping
  hopTime: 0.32,
  hopHeight: 0.5,
  mountTime: 0.28,
  mountSpeed: 3,        // roll speed when hopping back on
};

// THPS mid-grind double-tap trick switching
export const GRIND_SWITCH = {
  window: 0.32,         // max seconds between the two taps
  cooldown: 0.35,       // anti-spam between switches
  balanceNudge: 0.9,    // needle velocity kick on a switch (risk / reward)
  points: 150,
};

// Extra POSE ids for the off-board rider (appended after the frame.js enum, so 9-float ghost recordings stay valid)
export const WALK_POSE = { walk: 16, idleWalk: 17 };

// Grind / manual balance meter (needle in -1..1, past either edge = bail)
export const BALANCE = {
  tip: 1.6,             // how hard the needle falls away from center (x sensitivity)
  sensRamp: 0.22,       // sensitivity gained per second held
  sensMax: 4,           // sensitivity cap (~14s in)
  drift: 0.9,           // base strength of the irregular drift
  driftRamp: 0.12,      // drift strength gained per second held
  biasAmt: 0.35,        // constant lean toward one edge (side swaps randomly)
  kick: 0.9,            // random shove strength
  kickEvery: [1.6, 0.45], // seconds between shoves: fresh → max sensitivity
  control: 5.5,         // stick correction strength
  damping: 2.2,
  startOffset: 0.08,    // needle starts slightly off center
  carryOver: 0.5,       // fraction of balance time already spent this combo that the next grind/manual starts with
};

export const RECORD_HZ = 60;
export const MAX_RECORD_SECONDS = 40; // base Ghost loop limit (upgradable via Longer Ghost Tape: 60s / 80s / 100s)
export const LOOP_CLOSE_DIST = 4.5;
export const BAG_CAP = 6;

// Jet Set Radio-ish palette: loud, saturated, sunset-cyberpunk
export const PAL = {
  pink: 0xff2e88,
  hotPink: 0xff4fd8,
  cyan: 0x19e6ff,
  teal: 0x00c2a8,
  yellow: 0xffe23b,
  lime: 0xb6ff3b,
  orange: 0xff7a1a,
  purple: 0x7b2cff,
  deepPurple: 0x2a0f4f,
  ink: 0x14061f,
  concrete: 0xb9a7d6,
  concreteDark: 0x8d7bb3,
  white: 0xfdf7ff,
  skyTop: 0x2b0a5c,
  skyMid: 0xff4f9a,
  skyLow: 0xffb347,
};

// Trick energy "flavors"
export const FLAVORS = {
  heat: { label: 'HEAT', icon: '🔥', color: '#d06a28', desc: 'grinds' },
  spin: { label: 'SPIN', icon: '🌀', color: '#3a9aab', desc: 'flips + spins' },
  lift: { label: 'LIFT', icon: '⬆', color: '#8a9a3a', desc: 'grabs + air' },
  pressure: { label: 'PRESS', icon: '🔩', color: '#b85a7a', desc: 'manuals' },
};

/** HUD trick-energy accents + 24×24 SVG icon paths (shared by the DOM HUD tally and the in-world hall marquees). */
export const FLAVOR_HUD = {
  heat: { color: '#ff7a3d', trick: 'GRINDS', path: 'M12 2c1 4 6 6 6 12a6 6 0 0 1-12 0c0-3 2-5 3-7 0 3 1 4 2 4 0-4-1-6 1-9z' },
  spin: { color: '#3ae8b0', trick: 'FLIPS', path: 'M12 3a9 9 0 1 1-8.5 6h3.2A6 6 0 1 0 12 6V3zm0 6a3 3 0 1 1 0 6 3 3 0 0 1 0-6z' },
  lift: { color: '#36e2ff', trick: 'GRABS', path: 'M12 3 4 12h5v9h6v-9h5z' },
  pressure: { color: '#a77bff', trick: 'MANUALS', path: 'M4 3h16v4h-6v5h4l-6 7-6-7h4V7H4zM3 20h18v2H3z' },
};

export const ITEMS = {
  ore: { label: 'Ore', color: 0xc45a8a, css: '#c45a8a', value: 1 },
  scrap: { label: 'Scrap', color: 0xa85a32, css: '#a85a32', value: 1 },
  copper: { label: 'Copper', color: 0x3d8a7a, css: '#3d8a7a', value: 2 },
  carbon: { label: 'Carbon', color: 0xe88a28, css: '#e88a28', value: 2 },
  resin: { label: 'Resin', color: 0xb6df3b, css: '#b6df3b', value: 3 },
  ingot: { label: 'Ingot', color: 0xb8743c, css: '#b8743c', value: 4 },
  plate: { label: 'Plate', color: 0x6e7c86, css: '#6e7c86', value: 7 },
  gear: { label: 'Gear', color: 0x9a8648, css: '#9a8648', value: 12 },
  steel: { label: 'Steel', color: 0x6a7078, css: '#6a7078', value: 12 },
  wire: { label: 'Wire', color: 0x4a8a82, css: '#4a8a82', value: 8 },
  bearing: { label: 'Bearing', color: 0x8a7a62, css: '#8a7a62', value: 30 },
  motor: { label: 'Motor', color: 0x5a6a42, css: '#5a6a42', value: 30 },
  truck: { label: 'Truck', color: 0x4a5560, css: '#4a5560', value: 55 },
};

export const ECONOMY = {
  bagStart: 6,
  bagStep: 2,
  bagMax: 12,
  stokeBonus: 0.25, // extra CRED per combo step above ×1
};

export const GHOST_COLORS = [0x19e6ff, 0xb6ff3b, 0xffe23b, 0xff7a1a, 0xff4fd8, 0x9d7bff, 0x00ffa8, 0xff5555];

// Background playlist (AAC in /music/; WAV masters kept alongside)
export const BGM_TRACKS = [
  'I Mine Ore at the Factory.m4a',
  'One More Try.m4a',
  'Your Five-Year Plan Can\'t.m4a',
  'Nobody Picked Us.m4a',
  'Every Dead End.m4a',
  'Somewhere to Go.m4a',
  'Clock In.m4a',
  'Combo Never Dies.m4a',
  'Feed Me Heat.m4a',
  'Ghost on the Line.m4a',
  'My Own Bad Tricks.m4a',
  'No Permit Problem.m4a',
  'Pink Seam.m4a',
  'Harbor Haze.m4a',
  'Cut It Up.m4a',
  'Neon on the Rail.m4a',
];

// Now-playing card metadata (fictional in-world artists). Keyed by BGM_TRACKS filename; title falls back to the filename.
export const BGM_META = {
  'I Mine Ore at the Factory.m4a': { artist: 'Convenience Store Allstars' },
  'One More Try.m4a': { artist: 'Bail Season' },
  'Your Five-Year Plan Can\'t.m4a': { artist: 'Severance Machine' },
  'Nobody Picked Us.m4a': { artist: 'Picked Last' },
  'Every Dead End.m4a': { artist: 'Vacant Lot Society' },
  'Somewhere to Go.m4a': { artist: 'Hard Hat Riot' },
  'Clock In.m4a': { artist: 'Break Room' },
  'Combo Never Dies.m4a': { artist: 'Ranking Railman' },
  'Feed Me Heat.m4a': { artist: 'Smeltron' },
  'Ghost on the Line.m4a': { artist: 'Static Widow' },
  'My Own Bad Tricks.m4a': { artist: 'The Graveyard Shift' },
  'No Permit Problem.m4a': { artist: 'Condemned Property' },
  'Pink Seam.m4a': { artist: 'Hi-Vis Honey' },
  'Harbor Haze.m4a': { artist: 'Rust Dunes' },
  'Cut It Up.m4a': { artist: 'DJ Foreman' },
  'Neon on the Rail.m4a': { artist: 'Neon Kōjō' },
};

// Ghost-vs-ghost collisions: touching ghosts glitch out, freeze, then restart their loop from the top
export const GHOST_HIT = {
  radius: 0.9,          // horizontal distance that counts as a hit
  height: 1.2,          // max vertical gap (so a ghost grinding over another's head still hits, one airborne way above doesn't)
  glitchTime: 1.2,      // seconds spent glitching before the reset
  glitchJitter: 0.5,    // extra random delay so two ghosts sharing a start point don't re-collide in lockstep
  grace: 1.0,           // seconds of no-collide after a reset
};
