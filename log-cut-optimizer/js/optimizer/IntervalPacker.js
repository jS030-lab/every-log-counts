/**
 * Packs pieces along one free stretch of a layer (1-D unbounded knapsack).
 * Each piece uses its length plus one saw kerf; value is maximised.
 */
(function (LCO) {
  'use strict';

  class IntervalPacker {
    /** items: [{ product, len, value }] */
    constructor(items, kerf, maxLen) {
      this.items = items.filter(i => i.len > 0 && i.value > 0);
      this.kerf = kerf;
      this.max = Math.ceil(maxLen + kerf) + 1;
      this._build();
    }

    _build() {
      const M = this.max, g = new Float64Array(M + 1), ch = new Int16Array(M + 1).fill(-1);
      const need = this.items.map(i => Math.ceil(i.len + this.kerf - 1e-9));
      for (let C = 1; C <= M; C++) {
        let best = g[C - 1], bi = -1;
        for (let k = 0; k < need.length; k++) {
          const n = need[k];
          if (n <= C) {
            const v = g[C - n] + this.items[k].value;
            if (v > best + 1e-9) { best = v; bi = k; }
          }
        }
        g[C] = best; ch[C] = bi;
      }
      this.g = g; this.ch = ch; this.need = need;
    }

    _cap(len) { return Math.max(0, Math.min(this.max, Math.floor(len + this.kerf + 1e-9))); }

    best(len) { return this.g[this._cap(len)]; }

    pieces(len) {
      const out = [];
      let C = this._cap(len);
      while (C > 0) {
        const k = this.ch[C];
        if (k < 0) { C--; continue; }
        out.push(this.items[k]);
        C -= this.need[k];
      }
      return out;
    }
  }

  LCO.IntervalPacker = IntervalPacker;
})(window.LCO = window.LCO || {});
