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

  class SawSequence {
    static blockSteps(s) {
      const b = s.block;
      if (!b) return [];
      const th = b.theta, k = s.kerf, vr = b.region.vRange(th);
      if (!vr) return [];
      const layers = s.blockLayers();
      if (!layers.length) return [];
      const top = layers.filter(L => L.zone === 'top').sort((a, c) => c.v1 - a.v1);
      const center = layers.filter(L => L.zone === 'center').sort((a, c) => c.v1 - a.v1);
      const bottom = layers.filter(L => L.zone === 'bottom').sort((a, c) => a.v0 - c.v0);
      const steps = [];
      const push = (phase, at, side, removes, rotation) => steps.push({
        id: 'h:' + norm180(th) + ':' + r1(at), kind: 'h', phase, at, side, removes, theta: th,
        rotation, orient: norm360(th + rotation),
      });

      // Lie on a flat face whenever there is one: if only the top is flat,
      // turn first and start with the bottom side.
      const flat = v => { const c = b.region.chord(v, th); return !!c && c[1] - c[0] > 25; };
      const bottomFirst = flat(vr[1] - 0.3) && !flat(vr[0] + 0.3);

      const phaseTop = () => { // rotation 0, from the top down
        let cur = b.region.vRange(th)[1];
        for (const s2 of steps) if (s2.side > 0) cur = Math.min(cur, s2.at);
        for (const L of top) {
          if (cur > L.v1 + k / 2 + 0.5) push('A', L.v1 + k / 2, 1, null, 0);
          cur = L.v0 - k / 2;
          push('A', cur, 1, L.id, 0);
        }
        if (center.length && cur > center[0].v1 + k / 2 + 0.5) push('A', center[0].v1 + k / 2, 1, null, 0);
      };
      const phaseBottom = () => { // rotation 180, from the bottom up
        let cur = vr[0];
        for (const L of bottom) {
          if (cur < L.v0 - k / 2 - 0.5) push('B', L.v0 - k / 2, -1, null, 180);
          cur = L.v1 + k / 2;
          push('B', cur, -1, L.id, 180);
        }
        if (center.length) {
          const cBot = center[center.length - 1].v0;
          if (cur < cBot - k / 2 - 0.5) push('B', cBot - k / 2, -1, null, 180);
        }
      };
      if (bottomFirst) { phaseBottom(); phaseTop(); } else { phaseTop(); phaseBottom(); }

      // C: split the centre rows, lying on the face cut last; one row stays as the last piece
      if (center.length > 1) {
        const lastRot = steps.length ? steps[steps.length - 1].rotation : 0;
        if (lastRot === 180) {
          const up = center.slice().reverse();
          for (let i = 0; i < up.length - 1; i++) push('C', up[i].v1 + k / 2, -1, up[i].id, 180);
        } else {
          for (let i = 0; i < center.length - 1; i++) push('C', center[i].v0 - k / 2, 1, center[i].id, 0);
        }
      }
      if (!center.length && !top.length && !bottom.length) return [];
      return steps;
    }

    static unitSteps(s, unit) {
      const th = unit.theta, k = s.kerf;
      const pcs = unit.pieces.slice().sort((a, b) => a.u0 - b.u0);
      if (!pcs.length) return [];
      const poly = unit.region.polygon(th);
      if (poly.length < 3) return [];
      const bb = LCO.Geom.bbox(poly);
      const steps = [];
      const push = (at, removes) => steps.push({
        id: unit.id + ':' + r1(at), kind: 'r', phase: 'R', at, side: -1, removes, unitId: unit.id, theta: th,
        rotation: -90, orient: norm360(th - 90), height: bb.x1 - at, layerH: unit.layer.H, layerZone: unit.layer.zone,
      });
      let left = bb.x0;
      pcs.forEach((p, i) => {
        if (p.u0 - left > k + 0.5) { left = p.u0 - k / 2; push(left, null); }
        const last = i === pcs.length - 1;
        if (!last || bb.x1 - p.u1 > k + 0.5) { left = p.u1 + k / 2; push(left, p.id); }
      });
      return steps;
    }

    static build(s) {
      const out = [];
      if (s.block) {
        let reg = s.block.region;
        const th = s.block.theta;
        for (const st of SawSequence.blockSteps(s)) {
          const vr = reg.vRange(th) || [st.at, st.at];
          st.height = st.side > 0 ? st.at - vr[0] : vr[1] - st.at;
          out.push(st);
          reg = st.side > 0 ? reg.withPlan(0, 1, st.at, th) : reg.withPlan(0, -1, -st.at, th);
        }
      }
      const units = s.units.slice();
      if (s.block) {
        const order = [];
        for (const st of out) if (st.removes) order.push(st.removes);
        for (const L of s.blockLayers()) if (!order.includes(L.id)) order.push(L.id);
        for (const id of order) {
          const L = s.block.plan.layers.find(x => x.id === id);
          if (!L) continue;
          units.push({ id: 'u-' + L.id, layer: L, theta: s.block.theta, region: s.layerRegion(L), pieces: s.block.plan.pieces.filter(p => p.layerId === L.id), future: true });
        }
      }
      for (const u of units) for (const st of SawSequence.unitSteps(s, u)) out.push(st);

      let prev = s.done.length ? s.done[s.done.length - 1].step : null;
      out.forEach((st, i) => {
        st.no = s.done.length + i + 1;
        if (!prev) st.turn = 'load';
        else {
          const d = norm360(st.orient - prev.orient);
          st.turn = d === 0 ? '' : d === 180 ? '180' : '90';
        }
        st.newPiece = !prev || (prev.unitId || 'block') !== (st.unitId || 'block');
        prev = st;
      });
      return out;
    }

    /** Short human text for a step. */
    static describe(st, s) {
      const pieceLabel = id => {
        const p = s && (s.plannedPieces().find(x => x.id === id) || s.produced.find(x => x.id === id));
        return p ? p.label : 'piece';
      };
      const layer = id => s && s.block && s.block.plan.layers.find(L => L.id === id);
      if (st.kind === 'h') {
        if (!st.removes) return 'Opening cut, take off the slab';
        const L = layer(st.removes);
        if (!L) return 'Cut off layer';
        const cnt = {};
        for (const p of s.block.plan.pieces.filter(x => x.layerId === L.id)) cnt[p.label] = (cnt[p.label] || 0) + 1;
        const what = Object.entries(cnt).map(([k, n]) => `${n}× ${k}`).join(', ');
        return `Cut off ${L.zone === 'center' ? 'centre row' : 'side layer'} ${Math.round(L.H)} mm (${what})`;
      }
      return st.removes ? `Cut off ${pieceLabel(st.removes)}` : 'Edge cut, take off the wane or defect';
    }

    static turnText(st) {
      if (st.turn === 'load') return 'Load the log on the saw as shown.';
      if (st.turn === '180') return 'Turn 180°: the wood now lies on the face you just cut.';
      if (st.turn === '90') return st.kind === 'r'
        ? 'Turn 90°: stand the layer on edge, flat face against the fence.'
        : 'Turn 90°: put the flat face against the fence, as shown.';
      return '';
    }

    static phaseName(p) {
      return { A: 'Top side', B: 'Bottom side', C: 'Split centre rows', R: 'Resaw and edge' }[p] || p;
    }
  }

  LCO.SawSequence = SawSequence;
})(window.LCO = window.LCO || {});
