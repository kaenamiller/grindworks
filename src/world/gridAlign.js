// Grind-line grid alignment rule shared by the F5 self-test and scripts/grind-align.mjs.
// In piece-local (u, v) metres from the footprint corner, each straight axis-aligned grind segment's cross-axis
// position must survive 90°/180° rotation on the 2 m build grid:
//   rail / pipe   -> on a cell middle (≡ CELL/2 mod CELL, ±0.05) so it chains with placed rails
//   ledge / coping -> on a cell middle, or on a grid line (≡ 0, ±0.15 for lip insets)
// Curves (> 6 points) and diagonal segments are skipped. Returns [{ type, static, msg }].
import { CELL } from '../config.js';

const r2 = (x) => Math.round(x * 100) / 100;

export function gridAlignIssues(pieces) {
  const out = [];
  for (const [type, d] of Object.entries(pieces)) {
    const seen = new Set();
    for (const g of Array.isArray(d.grind) ? d.grind : []) {
      const pts = g.pts;
      if (!pts || pts.length < 2 || pts.length > 6) continue;
      for (let s = 0; s < pts.length - 1; s++) {
        const [u0, v0] = pts[s], [u1, v1] = pts[s + 1];
        let cross, axis;
        if (Math.abs(u1 - u0) < 1e-3) { cross = u0; axis = 'u'; } else if (Math.abs(v1 - v0) < 1e-3) { cross = v0; axis = 'v'; } else continue;
        const o = ((cross % CELL) + CELL) % CELL;
        const toMid = Math.abs(o - CELL / 2), toEdge = Math.min(o, CELL - o);
        const isRail = g.kind === 'rail' || g.kind === 'pipe';
        if (isRail ? toMid <= 0.05 : (toMid <= 0.05 || toEdge <= 0.15)) continue;
        const msg = `${g.kind} at ${axis}=${r2(cross)} (${r2(toMid)} m off cell middle, ${r2(toEdge)} m off grid line)`;
        if (seen.has(msg)) continue;
        seen.add(msg);
        out.push({ type, static: !!d.static, fw: d.fw, fd: d.fd, msg });
      }
    }
  }
  return out;
}
