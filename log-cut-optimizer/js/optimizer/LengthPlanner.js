/**
 * LengthPlanner: the third dimension.
 *
 * Every piece in the cross-section is a full-length stick of the log
 * (e.g. 80×100 × 4000 mm). Order lines have their own length, so one stick
 * can become several beams (1 m + 3 m), cross-cut at the very end when the
 * beam is on its own.
 *
 *  sections()  turns order lines into cross-section sizes for the
 *              PatternOptimizer: a size is worth the best combination of its
 *              ordered lengths along the log, and is limited to the number of
 *              sticks the ordered pieces actually need.
 *  assign()    after planning, gives every stick its lengths (most valuable
 *              ordered pieces first, then unlimited lines fill what is left).
 */
(function (LCO) {
  'use strict';

  const key = (t, w) => (t <= w ? t + 'x' + w : w + 'x' + t);

  class LengthPlanner {
    constructor(logLength, kerf) {
      this.L = logLength;
      this.kerf = kerf;
    }

    lineLength(line) { return line.len > 0 ? Math.min(line.len, this.L) : this.L; }
    lineValue(line) { return line.price * line.t * line.w * this.lineLength(line) / 1e9; }

    /** Best value of one stick with unlimited pieces of these lines (1-D knapsack, 10 mm grid). */
    stickValue(lines) {
      const step = 10, cap = Math.ceil((this.L + this.kerf) / step - 1e-9);
      const its = lines.map(l => ({ n: Math.ceil((this.lineLength(l) + this.kerf) / step - 1e-9), v: this.lineValue(l) })).filter(i => i.v > 0);
      const g = new Float64Array(cap + 1);
      for (let c = 1; c <= cap; c++) {
        let b = g[c - 1];
        for (const it of its) if (it.n <= c && g[c - it.n] + it.v > b) b = g[c - it.n] + it.v;
        g[c] = b;
      }
      return g[cap];
    }

    /** Number of sticks needed for all ordered pieces (first-fit decreasing). */
    sticksNeeded(lines) {
      const items = [];
      for (const l of lines) for (let i = 0; i < l.maxQty; i++) items.push(this.lineLength(l));
      items.sort((a, b) => b - a);
      const bins = [];
      for (const len of items) {
        const b = bins.find(x => x + len + (x > 0 ? this.kerf : 0) <= this.L + 1e-6);
        if (b !== undefined) bins[bins.indexOf(b)] += len + (b > 0 ? this.kerf : 0); else bins.push(len);
      }
      return bins.length;
    }

    /**
     * Cross-section sizes for the optimizer. used: Map lineId → pieces already
     * cut or committed, subtracted from the ordered quantities.
     */
    sections(lines, used) {
      const groups = new Map();
      for (const l of lines) {
        if (!(l.t > 0 && l.w > 0 && l.price > 0)) continue;
        const open = l.maxQty == null ? null : l.maxQty - ((used && used.get(l.id)) || 0);
        if (open != null && open <= 0) continue;
        const k = key(l.t, l.w);
        if (!groups.has(k)) groups.set(k, []);
        groups.get(k).push(Object.assign(Object.create(Object.getPrototypeOf(l)), l, { maxQty: open }));
      }
      const out = [];
      for (const [k, ls] of groups) {
        const zones = new Set(ls.map(l => l.zone));
        const zone = zones.size === 1 ? [...zones][0] : 'any';
        const value = this.stickValue(ls);
        if (!(value > 0)) continue;
        const t = ls[0].t, w = ls[0].w;
        const unlimited = ls.some(l => l.maxQty == null);
        const extra = ls.every(l => l.source === 'extra');
        out.push(new LCO.Product({
          id: 'sec-' + k + (extra ? '-x' : ''), t, w, zone,
          price: value / (t * w * this.L / 1e9),               // effective €/m³ of a full stick
          maxQty: unlimited ? null : this.sticksNeeded(ls),
          source: extra ? 'extra' : 'matrix',
          origin: extra ? ls.map(l => l.origin).filter(Boolean).join(', ') : '',
        }));
      }
      return out;
    }

    /**
     * Assign ordered lengths to every planned stick of a session. Pieces
     * already produced keep their lengths; their counts are taken off first.
     */
    assign(session, lines) {
      const done = session.produced;
      const used = new Map();
      for (const p of done) for (const c of p.cuts || []) used.set(c.lineId, (used.get(c.lineId) || 0) + 1);
      const planned = session.plannedPieces();
      const bySize = new Map();
      for (const p of planned) {
        const k = key(p.t, p.w);
        if (!bySize.has(k)) bySize.set(k, []);
        bySize.get(k).push(p);
      }
      for (const [k, sticks] of bySize) {
        const ls = lines.filter(l => key(l.t, l.w) === k && l.price > 0);
        sticks.sort((a, b) => (a.zone === 'center' ? 0 : 1) - (b.zone === 'center' ? 0 : 1));
        const open = new Map(ls.map(l => [l.id, l.maxQty == null ? Infinity : l.maxQty - (used.get(l.id) || 0)]));
        // each stick gets the most valuable combination of the lengths still open
        const cuts = sticks.map(() => {
          const pick = this.bestFill(ls.filter(l => open.get(l.id) > 0), open);
          for (const l of pick) open.set(l.id, open.get(l.id) - 1);
          return pick;
        });
        sticks.forEach((s, i) => this._apply(s, cuts[i]));
      }
    }

    /** Most valuable set of pieces for one stick (bounded knapsack on a 10 mm grid). */
    bestFill(lines, open) {
      const step = 10, cap = Math.ceil((this.L + this.kerf) / step - 1e-9);
      const items = [];
      for (const l of lines) {
        const n = Math.ceil((this.lineLength(l) + this.kerf) / step - 1e-9);
        const k = Math.min(open.get(l.id), Math.floor(cap / n));
        for (let i = 0; i < k; i++) items.push({ l, n, v: this.lineValue(l) });
      }
      const g = new Float64Array(cap + 1), take = items.map(() => new Uint8Array(cap + 1));
      items.forEach((it, i) => {
        for (let c = cap; c >= it.n; c--) {
          const v = g[c - it.n] + it.v;
          if (v > g[c] + 1e-9) { g[c] = v; take[i][c] = 1; }
        }
      });
      const out = [];
      let c = cap;
      for (let i = items.length - 1; i >= 0; i--) if (take[i][c]) { out.push(items[i].l); c -= items[i].n; }
      return out;
    }

    _apply(piece, lines) {
      let pos = 0;
      piece.cuts = lines.slice().sort((a, b) => this.lineLength(b) - this.lineLength(a)).map((l, i) => {
        const len = this.lineLength(l);
        if (i) pos += this.kerf;
        const c = { lineId: l.id, len, from: pos, to: pos + len, price: l.price, value: this.lineValue(l), source: l.source, origin: l.origin };
        pos += len;
        return c;
      });
      piece.value = piece.cuts.reduce((a, c) => a + c.value, 0);
      piece.volume = piece.cuts.reduce((a, c) => a + piece.t * piece.w * c.len / 1e9, 0);
      piece.source = piece.cuts.some(c => c.source === 'extra') ? 'extra' : 'matrix';
      piece.origin = [...new Set(piece.cuts.map(c => c.origin).filter(Boolean))].join(', ');
      piece.unused = !piece.cuts.length;
    }
  }

  LengthPlanner.key = key;
  LCO.LengthPlanner = LengthPlanner;
})(window.LCO = window.LCO || {});
