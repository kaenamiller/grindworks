// Grind-line grid alignment audit — run with `node scripts/grind-align.mjs [--all]`.
// Loads every piece headlessly and applies the rule in src/world/gridAlign.js:
// position against the 2 m build grid:
//   rail / pipe  -> must sit on a cell middle (offset 1.0 from a grid line, ±0.05) at RAIL_Y-ish heights
//   ledge/coping -> may sit on a cell middle OR on a grid line (±0.15 for lip insets)
// Offsets ≡ 1 or ≡ 0 (mod 2) survive 90°/180° rotations; anything else drifts when rotated.
// Exits 1 if any buildable piece fails (static map pieces are reported with --all but never fail).
const any = () => new Proxy(function () {}, {
  get: (t, k) => k === Symbol.toPrimitive ? () => 0 : k === 'data' ? new Uint8ClampedArray(1 << 16)
    : k === 'width' || k === 'height' ? 64 : k === 'length' ? 0 : any(),
  apply: () => any(), construct: () => any(), set: () => true,
});
globalThis.document = { createElement: () => any() };
globalThis.CanvasRenderingContext2D = function () {};
globalThis.Image = function () { return any(); };
globalThis.OffscreenCanvas = function () { return any(); };
globalThis.window = globalThis;
globalThis.localStorage = { getItem() { return null; }, setItem() {} };

const { PIECES } = await import('../src/world/pieces.js');
const { gridAlignIssues } = await import('../src/world/gridAlign.js');
const all = process.argv.includes('--all');
const issues = gridAlignIssues(PIECES);
const byType = new Map();
for (const it of issues) { if (!byType.has(it.type)) byType.set(it.type, []); byType.get(it.type).push(it); }
let bad = 0;
for (const [type, list] of byType) {
  const st = list[0].static;
  if (!st) bad += list.length;
  if (!st || all) console.log(`${st ? '  (static) ' : 'FAIL '}${type} [${list[0].fw}x${list[0].fd}]\n    ${list.map((i) => i.msg).join('\n    ')}`);
}
console.log(bad ? `\n${bad} misaligned grind line(s) on buildable pieces` : 'All buildable grind lines are on the grid.');
process.exit(bad ? 1 : 0);
