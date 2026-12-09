/**
 * Turns a cutting session into the ordered list of saw cuts.
 *
 * Phase A  top side:     log as loaded, cuts from the top down to the centre block.
 * Phase B  bottom side:  turned 180° so it lies on the face just cut, cuts down to the centre.
 * Phase C  centre rows:  rows of the centre block are split, still lying on the cut face.
 * Phase R  resaw/edge:   each separated layer is turned 90° (flat face against the fence)
 *                        and cut into its pieces.
 *
 * Every step stores the orientation of the wood on the saw, so the saw view can
 * show it exactly as the sawyer sees it, and the blade height above the bed.
 */
(function (LCO) {
  'use strict';

  const { norm360, norm180 } = LCO.Geom;
  const r1 = x => Math.round(x * 10) / 10;

  const prevOrient = (out, s) => (out.length ? out[out.length - 1].orient : (s.done.length ? s.done[s.done.length - 1].step.orient : 0));

  class SawSequence {
    /**
     * Cuts on the block (the main piece on the saw):
     *  1. open the top face (log lies on its round side)
     *  2. turn 90°, first face against the fence: open the side face → 90° corner
     *  3. turn again so the wood lies on the first face, then cut off the
     *     layers one by one (each cut leaves the rest lying on a sawn face)
     */
    static blockSteps(s) {
      const b = s.block;
      if (!b) return [];
      const th = b.theta, k = s.kerf;
      let reg = b.region;
      const vr = reg.vRange(th);
      if (!vr) return [];
      const layers = s.blockLayers().slice().sort((a, c) => c.v1 - a.v1); // top first
      if (!layers.length) return [];
      const steps = [];
      const push = (phase, axis, at, side, removes, rotation) => steps.push({
        id: 'h:' + norm180(th) + ':' + axis + r1(at), kind: 'h', axis, phase, at, side, removes, theta: th,
        rotation, orient: norm360(th + rotation),
      });
      const flat = v => { const c = reg.chord(v, th); return !!c && c[1] - c[0] > 25; };
      let flatTop = flat(vr[1] - 0.3);
      const flatBottom = flat(vr[0] + 0.3);
      const top = layers[0], bottom = layers[layers.length - 1];

      // 1. first face
      if (!flatTop && !flatBottom) {
        push('A', 'v', top.v1 + k / 2, 1, null, 0);
        flatTop = true;
      }
      // 2. side face, square to the first one
      if (b.plan.cornerU != null && !b.cornerDone) push('V', 'u', b.plan.cornerU, -1, null, -90);

      // 3. cut off the layers, lying on a flat face
      if (flatTop) {
        // lying on the top face (turned 180°): cut from the bottom upwards
        if (vr[0] < bottom.v0 - k / 2 - 0.5) push('W', 'v', bottom.v0 - k / 2, -1, null, 180);
        const up = layers.slice().reverse();
        up.forEach((L, i) => {
          const last = i === up.length - 1;
          const topV = (b.plan.cornerU != null && !b.cornerDone) || !flatTop ? L.v1 : L.v1;
          if (!last || vr[1] - topV > k + 0.5) push('W', 'v', L.v1 + k / 2, -1, L.id, 180);
        });
      } else {
        // lying on the bottom face: cut from the top downwards
        if (vr[1] > top.v1 + k / 2 + 0.5) push('W', 'v', top.v1 + k / 2, 1, null, 0);
        layers.forEach((L, i) => {
          const last = i === layers.length - 1;
          if (!last || bottom.v0 - vr[0] > k + 0.5) push('W', 'v', L.v0 - k / 2, 1, L.id, 0);
        });
      }
      return steps;
    }

    /** Pieces of a layer unit grouped by segment (pieces side by side across the layer). */
    static segments(unit) {
      const segs = (unit.layer.segments || []).map(sg => ({ id: sg.id, u0: sg.u0, u1: sg.u1, pieces: unit.pieces.filter(p => p.segId === sg.id) }))
        .filter(sg => sg.pieces.length);
      // pieces without a segment (older plans) form their own segment
      for (const p of unit.pieces) if (!p.segId || !segs.some(sg => sg.id === p.segId)) segs.push({ id: p.id, u0: p.u0, u1: p.u1, pieces: [p], single: true });
      return segs.sort((a, b) => a.u0 - b.u0);
    }

    static unitSteps(s, unit) {
      return unit.kind === 'stack' ? SawSequence.stackSteps(s, unit) : SawSequence.layerSteps(s, unit);
    }

    /** Layer on edge (turned 90°): cuts across the layer separate its segments. */
    static layerSteps(s, unit) {
      const th = unit.theta, k = s.kerf;
      const segs = SawSequence.segments(unit);
      if (!segs.length) return [];
      const poly = unit.region.polygon(th);
      if (poly.length < 3) return [];
      const bb = LCO.Geom.bbox(poly);
      const steps = [];
      const push = (at, seg, left) => steps.push({
        id: unit.id + ':' + r1(at), kind: 'r', phase: 'R', at, side: -1,
        removes: seg ? seg.id : null, removesCount: seg ? seg.pieces.length : 0,
        unitId: unit.id, theta: th, rotation: -90, orient: norm360(th - 90), height: bb.x1 - at,
        layerH: unit.layer.H, layerZone: unit.layer.zone,
        segRegion: seg && seg.pieces.length > 1 ? unit.region.withPlan(-1, 0, -left, th).withPlan(1, 0, at, th) : null,
      });
      let left = bb.x0;
      segs.forEach((sg, i) => {
        if (sg.u0 - left > k + 0.5) { const c = sg.u0 - k / 2; push(c, null, left); left = c; }
        const last = i === segs.length - 1;
        if (!last || bb.x1 - sg.u1 > k + 0.5) { const c = sg.u1 + k / 2; push(c, sg, left); left = c; }
      });
      return steps;
    }

    /** A segment with several pieces, laid flat on the layer face: cuts along it. */
    static stackSteps(s, unit) {
      const th = unit.theta, k = s.kerf;
      const pcs = unit.pieces.slice().sort((a, b) => b.v1 - a.v1);
      if (pcs.length < 1) return [];
      const vr = unit.region.vRange(th);
      if (!vr) return [];
      const steps = [];
      const push = (at, removes) => steps.push({
        id: unit.id + ':' + r1(at), kind: 's', phase: 'S', at, side: 1, removes, unitId: unit.id, theta: th,
        rotation: 0, orient: norm360(th), height: at - vr[0], layerH: unit.layer.H,
      });
      let top = vr[1];
      pcs.forEach((p, i) => {
        if (top - p.v1 > k + 0.5) { top = p.v1 + k / 2; push(top, null); }
        const last = i === pcs.length - 1;
        if (!last || p.v0 - vr[0] > k + 0.5) { top = p.v0 - k / 2; push(top, p.id); }
      });
      return steps;
    }

    /** Region left after a cut. */
    static after(reg, st) {
      const th = st.theta;
      if (st.kind === 'r' || (st.kind === 'h' && st.axis === 'u')) return reg.withPlan(-1, 0, -st.at, th); // keep u >= at
      return st.side > 0 ? reg.withPlan(0, 1, st.at, th) : reg.withPlan(0, -1, -st.at, th);
    }

    /** The cut as a line segment in the log frame (for the drawing). */
    static line(reg, st) {
      const th = st.theta, poly = reg.polygon(th);
      if (poly.length < 3) return null;
      const alongU = st.kind === 'r' || (st.kind === 'h' && st.axis === 'u');
      const band = alongU
        ? LCO.Geom.clipHalf(LCO.Geom.clipHalf(poly, 1, 0, st.at + 0.3), -1, 0, -(st.at - 0.3))
        : LCO.Geom.clipHalf(LCO.Geom.clipHalf(poly, 0, 1, st.at + 0.3), 0, -1, -(st.at - 0.3));
      if (band.length < 2) return null;
      const b = LCO.Geom.bbox(band), rot = LCO.Geom.rot;
      return alongU
        ? [rot({ x: st.at, y: b.y1 }, -th), rot({ x: st.at, y: b.y0 }, -th)]
        : [rot({ x: b.x0, y: st.at }, -th), rot({ x: b.x1, y: st.at }, -th)];
    }

    static build(s) {
      const out = [];
      const addSteps = (list, reg0) => {
        let reg = reg0;
        for (const st of list) {
          const vr = reg.vRange(st.theta) || [st.at, st.at];
          if (st.kind === 'h' && st.axis === 'u') {
            const bb = LCO.Geom.bbox(reg.polygon(st.theta));
            st.height = bb.x1 - st.at;
          } else if (st.kind === 'h' || st.kind === 's') st.height = st.side > 0 ? st.at - vr[0] : vr[1] - st.at;
          st.line = SawSequence.line(reg, st);
          out.push(st);
          reg = SawSequence.after(reg, st);
        }
      };
      if (s.block) addSteps(SawSequence.blockSteps(s), s.block.region);
      const units = s.units.slice();
      if (s.block) {
        const order = [];
        for (const st of out) if (st.removes) order.push(st.removes);
        for (const L of s.blockLayers()) if (!order.includes(L.id)) order.push(L.id);
        for (const id of order) {
          const L = s.block.plan.layers.find(x => x.id === id);
          if (!L) continue;
          units.push({ id: 'u-' + L.id, kind: 'layer', layer: L, theta: s.block.theta, region: s.layerRegion(L), pieces: s.block.plan.pieces.filter(p => p.layerId === L.id), future: true });
        }
      }
      for (const u of units) {
        let reg = u.region;
        for (const st of SawSequence.unitSteps(s, u)) {
          st.line = SawSequence.line(reg, st);
          out.push(st);
          reg = SawSequence.after(reg, st);
          if (st.kind === 'r' && st.removesCount > 1) {
            const pcs = u.pieces.filter(p => p.segId === st.removes);
            const su = { id: 'k-' + st.removes, kind: 'stack', layer: u.layer, theta: u.theta, region: st.segRegion, pieces: pcs, future: true };
            let r2 = su.region;
            for (const s2 of SawSequence.stackSteps(s, su)) { s2.line = SawSequence.line(r2, s2); out.push(s2); r2 = SawSequence.after(r2, s2); }
          }
        }
      }

      // cross-cut to length, at the very end when every beam is on its own
      const doneIds = new Set(s.done.map(d => d.step.id));
      for (const p of s.allPieces()) {
        const cuts = p.cuts || [];
        if (!cuts.length) continue;
        const pos = cuts.slice(0, -1).map(c => c.to + s.kerf / 2);
        const last = cuts[cuts.length - 1];
        // trim the rest only when the beam is cross-cut anyway or the rest is long
        if (s.length - last.to > s.kerf + 5 && (cuts.length > 1 || s.length - last.to >= 300)) pos.push(last.to + s.kerf / 2);
        pos.forEach((at, i) => {
          const id = 'x:' + p.id + ':' + i;
          if (doneIds.has(id)) return;
          out.push({ id, kind: 'x', phase: 'X', at, pieceId: p.id, label: p.label, trim: i >= cuts.length - 1, rotation: 0, orient: prevOrient(out, s), height: null, len: s.length });
        });
      }

      SawSequence.annotate(out, s);
      let prev = s.done.length ? s.done[s.done.length - 1].step : null;
      out.forEach((st, i) => {
        st.no = s.done.length + i + 1;
        if (!prev) st.turn = 'load';
        else {
          const d = norm360(st.orient - prev.orient);
          st.turn = d === 0 ? '' : d === 180 ? '180' : '90';
        }
        st.newPiece = !prev || (prev.unitId || prev.pieceId || 'block') !== (st.unitId || st.pieceId || 'block');
        prev = st;
      });
      return out;
    }

    /** Store what each step produces, so its text can be shown later in any language. */
    static annotate(out, s) {
      const pieces = s.allPieces();
      const count = list => {
        const cnt = {};
        for (const p of list) cnt[p.label] = (cnt[p.label] || 0) + 1;
        return Object.entries(cnt).map(([k, n]) => `${n}× ${k}`).join(', ');
      };
      for (const st of out) {
        if (st.kind === 'h' && st.removes && s.block) {
          const L = s.block.plan.layers.find(x => x.id === st.removes);
          if (L) { st.layerZone = L.zone; st.layerH = L.H; st.what = count(s.block.plan.pieces.filter(x => x.layerId === L.id)); }
        } else if (st.kind === 'r' && st.removes) {
          const list = pieces.filter(p => p.segId === st.removes || p.id === st.removes);
          st.what = list.length > 1 ? count(list) : (list[0] ? list[0].label : '');
          st.segWidth = list[0] ? Math.round(list[0].u1 - list[0].u0) : 0;
        } else if (st.kind === 's' && st.removes) {
          const p = pieces.find(x => x.id === st.removes);
          st.what = p ? p.label : '';
        } else if (st.kind === 'x') {
          const p = pieces.find(x => x.id === st.pieceId);
          st.parts = p && p.cuts ? p.cuts.map(c => Math.round(c.len)).join(' + ') : '';
        }
      }
    }

    /** Short text for a step (uses only the step's own data). */
    static describe(st) {
      const T = LCO.t;
      if (st.kind === 'x') return st.trim
        ? T('Cross-cut {size} at {at} mm, trim the rest', { size: st.label, at: Math.round(st.at) })
        : T('Cross-cut {size} at {at} mm ({parts} mm)', { size: st.label, at: Math.round(st.at), parts: st.parts || '' });
      if (st.kind === 'h') {
        if (st.axis === 'u') return T('Open the side face: 90° corner with the first face');
        if (!st.removes) return st.phase === 'A' ? T('Open the first face, take off the slab') : T('Take off the slab');
        return T(st.layerZone === 'center' ? 'Cut off centre row {h} mm ({what})' : 'Cut off side layer {h} mm ({what})', { h: Math.round(st.layerH || 0), what: st.what || '' });
      }
      if (st.kind === 'r') {
        if (!st.removes) return T('Edge cut, take off the wane or defect');
        if (st.removesCount > 1) return T('Cut off a {w} mm piece for {what} (split next)', { w: st.segWidth, what: st.what });
        return T('Cut off {what}', { what: st.what || '' });
      }
      if (!st.removes) return T('Take off the wane on top');
      return T('Cut off {what}', { what: st.what || '' });
    }

    static turnText(st) {
      const T = LCO.t;
      if (st.turn === 'load') return T('Load the log on the saw as shown.');
      if (st.turn === '180') return T('Turn 180°: the wood now lies on the face you just cut.');
      if (st.turn === '90' && st.kind === 'h' && st.axis === 'u') return T('Turn 90°: first face against the fence, so this cut is square to it.');
      if (st.turn === '90' && st.kind === 'h') return T('Turn 90°: lay the wood on the first face.');
      if (st.turn === '90') {
        if (st.kind === 'r') return T('Turn 90°: stand the layer on edge, flat face against the fence.');
        if (st.kind === 's') return T('Turn 90°: lay the piece flat on its sawn face.');
        return T('Turn 90°: put the flat face against the fence, as shown.');
      }
      return '';
    }

    static phaseName(p) {
      const T = LCO.t;
      return T({ A: 'First face', V: 'Side face (90° corner)', W: 'Cut off the layers', B: 'Bottom side', C: 'Split centre rows', R: 'Resaw and edge', S: 'Split stacked pieces', X: 'Cross-cut to length' }[p] || p);
    }
  }

  LCO.SawSequence = SawSequence;
})(window.LCO = window.LCO || {});
