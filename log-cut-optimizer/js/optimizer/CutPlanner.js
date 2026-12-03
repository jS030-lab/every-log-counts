/**
 * Top-level optimizer: picks the best orientation for a log or for the
 * remaining block, and builds the alternatives offered after a defect.
 */
(function (LCO) {
  'use strict';

  const { norm180 } = LCO.Geom;

  class CutPlanner {
    /** settings as for RegionPlanner (wane values in %). */
    constructor(settings) { this.settings = settings; }

    planner(overrides) {
      const s = Object.assign({}, this.settings, overrides || {});
      return new LCO.RegionPlanner({
        kerf: +s.kerf, waneSide: (+s.waneSide || 0) / 100, waneCenter: (+s.waneCenter || 0) / 100,
        margin: +s.margin || 0, length: +s.length, mode: s.mode, maxCenterRows: +s.maxCenterRows || 1,
        keepPith: !!s.keepPith,
      });
    }

    /** Orientations worth trying for a whole round log. */
    logThetas(defects) {
      if (!defects.length) return [0];
      const out = [];
      for (let a = 0; a < 180; a += 15) out.push(a);
      return out;
    }

    /** A block that already has flat faces can only be cut parallel or square to them. */
    blockThetas(theta) { return [norm180(theta), norm180(theta + 90)]; }

    best(region, thetas, products, defects, pith) {
      const rp = this.planner();
      let best = null;
      for (const th of thetas) {
        const pl = rp.plan(region, th, products, defects, pith);
        if (!best || pl.objective > best.objective + 1e-6) best = pl;
      }
      return best;
    }

    /**
     * Alternatives for the remaining block after a confirmed defect:
     *  keep  – same orientation, completely re-optimised
     *  turn  – block turned 90°, new cut orientation
     *  extras – best orientation, also using orders planned for other trees
     */
    blockOptions(region, theta, products, extraProducts, defects, pith) {
      const rp = this.planner();
      const opts = [];
      const keep = rp.plan(region, norm180(theta), products, defects, pith);
      opts.push({ key: 'keep', title: 'Same orientation, new plan', plan: keep });
      const turn = rp.plan(region, norm180(theta + 90), products, defects, pith);
      opts.push({ key: 'turn', title: 'Turn the block 90°, new cut orientation', plan: turn });
      if (extraProducts.length) {
        const all = products.concat(extraProducts);
        const a = rp.plan(region, norm180(theta), all, defects, pith);
        const b = rp.plan(region, norm180(theta + 90), all, defects, pith);
        const cands = [a, b, rp.repack(region, keep.theta, keep.layers, all, defects, pith), rp.repack(region, turn.theta, turn.layers, all, defects, pith)];
        const best = cands.reduce((m, x) => (x.objective > m.objective + 1e-6 ? x : m));
        opts.push({ key: 'extras', title: 'Add orders from other trees (Excel)', plan: best });
      }
      return opts;
    }

    /** Alternatives for one separated layer (board) with a defect in it. */
    unitOptions(unit, products, extraProducts, defects, pith) {
      const rp = this.planner();
      const opts = [{ key: 'keep', title: 'Re-cut this board around the defect', strip: rp.planStrip(unit.region, unit.theta, unit.layer, products, defects, pith) }];
      if (extraProducts.length) {
        opts.push({ key: 'extras', title: 'Also use orders from other trees (Excel)', strip: rp.planStrip(unit.region, unit.theta, unit.layer, products.concat(extraProducts), defects, pith) });
      }
      return opts;
    }
  }

  LCO.CutPlanner = CutPlanner;
})(window.LCO = window.LCO || {});
