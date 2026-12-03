/**
 * Value-driven planner for one piece of wood in one orientation.
 *
 * The wood is cut in horizontal layers. A layer of height H holds pieces
 * that have H as one of their sizes (e.g. a 100 mm layer holds 80×100,
 * 45×100 and 32×100 side by side). The plan is:
 *
 *   [side layers]  ← top, depend on the centre
 *   [centre rows]  ← chosen first: highest-value beams, contain the pith
 *   [side layers]  ← bottom
 *
 * A dynamic programme over the height evaluates every centre option together
 * with the best side layers it leaves room for, and keeps the combination
 * with the highest total sales value from the price matrix.
 */
(function (LCO) {
  'use strict';

  const NEG = -1e15;
  const { rot } = LCO.Geom;

  function subtract(iv, bl, bh) {
    const out = [];
    for (const [a, b] of iv) {
      if (bh <= a || bl >= b) { out.push([a, b]); continue; }
      if (bl > a) out.push([a, bl]);
      if (bh < b) out.push([bh, b]);
    }
    return out;
  }

  class RegionPlanner {
    /**
     * settings: kerf (mm), waneSide / waneCenter (0..1 of thickness),
     * margin (mm round defects), length (mm), mode ('value' | 'volume'),
     * maxCenterRows, keepPith (centre block must contain the pith)
     */
    constructor(settings) {
      Object.assign(this, {
        kerf: 4, waneSide: 0.25, waneCenter: 0, margin: 5, length: 4000,
        mode: 'value', maxCenterRows: 2, keepPith: true,
      }, settings || {});
      this._packers = new Map();
    }

    objective(p) { return this.mode === 'volume' ? p.volume(this.length) * 1000 : p.value(this.length); }

    _items(products, H) {
      const out = [];
      for (const p of products) {
        if (p.t === H) out.push({ product: p, len: p.w, value: this.objective(p) });
        else if (p.w === H) out.push({ product: p, len: p.t, value: this.objective(p) });
      }
      return out;
    }

    _packer(products, H, maxLen) {
      const key = H + '|' + products.map(p => p.id + ':' + p.price).join(',');
      if (!this._packers.has(key)) this._packers.set(key, new LCO.IntervalPacker(this._items(products, H), this.kerf, maxLen));
      return this._packers.get(key);
    }

    _defs(defects, theta) {
      return (defects || []).map(d => {
        const p = rot(d, theta);
        return { u: p.x, v: p.y, r: d.d / 2 + this.margin };
      });
    }

    /** Usable stretches of a layer [v0, v1] after wane limits and defects. */
    freeIntervals(region, theta, v0, v1, wane, defs) {
      const H = v1 - v0, e = 0.01, w = Math.max(e, (1 - wane) * H);
      const ix = (A, B) => {
        if (!A || !B) return null;
        const lo = Math.max(A[0], B[0]), hi = Math.min(A[1], B[1]);
        return hi > lo ? [lo, hi] : null;
      };
      const lower = ix(region.chord(v0 + e, theta), region.chord(Math.min(v1 - e, v0 + w), theta));
      const upper = ix(region.chord(Math.max(v0 + e, v1 - w), theta), region.chord(v1 - e, theta));
      let base = lower;
      if (upper && (!base || upper[1] - upper[0] > base[1] - base[0])) base = upper;
      if (!base) return [];
      let iv = [base];
      for (const d of defs) {
        const cl = Math.min(Math.max(d.v, v0), v1), dist = Math.abs(d.v - cl);
        if (dist >= d.r) continue;
        const h = Math.sqrt(d.r * d.r - dist * dist);
        iv = subtract(iv, d.u - h, d.u + h);
      }
      return iv.filter(([a, b]) => b - a > 1);
    }

    /**
     * Full plan of a region in orientation theta. Products with a max quantity
     * (e.g. extra orders) are also tried as a re-pack of the best plan made
     * without them, so adding them never makes the plan worse.
     */
    plan(region, theta, products, defects, pith) {
      const main = this._planTries(region, theta, products, defects, pith);
      const unlimited = products.filter(p => p.maxQty == null);
      if (unlimited.length === products.length || !unlimited.length) return main;
      const base = this._planTries(region, theta, unlimited, defects, pith);
      const re = this.repack(region, theta, base.layers, products, defects, pith);
      re.pithConstraint = base.pithConstraint;
      return re.objective > main.objective + 1e-6 ? re : main;
    }

    _planTries(region, theta, products, defects, pith) {
      const pithIn = pith && region.contains(pith.x, pith.y);
      const tries = [
        { usePith: this.keepPith && pithIn, noCenter: false },
        { usePith: false, noCenter: false },
        { usePith: false, noCenter: true },
      ];
      for (const t of tries) {
        const r = this._plan(region, theta, products, defects, pith, t.usePith, t.noCenter);
        if (r) { r.pithConstraint = t.usePith; return r; }
      }
      return this._empty(region, theta);
    }

    /** Re-fill given layers with a (possibly different) product list. */
    repack(region, theta, layers, products, defects, pith) {
      const defs = this._defs(defects, theta);
      const cP = products.filter(p => p.zone !== 'side'), sP = products.filter(p => p.zone !== 'center');
      const Ls = layers.map(L => Object.assign({}, L, { id: LCO.uid('L'), pieceIds: [], intervals: [] }));
      const pieces = this.allocate(Ls, region, theta, defs, cP, sP, 2 * region.R + 10, pith);
      return this._result(region, theta, Ls, pieces);
    }

    _empty(region, theta) {
      return { theta, layers: [], pieces: [], value: 0, volume: 0, objective: 0, regionArea: region.area() };
    }

    _plan(region, theta, products, defects, pith, usePith, allowNoCenter) {
      const k = this.kerf, vr = region.vRange(theta);
      if (!vr) return null;
      const [vmin, vmax] = vr;
      const span = vmax - vmin;
      const T = Math.max(0, Math.floor(span)) + 1;
      const defs = this._defs(defects, theta);
      const cP = products.filter(p => p.zone !== 'side');
      const sP = products.filter(p => p.zone !== 'center');
      const dims = list => [...new Set(list.flatMap(p => [p.t, p.w]))].filter(h => h > 0 && h <= span + 1).sort((a, b) => a - b);
      const hCenter = dims(products.filter(p => p.zone === 'center')).length ? dims(products.filter(p => p.zone === 'center')) : dims(cP);
      const hSide = dims(sP);
      if (!hCenter.length && !hSide.length) return null;
      const maxLen = 2 * region.R + 10;

      const memo = new Map();
      const layerVal = (zone, p, H) => {
        const key = zone + H;
        let arr = memo.get(key);
        if (!arr) { arr = new Float64Array(T + 1).fill(NaN); memo.set(key, arr); }
        if (p > T) return NEG;
        if (!isNaN(arr[p])) return arr[p];
        const v1 = vmax - p, v0 = v1 - H;
        let r = NEG;
        if (v0 >= vmin - 0.5) {
          const ivs = this.freeIntervals(region, theta, v0, v1, zone === 'center' ? this.waneCenter : this.waneSide, defs);
          const pk = this._packer(zone === 'center' ? cP : sP, H, maxLen);
          let s = 0;
          for (const [a, b] of ivs) s += pk.best(b - a);
          if (s > 0) r = s;
        }
        arr[p] = r;
        return r;
      };

      const pD = usePith ? vmax - rot(pith, theta).y : null;
      const Hmax = Math.max(1, ...hCenter, ...hSide);
      const S = T + Hmax + Math.ceil(k) + 3, R = Math.max(1, this.maxCenterRows | 0);
      const step = H => Math.ceil(H + k);
      const endOk = p => pD === null || p - k >= pD - 0.5;
      const startOk = p => pD === null || p <= pD + 0.5;

      const f2 = new Float64Array(S + 1), c2 = new Int16Array(S + 1);
      const f1 = [], c1 = [];
      for (let r = 0; r <= R + 1; r++) { f1.push(new Float64Array(S + 1).fill(NEG)); c1.push(new Int16Array(S + 1)); }
      const f0 = new Float64Array(S + 1).fill(NEG), c0 = new Int32Array(S + 1);

      for (let p = S; p >= 0; p--) {
        // bottom side layers
        if (p >= S) f2[p] = 0;
        else {
          let b = f2[p + 1], c = 0;
          for (const H of hSide) {
            const lv = layerVal('side', p, H);
            if (lv > NEG / 2) { const v = lv + f2[Math.min(S, p + step(H))]; if (v > b) { b = v; c = H; } }
          }
          f2[p] = b; c2[p] = c;
        }
        // centre rows (r rows already placed)
        for (let r = R; r >= 1; r--) {
          let b = endOk(p) ? f2[p] : NEG, c = 0;
          if (r < R && p < S) for (const H of hCenter) {
            const lv = layerVal('center', p, H);
            if (lv > NEG / 2) { const v = lv + f1[r + 1][Math.min(S, p + step(H))]; if (v > b) { b = v; c = H; } }
          }
          f1[r][p] = b; c1[r][p] = c;
        }
        // top side layers, then the centre must start
        if (p >= S) f0[p] = allowNoCenter ? 0 : NEG;
        else {
          let b = f0[p + 1], c = 0;
          for (const H of hSide) {
            const lv = layerVal('side', p, H);
            if (lv > NEG / 2) { const v = lv + f0[Math.min(S, p + step(H))]; if (v > b) { b = v; c = H; } }
          }
          if (!allowNoCenter && startOk(p)) for (const H of hCenter) {
            const lv = layerVal('center', p, H);
            if (lv > NEG / 2) { const v = lv + f1[1][Math.min(S, p + step(H))]; if (v > b) { b = v; c = -H; } }
          }
          f0[p] = b; c0[p] = c;
        }
      }
      if (f0[0] < 0) return null;

      // reconstruct layers
      const layers = [];
      const add = (zone, p, H) => {
        const v1 = vmax - p;
        layers.push({ id: LCO.uid('L'), zone, H, v0: v1 - H, v1, theta, intervals: [], pieceIds: [] });
      };
      let p = 0, state = 0, r = 0;
      while (p < S) {
        if (state === 0) {
          const c = c0[p];
          if (c === 0) { p++; continue; }
          if (c > 0) { add('top', p, c); p += step(c); }
          else { add('center', p, -c); p += step(-c); state = 1; r = 1; }
        } else if (state === 1) {
          const c = c1[r][p];
          if (c === 0) { state = 2; continue; }
          add('center', p, c); p += step(c); r++;
        } else {
          const c = c2[p];
          if (c === 0) { p++; continue; }
          add('bottom', p, c); p += step(c);
        }
      }

      const pieces = this.allocate(layers, region, theta, defs, cP, sP, maxLen, pith);
      return this._result(region, theta, layers, pieces);
    }

    _result(region, theta, layers, pieces) {
      return {
        theta,
        layers: layers.filter(L => L.pieceIds.length),
        pieces,
        value: pieces.reduce((s, x) => s + x.value, 0),
        volume: pieces.reduce((s, x) => s + x.volume, 0),
        objective: pieces.reduce((s, x) => s + x.objective, 0),
        regionArea: region.area(),
      };
    }

    /** Turn layers into concrete pieces, centre rows first, honouring max quantities. */
    allocate(layers, region, theta, defs, cP, sP, maxLen, pith) {
      const remaining = new Map();
      for (const p of [...cP, ...sP]) if (p.maxQty != null) remaining.set(p.id, p.maxQty);
      const order = [...layers.filter(L => L.zone === 'center'), ...layers.filter(L => L.zone !== 'center')];
      const pp = pith ? rot(pith, theta) : null;
      const pieces = [];
      for (const L of order) {
        const ivs = this.freeIntervals(region, theta, L.v0, L.v1, L.zone === 'center' ? this.waneCenter : this.waneSide, defs);
        L.intervals = ivs;
        L.pieceIds = [];
        for (const [a, b] of ivs) {
          const chosen = this._fill(L.zone === 'center' ? cP : sP, L.H, b - a, remaining, maxLen);
          const used = chosen.reduce((s, it) => s + it.len, 0) + this.kerf * Math.max(0, chosen.length - 1);
          let u = a + (b - a - used) / 2;
          for (const it of chosen) {
            const pc = this._piece(it, L, u, theta, pp);
            pieces.push(pc);
            L.pieceIds.push(pc.id);
            u += it.len + this.kerf;
            if (remaining.has(it.product.id)) remaining.set(it.product.id, remaining.get(it.product.id) - 1);
          }
        }
      }
      return pieces;
    }

    _fill(products, H, len, remaining, maxLen) {
      const avail = products.filter(p => !remaining.has(p.id) || remaining.get(p.id) > 0);
      return this._fillRec(avail, H, len, remaining, maxLen, 0).sort((a, b) => b.len - a.len);
    }

    /** Best packing of one stretch where some products have a limited quantity. */
    _fillRec(avail, H, len, remaining, maxLen, depth) {
      if (len <= 0 || !avail.length) return [];
      const items = this._packer(avail, H, maxLen).pieces(len);
      const cnt = new Map();
      for (const it of items) cnt.set(it.product.id, (cnt.get(it.product.id) || 0) + 1);
      let over = null;
      for (const [id, c] of cnt) if (remaining.has(id) && c > remaining.get(id)) { over = id; break; }
      if (!over) return items;
      const it = items.find(x => x.product.id === over), n = remaining.get(over);
      const rest = avail.filter(p => p.id !== over);
      if (depth > 5) return items.filter(x => x.product.id !== over).concat(Array(n).fill(it));
      const sum = a => a.reduce((s, x) => s + x.value, 0);
      const A = this._fillRec(rest, H, len, remaining, maxLen, depth + 1);
      const B = Array(n).fill(it).concat(this._fillRec(rest, H, len - n * (it.len + this.kerf), remaining, maxLen, depth + 1));
      return sum(B) > sum(A) ? B : A;
    }

    _piece(it, L, u, theta, pp) {
      const p = it.product;
      const pc = {
        id: LCO.uid('pc'), productId: p.id, label: p.label, t: p.t, w: p.w,
        source: p.source, origin: p.origin, zone: L.zone, layerId: L.id, theta,
        u0: u, u1: u + it.len, v0: L.v0, v1: L.v1,
        value: p.value(this.length), volume: p.volume(this.length), objective: it.value, price: p.price,
      };
      pc.pithInside = !!pp && pp.x > pc.u0 && pp.x < pc.u1 && pp.y > pc.v0 && pp.y < pc.v1;
      return pc;
    }

    /** Re-pack one separated layer (board) after a defect was found in it. */
    planStrip(region, theta, layer, products, defects, pith) {
      const defs = this._defs(defects, theta);
      const cP = products.filter(p => p.zone !== 'side'), sP = products.filter(p => p.zone !== 'center');
      const L = Object.assign({}, layer, { pieceIds: [], intervals: [] });
      const pieces = this.allocate([L], region, theta, defs, cP, sP, 2 * region.R + 10, pith);
      return { layer: L, pieces };
    }
  }

  LCO.RegionPlanner = RegionPlanner;
})(window.LCO = window.LCO || {});
