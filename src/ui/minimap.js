import { Vector3 } from 'three';
import { CELL, GRID_W, GRID_H, HALF_W, HALF_H } from '../config.js';
import { MAP } from '../world/map.js';

const SIZE = 224;
// Viewport is wider than tall so the whole panel (title + map + coords + legend) reads roughly square.
const MAP_H = 140;
const SCALE = SIZE / (GRID_W * CELL);
// Compass strip lives inside the minimap panel, between the title and the map.
const COMPASS_W = SIZE, COMPASS_H = 22, COMPASS_PX_PER_DEG = 1.5;
const CARDINALS = ['N', 'E', 'S', 'W'];
// Scrap piles are deliberately absent — players hunt for them on foot.
const COLORS = { ore: '#f887bd', gate: '#ff736d', build: '#a6d9ff', machine: '#36e2ff', dispatch: '#ffc23a' };
const xOnMap = (x) => (x + HALF_W) * SCALE;
const zOnMap = (z) => (z + HALF_H) * SCALE;
const wrapDegrees = (deg) => (deg % 360 + 360) % 360;

// North is -Z. Positive skater heading turns from +Z toward +X.
function bearing(x, z) { return Math.atan2(x, -z); }

function canvas(width, height, label) {
  const el = document.createElement('canvas');
  el.width = width * 2;
  el.height = height * 2;
  if (label) el.setAttribute('aria-label', label);
  const ctx = el.getContext('2d');
  ctx.scale(2, 2);
  return { el, ctx };
}

export class Minimap {
  constructor(world) {
    this.world = world;
    this.enabled = true;
    this.active = false;
    this.dirty = true;
    this.direction = new Vector3();
    this.layer = canvas(SIZE, GRID_H * CELL * SCALE);
    this.map = canvas(SIZE, MAP_H, 'North-up yard map centered on the skater');
    this.tape = canvas(COMPASS_W, COMPASS_H, 'Camera compass');

    this.panel = document.createElement('figure');
    this.panel.className = 'minimap';
    this.panel.innerHTML = `
      <figcaption class="minimap-title"><span class="minimap-zone">Yard</span><span><b>N</b> ↑ <kbd title="Toggle navigation HUD">P</kbd></span></figcaption>
      <div class="minimap-compass"></div>
      <div class="minimap-map">
        <div class="minimap-cross" hidden></div>
        <div class="minimap-tip" hidden></div>
      </div>
      <output class="minimap-coords" aria-live="polite" title="Click the map to copy">X 0 Z 0 · cell 0,0</output>
      <div class="minimap-legend">
        <span><i style="--marker: ${COLORS.gate}"></i>Gate</span>
        <span><i style="--marker: ${COLORS.ore}"></i>Ore</span>
        <span><i style="--marker: ${COLORS.build}"></i>Build</span>
        <span><i style="--marker: ${COLORS.dispatch}"></i>Dispatch</span>
      </div>`;
    this.zoneLabel = this.panel.querySelector('.minimap-zone');
    this.mapWrap = this.panel.querySelector('.minimap-map');
    this.crossEl = this.panel.querySelector('.minimap-cross');
    this.tipEl = this.panel.querySelector('.minimap-tip');
    this.coordEl = this.panel.querySelector('.minimap-coords');
    this.mapWrap.prepend(this.map.el);
    this.tape.el.className = 'compass';
    this.panel.querySelector('.minimap-compass').append(this.tape.el);
    this.panel.hidden = true;
    this.lastX = 0;
    this.lastZ = 0;
    this._rx = NaN;
    this._hover = false;
    this._hoverNx = 0;
    this._hoverNy = 0;
    this._hoverText = '';
    this._copyTimer = 0;
    document.getElementById('hud').prepend(this.panel);
    this._bindPointer();

    world.onChange(() => { this.dirty = true; this._hoverKey = ''; });
    window.addEventListener('keydown', (e) => {
      if (e.code !== 'KeyP' || !this.active || e.repeat || e.ctrlKey || e.metaKey || e.altKey) return;
      if (e.target?.closest?.('input, textarea, select, [contenteditable]')) return;
      this.enabled = !this.enabled;
      this.setActive(this.active);
    });
  }

  _bindPointer() {
    const wrap = this.mapWrap;
    const eat = (e) => { e.preventDefault(); e.stopPropagation(); };
    for (const type of ['pointerdown', 'mousedown', 'wheel', 'contextmenu', 'dblclick']) {
      this.panel.addEventListener(type, eat, type === 'wheel' ? { passive: false } : undefined);
    }
    wrap.addEventListener('pointermove', (e) => {
      const r = wrap.getBoundingClientRect();
      this._hover = true;
      this._hoverNx = (e.clientX - r.left) / r.width;
      this._hoverNy = (e.clientY - r.top) / r.height;
      this._syncHover(true);
    });
    wrap.addEventListener('pointerleave', () => {
      this._hover = false;
      this._hoverKey = '';
      this.crossEl.hidden = this.tipEl.hidden = true;
    });
    this.panel.addEventListener('click', (e) => {
      eat(e);
      const text = this._hover ? this._hoverText : this.coordEl.textContent.replace(/\s+copied$/, '');
      if (!text || !navigator.clipboard?.writeText) return;
      navigator.clipboard.writeText(text).then(() => {
        this.coordEl.classList.add('copied');
        clearTimeout(this._copyTimer);
        this._copyTimer = setTimeout(() => this.coordEl.classList.remove('copied'), 900);
      }, () => {});
    });
  }

  _formatCoord(x, z) {
    const { i, j } = this.world.cellOf(x, z);
    return `X ${Math.round(x)} Z ${Math.round(z)} · cell ${i},${j}`;
  }

  _gateAt(x, z) {
    for (const gate of MAP.gates) {
      const half = gate.w / 2;
      if (gate.axis === 'x') {
        if (Math.abs(z - gate.z) <= 3 && Math.abs(x - gate.x) <= half) return gate;
      } else if (Math.abs(x - gate.x) <= 3 && Math.abs(z - gate.z) <= half) return gate;
    }
    return null;
  }

  _underLabel(x, z) {
    const { i, j } = this.world.cellOf(x, z);
    const zone = this.world.zoneAtCell(i, j);
    const bits = [zone?.name ?? (this.world.inGrid(i, j) ? 'Yard' : 'Off map')];
    const gate = this._gateAt(x, z);
    if (gate) bits.push(gate.name);
    const piece = this.world.pieceAtCell(i, j) || this.world.pieceAt(x, z);
    if (piece) {
      if (!(piece.def.yields === 'scrap' || piece.def.scrapCapacity)) bits.push(piece.def.name || (piece.static ? 'landmark' : 'placed piece'));
    }
    const ore = this.world.inGrid(i, j) ? this.world.oreAt(this.world.idx(i, j)) : null;
    if (ore) bits.push(ore === 'ore' ? 'ore field' : `${ore} field`);
    if (this.world.isWaterAt(x, z)) bits.push('water');
    return bits.join(' · ');
  }

  _syncHover(moveCross) {
    if (!this._hover) return;
    const x = this.lastX + (this._hoverNx - 0.5) * SIZE / SCALE;
    const z = this.lastZ + (this._hoverNy - 0.5) * MAP_H / SCALE;
    if (moveCross) {
      this.crossEl.hidden = false;
      this.crossEl.style.left = `${this._hoverNx * 100}%`;
      this.crossEl.style.top = `${this._hoverNy * 100}%`;
    }
    const rx = Math.round(x), rz = Math.round(z);
    const { i, j } = this.world.cellOf(x, z);
    const key = `${rx},${rz},${i},${j}`;
    if (key === this._hoverKey) return;
    this._hoverKey = key;
    this._hoverText = this._formatCoord(x, z);
    this.tipEl.hidden = false;
    this.tipEl.textContent = `${this._hoverText}\n${this._underLabel(x, z)}`;
  }

  _syncPlayerCoord(x, z) {
    const rx = Math.round(x), rz = Math.round(z);
    const i = Math.floor((x + HALF_W) / CELL);
    const j = Math.floor((z + HALF_H) / CELL);
    if (rx === this._rx && rz === this._rz && i === this._ri && j === this._rj) return;
    this._rx = rx; this._rz = rz; this._ri = i; this._rj = j;
    this.coordEl.textContent = `X ${rx} Z ${rz} · cell ${i},${j}`;
  }

  setActive(active) {
    this.active = active;
    const hidden = !active || !this.enabled;
    if (hidden !== this.panel.hidden) {
      this.panel.hidden = hidden;
      if (hidden) {
        this._hover = false;
        this._hoverKey = '';
        this.crossEl.hidden = this.tipEl.hidden = true;
      }
    }
  }

  rebuildLayer() {
    const { ctx } = this.layer;
    const cell = CELL * SCALE;
    ctx.fillStyle = '#101e2b';
    ctx.fillRect(0, 0, SIZE, GRID_H * cell);
    for (const zone of this.world.zones) {
      ctx.fillStyle = zone.unlocked ? '#21484b' : '#263449';
      for (const [i0, j0, i1, j1] of [zone.rect, ...(zone.rects ?? [])]) {
        ctx.fillRect(i0 * cell, j0 * cell, (i1 - i0 + 1) * cell, (j1 - j0 + 1) * cell);
      }
    }

    // Use the occupancy grid to trace district borders without seams inside multi-rect zones.
    if (!this.borders) {
      const path = this.borders = new Path2D();
      path.rect(0, 0, SIZE, GRID_H * cell);
      for (let j = 0; j < GRID_H; j++) for (let i = 0; i < GRID_W; i++) {
        const zone = this.world.zoneAtCell(i, j);
        if (i > 0 && this.world.zoneAtCell(i - 1, j) !== zone) {
          path.moveTo(i * cell, j * cell);
          path.lineTo(i * cell, (j + 1) * cell);
        }
        if (j > 0 && this.world.zoneAtCell(i, j - 1) !== zone) {
          path.moveTo(i * cell, j * cell);
          path.lineTo((i + 1) * cell, j * cell);
        }
      }
    }
    ctx.strokeStyle = '#648296';
    ctx.lineWidth = 1;
    ctx.stroke(this.borders);

    if (!this.waterMask || this.waterTerrain !== this.world.terrain) {
      const path = this.waterMask = new Path2D();
      this.waterTerrain = this.world.terrain;
      for (let j = 0; j < GRID_H; j++) for (let i = 0; i < GRID_W; i++) {
        const { x, z } = this.world.cellCenter(i, j);
        if (this.world.isWaterAt(x, z)) path.rect(i * cell, j * cell, cell, cell);
      }
    }
    ctx.fillStyle = '#183744';
    ctx.fill(this.waterMask);

    ctx.fillStyle = COLORS.ore;
    for (const { type, rect: [i0, j0, i1, j1] } of MAP.ore) {
      if (type === 'ore') ctx.fillRect(i0 * cell, j0 * cell, (i1 - i0 + 1) * cell, (j1 - j0 + 1) * cell);
    }

    for (const p of this.world.pieces.values()) {
      const x = xOnMap(p.cx), z = zOnMap(p.cz);
      if (p.def.yields === 'scrap' || p.def.scrapCapacity) continue;
      if (!p.static) {
        if (p.pts) {
          ctx.strokeStyle = COLORS.build;
          ctx.lineWidth = 1.5;
          ctx.beginPath();
          ctx.moveTo(xOnMap(p.pts[0].x), zOnMap(p.pts[0].z));
          for (const pt of p.pts.slice(1)) ctx.lineTo(xOnMap(pt.x), zOnMap(pt.z));
          ctx.stroke();
        } else {
          const size = p.machine ? 4 : 2;
          ctx.fillStyle = p.machine ? COLORS.machine : COLORS.build;
          ctx.fillRect(x - size / 2, z - size / 2, size, size);
        }
      }
    }

    for (const gate of MAP.gates) {
      const x = xOnMap(gate.x), z = zOnMap(gate.z);
      const half = gate.w * SCALE / 2;
      const dx = gate.axis === 'x' ? half : 0, dz = gate.axis === 'z' ? half : 0;
      const open = this.world.isZoneUnlocked(gate.zone);
      ctx.strokeStyle = open ? '#85a595' : COLORS.gate;
      ctx.lineWidth = open ? 1.5 : 3;
      ctx.setLineDash(open ? [2, 2] : []);
      ctx.beginPath();
      ctx.moveTo(x - dx, z - dz);
      ctx.lineTo(x + dx, z + dz);
      ctx.stroke();
    }
    ctx.setLineDash([]);

    // Fixed Dispatch Terminals (Harbor Pier + NW Freight Station): a bold gold footprint + rail stripe, dimmed behind a locked gate.
    for (const p of this.world.machinePieces) {
      if (!p.static || p.machine?.kind !== 'ship') continue;
      const open = this.world.isZoneUnlockedAt(p.cx, p.cz);
      const w = p.def.fw * CELL * SCALE, d = p.def.fd * CELL * SCALE;
      ctx.save();
      ctx.translate(xOnMap(p.cx), zOnMap(p.cz));
      ctx.rotate(-(p.yaw ?? 0));
      ctx.globalAlpha = open ? 1 : 0.45;
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#102332';
      ctx.fillStyle = COLORS.dispatch;
      ctx.beginPath();
      ctx.rect(-w / 2 - 1, -d / 2 - 1, w + 2, d + 2);
      ctx.stroke();
      ctx.fill();
      ctx.fillStyle = '#102332';
      ctx.fillRect(-0.75, -d / 2, 1.5, d);   // the centre grind rail, along the terminal
      ctx.restore();
    }

    ctx.font = '600 11px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.lineWidth = 3;
    ctx.lineJoin = 'round';
    ctx.strokeStyle = '#162333';
    for (const { name, unlocked, rect: [i0, j0, i1, j1] } of this.world.zones) {
      const x = (i0 + i1 + 1) * cell / 2;
      const z = (j0 + j1 + 1) * cell / 2;
      const width = (i1 - i0 + 1) * cell - 5;
      const words = name.split(' ');
      const lines = ctx.measureText(name).width <= width ? [name] : [words.slice(0, -1).join(' '), words.at(-1)];
      ctx.fillStyle = unlocked ? '#cbfff1' : '#becadc';
      lines.forEach((line, i) => {
        const y = z + (i - (lines.length - 1) / 2) * 12;
        ctx.strokeText(line, x, y, width);
        ctx.fillText(line, x, y, width);
      });
    }
    this.dirty = false;
  }

  drawMap(pos, heading) {
    const { ctx } = this.map;
    const halfW = SIZE / 2, halfH = MAP_H / 2;
    ctx.fillStyle = '#0b1520';
    ctx.fillRect(0, 0, SIZE, MAP_H);
    ctx.drawImage(this.layer.el, halfW - xOnMap(pos.x), halfH - zOnMap(pos.z), SIZE, GRID_H * CELL * SCALE);
    ctx.save();
    ctx.translate(halfW, halfH);
    ctx.rotate(bearing(Math.sin(heading), Math.cos(heading)));
    ctx.beginPath();
    ctx.moveTo(0, -9);
    ctx.lineTo(6, 6);
    ctx.lineTo(0, 3);
    ctx.lineTo(-6, 6);
    ctx.closePath();
    ctx.lineJoin = 'round';
    ctx.lineWidth = 2.5;
    ctx.strokeStyle = '#102332';
    ctx.stroke();
    ctx.fillStyle = '#f2fff9';
    ctx.fill();
    ctx.restore();

    const { i, j } = this.world.cellOf(pos.x, pos.z);
    const name = this.world.zoneAtCell(i, j)?.name ?? 'Yard';
    if (this.zoneLabel.textContent !== name) this.zoneLabel.textContent = name;
    this._syncHover(false);
  }

  drawCompass(deg) {
    const { ctx } = this.tape;
    const middle = COMPASS_W / 2;
    const span = middle / COMPASS_PX_PER_DEG + 15;
    ctx.clearRect(0, 0, COMPASS_W, COMPASS_H);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    for (let tick = Math.ceil((deg - span) / 15) * 15; tick <= deg + span; tick += 15) {
      const x = Math.round(middle + (tick - deg) * COMPASS_PX_PER_DEG);
      const angle = wrapDegrees(tick);
      const cardinal = CARDINALS[angle / 90];
      const major = angle % 30 === 0;
      // fade toward the strip's ends so it reads as a rolling tape
      ctx.globalAlpha = Math.max(0.15, 1 - Math.abs(x - middle) / middle);
      ctx.fillStyle = cardinal ? '#eaf4fa' : '#8da9bc';
      const length = major ? 5 : 3;
      ctx.fillRect(x, COMPASS_H - 1 - length, 1, length);
      if (major) {
        ctx.font = cardinal ? '700 12px system-ui, sans-serif' : '600 9px system-ui, sans-serif';
        ctx.fillText(cardinal ?? `${angle}°`, x, 9);
      }
    }
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#36e2ff';
    ctx.beginPath();
    ctx.moveTo(middle - 4, COMPASS_H);
    ctx.lineTo(middle + 4, COMPASS_H);
    ctx.lineTo(middle, COMPASS_H - 5);
    ctx.fill();
  }

  update(camera, pos, heading) {
    if (this.panel.hidden) return;
    this._syncPlayerCoord(pos.x, pos.z);
    if (this.dirty || pos.x !== this.lastX || pos.z !== this.lastZ || heading !== this.lastHeading) {
      if (this.dirty) this.rebuildLayer();
      this.lastX = pos.x;
      this.lastZ = pos.z;
      this.lastHeading = heading;
      this.drawMap(pos, heading);
    }
    camera.getWorldDirection(this.direction);
    const deg = wrapDegrees(bearing(this.direction.x, this.direction.z) * 180 / Math.PI);
    if (deg !== this.lastBearing) {
      this.drawCompass(deg);
      this.lastBearing = deg;
    }
  }
}
