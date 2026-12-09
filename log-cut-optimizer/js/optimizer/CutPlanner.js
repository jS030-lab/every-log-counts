/**
 * Top-level planning service used by the app. It configures the
 * PatternOptimizer from the user's settings, chooses which orientations are
 * allowed, and builds the alternatives offered after a defect.
 */
(function (LCO) {
  'use strict';

  class CutPlanner {
    /** settings: kerf, waneSide %, waneCenter %, margin, length, mode, maxCenterRows, keepPith, allowRotate, resolution */
    constructor(settings) {
      this.settings = settings;
      this.lengths = new LCO.LengthPlanner(+settings.length, +settings.kerf);
    }

    /** Cross-section sizes from order lines; lines already cut (produced) are taken off. */
    sections(lines, session) {
      const used = new Map();
      if (session) for (const p of session.produced) for (const c of p.cuts || []) used.set(c.lineId, (used.get(c.lineId) || 0) + 1);
      return this.lengths.sections(lines, used);
    }

    optimizer() {
      const s = this.settings;
      return new LCO.PatternOptimizer({
        // every piece must be a full rectangle inside the wood: no wane (bark edge) allowed
        kerf: +s.kerf, waneSide: 0, waneCenter: 0,
        margin: +s.margin || 0, length: +s.length, mode: s.mode, maxCenterRows: +s.maxCenterRows || 1,
        keepPith: !!s.keepPith, resolution: +s.resolution || 2,
      });
    }

    /**
     * Loading angles for a round log. Turning only helps when there are defects
     * (a clean round log is the same from every side). Angles are between
     * -75° and +90° so the turn instruction is never more than a quarter turn.
     */
    logThetas(defects) {
      if (!defects.length || this.settings.allowRotate === false) return [0];
      const out = [];
      for (let a = -75; a <= 90; a += 15) out.push(a);
      return out;
    }

    /** A block with flat faces can only be cut parallel or square to them. */
    blockThetas(theta) { return [theta, theta + 90 > 90 ? theta - 90 : theta + 90]; }

    /** Whole log: the first two cuts open a 90° corner (top face, then side face). */
    bestForLog(region, products, defects, pith) {
      return this.optimizer().best(region, this.logThetas(defects), products, defects, pith, { corner: true });
    }

    bestForBlock(region, theta, products, defects, pith) {
      return this.optimizer().best(region, this.blockThetas(theta), products, defects, pith);
    }

    /** Products with their ordered quantity reduced by what is already used. */
    static remaining(products, used) {
      return products.map(p => (p.maxQty == null ? p : Object.assign(Object.create(Object.getPrototypeOf(p)), p, { maxQty: p.maxQty - (used.get(p.id) || 0) })))
        .filter(p => p.maxQty == null || p.maxQty > 0);
    }

    static count(pieces, into) {
      const m = into || new Map();
      for (const p of pieces) m.set(p.productId, (m.get(p.productId) || 0) + 1);
      return m;
    }

    /**
     * Recalculate everything that is not cut yet: the block on the saw (in
     * orientation theta) and every sawn-off layer still to be resawn, using
     * the order quantities that are still open. Works on the given session.
     */
    replanRemaining(s, theta, products, defects, pith) {
      const opt = this.optimizer();
      const used = CutPlanner.count(s.produced);
      if (s.block) {
        const plan = opt.solve(s.block.region, theta, CutPlanner.remaining(products, used), defects, pith);
        s.replaceBlockPlan(plan);
        CutPlanner.count(plan.pieces, used);
      }
      for (const u of s.units.slice()) {
        const strip = opt.planLayer(u.region, u.theta, u.layer, CutPlanner.remaining(products, used), defects, pith);
        s.replaceUnitPieces(u.id, strip);
        CutPlanner.count(strip.pieces, used);
      }
      return s;
    }

    /**
     * Alternatives after a confirmed defect. Each one recalculates the whole
     * remaining process from this point:
     *  keep   – block in the same orientation
     *  turn   – block turned 90°, new cut orientation
     *  extras – best orientation, also using orders planned for other trees
     */
    /**
     * lines / extraLines: order lines (with lengths). Each option replans the
     * whole remaining process and then assigns the ordered lengths.
     */
    remainingOptions(session, lines, extraLines, defects, pith) {
      const opts = [];
      const make = (key, title, theta, ls) => {
        const c = session.clone();
        this.replanRemaining(c, theta, this.sections(ls, c), defects, pith);
        this.lengths.assign(c, ls);
        return { key, title, session: c, value: c.summary().value };
      };
      if (session.block) {
        const [a, b] = this.blockThetas(session.block.theta);
        opts.push(make('keep', 'Same orientation, everything recalculated', a, lines));
        opts.push(make('turn', 'Turn the block 90°, new cut orientation', b, lines));
        if (extraLines.length) {
          const all = lines.concat(extraLines);
          const x = make('extras', 'Add orders from other trees (Excel)', a, all), y = make('extras', 'Add orders from other trees (Excel)', b, all);
          opts.push(y.value > x.value + 1e-6 ? y : x);
        }
      } else {
        opts.push(make('keep', 'Recalculate all remaining layers', 0, lines));
        if (extraLines.length) opts.push(make('extras', 'Also use orders from other trees (Excel)', 0, lines.concat(extraLines)));
      }
      return opts;
    }
  }

  LCO.CutPlanner = CutPlanner;
})(window.LCO = window.LCO || {});
