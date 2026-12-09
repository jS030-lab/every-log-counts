/**
 * PatternOptimizer: calculates the optimal cutting pattern for one piece of wood.
 *
 * Mathematical model: three-stage guillotine cutting (the way a sawmill cuts):
 *
 *   stage 1  horizontal cuts split the wood into LAYERS            (opening/side cuts)
 *   stage 2  cuts across a layer split it into SEGMENTS            (edging / resawing)
 *   stage 3  cuts along a segment split it into stacked PIECES     (small planks in the corners)
 *
 * Every piece must lie inside the wood (with the allowed wane), keep a safety
 * margin to every defect, and pieces are separated by one saw kerf.
 *
 * The optimum of this model is found exactly by dynamic programming on a grid
 * (default 2 mm):
 *
 *   S(y)      best stack of pieces from row y upwards inside one segment
 *   G(i)      best row of segments from position i to the right inside one layer
 *   F(j, s)   best sequence of layers from row j downwards, with state s
 *             (top side boards → centre rows → bottom side boards; centre first)
 *
 * Every combination is evaluated, so for a given orientation the result is the
 * maximum total value (or volume) over all three-stage patterns on the grid.
 * Orientations are searched coarse-to-fine. Pieces with a maximum quantity
 * (orders from other trees) are handled with Lagrange multipliers, starting
 * from the best plan without them so they can only improve the result.
 */
(function (LCO) {
  'use strict';

  const { rot } = LCO.Geom;
  const NEG = -1e15;

  class PatternOptimizer {
    constructor(settings) {
      Object.assign(this, {
        kerf: 4, waneSide: 0.25, waneCenter: 0, margin: 5, length: 4000, mode: 'value',
        maxCenterRows: 2, keepPith: true, resolution: 2,
      }, settings || {});
      this.stats = { layerEvals: 0, stackEvals: 0 };
    }

    pieceValue(p) { return this.mode === 'volume' ? p.volume(this.length) * 1000 : p.value(this.length); }

    // ------------------------------------------------------------------ model

    /** Precompute chords, fit intervals and item lists for one orientation. */
    _model(region, theta, products, defects, r, mult) {
      const vr = region.vRange(theta);
      if (!vr) return null;
      const [vmin, vmax] = vr;
      const Nv = Math.floor((vmax - vmin) / r);
      if (Nv < 2) return null;
      const lo = new Float64Array(Nv + 1), hi = new Float64Array(Nv + 1);
      for (let j = 0; j <= Nv; j++) {
        const v = Math.min(vmax - 1e-3, Math.max(vmin + 1e-3, vmin + j * r));
        const c = region.chord(v, theta);
        if (c) { lo[j] = c[0]; hi[j] = c[1]; } else { lo[j] = Infinity; hi[j] = -Infinity; }
      }
      const defs = (defects || []).map(d => { const p = rot(d, theta); return { u: p.x, v: p.y, r: d.d / 2 + this.margin }; });

      // items: one per (product, orientation); width = size across the layer, h = size up the stack
      const items = [];
      for (const p of products) {
        const m = mult && mult.has(p.id) ? mult.get(p.id) : 1;
        if (m <= 0) continue;
        const val = this.pieceValue(p) * m;
        if (!(val > 0)) continue;
        const wc = p.zone === 'center' ? this.waneCenter : this.waneSide;
        items.push({ product: p, width: p.w, h: p.t, val, wane: wc, center: p.zone === 'center' });
        if (p.t !== p.w) items.push({ product: p, width: p.t, h: p.w, val, wane: wc, center: p.zone === 'center' });
      }
      // fit tables per (h, wane): allowed u-interval for a piece of height h starting at row j
      const fitKey = (h, w) => h + '|' + w;
      const fit = new Map();
      const ix = rows => {
        let L = -Infinity, R = Infinity;
        for (const j of rows) { if (j < 0 || j > Nv) return [Infinity, -Infinity]; L = Math.max(L, lo[j]); R = Math.min(R, hi[j]); }
        return [L, R];
      };
      const bracket = off => [Math.floor(off / r + 1e-9), Math.ceil(off / r - 1e-9)];
      for (const it of items) {
        const key = fitKey(it.h, it.wane);
        if (fit.has(key)) continue;
        const L = new Float64Array(Nv + 1).fill(Infinity), R = new Float64Array(Nv + 1).fill(-Infinity);
        const h = it.h, a = it.wane, keep = (1 - a) * h;
        const [tf, tc] = bracket(h);
        for (let j = 0; j + tc <= Nv; j++) {
          let best;
          if (a <= 0) best = ix([j, j + tf, j + tc]);
          else {
            const [lf, lc] = bracket(keep), [uf, uc] = bracket(h - keep);
            const A = ix([j, j + lf, j + lc]), B = ix([j + uf, j + uc, j + tf, j + tc]);
            best = (A[1] - A[0]) >= (B[1] - B[0]) ? A : B;
          }
          L[j] = best[0]; R[j] = best[1];
        }
        fit.set(key, { L, R });
      }
      for (const it of items) it.fit = fit.get(fitKey(it.h, it.wane));

      const widths = [...new Set(items.map(i => i.width))].sort((a, b) => a - b);
      const byWidth = (center) => {
        const m = new Map();
        for (const w of widths) m.set(w, items.filter(i => i.width === w && (center || !i.center)).sort((a, b) => b.h - a.h));
        return m;
      };
      return {
        region, theta, r, vmin, vmax, Nv, lo, hi, defs, items, widths,
        widthItems: { center: byWidth(true), side: byWidth(false) },
        ku: Math.ceil(this.kerf / r - 1e-9), kerf: this.kerf,
        layerMemo: new Map(), interiorMemo: new Map(),
        buf: new Float64Array(Nv + 64),
      };
    }

    _blocked(M, u0, u1, v0, v1) {
      for (const d of M.defs) {
        const px = Math.max(u0, Math.min(d.u, u1)), py = Math.max(v0, Math.min(d.v, v1));
        if ((px - d.u) * (px - d.u) + (py - d.v) * (py - d.v) < d.r * d.r) return true;
      }
      return false;
    }

    // ------------------------------------------------------------- stage 3

    /**
     * Best stack inside the segment [u0, u0+width] of layer (j0, H).
     * interior = segment is fully inside wood and away from defects.
     * record: return the chosen pieces as well.
     */
    _stack(M, zone, u0, width, j0, H, interior, record, needDef) {
      const its = M.widthItems[zone].get(width), r = M.r, ku = M.ku;
      const Hu = Math.floor(H / r + 1e-9);
      const s = record ? new Float64Array(Hu + ku + 2) : M.buf;
      const ch = record ? new Int16Array(Hu + 2).fill(-1) : null;
      for (let y = Hu + ku + 1; y > Hu; y--) s[y] = 0;
      this.stats.stackEvals++;
      for (let y = Hu; y >= 0; y--) {
        let best = s[y + 1], bi = -1;
        for (let k = 0; k < its.length; k++) {
          const it = its[k];
          if (y * r + it.h > H + 1e-6) continue;
          if (!interior) {
            const j = j0 + y;
            if (u0 < it.fit.L[j] - 1e-9 || u0 + width > it.fit.R[j] + 1e-9) continue;
            if (needDef && this._blocked(M, u0, u0 + width, M.vmin + j * r, M.vmin + j * r + it.h)) continue;
          }
          const nx = Math.min(Hu + 1, y + Math.ceil((it.h + M.kerf) / r - 1e-9));
          const v = it.val + s[nx];
          if (v > best + 1e-9) { best = v; bi = k; }
        }
        s[y] = best;
        if (ch) ch[y] = bi;
      }
      if (!record) return s[0];
      const pieces = [];
      let y = 0;
      while (y <= Hu) {
        const k = ch[y];
        if (k < 0) { y++; continue; }
        const it = its[k];
        pieces.push({ it, y });
        y += Math.ceil((it.h + M.kerf) / r - 1e-9);
      }
      return { value: s[0], pieces };
    }

    _interior(M, zone, width, H) {
      const key = zone + '|' + width + '|' + H;
      if (!M.interiorMemo.has(key)) M.interiorMemo.set(key, this._stack(M, zone, 0, width, 0, H, true, false, false));
      return M.interiorMemo.get(key);
    }

    // ------------------------------------------------------------- stage 2

    _layerFrame(M, j0, H) {
      const r = M.r, jt = j0 + H / r;
      const jf = Math.floor(jt + 1e-9), jc = Math.ceil(jt - 1e-9);
      if (jc > M.Nv) return null;
      let FL = Math.max(M.lo[j0], M.lo[jf], M.lo[jc]), FR = Math.min(M.hi[j0], M.hi[jf], M.hi[jc]);
      let UL = Infinity, UR = -Infinity;
      for (let j = j0; j <= jc; j++) { UL = Math.min(UL, M.lo[j]); UR = Math.max(UR, M.hi[j]); }
      if (!(UR > UL)) return null;
      const v0 = M.vmin + j0 * r, v1 = v0 + H;
      const blocks = [];
      for (const d of M.defs) {
        const cl = Math.min(Math.max(d.v, v0), v1), dist = Math.abs(d.v - cl);
        if (dist >= d.r) continue;
        const h = Math.sqrt(d.r * d.r - dist * dist);
        blocks.push([d.u - h, d.u + h]);
      }
      return { FL, FR, UL, UR, blocks };
    }

    /**
     * Layer (j0, H): G(i) = best value of segments from grid position i to the
     * right. Kept as a whole array, so the value for any left boundary (the
     * 90° side face) is a lookup.
     */
    _layerG(M, zone, j0, H) {
      const key = zone + '|' + j0 + '|' + H;
      if (M.layerMemo.has(key)) return M.layerMemo.get(key);
      this.stats.layerEvals++;
      const fr = this._layerFrame(M, j0, H);
      let e = null;
      if (fr) {
        const r = M.r, base = Math.floor(fr.UL / r) * r, n = Math.ceil((fr.UR - base) / r) + 1;
        const g = new Float64Array(n + 2);
        this._fillG(M, zone, j0, H, fr, base, n, g, null);
        e = { g, base, n, fr };
      }
      M.layerMemo.set(key, e);
      return e;
    }

    _fillG(M, zone, j0, H, fr, base, n, g, ch) {
      const r = M.r, widths = M.widths;
      for (let i = n - 1; i >= 0; i--) {
        const u0 = base + i * r;
        let best = g[i + 1], bw = -1;
        for (let wi = 0; wi < widths.length; wi++) {
          const w = widths[wi];
          if (u0 + w > fr.UR + 1e-9) break;
          if (!M.widthItems[zone].get(w).length) continue;
          const sv = this._segVal(M, zone, u0, w, j0, H, fr, false);
          if (sv <= 0) continue;
          const nx = Math.min(n, i + Math.ceil((w + M.kerf) / r - 1e-9));
          const v = sv + g[nx];
          if (v > best + 1e-9) { best = v; bw = wi; }
        }
        g[i] = best;
        if (ch) ch[i] = bw;
      }
    }

    _segVal(M, zone, u0, w, j0, H, fr, record) {
      let hit = false;
      for (const [a, b] of fr.blocks) if (a < u0 + w && b > u0) { hit = true; break; }
      const interior = !hit && u0 >= fr.FL - 1e-9 && u0 + w <= fr.FR + 1e-9;
      if (record) return this._stack(M, zone, u0, w, j0, H, interior, true, hit);
      return interior ? this._interior(M, zone, w, H) : this._stack(M, zone, u0, w, j0, H, false, false, hit);
    }

    _startIndex(e, r, cU) {
      if (!(cU > -Infinity)) return 0;
      return Math.max(0, Math.ceil((cU - e.base) / r - 1e-9));
    }

    /** Value of layer (j0, H) when all pieces must start right of cU. */
    _layerVal(M, zone, j0, H, cU) {
      const e = this._layerG(M, zone, j0, H);
      if (!e) return NEG;
      const i = this._startIndex(e, M.r, cU);
      if (i >= e.n) return NEG;
      return e.g[i] > 0 ? e.g[i] : NEG;
    }

    /** The chosen segments of a layer. */
    _layerRecord(M, zone, j0, H, cU) {
      const e = this._layerG(M, zone, j0, H);
      if (!e) return null;
      const g = new Float64Array(e.n + 2), ch = new Int32Array(e.n + 1).fill(-1);
      this._fillG(M, zone, j0, H, e.fr, e.base, e.n, g, ch);
      const segs = [];
      let i = this._startIndex(e, M.r, cU);
      while (i < e.n) {
        const wi = ch[i];
        if (wi < 0) { i++; continue; }
        const w = M.widths[wi], u0 = e.base + i * M.r;
        const st = this._segVal(M, zone, u0, w, j0, H, e.fr, true);
        segs.push({ u0, width: w, pieces: st.pieces });
        i += Math.ceil((w + M.kerf) / M.r - 1e-9);
      }
      return { segs };
    }

    // ------------------------------------------------------------- stage 1

    _solveModel(M, pith, usePith, allowNoCenter, cU) {
      const r = M.r, Nv = M.Nv, k = this.kerf;
      const span = M.vmax - M.vmin;
      const dimsOf = list => [...new Set(list.flatMap(it => [it.h]))].filter(h => h <= span + 1e-6).sort((a, b) => a - b);
      const centerItems = M.items.filter(i => i.center);
      const hC = dimsOf(centerItems.length ? centerItems : M.items);
      const hS = dimsOf(M.items.filter(i => !i.center));
      const stepRows = H => Math.ceil((H + k) / r - 1e-9);
      const S = Nv + 1;
      // depth index p counts rows from the top: layer top at row (Nv - p)
      const lay = (zone, p, H) => {
        const top = Nv - p, j0 = top - Math.ceil(H / r - 1e-9);
        if (j0 < 0) return NEG;
        return this._layerVal(M, zone, j0, H, cU);
      };
      const pD = usePith ? Math.floor((M.vmax - rot(pith, M.theta).y) / r) : null;
      const endOk = p => pD === null || p - Math.ceil(k / r) >= pD;
      const startOk = p => pD === null || p <= pD;
      const R = Math.max(1, this.maxCenterRows | 0);
      const f2 = new Float64Array(S + 2), c2 = new Float64Array(S + 2);
      const f1 = [], c1 = [];
      for (let q = 0; q <= R + 1; q++) { f1.push(new Float64Array(S + 2).fill(NEG)); c1.push(new Float64Array(S + 2)); }
      const f0 = new Float64Array(S + 2).fill(NEG), c0 = new Float64Array(S + 2);
      for (let p = S; p >= 0; p--) {
        if (p >= S) f2[p] = 0;
        else {
          let b = f2[p + 1], c = 0;
          for (const H of hS) { const lv = lay('side', p, H); if (lv > 0) { const v = lv + f2[Math.min(S, p + stepRows(H))]; if (v > b + 1e-9) { b = v; c = H; } } }
          f2[p] = b; c2[p] = c;
        }
        for (let q = R; q >= 1; q--) {
          let b = endOk(p) ? f2[p] : NEG, c = 0;
          if (q < R && p < S) for (const H of hC) { const lv = lay('center', p, H); if (lv > 0) { const v = lv + f1[q + 1][Math.min(S, p + stepRows(H))]; if (v > b + 1e-9) { b = v; c = H; } } }
          f1[q][p] = b; c1[q][p] = c;
        }
        if (p >= S) f0[p] = allowNoCenter ? 0 : NEG;
        else {
          let b = f0[p + 1], c = 0;
          for (const H of hS) { const lv = lay('side', p, H); if (lv > 0) { const v = lv + f0[Math.min(S, p + stepRows(H))]; if (v > b + 1e-9) { b = v; c = H; } } }
          if (!allowNoCenter && startOk(p)) for (const H of hC) { const lv = lay('center', p, H); if (lv > 0) { const v = lv + f1[1][Math.min(S, p + stepRows(H))]; if (v > b + 1e-9) { b = v; c = -H; } } }
          f0[p] = b; c0[p] = c;
        }
      }
      if (!(f0[0] > 0)) return null;
      const chosen = [];
      let p = 0, state = 0, q = 0;
      while (p < S) {
        if (state === 0) {
          const c = c0[p];
          if (c === 0) { p++; continue; }
          if (c > 0) { chosen.push({ zone: 'top', p, H: c }); p += stepRows(c); }
          else { chosen.push({ zone: 'center', p, H: -c }); p += stepRows(-c); state = 1; q = 1; }
        } else if (state === 1) {
          const c = c1[q][p];
          if (c === 0) { state = 2; continue; }
          chosen.push({ zone: 'center', p, H: c }); p += stepRows(c); q++;
        } else {
          const c = c2[p];
          if (c === 0) { p++; continue; }
          chosen.push({ zone: 'bottom', p, H: c }); p += stepRows(c);
        }
      }
      return { objective: f0[0], chosen, cU };
    }

    /** Turn the chosen layers into pieces (plan frame coordinates). */
    _materialise(M, chosen, pith, cU) {
      const r = M.r, layers = [], pieces = [];
      const pp = pith ? rot(pith, M.theta) : null;
      for (const c of chosen) {
        const top = M.Nv - c.p, j0 = top - Math.ceil(c.H / r - 1e-9);
        const res = this._layerRecord(M, c.zone === 'center' ? 'center' : 'side', j0, c.H, cU);
        if (!res) continue;
        const v0 = M.vmin + j0 * r;
        const L = { id: LCO.uid('L'), zone: c.zone, H: c.H, v0, v1: v0 + c.H, theta: M.theta, segments: [], pieceIds: [] };
        for (const sg of res.segs) {
          const seg = { id: LCO.uid('S'), u0: sg.u0, u1: sg.u0 + sg.width, pieceIds: [] };
          for (const st of sg.pieces) {
            const it = st.it, p = it.product, pv0 = v0 + st.y * r;
            const pc = {
              id: LCO.uid('pc'), productId: p.id, label: p.label, t: p.t, w: p.w, source: p.source, origin: p.origin,
              zone: c.zone, layerId: L.id, segId: seg.id, theta: M.theta,
              u0: sg.u0, u1: sg.u0 + sg.width, v0: pv0, v1: pv0 + it.h,
              value: p.value(this.length), volume: p.volume(this.length), objective: this.pieceValue(p), price: p.price,
              wane: it.wane,
            };
            pc.pithInside = !!pp && pp.x > pc.u0 && pp.x < pc.u1 && pp.y > pc.v0 && pp.y < pc.v1;
            pieces.push(pc); seg.pieceIds.push(pc.id); L.pieceIds.push(pc.id);
          }
          if (seg.pieceIds.length) L.segments.push(seg);
        }
        if (L.pieceIds.length) layers.push(L);
      }
      return { layers, pieces };
    }

    /** Exact geometric check of one piece (no grid): inside wood with wane, clear of defects. */
    fits(region, theta, pc, defects) {
      const h = pc.v1 - pc.v0, keep = (1 - (pc.wane || 0)) * h, e = 1e-3;
      const inside = (va, vb) => {
        const A = region.chord(va + e, theta), B = region.chord(vb - e, theta);
        return !!A && !!B && A[0] <= pc.u0 + 1e-6 && A[1] >= pc.u1 - 1e-6 && B[0] <= pc.u0 + 1e-6 && B[1] >= pc.u1 - 1e-6;
      };
      if (!(inside(pc.v0, pc.v0 + keep) || inside(pc.v1 - keep, pc.v1))) return false;
      for (const d of defects || []) {
        const q = rot(d, theta), rr = d.d / 2 + this.margin - 1e-6;
        const px = Math.max(pc.u0, Math.min(q.x, pc.u1)), py = Math.max(pc.v0, Math.min(q.y, pc.v1));
        if ((px - q.x) ** 2 + (py - q.y) ** 2 < rr * rr) return false;
      }
      return true;
    }

    /**
     * opts.corner: the first two cuts must form a 90° corner. The side face
     * position is part of the optimisation: every position from 10 mm into the
     * wood up to about a quarter of the log is tried.
     */
    _plan(region, theta, products, defects, pith, r, mult, opts) {
      const M = this._model(region, theta, products, defects, r, mult);
      if (!M) return this._empty(region, theta);
      const pithIn = pith && region.contains(pith.x, pith.y);
      let cands = [-Infinity];
      if (opts && opts.corner) {
        let uMin = Infinity;
        for (let j = 0; j <= M.Nv; j++) uMin = Math.min(uMin, M.lo[j]);
        cands = [];
        const maxDepth = Math.max(20, 0.45 * (M.vmax - M.vmin) / 2);
        for (let d = 10; d <= maxDepth; d += r) cands.push(uMin + d);
      }
      let sol = null, usedPith = false, corner = null;
      for (const t of [{ p: this.keepPith && pithIn, n: false }, { p: false, n: false }, { p: false, n: true }]) {
        for (const c of cands) {
          const cU = c > -Infinity ? c + this.kerf / 2 : -Infinity;
          const sv = this._solveModel(M, pith, t.p, t.n, cU);
          if (sv && (!sol || sv.objective > sol.objective + 1e-9)) { sol = sv; corner = c; }
        }
        if (sol) { usedPith = t.p; break; }
      }
      if (!sol) return this._empty(region, theta);
      const { layers, pieces } = this._materialise(M, sol.chosen, pith, sol.cU);
      const ok = pieces.filter(pc => this.fits(region, theta, pc, defects));
      const okIds = new Set(ok.map(p => p.id));
      for (const L of layers) {
        L.pieceIds = L.pieceIds.filter(id => okIds.has(id));
        for (const sg of L.segments) sg.pieceIds = sg.pieceIds.filter(id => okIds.has(id));
        L.segments = L.segments.filter(sg => sg.pieceIds.length);
      }
      const plan = this._result(region, theta, layers.filter(L => L.pieceIds.length), ok);
      plan.pithConstraint = usedPith;
      plan.dropped = pieces.length - ok.length;
      plan.resolution = r;
      plan.cornerU = corner > -Infinity ? corner : null;
      return plan;
    }

    _empty(region, theta) {
      return { theta, layers: [], pieces: [], value: 0, volume: 0, objective: 0, regionArea: region.area(), dropped: 0 };
    }

    _result(region, theta, layers, pieces) {
      const sum = k => pieces.reduce((s, x) => s + x[k], 0);
      return { theta, layers, pieces, value: sum('value'), volume: sum('volume'), objective: sum('objective'), regionArea: region ? region.area() : 0 };
    }

    /** Remove pieces beyond a product's max quantity (lowest value first). */
    _enforceLimits(plan, products) {
      const lim = new Map(products.filter(p => p.maxQty != null).map(p => [p.id, p.maxQty]));
      if (!lim.size) return plan;
      const cnt = new Map(), drop = new Set();
      const order = plan.pieces.slice().sort((a, b) => (a.zone === 'center' ? -1 : 1) - (b.zone === 'center' ? -1 : 1));
      for (const pc of order) {
        if (!lim.has(pc.productId)) continue;
        const c = (cnt.get(pc.productId) || 0) + 1;
        cnt.set(pc.productId, c);
        if (c > lim.get(pc.productId)) drop.add(pc.id);
      }
      if (!drop.size) return plan;
      const pieces = plan.pieces.filter(p => !drop.has(p.id));
      const layers = plan.layers.map(L => Object.assign({}, L, {
        trimmed: L.pieceIds.some(id => drop.has(id)),
        pieceIds: L.pieceIds.filter(id => !drop.has(id)),
        segments: L.segments.map(s => Object.assign({}, s, { pieceIds: s.pieceIds.filter(id => !drop.has(id)) })).filter(s => s.pieceIds.length),
      }));
      return Object.assign(this._result(null, plan.theta, layers, pieces), { regionArea: plan.regionArea, resolution: plan.resolution, pithConstraint: plan.pithConstraint, dropped: plan.dropped, cornerU: plan.cornerU });
    }

    static counts(plan) {
      const c = new Map();
      for (const p of plan.pieces) c.set(p.productId, (c.get(p.productId) || 0) + 1);
      return c;
    }

    /**
     * Optimal plan of a region in orientation theta.
     *
     * Ordered quantities: if the unrestricted optimum already stays within
     * every ordered quantity, it is the exact optimum and is returned. If not,
     * each over-used size gets a Lagrange multiplier (a lower weight) that is
     * adjusted until the optimum respects the quantities; surplus pieces are
     * removed at the end so a limit is never exceeded.
     */
    solve(region, theta, products, defects, pith, r, opts) {
      r = r || this.resolution;
      products = products.filter(p => p.maxQty == null || p.maxQty > 0);
      const limited = products.filter(p => p.maxQty != null);
      const first = this._plan(region, theta, products, defects, pith, r, null, opts);
      if (!limited.length) return first;
      const cnt = (plan, p) => PatternOptimizer.counts(plan).get(p.id) || 0;
      const over = plan => limited.filter(p => cnt(plan, p) > p.maxQty);
      if (!over(first).length) return first;                 // exact optimum, limits not binding
      let best = this._repair(region, theta, this._enforceLimits(first, products), products, defects, pith);
      // per-size multipliers by bisection on a coarse grid
      const mult = new Map(products.map(p => [p.id, 1]));
      const coarse = Math.max(5, r * 2);
      for (let round = 0; round < 2; round++) {
        const ov = over(this._plan(region, theta, products, defects, pith, coarse, mult, opts));
        if (!ov.length) break;
        for (const p of ov) {
          let lo = 0, hi = mult.get(p.id);
          for (let k = 0; k < 5; k++) {
            const mid = (lo + hi) / 2;
            mult.set(p.id, mid);
            if (cnt(this._plan(region, theta, products, defects, pith, coarse, mult, opts), p) > p.maxQty) hi = mid; else lo = mid;
          }
          mult.set(p.id, lo);
        }
      }
      const cand = this._repair(region, theta, this._enforceLimits(this._plan(region, theta, products, defects, pith, r, mult, opts), products), products, defects, pith);
      if (cand.objective > best.objective + 1e-6) best = cand;
      return best;
    }

    /**
     * After surplus pieces were removed, re-solve the layers that lost pieces
     * (stages 2 and 3, exact per layer) with the quantities still open.
     */
    _repair(region, theta, plan, products, defects, pith) {
      const affected = plan.layers.filter(L => L.trimmed);
      if (!affected.length) return plan;
      let pieces = plan.pieces.slice();
      const layers = plan.layers.slice();
      const startU = plan.cornerU != null ? plan.cornerU + this.kerf / 2 : -Infinity;
      for (const L of affected) {
        const others = pieces.filter(p => p.layerId !== L.id);
        const used = PatternOptimizer.counts({ pieces: others });
        const prods = products.map(p => (p.maxQty == null ? p : Object.assign(Object.create(Object.getPrototypeOf(p)), p, { maxQty: p.maxQty - (used.get(p.id) || 0) })))
          .filter(p => p.maxQty == null || p.maxQty > 0);
        const strip = this.planLayer(region, theta, L, prods, defects, pith, startU);
        const oldVal = pieces.filter(p => p.layerId === L.id).reduce((a, p) => a + p.objective, 0);
        const newVal = strip.pieces.reduce((a, p) => a + p.objective, 0);
        if (newVal <= oldVal + 1e-9) continue;
        pieces = others.concat(strip.pieces);
        layers[layers.indexOf(L)] = Object.assign({}, L, strip.layer, { id: L.id, zone: L.zone, trimmed: false });
      }
      const res = this._result(null, theta, layers.filter(L => L.pieceIds.length), pieces);
      return Object.assign(res, { regionArea: plan.regionArea, resolution: plan.resolution, pithConstraint: plan.pithConstraint, dropped: plan.dropped, cornerU: plan.cornerU });
    }

    /**
     * Search loading angles: all candidates on a coarse grid (without
     * quantity limits, to rank them quickly), then the best ones and 0°
     * exactly.
     */
    best(region, thetas, products, defects, pith, opts) {
      if (thetas.length === 1) return this.solve(region, thetas[0], products, defects, pith, null, opts);
      const coarse = Math.max(6, this.resolution * 3);
      const free = products.map(p => (p.maxQty == null ? p : Object.assign(Object.create(Object.getPrototypeOf(p)), p, { maxQty: null })));
      const scored = thetas.map(th => ({ th, v: this._plan(region, th, free, defects, pith, coarse, null, opts).objective })).sort((a, b) => b.v - a.v);
      const step = Math.abs(thetas[1] - thetas[0]);
      const cand = new Set(scored.slice(0, 2).map(x => x.th));
      if (thetas.includes(0)) cand.add(0);
      if (step >= 10) { cand.add(scored[0].th + step / 2); cand.add(scored[0].th - step / 2); }
      let best = null;
      for (const th of [...cand].sort((a, b) => Math.abs(a) - Math.abs(b))) {
        const pl = this.solve(region, th, products, defects, pith, null, opts);
        if (!best || pl.objective > best.objective + 1e-6) best = pl;
      }
      return best;
    }

    /** Re-plan one separated layer (stage 2 and 3 only). */
    planLayer(region, theta, layer, products, defects, pith, startU) {
      const r = this.resolution;
      const M = this._model(region, theta, products, defects, r, null);
      if (!M) return { layer: Object.assign({}, layer, { segments: [], pieceIds: [] }), pieces: [] };
      // put the layer exactly on the grid of this model
      const j0 = Math.max(0, Math.round((layer.v0 - M.vmin) / r));
      const H = Math.min(layer.H, M.vmax - (M.vmin + j0 * r));
      const c = { zone: layer.zone, p: M.Nv - (j0 + Math.ceil(H / r - 1e-9)), H };
      const res = this._materialise(M, [c], pith, startU == null ? -Infinity : startU);
      let pieces = res.pieces.filter(pc => this.fits(region, theta, pc, defects));
      const L = res.layers[0] || Object.assign({}, layer, { segments: [], pieceIds: [] });
      L.id = layer.id;
      for (const pc of pieces) pc.layerId = layer.id;
      const ok = new Set(pieces.map(p => p.id));
      L.pieceIds = (L.pieceIds || []).filter(id => ok.has(id));
      L.segments = (L.segments || []).map(s => Object.assign(s, { pieceIds: s.pieceIds.filter(id => ok.has(id)) })).filter(s => s.pieceIds.length);
      const limited = products.filter(p => p.maxQty != null);
      if (limited.length) {
        const plan = this._enforceLimits({ theta, layers: [L], pieces, regionArea: 0 }, products);
        pieces = plan.pieces;
        return { layer: plan.layers[0] || L, pieces };
      }
      return { layer: L, pieces };
    }
  }

  LCO.PatternOptimizer = PatternOptimizer;
})(window.LCO = window.LCO || {});
