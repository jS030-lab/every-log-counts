/**
 * State of one log while it is being cut.
 *
 *  block    – the main piece still on the saw (Region + plan in orientation theta)
 *  units    – layers already sawn off the block, waiting to be resawn/edged
 *  produced – finished pieces
 *  done     – executed steps with the sawyer's feedback
 *
 * The remaining steps are always derived from this state (SawSequence),
 * so a new plan for the block or a board immediately gives new steps.
 */
(function (LCO) {
  'use strict';

  const clone = o => JSON.parse(JSON.stringify(o));

  class CuttingSession {
    constructor(o) {
      this.R = o.R;
      this.length = o.length;
      this.kerf = o.kerf;
      this.pith = o.pith || null;
      this.status = o.status || 'draft'; // draft | cutting | finished
      this.block = o.block || null;       // { region, theta, plan }
      this.units = o.units || [];         // { id, layer, theta, region, pieces }
      this.produced = o.produced || [];
      this.done = o.done || [];           // { step, result, note, time, version }
      this.discovered = o.discovered || []; // Defect json found during cutting
      this.loadTheta = o.loadTheta || 0;    // angle the log is turned before loading
    }

    static fromPlan(plan, settings, log) {
      const s = new CuttingSession({
        R: log.d / 2, length: +settings.length, kerf: +settings.kerf, pith: { x: +log.pithX || 0, y: +log.pithY || 0 },
      });
      s.block = { region: new LCO.Region(log.d / 2), theta: plan.theta, plan };
      s.loadTheta = plan.theta;
      s.normalize();
      return s;
    }

    // ---------- queries ----------

    blockLayers() { return this.block ? this.block.plan.layers.filter(L => !L.removed) : []; }

    blockPieces() {
      if (!this.block) return [];
      const live = new Set(this.blockLayers().map(L => L.id));
      return this.block.plan.pieces.filter(p => live.has(p.layerId));
    }

    plannedPieces() { return this.units.flatMap(u => u.pieces).concat(this.blockPieces()); }
    allPieces() { return this.produced.map(p => Object.assign({ done: true }, p)).concat(this.plannedPieces()); }

    summary() {
      const all = this.allPieces();
      const sum = (a, k) => a.reduce((s, x) => s + x[k], 0);
      const logVol = Math.PI * this.R * this.R * this.length / 1e9;
      return {
        value: sum(all, 'value'), volume: sum(all, 'volume'), pieces: all.length,
        beams: all.reduce((a, p) => a + Math.max(1, (p.cuts || []).length), 0),
        producedValue: sum(this.produced, 'value'), producedCount: this.produced.length,
        logVolume: logVol, yield: logVol ? sum(all, 'volume') / logVol : 0,
      };
    }

    steps() { return LCO.SawSequence.build(this); }

    /** Which material a log-frame point lies in. */
    locate(x, y) {
      if (this.block && this.block.region.contains(x, y)) return { kind: 'block' };
      for (const u of this.units) if (u.region.contains(x, y)) return { kind: 'unit', unit: u };
      return null;
    }

    /** Material and orientation on the saw for a step (for the saw view). */
    materialFor(step) {
      if (!step) return null;
      if (step.kind === 'h') return { region: this.block.region, theta: this.block.theta, pieces: this.blockPieces() };
      const u = this.units.find(x => x.id === step.unitId);
      if (u) return { region: u.region, theta: u.theta, pieces: u.pieces };
      const L = this.block && this.block.plan.layers.find(x => 'u-' + x.id === step.unitId);
      if (!L) return null;
      return { region: this.layerRegion(L), theta: this.block.theta, pieces: this.block.plan.pieces.filter(p => p.layerId === L.id) };
    }

    /** Region a block layer will have once it is sawn off. */
    layerRegion(L) {
      const k = this.kerf / 2, th = this.block.theta;
      return this.block.region.withPlan(0, -1, -(L.v0 - k), th).withPlan(0, 1, L.v1 + k, th);
    }

    // ---------- actions ----------

    execute(step, feedback) {
      if (step.kind === 'x') {
        // cross-cut to length: nothing changes in the cross-section
      } else if (step.kind === 'h' && step.axis === 'u') {
        this.block.region = this.block.region.withPlan(-1, 0, -step.at, this.block.theta);
        this.block.cornerDone = true;
      } else if (step.kind === 'h') {
        const b = this.block, th = b.theta, c = step.at;
        let keep, removed;
        if (step.side > 0) { keep = b.region.withPlan(0, 1, c, th); removed = b.region.withPlan(0, -1, -c, th); }
        else { keep = b.region.withPlan(0, -1, -c, th); removed = b.region.withPlan(0, 1, c, th); }
        b.region = keep;
        if (step.removes) {
          const L = b.plan.layers.find(x => x.id === step.removes);
          if (L) { L.removed = true; this.units.push(this._unit(L, removed, th)); }
        }
      } else if (step.kind === 'r') {
        const u = this.units.find(x => x.id === step.unitId);
        if (u) {
          const th = u.theta, c = step.at;
          const removed = u.region.withPlan(1, 0, c, th);
          u.region = u.region.withPlan(-1, 0, -c, th);
          if (step.removes) {
            const pcs = u.pieces.filter(p => p.segId === step.removes || p.id === step.removes);
            u.pieces = u.pieces.filter(p => !pcs.includes(p));
            if (u.layer.segments) u.layer.segments = u.layer.segments.filter(sg => sg.id !== step.removes);
            if (pcs.length === 1) this.produced.push(Object.assign({}, pcs[0], { stepNo: this.done.length + 1 }));
            else if (pcs.length > 1) this.units.unshift({ id: 'k-' + step.removes, kind: 'stack', layer: clone(u.layer), theta: th, region: removed, pieces: pcs });
          }
        }
      } else {
        const u = this.units.find(x => x.id === step.unitId);
        if (u) {
          u.region = u.region.withPlan(0, 1, step.at, u.theta);
          if (step.removes) {
            const p = u.pieces.find(x => x.id === step.removes);
            if (p) { u.pieces = u.pieces.filter(x => x !== p); this.produced.push(Object.assign({}, p, { stepNo: this.done.length + 1 })); }
          }
        }
      }
      this.done.push(Object.assign({ step: clone(step), time: new Date().toISOString() }, feedback || {}));
      this.normalize();
      if (!this.block && !this.units.length && !this.steps().length) this.status = 'finished';
    }

    _unit(L, region, theta) {
      return { id: 'u-' + L.id, kind: 'layer', layer: clone(L), theta, region, pieces: this.block.plan.pieces.filter(p => p.layerId === L.id) };
    }

    /** Turn finished material into pieces or units once no cut is needed any more. */
    normalize() {
      if (this.block) {
        if (!LCO.SawSequence.blockSteps(this).length) {
          for (const L of this.blockLayers()) { L.removed = true; this.units.push(this._unit(L, this.block.region, this.block.theta)); }
          this.block = null;
        }
      }
      for (let guard = 0; guard < 50; guard++) {
        const u = this.units.find(x => !LCO.SawSequence.unitSteps(this, x).length);
        if (!u) break;
        this.units = this.units.filter(x => x !== u);
        if (u.kind === 'stack') { for (const p of u.pieces) this.produced.push(Object.assign({}, p, { stepNo: this.done.length })); continue; }
        // a layer that needs no more cuts across: its last segment may still need splitting
        for (const sg of LCO.SawSequence.segments(u)) {
          if (sg.pieces.length === 1) this.produced.push(Object.assign({}, sg.pieces[0], { stepNo: this.done.length }));
          else this.units.unshift({ id: 'k-' + sg.id, kind: 'stack', layer: clone(u.layer), theta: u.theta, region: u.region, pieces: sg.pieces });
        }
      }
    }

    replaceBlockPlan(plan) {
      this.block.theta = plan.theta;
      this.block.plan = plan;
      if (plan.cornerU == null) this.block.cornerDone = true;
      this.normalize();
    }

    replaceUnitPieces(unitId, strip) {
      const u = this.units.find(x => x.id === unitId);
      if (!u) return;
      u.pieces = strip.pieces;
      u.layer = Object.assign(u.layer, { segments: strip.layer.segments || [] });
      u.kind = 'layer';
      this.normalize();
    }

    // ---------- persistence ----------

    toJSON() {
      return {
        R: this.R, length: this.length, kerf: this.kerf, pith: this.pith, status: this.status, loadTheta: this.loadTheta,
        block: this.block ? { region: this.block.region.toJSON(), theta: this.block.theta, plan: this.block.plan, cornerDone: !!this.block.cornerDone } : null,
        units: this.units.map(u => ({ id: u.id, kind: u.kind, layer: u.layer, theta: u.theta, region: u.region.toJSON(), pieces: u.pieces })),
        produced: this.produced, done: this.done, discovered: this.discovered,
      };
    }

    static fromJSON(j) {
      const o = clone(j);
      if (o.block) o.block.region = LCO.Region.fromJSON(o.block.region);
      o.units = (o.units || []).map(u => Object.assign(u, { kind: u.kind || 'layer', region: LCO.Region.fromJSON(u.region) }));
      return new CuttingSession(o);
    }

    clone() { return CuttingSession.fromJSON(this.toJSON()); }
  }

  LCO.CuttingSession = CuttingSession;
})(window.LCO = window.LCO || {});
