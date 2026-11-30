const World = {
  W: 3600,
  H: 3600,
  PAD: 170,
  CELL: 240,
  canvas: null,
  bbox: null,
  s: 1,
  mPerDegLon: 1,
  mPerDegLat: 1,
  roadWays: [],
  nodeMap: new Map(),
  nodePos: new Map(),
  railWays: [],
  railNodeMap: new Map(),
  railNodePos: new Map(),
  greens: [],
  labelCanvas: null,
  buildings: [],
  trees: [],
  pois: {},
  respawn: { x: 1800, y: 1800 },
  forestGate: { x: 1800, y: 300 },
  lampNodes: [],
  collHash: new Map(),

  ROAD_WIDTHS: { motorway: 20, motorway_link: 13, trunk: 18, trunk_link: 13, primary: 15, primary_link: 11, secondary: 13, secondary_link: 10, tertiary: 11, tertiary_link: 9, unclassified: 10, residential: 9, living_street: 8, service: 7, track: 5, path: 4 },
  segHash: new Map(),
  driveWays: [],

  toWorld(lon, lat) {
    return { x: this.PAD + (lon - this.bbox[0]) * this.mPerDegLon * this.s, y: this.PAD + (this.bbox[3] - lat) * this.mPerDegLat * this.s };
  },

  toLonLat(x, y) {
    return [this.bbox[0] + (x - this.PAD) / (this.mPerDegLon * this.s), this.bbox[3] - (y - this.PAD) / (this.mPerDegLat * this.s)];
  },

  shade(hex, amt) {
    const n = parseInt(hex.slice(1), 16);
    const r = clamp((n >> 16) + amt, 0, 255);
    const g = clamp(((n >> 8) & 255) + amt, 0, 255);
    const b = clamp((n & 255) + amt, 0, 255);
    return 'rgb(' + r + ',' + g + ',' + b + ')';
  },

  speckle(g, x, y, w, h, n, alpha, size) {
    for (let i = 0; i < n; i++) {
      g.fillStyle = Math.random() < 0.5 ? 'rgba(0,0,0,' + alpha + ')' : 'rgba(255,255,255,' + alpha + ')';
      g.fillRect(x + Math.random() * w, y + Math.random() * h, size + Math.random() * size, size + Math.random() * size);
    }
  },

  pointInPoly(x, y, pts) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [xi, yi] = pts[i], [xj, yj] = pts[j];
      if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
    }
    return inside;
  },

  segClosest(px, py, ax, ay, bx, by) {
    const dx = bx - ax, dy = by - ay;
    const len2 = dx * dx + dy * dy;
    let t = len2 === 0 ? 0 : ((px - ax) * dx + (py - ay) * dy) / len2;
    t = clamp(t, 0, 1);
    const cx = ax + t * dx, cy = ay + t * dy;
    return { d: Math.hypot(px - cx, py - cy), cx, cy };
  },

  polyCollide(px, py, r, b) {
    const pts = b.cpts || b.pts;
    const inside = this.pointInPoly(px, py, pts);
    let bestD = Infinity, bx = 0, by = 0, nx = 0, ny = 0;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const [ax, ay] = pts[j], [cx, cy] = pts[i];
      const c = this.segClosest(px, py, ax, ay, cx, cy);
      if (c.d < bestD) {
        bestD = c.d; bx = c.cx; by = c.cy;
        const ex = cx - ax, ey = cy - ay;
        const el = Math.hypot(ex, ey) || 1;
        let mx = (py - by), my2 = -(px - bx);
        const ml = Math.hypot(mx, my2) || 1;
        nx = mx / ml; ny = my2 / ml;
        if ((b.cx - bx) * nx + (b.cy - by) * ny < 0) { nx = -nx; ny = -ny; }
      }
    }
    if (inside) return { depth: bestD + r + 0.1, nx, ny };
    if (bestD < r) return { depth: r - bestD + 0.1, nx, ny };
    return null;
  },

  build() {
    this.roadWays = []; this.nodeMap = new Map(); this.nodePos = new Map();
    this.railWays = []; this.railNodeMap = new Map(); this.railNodePos = new Map();
    this.greens = []; this.buildings = []; this.trees = []; this.pois = {};
    this.lampNodes = []; this.driveWays = []; this.bikeWays = []; this.mainWays = [];
    this.collHash = new Map(); this.segHash = new Map(); this.labelCanvas = null;
    if (!this._geoBase) this._geoBase = GEO.buildings;
    this.bbox = GEO.bbox;
    const midLat = (this.bbox[1] + this.bbox[3]) / 2 * Math.PI / 180;
    this.mPerDegLon = 111320 * Math.cos(midLat);
    this.mPerDegLat = 110540;
    const wM = (this.bbox[2] - this.bbox[0]) * this.mPerDegLon;
    const hM = (this.bbox[3] - this.bbox[1]) * this.mPerDegLat;
    this.s = (typeof CFG !== 'undefined' && CFG.WORLD_S) || 1.84;
    this.k = this.s / 0.92;
    this.W = Math.round(wM * this.s) + 2 * this.PAD;
    this.H = Math.round(hM * this.s) + 2 * this.PAD;

    for (const rw of GEO.roads) {
      const pts = rw.p.map(([lon, lat]) => {
        const w = this.toWorld(lon, lat);
        return [w.x, w.y];
      });
      if (pts.length < 2) continue;
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const len = cum[cum.length - 1];
      if (len < 30 * this.k) continue;
      const w = { pts, cum, len, cls: rw.c, name: rw.n, width: (this.ROAD_WIDTHS[rw.c] || 8) * this.k, a: rw.a, b: rw.b, rb: rw.rb || 0 };
      w.idx = this.roadWays.length;
      this.roadWays.push(w);
      const idx = this.roadWays.length - 1;
      if (!this.nodeMap.has(rw.a)) this.nodeMap.set(rw.a, []);
      if (!this.nodeMap.has(rw.b)) this.nodeMap.set(rw.b, []);
      this.nodeMap.get(rw.a).push({ w: idx, end: 'a' });
      this.nodeMap.get(rw.b).push({ w: idx, end: 'b' });
      this.nodePos.set(rw.a, pts[0]);
      this.nodePos.set(rw.b, pts[pts.length - 1]);
    }
    this.driveWays = this.roadWays.filter(w => w.cls !== 'path');
    this.bikeWays = this.roadWays.filter(w => !['motorway', 'motorway_link', 'trunk', 'trunk_link'].includes(w.cls));
    this.driveSet = new Set(this.driveWays.map(w => w.idx));
    this.mainWays = this.roadWays.filter(w => w.width >= 11 * this.k);
    this.mainSet = new Set(this.mainWays.map(w => w.idx));

    for (const rw of GEO.rails) {
      const pts = rw.p.map(([lon, lat]) => {
        const w = this.toWorld(lon, lat);
        return [w.x, w.y];
      });
      if (pts.length < 2) continue;
      const cum = [0];
      for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
      const len = cum[cum.length - 1];
      if (len < 20) continue;
      const w = { pts, cum, len, cls: 'rail', name: rw.n, width: 8 * this.k, a: rw.a, b: rw.b };
      w.idx = this.railWays.length;
      this.railWays.push(w);
      const idx = this.railWays.length - 1;
      if (!this.railNodeMap.has(rw.a)) this.railNodeMap.set(rw.a, []);
      if (!this.railNodeMap.has(rw.b)) this.railNodeMap.set(rw.b, []);
      this.railNodeMap.get(rw.a).push({ w: idx, end: 'a' });
      this.railNodeMap.get(rw.b).push({ w: idx, end: 'b' });
      this.railNodePos.set(rw.a, pts[0]);
      this.railNodePos.set(rw.b, pts[pts.length - 1]);
    }
    this.buildSegHash();

    for (const gn of GEO.greens) {
      const pts = gn.p.map(([lon, lat]) => {
        const w = this.toWorld(lon, lat);
        return [w.x, w.y];
      });
      this.greens.push({ kind: gn.k, name: gn.n, pts });
    }

    let customB = [];
    try {
      if (typeof localStorage !== 'undefined') {
        const raw = JSON.parse(localStorage.getItem('fve_edits') || '[]');
        if (Array.isArray(raw)) customB = raw.filter(b => b && Array.isArray(b.p) && b.p.length >= 3 && b.p.every(q => Array.isArray(q) && q.length >= 2));
      }
    } catch (e) { customB = []; }
    try {
      const rem = this.remoteEdits || [];
      if (Array.isArray(rem)) customB = customB.concat(rem.filter(b => b && Array.isArray(b.p) && b.p.length >= 3 && b.p.every(q => Array.isArray(q) && q.length === 2 && isFinite(q[0]) && isFinite(q[1]))));
    } catch (e) {}
    GEO.buildings = customB.length ? this._geoBase.concat(customB) : this._geoBase;

    for (const bd of GEO.buildings) {
      let pts = bd.p.map(([lon, lat]) => {
        const w = this.toWorld(lon, lat);
        return [w.x, w.y];
      });
      if (pts.length < 3) continue;
      let area = 0;
      for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) area += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]);
      if (Math.abs(area / 2) < 28 * this.k * this.k) continue;
      const rcx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const rcy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      if (this.roadClearance([[rcx, rcy]], this.mainSet) < -6 * this.k) continue;
      pts = this.trimToClearance(pts, 0.5 * this.k);
      if (this.roadClearance(pts) < 0.5 * this.k) continue;
      let cpts = this.trimToClearance(pts, 11 * this.k);
      if (cpts.length && this.roadClearance(cpts) < 11 * this.k) cpts = [];
      const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      const col = CFG.PALETTE.building[Math.abs((cx * 13 + cy * 7) | 0) % CFG.PALETTE.building.length];
      this.buildings.push({ pts, cpts, color: col, cx, cy, name: bd.n || '', hn: bd.hn || '', lvl: bd.lvl || 0, roof: bd.roof || '', bt: bd.bt || 'yes', facade: bd.facade || null });
    }

    let treeBudget = 420;
    for (const gn of this.greens) {
      if (gn.kind !== 'forest' && gn.kind !== 'park') continue;
      const xs = gn.pts.map(p => p[0]), ys = gn.pts.map(p => p[1]);
      const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
      const area = (x1 - x0) * (y1 - y0);
      const want = gn.kind === 'forest' ? clamp(Math.round(area / 800), 12, 140) : clamp(Math.round(area / 9000), 3, 12);
      for (let i = 0; i < want * 6 && treeBudget > 0; i++) {
        const x = x0 + Math.random() * (x1 - x0), y = y0 + Math.random() * (y1 - y0);
        if (!this.pointInPoly(x, y, gn.pts)) continue;
        const tr = (9 + Math.random() * 7) * this.k;
        let minCl = Infinity;
        for (const s of this.segsNear(x, y, 70 * this.k)) {
          const c = this.segClosest(x, y, s.ax, s.ay, s.bx, s.by);
          const cl = c.d - s.w / 2;
          if (cl < minCl) minCl = cl;
        }
        if (minCl < tr + 5 * this.k) continue;
        this.trees.push({ x, y, r: tr });
        treeBudget--;
      }
    }

    {
      let beltBudget = 700;
      const m = this.PAD;
      const spots = [];
      for (const row of [30, 48]) {
        for (let x = m - row; x <= this.W - m + row; x += 18) {
          spots.push([x + Math.random() * 8, m - row + Math.random() * 10]);
          spots.push([x + Math.random() * 8, this.H - m + row - Math.random() * 10]);
        }
        for (let y = m - row; y <= this.H - m + row; y += 18) {
          spots.push([m - row + Math.random() * 10, y + Math.random() * 8]);
          spots.push([this.W - m + row - Math.random() * 10, y + Math.random() * 8]);
        }
      }
      for (const [x, y] of spots) {
        if (beltBudget <= 0) break;
        let inGreen = false;
        for (const gn of this.greens) { if (this.pointInPoly(x, y, gn.pts)) { inGreen = true; break; } }
        if (inGreen) continue;
        const tr = (12 + Math.random() * 5) * this.k;
        let minCl = Infinity;
        for (const s of this.segsNear(x, y, 70 * this.k)) {
          const c = this.segClosest(x, y, s.ax, s.ay, s.bx, s.by);
          const cl = c.d - s.w / 2;
          if (cl < minCl) minCl = cl;
        }
        if (minCl < tr + 5 * this.k) continue;
        this.trees.push({ x, y, r: tr });
        beltBudget--;
      }
    }

    for (const pn of GEO.pois) {
      const rp = this.nearestRoadPoint(pn.lon, pn.lat);
      this.pois[pn.k] = { x: rp.x, y: rp.y, label: pn.n };
    }
    this.respawn = { x: this.pois.respawn.x, y: this.pois.respawn.y };

    if (this.pois.plaza) {
      let bestSpawn = null, bestScore = -1;
      for (let i = 0; i < 250; i++) {
        const wk = this.newWalker();
        const p = this.walkerPoint(wk, 0);
        if (dist(p.x, p.y, this.pois.plaza.x, this.pois.plaza.y) > 450) continue;
        let md = Infinity;
        for (let bi = 0; bi < this.buildings.length; bi++) {
          const b = this.buildings[bi];
          const bp = b.cpts || b.pts;
          for (let k = 0, j = bp.length - 1; k < bp.length; j = k++) {
            const c = this.segClosest(p.x, p.y, bp[j][0], bp[j][1], bp[k][0], bp[k][1]);
            if (c.d < md) md = c.d;
          }
        }
        if (md > bestScore) { bestScore = md; bestSpawn = p; }
      }
      if (bestSpawn && bestScore > 60) this.pois.plaza = { x: bestSpawn.x, y: bestSpawn.y, label: this.pois.plaza.label };
    }

    let biggest = null, barea = 0;
    for (const gn of this.greens) {
      if (gn.kind !== 'forest') continue;
      const xs = gn.pts.map(p => p[0]), ys = gn.pts.map(p => p[1]);
      const a = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
      if (a > barea) { barea = a; biggest = gn; }
    }
    if (biggest) {
      let best = null, bd = Infinity;
      for (const w of this.roadWays) {
        for (const p of w.pts) {
          for (let i = 0, j = biggest.pts.length - 1; i < biggest.pts.length; j = i++) {
            const c = this.segClosest(p[0], p[1], biggest.pts[j][0], biggest.pts[j][1], biggest.pts[i][0], biggest.pts[i][1]);
            if (c.d < bd) { bd = c.d; best = { x: p[0], y: p[1] }; }
          }
        }
      }
      this.forestGate = best || { x: this.pois.plaza.x, y: this.pois.plaza.y - 400 };
      this.pois.gate = { x: this.forestGate.x, y: this.forestGate.y, label: 'KÄFERTALER WALD' };
    }
    let cem = null;
    for (const gn of this.greens) if (gn.kind === 'cemetery') { cem = gn; break; }
    if (cem) {
      const cx = cem.pts.reduce((s, p) => s + p[0], 0) / cem.pts.length;
      const cy = cem.pts.reduce((s, p) => s + p[1], 0) / cem.pts.length;
      const rp = this.nearestRoadPoint((this.bbox[0] + (cx - this.PAD) / (this.mPerDegLon * this.s)), (this.bbox[3] - (cy - this.PAD) / (this.mPerDegLat * this.s)));
      this.pois.friedhof = { x: rp.x, y: rp.y, label: 'FRIEDHOF' };
    } else {
      this.pois.friedhof = { x: this.pois.plaza.x + 300, y: this.pois.plaza.y + 300, label: 'FRIEDHOF' };
    }

    for (const [node, entries] of this.nodeMap) {
      if (entries.length >= 3) {
        const p = this.nodePos.get(node);
        if (p) this.lampNodes.push({ x: p[0] + 10, y: p[1] + 10 });
      }
    }

    this.buildHash();
    this.paint();
  },

  buildHash() {
    this.collHash = new Map();
    const put = (idx, x0, y0, x1, y1, isTree) => {
      const cx0 = Math.floor(x0 / this.CELL), cx1 = Math.floor(x1 / this.CELL);
      const cy0 = Math.floor(y0 / this.CELL), cy1 = Math.floor(y1 / this.CELL);
      for (let cx = cx0; cx <= cx1; cx++) {
        for (let cy = cy0; cy <= cy1; cy++) {
          const k = cx + ',' + cy;
          if (!this.collHash.has(k)) this.collHash.set(k, []);
          this.collHash.get(k).push({ i: idx, t: isTree });
        }
      }
    };
    this.buildings.forEach((b, i) => {
      const cpts = b.cpts || b.pts;
      if (!cpts.length) return;
      const xs = cpts.map(p => p[0]), ys = cpts.map(p => p[1]);
      put(i, Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys), false);
    });
    this.trees.forEach((t, i) => put(this.buildings.length + i, t.x - t.r, t.y - t.r, t.x + t.r, t.y + t.r, true));
  },

  hashCells(x, y, r) {
    const out = [];
    const cx0 = Math.floor((x - r) / this.CELL), cx1 = Math.floor((x + r) / this.CELL);
    const cy0 = Math.floor((y - r) / this.CELL), cy1 = Math.floor((y + r) / this.CELL);
    for (let cx = cx0; cx <= cx1; cx++) {
      for (let cy = cy0; cy <= cy1; cy++) {
        const c = this.collHash.get(cx + ',' + cy);
        if (c) for (const e of c) out.push(e);
      }
    }
    return out;
  },

  pointAt(w, d) {
    d = clamp(d, 0, w.len);
    let lo = 0, hi = w.cum.length - 1;
    while (lo < hi - 1) { const mid = (lo + hi) >> 1; if (w.cum[mid] <= d) lo = mid; else hi = mid; }
    const segLen = (w.cum[lo + 1] - w.cum[lo]) || 1;
    const t = clamp((d - w.cum[lo]) / segLen, 0, 1);
    const a = w.pts[lo], b = w.pts[lo + 1];
    return { x: a[0] + (b[0] - a[0]) * t, y: a[1] + (b[1] - a[1]) * t, ang: Math.atan2(b[1] - a[1], b[0] - a[0]) };
  },

  buildSegHash() {
    this.segHash = new Map();
    const putSeg = (seg) => {
      const x0 = Math.min(seg.ax, seg.bx) - 40 * this.k, x1 = Math.max(seg.ax, seg.bx) + 40 * this.k;
      const y0 = Math.min(seg.ay, seg.by) - 40, y1 = Math.max(seg.ay, seg.by) + 40;
      for (let cx = Math.floor(x0 / this.CELL); cx <= Math.floor(x1 / this.CELL); cx++) {
        for (let cy = Math.floor(y0 / this.CELL); cy <= Math.floor(y1 / this.CELL); cy++) {
          const k = cx + ',' + cy;
          if (!this.segHash.has(k)) this.segHash.set(k, []);
          this.segHash.get(k).push(seg);
        }
      }
    };
    for (const w of this.roadWays) {
      for (let i = 0; i < w.pts.length - 1; i++) {
        const [ax, ay] = w.pts[i], [bx, by] = w.pts[i + 1];
        putSeg({ ax, ay, bx, by, w: w.width, wi: w.idx });
      }
    }
    for (const w of this.railWays) {
      for (let i = 0; i < w.pts.length - 1; i++) {
        const [ax, ay] = w.pts[i], [bx, by] = w.pts[i + 1];
        putSeg({ ax, ay, bx, by, w: w.width, wi: -1000000 - w.idx });
      }
    }
  },

  wayAt(x, y, refAngle) {
    let best = null;
    for (const s of this.segsNear(x, y, 70 * this.k)) {
      const c = this.segClosest(x, y, s.ax, s.ay, s.bx, s.by);
      if (c.d < s.w / 2 + 6 && (!best || c.d < best.d)) {
        let ang = Math.atan2(s.by - s.ay, s.bx - s.ax);
        if (Math.cos(ang - (refAngle || 0)) < 0) ang += Math.PI;
        best = { wi: s.wi, ang, d: c.d, width: s.w };
      }
    }
    return best;
  },

  segsNear(x, y, r) {
    const out = [];
    for (let cx = Math.floor((x - r) / this.CELL); cx <= Math.floor((x + r) / this.CELL); cx++) {
      for (let cy = Math.floor((y - r) / this.CELL); cy <= Math.floor((y + r) / this.CELL); cy++) {
        const c = this.segHash.get(cx + ',' + cy);
        if (c) for (const s of c) out.push(s);
      }
    }
    return out;
  },

  onRoadOrWalk(x, y) {
    if (x < 4 || y < 4 || x > this.W - 4 || y > this.H - 4) return false;
    for (const s of this.segsNear(x, y, 60)) {
      if (this.segClosest(x, y, s.ax, s.ay, s.bx, s.by).d < s.w / 2 + 3 * this.k) return true;
    }
    return false;
  },

  onDrive(x, y) {
    if (x < 4 || y < 4 || x > this.W - 4 || y > this.H - 4) return false;
    for (const s of this.segsNear(x, y, 60)) {
      if (s.wi >= 0 && this.driveSet.has(s.wi) && this.segClosest(x, y, s.ax, s.ay, s.bx, s.by).d < s.w / 2 + 3 * this.k) return true;
    }
    return false;
  },

  snapToRoad(x, y) {
    let best = null, bd = Infinity;
    for (let r = 60; r <= 3600 && !best; r *= 2) {
      for (const s of this.segsNear(x, y, r)) {
        const c = this.segClosest(x, y, s.ax, s.ay, s.bx, s.by);
        if (c.d < bd) { bd = c.d; best = { x: c.cx, y: c.cy }; }
      }
    }
    return best || { x, y };
  },

  snapToDrive(x, y) {
    let best = null, bd = Infinity;
    for (let r = 60; r <= 3600 && !best; r *= 2) {
      for (const s of this.segsNear(x, y, r)) {
        if (s.wi < 0 || !this.driveSet.has(s.wi)) continue;
        const c = this.segClosest(x, y, s.ax, s.ay, s.bx, s.by);
        if (c.d < bd) { bd = c.d; best = { x: c.cx, y: c.cy }; }
      }
    }
    return best || { x, y };
  },

  roadClearance(pts, poolSet) {
    let md = Infinity;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) {
      const ax = pts[j][0], ay = pts[j][1], bx = pts[i][0], by = pts[i][1];
      const el = Math.hypot(bx - ax, by - ay);
      const steps = Math.max(1, Math.ceil(el / 30));
      for (let k = 0; k <= steps; k++) {
        const mx = ax + (bx - ax) * (k / steps), my = ay + (by - ay) * (k / steps);
        for (const s of this.segsNear(mx, my, 60 * this.k)) {
          if (poolSet && !poolSet.has(s.wi)) continue;
          const c = this.segClosest(mx, my, s.ax, s.ay, s.bx, s.by);
          const cl = c.d - s.w / 2;
          if (cl < md) md = cl;
        }
      }
    }
    const xs = pts.map(p => p[0]), ys = pts.map(p => p[1]);
    const cx = (Math.min(...xs) + Math.max(...xs)) / 2, cy = (Math.min(...ys) + Math.max(...ys)) / 2;
    const rad = Math.max(Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys)) / 2 + 70 * this.k;
    for (const s of this.segsNear(cx, cy, rad)) {
      if (poolSet && !poolSet.has(s.wi)) continue;
      const el = Math.hypot(s.bx - s.ax, s.by - s.ay);
      const steps = Math.max(1, Math.ceil(el / 18));
      for (let k = 0; k <= steps; k++) {
        const mx = s.ax + (s.bx - s.ax) * (k / steps), my = s.ay + (s.by - s.ay) * (k / steps);
        if (this.pointInPoly(mx, my, pts)) { md = Math.min(md, -s.w / 2 - 30 * this.k); break; }
      }
    }
    return md;
  },

  trimToClearance(pts, minCl, poolSet) {
    if (this.roadClearance(pts, poolSet) >= minCl) return pts;
    const cx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
    const cy = pts.reduce((s, p) => s + p[1], 0) / pts.length;
    for (const sc of [0.93, 0.86, 0.79, 0.72, 0.65, 0.58, 0.5]) {
      const np = pts.map(p => [cx + (p[0] - cx) * sc, cy + (p[1] - cy) * sc]);
      if (this.roadClearance(np, poolSet) >= minCl) return np;
    }
    return pts.map(p => [cx + (p[0] - cx) * 0.5, cy + (p[1] - cy) * 0.5]);
  },

  newWalker(pool, nodeMap) {
    pool = pool || this.roadWays;
    let ways = this.roadWays;
    let nm = nodeMap || this.nodeMap;
    const isRail = pool !== ways && pool.some(x => this.railWays.indexOf(x) >= 0);
    if (isRail) { ways = this.railWays; nm = nodeMap || this.railNodeMap; }
    const allowed = pool !== ways ? new Set(pool.map(x => ways.indexOf(x))) : null;
    let pick = (Math.random() * pool.length) | 0;
    for (let tries = 0; tries < 10; tries++) {
      const w = pool[pick];
      const a = nm.get(w.a), b = nm.get(w.b);
      if (a && b && a.length >= 2 && b.length >= 2) break;
      pick = (Math.random() * pool.length) | 0;
    }
    const w = pool[pick];
    let idx = ways.indexOf(w);
    if (idx < 0) idx = 0;
    return { w: idx, dir: Math.random() < 0.5 ? 1 : -1, d: Math.random() * w.len, ways, nodeMap: nm, allowed, lastW: -1, bounces: 0, mem: [] };
  },

  advanceWalker(wk, dist) {
    const ways = wk.ways || this.roadWays;
    const nm = wk.nodeMap || this.nodeMap;
    let rem = dist;
    let guard = 0;
    while (rem > 0 && guard++ < 10) {
      const way = ways[wk.w];
      const target = wk.dir > 0 ? way.len : 0;
      const space = Math.abs(target - wk.d);
      if (rem <= space) { wk.d += wk.dir * rem; rem = 0; break; }
      rem -= space;
      wk.d = target;
      const node = wk.dir > 0 ? way.b : way.a;
      const all = (nm.get(node) || []).filter(e => (!wk.allowed || wk.allowed.has(e.w)));
      wk.mem = wk.mem || [];
      const memSet = new Set(wk.mem);
      let opts = all.filter(e => e.w !== wk.w && e.w !== wk.lastW && !memSet.has(e.w));
      let stuck = false;
      if (!opts.length) { opts = all.filter(e => e.w !== wk.w && e.w !== wk.lastW); stuck = opts.length > 0; }
      if (!opts.length) { opts = all.filter(e => e.w !== wk.w); stuck = opts.length > 0; }
      if (!opts.length) {
        wk.bounces = (wk.bounces || 0) + 1;
        if (wk.bounces > 2) {
          const nw = this.newWalker(ways === this.railWays ? this.railWays : (wk.allowed ? [...wk.allowed].map(i => ways[i]) : ways), nm);
          wk.w = nw.w; wk.dir = nw.dir; wk.d = nw.d; wk.lastW = -1; wk.bounces = 0; wk.mem = [];
        } else {
          wk.dir *= -1;
        }
        continue;
      }
      if (stuck) wk.bounces = (wk.bounces || 0) + 1; else wk.bounces = 0;
      if (wk.bounces > 3) {
        const nw = this.newWalker(ways === this.railWays ? this.railWays : (wk.allowed ? [...wk.allowed].map(i => ways[i]) : ways), nm);
        wk.w = nw.w; wk.dir = nw.dir; wk.d = nw.d; wk.lastW = -1; wk.bounces = 0; wk.mem = [];
        continue;
      }
      const e = opts[(Math.random() * opts.length) | 0];
      wk.lastW = wk.w;
      wk.w = e.w;
      wk.mem.push(wk.w);
      if (wk.mem.length > 8) wk.mem.shift();
      if (e.end === 'a') { wk.dir = 1; wk.d = 0; } else { wk.dir = -1; wk.d = ways[e.w].len; }
    }
  },

  walkerPoint(wk, off) {
    const ways = wk.ways || this.roadWays;
    const p = this.pointAt(ways[wk.w], wk.d);
    const a = p.ang + (wk.dir < 0 ? Math.PI : 0);
    return { x: p.x + -Math.sin(a) * off, y: p.y + Math.cos(a) * off, angle: a };
  },

  laneOff(w) { return Math.max(3.5, w.width * 0.28); },
  sidewalkOff(w) { return w.width / 2 + 3; },

  randomRoadPoint(sidewalk, pool) {
    const wk = this.newWalker(pool);
    const w = this.roadWays[wk.w];
    return this.walkerPoint(wk, sidewalk ? this.sidewalkOff(w) : this.laneOff(w));
  },

  randomRoadPointFar(x, y, minDist) {
    for (let i = 0; i < 30; i++) {
      const p = this.randomRoadPoint(false);
      if (dist(p.x, p.y, x, y) > minDist) return p;
    }
    return this.randomRoadPoint(false);
  },

  randomRoadPointNear(x, y, maxDist) {
    for (let i = 0; i < 30; i++) {
      const p = this.randomRoadPoint(false);
      if (dist(p.x, p.y, x, y) < maxDist) return p;
    }
    return this.randomRoadPoint(false);
  },

  nearestRoadPoint(lon, lat) {
    const p = this.toWorld(lon, lat);
    let best = null, bd = Infinity, bw = null, bdAt = 0;
    for (const w of this.roadWays) {
      for (let i = 0; i < w.pts.length; i++) {
        const d = (w.pts[i][0] - p.x) * (w.pts[i][0] - p.x) + (w.pts[i][1] - p.y) * (w.pts[i][1] - p.y);
        if (d < bd) { bd = d; best = w.pts[i]; bw = w; bdAt = w.cum[i]; }
      }
    }
    if (!bw) return { x: p.x, y: p.y, angle: 0 };
    const wk = { w: this.roadWays.indexOf(bw), dir: 1, d: bdAt };
    return this.walkerPoint(wk, 0);
  },

  collideCircle(x, y, r) {
    let px = 0, py = 0, nx = 0, ny = 0, depth = 0;
    if (x < r) { px += r - x; nx = 1; ny = 0; depth = r - x; }
    if (x > this.W - r) { px += (this.W - r) - x; nx = -1; ny = 0; depth = x - (this.W - r); }
    if (y < r) { py += r - y; nx = 0; ny = 1; depth = Math.max(depth, r - y); }
    if (y > this.H - r) { py += (this.H - r) - y; nx = 0; ny = -1; depth = Math.max(depth, y - (this.H - r)); }
    for (const e of this.hashCells(x, y, r)) {
      if (e.t) {
        const t = this.trees[e.i - this.buildings.length];
        const dx = x - t.x, dy = y - t.y;
        const rr = r + t.r;
        const d2 = dx * dx + dy * dy;
        if (d2 < rr * rr && d2 > 0.001) {
          const d = Math.sqrt(d2);
          const push = (rr - d) + 0.1;
          px += (dx / d) * push; py += (dy / d) * push;
          if (push > depth) { nx = dx / d; ny = dy / d; depth = push; }
        }
      } else {
        const c = this.polyCollide(x, y, r, this.buildings[e.i]);
        if (c) {
          px += c.nx * c.depth; py += c.ny * c.depth;
          if (c.depth > depth) { nx = c.nx; ny = c.ny; depth = c.depth; }
        }
      }
    }
    if (depth > 0) return { x: px, y: py, nx, ny, depth };
    return null;
  },

  blocked(x, y, r) {
    if (x < r || x > this.W - r || y < r || y > this.H - r) return true;
    for (const e of this.hashCells(x, y, r)) {
      if (e.t) {
        const t = this.trees[e.i - this.buildings.length];
        const dx = x - t.x, dy = y - t.y, rr = r + t.r;
        if (dx * dx + dy * dy < rr * rr) return true;
      } else {
        const b = this.buildings[e.i];
        const bp = b.cpts || b.pts;
        if (this.pointInPoly(x, y, bp)) return true;
        for (let i = 0, j = bp.length - 1; i < bp.length; j = i++) {
          if (this.segClosest(x, y, bp[j][0], bp[j][1], bp[i][0], bp[i][1]).d < r) return true;
        }
      }
    }
    return false;
  },

  insideSolid(x, y) {
    if (x < 0 || x > this.W || y < 0 || y > this.H) return true;
    for (const e of this.hashCells(x, y, 1)) {
      if (e.t) {
        const t = this.trees[e.i - this.buildings.length];
        const dx = x - t.x, dy = y - t.y;
        if (dx * dx + dy * dy < t.r * t.r) return true;
      } else {
        const b = this.buildings[e.i];
        if (this.pointInPoly(x, y, b.cpts || b.pts)) return true;
      }
    }
    return false;
  },

  roofColor(b) {
    if (b.facade && b.facade.roofColor) return b.facade.roofColor;
    if ((b.name || '').includes('California')) return '#4f7a38';
    if (['gabled', 'prism', 'pyramidal', 'hip', 'round', 'onion'].includes(b.roof)) {
      return ['#7a4436', '#6a4a5a', '#4a5a6a', '#5a4632'][Math.abs((b.cx * 7 + b.cy * 3) | 0) % 4];
    }
    return this.shade(b.color.startsWith('#') ? b.color : '#999999', -55);
  },

  paint() {
    const c = document.createElement('canvas');
    c.width = this.W;
    c.height = this.H;
    const g = c.getContext('2d');
    this.canvas = c;

    g.fillStyle = '#77894f';
    g.fillRect(0, 0, this.W, this.H);
    this.speckle(g, 0, 0, this.W, this.H, 12000, 0.05, 2);

    const greenCols = { forest: '#2e5d2a', park: '#5d8a4a', grass: '#6f9450', cemetery: '#5c6b52' };
    for (const gn of this.greens) {
      g.fillStyle = greenCols[gn.kind] || '#6f9450';
      g.beginPath();
      g.moveTo(gn.pts[0][0], gn.pts[0][1]);
      for (let i = 1; i < gn.pts.length; i++) g.lineTo(gn.pts[i][0], gn.pts[i][1]);
      g.closePath();
      g.fill();
      if (gn.kind === 'forest') {
        const xs = gn.pts.map(p => p[0]), ys = gn.pts.map(p => p[1]);
        this.speckle(g, Math.min(...xs), Math.min(...ys), Math.max(...xs) - Math.min(...xs), Math.max(...ys) - Math.min(...ys), 500, 0.12, 3);
      }
    }

    for (const b of this.buildings) {
      g.fillStyle = this.roofColor(b);
      g.beginPath();
      g.moveTo(b.pts[0][0], b.pts[0][1]);
      for (let i = 1; i < b.pts.length; i++) g.lineTo(b.pts[i][0], b.pts[i][1]);
      g.closePath();
      g.fill();
      const terrB = (b.name || '').includes('California') ? { m: 2, sides: 'both' } : (b.facade && b.facade.terr && b.facade.terr.m > 0 && (b.facade.floors | 0) >= 2 ? b.facade.terr : null);
      if (terrB) {
        const t = terrB.m * this.s;
        const tSides = terrB.sides || 'both';
        const ys = b.pts.map(p => p[1]);
        const yMin = Math.min(...ys), yMax = Math.max(...ys);
        const clipY = (poly, lo, hi) => {
          let out = poly.slice();
          for (const [keepLo, bound] of [[true, lo], [false, hi]]) {
            const res = [];
            for (let i = 0; i < out.length; i++) {
              const a = out[i], c = out[(i + 1) % out.length];
              const ain = keepLo ? a[1] >= bound : a[1] <= bound;
              const cin = keepLo ? c[1] >= bound : c[1] <= bound;
              if (ain) res.push(a);
              if (ain !== cin) {
                const f = (bound - a[1]) / (c[1] - a[1]);
                res.push([a[0] + (c[0] - a[0]) * f, bound]);
              }
            }
            out = res;
          }
          return out;
        };
        const fillPoly = (poly, style) => {
          if (poly.length < 3) return;
          g.fillStyle = style;
          g.beginPath();
          g.moveTo(poly[0][0], poly[0][1]);
          for (let i = 1; i < poly.length; i++) g.lineTo(poly[i][0], poly[i][1]);
          g.closePath();
          g.fill();
        };
        if (tSides === 'both' || tSides === 'right') fillPoly(clipY(b.pts, -1e9, yMin + t), 'rgba(190,225,170,0.95)');
        if (tSides === 'both' || tSides === 'left') fillPoly(clipY(b.pts, yMax - t, 1e9), 'rgba(190,225,170,0.95)');
        const inner = clipY(b.pts, tSides === 'left' ? -1e9 : yMin + t, tSides === 'right' ? 1e9 : yMax - t);
        fillPoly(inner, 'rgba(25,60,20,0.38)');
        if (inner.length >= 3) {
          g.strokeStyle = 'rgba(0,0,0,0.45)';
          g.lineWidth = 1;
          g.beginPath();
          g.moveTo(inner[0][0], inner[0][1]);
          for (let i = 1; i < inner.length; i++) g.lineTo(inner[i][0], inner[i][1]);
          g.closePath();
          g.stroke();
        }
      }
      g.fillStyle = 'rgba(0,0,0,0.16)';
      g.beginPath();
      for (let i = 0; i < b.pts.length; i++) {
        const px = b.cx + (b.pts[i][0] - b.cx) * 0.82;
        const py = b.cy + (b.pts[i][1] - b.cy) * 0.82;
        if (i === 0) g.moveTo(px, py); else g.lineTo(px, py);
      }
      g.closePath();
      g.fill();
      g.strokeStyle = 'rgba(0,0,0,0.4)';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(b.pts[0][0], b.pts[0][1]);
      for (let i = 1; i < b.pts.length; i++) g.lineTo(b.pts[i][0], b.pts[i][1]);
      g.closePath();
      g.stroke();
      if (['gabled', 'prism', 'hip', 'pyramidal', 'round', 'onion'].includes(b.roof)) {
        let bi = 0, bl = 0;
        for (let i = 0; i < b.pts.length; i++) {
          const q = b.pts[(i + 1) % b.pts.length];
          const l = Math.hypot(q[0] - b.pts[i][0], q[1] - b.pts[i][1]);
          if (l > bl) { bl = l; bi = i; }
        }
        if (bl > 8) {
          const q = b.pts[(bi + 1) % b.pts.length];
          let dx = q[0] - b.pts[bi][0], dy = q[1] - b.pts[bi][1];
          const dl = Math.hypot(dx, dy) || 1; dx /= dl; dy /= dl;
          g.strokeStyle = 'rgba(0,0,0,0.35)';
          g.lineWidth = 1.5;
          g.beginPath();
          g.moveTo(b.cx - dx * bl / 2, b.cy - dy * bl / 2);
          g.lineTo(b.cx + dx * bl / 2, b.cy + dy * bl / 2);
          g.stroke();
        }
      }
    }

    g.lineCap = 'round';
    g.lineJoin = 'round';
    for (const w of this.roadWays) {
      const isPath = w.cls === 'path';
      const pw = w.rb ? Math.min(w.width, 9) : w.width;
      g.strokeStyle = isPath ? '#8a8272' : '#8f939b';
      g.lineWidth = pw + (isPath ? 3 : 5);
      this.strokeWay(g, w);
    }
    for (const w of this.roadWays) {
      const big = w.width >= 15;
      const pw = w.rb ? Math.min(w.width, 9) : w.width;
      g.strokeStyle = w.cls === 'path' ? '#6b6357' : big ? '#2c2f34' : '#33363c';
      g.lineWidth = pw;
      this.strokeWay(g, w);
    }
    g.setLineDash([20, 18]);
    for (const w of this.roadWays) {
      const pw = w.rb ? Math.min(w.width, 9) : w.width;
      if (pw < 8) continue;
      g.strokeStyle = w.width >= 15 ? '#e8e8e8' : '#d8c84a';
      g.lineWidth = 3;
      this.strokeWay(g, w);
    }
    g.setLineDash([]);
    for (const w of this.roadWays) {
      if (!w.rb) continue;
      g.fillStyle = '#77894f';
      g.beginPath();
      g.moveTo(w.pts[0][0], w.pts[0][1]);
      for (let i = 1; i < w.pts.length; i++) g.lineTo(w.pts[i][0], w.pts[i][1]);
      g.closePath();
      g.fill();
    }
    for (const [node, entries] of this.nodeMap) {
      if (entries.length < 3) continue;
      const p = this.nodePos.get(node);
      if (!p) continue;
      let mw = 0;
      for (const e of entries) mw = Math.max(mw, this.roadWays[e.w].width);
      g.fillStyle = '#33363c';
      g.beginPath();
      g.arc(p[0], p[1], mw * 0.55, 0, 7);
      g.fill();
    }

    for (const rail of GEO.rails) {
      const pts = rail.p.map(([lon, lat]) => this.toWorld(lon, lat));
      g.lineCap = 'round';
      g.strokeStyle = '#4a4640';
      g.lineWidth = 7;
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      g.stroke();
      g.strokeStyle = '#d0d0d0';
      g.lineWidth = 2;
      g.beginPath();
      g.moveTo(pts[0].x, pts[0].y);
      for (let i = 1; i < pts.length; i++) g.lineTo(pts[i].x, pts[i].y);
      g.stroke();
    }

    for (const t of this.trees) {
      g.fillStyle = '#244a22';
      g.beginPath(); g.arc(t.x, t.y, t.r, 0, 7); g.fill();
      g.fillStyle = 'rgba(90,160,80,0.8)';
      g.beginPath(); g.arc(t.x - t.r * 0.25, t.y - t.r * 0.25, t.r * 0.55, 0, 7); g.fill();
    }

    this.labelCanvas = document.createElement('canvas');
    this.labelCanvas.width = this.W;
    this.labelCanvas.height = this.H;
    {
    const g = this.labelCanvas.getContext('2d');
    g.textAlign = 'center';
    for (const w of this.roadWays) {
      if (!w.name || w.len < 160) continue;
      if (/^B ?\d+|^A ?\d+/.test(w.name)) continue;
      const mid = this.pointAt(w, w.len / 2);
      g.save();
      g.translate(mid.x, mid.y);
      let la = mid.ang;
      if (Math.cos(la) < 0) la += Math.PI;
      g.rotate(la);
      g.font = 'bold 16px Verdana, sans-serif';
      g.fillStyle = 'rgba(0,0,0,0.45)';
      g.fillText(w.name, 1, 5);
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.fillText(w.name, 0, 4);
      g.restore();
    }
    for (const w of this.roadWays) {
      if (!w.name || w.len < 200) continue;
      if (!/^B ?38|^A ?6/.test(w.name) && !(w.cls === 'trunk')) continue;
      const mid = this.pointAt(w, w.len / 2);
      g.save();
      g.translate(mid.x, mid.y);
      let la = mid.ang;
      if (Math.cos(la) < 0) la += Math.PI;
      g.rotate(la);
      g.font = 'bold 24px Verdana, sans-serif';
      g.fillStyle = 'rgba(255,220,90,0.9)';
      g.fillText(w.name || 'B 38', 0, 8);
      g.restore();
    }

    for (const rail of GEO.rails) {
      if (!rail.n || rail.p.length < 2) continue;
      const pts = rail.p.map(([lon, lat]) => this.toWorld(lon, lat));
      const mi = Math.floor(pts.length / 2);
      const mid = pts[mi];
      const nxt = pts[Math.min(pts.length - 1, mi + 1)];
      let a = Math.atan2(nxt.y - mid.y, nxt.x - mid.x);
      if (Math.cos(a) < 0) a += Math.PI;
      g.save();
      g.translate(mid.x, mid.y);
      g.rotate(a);
      g.font = 'bold 15px Verdana, sans-serif';
      g.fillStyle = 'rgba(255,255,255,0.75)';
      g.fillText('Straßenbahn ' + rail.n, 0, -10);
      g.restore();
    }

    g.fillStyle = 'rgba(255,255,255,0.14)';
    g.font = 'bold 46px Verdana, sans-serif';
    const plaza = this.pois.plaza;
    g.fillText('FRANKLIN', plaza.x, plaza.y - 120);
    const kaef = this.toWorld(8.5205, 49.5252);
    g.fillText('KÄFERTAL', kaef.x, kaef.y);
    if (this.greens.length) {
      let biggest = null, barea = 0;
      for (const gn of this.greens) {
        if (gn.kind !== 'forest') continue;
        const xs = gn.pts.map(p => p[0]), ys = gn.pts.map(p => p[1]);
        const a = (Math.max(...xs) - Math.min(...xs)) * (Math.max(...ys) - Math.min(...ys));
        if (a > barea) { barea = a; biggest = gn; }
      }
      if (biggest) {
        const cx = biggest.pts.reduce((s, p) => s + p[0], 0) / biggest.pts.length;
        const cy = biggest.pts.reduce((s, p) => s + p[1], 0) / biggest.pts.length;
        g.fillText('KÄFERTALER WALD', cx, cy);
      }
    }

    for (const key of ['station', 'schule', 'klinik', 'respawn', 'plaza', 'friedhof', 'gate']) {
      const p = this.pois[key];
      if (!p) continue;
      g.fillStyle = 'rgba(0,0,0,0.5)';
      g.font = 'bold 17px Verdana, sans-serif';
      const wpx = g.measureText(p.label).width + 16;
      g.fillRect(p.x - wpx / 2, p.y - 46, wpx, 24);
      g.fillStyle = key === 'respawn' ? '#ff8a8a' : key === 'station' ? '#9ecbff' : key === 'schule' ? '#9fe8a9' : key === 'klinik' ? '#ffb3b3' : '#fff';
      g.fillText(p.label, p.x, p.y - 29);
      if (key === 'schule') {
        g.fillStyle = '#3d6b4f';
        g.beginPath(); g.arc(p.x, p.y, 13, 0, 7); g.fill();
        g.strokeStyle = '#dff5e3'; g.lineWidth = 2.5; g.stroke();
      }
      if (key === 'klinik') {
        g.fillStyle = '#d32f2f';
        g.beginPath(); g.arc(p.x, p.y, 13, 0, 7); g.fill();
        g.fillStyle = '#fff';
        g.fillRect(p.x - 3, p.y - 9, 6, 18);
        g.fillRect(p.x - 9, p.y - 3, 18, 6);
      }
      if (key === 'respawn') {
        g.fillStyle = '#d32f2f';
        g.fillRect(p.x - 4, p.y - 16, 8, 26);
        g.fillRect(p.x - 13, p.y - 8, 26, 8);
      }
      if (key === 'station') {
        g.fillStyle = '#b8452f';
        g.fillRect(p.x - 30, p.y - 12, 60, 20);
        g.strokeStyle = '#5a1f14'; g.lineWidth = 2; g.strokeRect(p.x - 30, p.y - 12, 60, 20);
      }
    }
    g.font = 'bold 13px Verdana, sans-serif';
    for (const b of this.buildings) {
      if (!b.hn) continue;
      const xs = b.pts.map(q => q[0]), ys = b.pts.map(q => q[1]);
      const bw = Math.max(...xs) - Math.min(...xs), bh = Math.max(...ys) - Math.min(...ys);
      if (bw * bh < 130 * this.k * this.k) continue;
      g.lineWidth = 3;
      g.strokeStyle = 'rgba(255,255,255,0.85)';
      g.strokeText(b.hn, b.cx, b.cy + 3);
      g.fillStyle = 'rgba(20,20,30,0.9)';
      g.fillText(b.hn, b.cx, b.cy + 3);
    }
    }
  },

  byHn(hn, street) {
    hn = String(hn).trim();
    const list = this.buildings.filter(b => b.hn === hn);
    if (street) {
      const sl = street.toLowerCase();
      const hit = list.filter(b => (b.name || '').toLowerCase().includes(sl));
      if (hit.length) return hit;
    }
    return list;
  },

  strokeWay(g, w) {
    g.beginPath();
    g.moveTo(w.pts[0][0], w.pts[0][1]);
    for (let i = 1; i < w.pts.length; i++) g.lineTo(w.pts[i][0], w.pts[i][1]);
    g.stroke();
  }
};
