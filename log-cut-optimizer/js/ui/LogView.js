/**
 * SVG drawings of the log.
 *  - pattern view: the whole cross-section in the log frame with every piece
 *  - saw view: the wood currently on the saw, turned the way the sawyer sees it
 *    (lying on the previous cut), with the next blade position
 */
(function (LCO) {
  'use strict';

  const { rot, clipConvex, bbox, rectPoly } = LCO.Geom;
  const { esc } = LCO.Dom;
  const P = pts => pts.map(p => `${p.x.toFixed(1)},${(-p.y).toFixed(1)}`).join(' ');

  function pieceClass(p) {
    const base = p.source === 'extra' ? 'extra' : (p.zone === 'center' ? 'center' : 'side');
    return 'pc ' + base + (p.done ? ' done' : '');
  }

  function label(poly, text, maxFs) {
    if (poly.length < 3) return '';
    const b = bbox(poly), vert = b.h > b.w * 1.15;
    const long = vert ? b.h : b.w, short = vert ? b.w : b.h;
    const fs = Math.min(maxFs || 11, short * 0.62);
    if (fs < 5 || text.length * fs * 0.56 > long - 3) return '';
    const cx = (b.x0 + b.x1) / 2, cy = -(b.y0 + b.y1) / 2;
    return `<text x="${cx.toFixed(1)}" y="${cy.toFixed(1)}" style="font-size:${fs.toFixed(1)}px"${vert ? ` transform="rotate(-90 ${cx.toFixed(1)} ${cy.toFixed(1)})"` : ''}>${esc(text)}</text>`;
  }

  function defectSvg(d, pt, cls) {
    return `<g class="dft ${d.discovered ? 'found' : ''} ${cls || ''}"><circle class="dmar" cx="${pt.x.toFixed(1)}" cy="${(-pt.y).toFixed(1)}" r="${(d.d / 2 + 5).toFixed(1)}"/><circle class="dcore" cx="${pt.x.toFixed(1)}" cy="${(-pt.y).toFixed(1)}" r="${(d.d / 2).toFixed(1)}"><title>${esc(LCO.t(d.type))} Ø${d.d} mm${d.discovered ? ' (' + LCO.t('found while cutting') + ')' : ''}</title></circle></g>`;
  }

  /** Colour class of a cut by its kind. */
  function cutClass(st) {
    if (st.phase === 'A' || st.phase === 'V') return 'c-open';
    if (st.kind === 'h') return 'c-layer';
    if (st.kind === 'r') return 'c-resaw';
    return 'c-split';
  }

  /** All cuts as coloured, numbered lines (done ones grey). */
  function cutLines(steps, done, selNo, D, compact) {
    const one = (st, isDone) => {
      if (!st.line) return '';
      const a = D(st.line[0]), b = D(st.line[1]);
      const dx = b.x - a.x, dy = b.y - a.y, len = Math.hypot(dx, dy) || 1;
      const sel = st.no === selNo;
      const cls = `cut ${isDone ? 'c-done' : cutClass(st)}${sel ? ' sel' : ''}`;
      const lx = a.x - dx / len * 8, ly = a.y - dy / len * 8;
      return `<g class="${cls}" data-no="${st.no}"><line x1="${a.x.toFixed(1)}" y1="${(-a.y).toFixed(1)}" x2="${b.x.toFixed(1)}" y2="${(-b.y).toFixed(1)}"/>`
        + (compact ? '' : `<circle cx="${lx.toFixed(1)}" cy="${(-ly).toFixed(1)}" r="${sel ? 8 : 5.6}"/><text x="${lx.toFixed(1)}" y="${(-ly).toFixed(1)}" style="font-size:${sel ? 9.5 : 6.8}px">${st.no}</text>`) + '</g>';
    };
    // selected cut drawn last so it sits on top
    const list = done.map(st => [st, true]).concat(steps.map(st => [st, false]));
    list.sort((x, y) => (x[0].no === selNo) - (y[0].no === selNo));
    return list.map(([st, d]) => one(st, d)).join('');
  }

  class LogView {
    constructor(svg) {
      this.svg = svg;
      this.inverse = null;
      this.onClick = null;
      svg.addEventListener('click', e => {
        const pc = e.target.closest('[data-pid]');
        if (pc && this.onPieceClick) { this.onPieceClick(pc.dataset.pid); return; }
        const c = e.target.closest('.cut');
        if (c && this.onCutClick) { this.onCutClick(+c.dataset.no); return; }
        if (!this.onClick || !this.inverse) return;
        const pt = svg.createSVGPoint();
        pt.x = e.clientX; pt.y = e.clientY;
        const p = pt.matrixTransform(svg.getScreenCTM().inverse());
        this.onClick(this.inverse({ x: p.x, y: -p.y }), e);
      });
    }

    /** Pattern view as an SVG string (also used for small previews). */
    static pattern(d) {
      const { R, Ro, session, nextStep, compact } = d;
      // drawn turned by the loading angle, so the first cuts are horizontal
      const vr = session.loadTheta || 0, D = q => rot(q, vr);
      const pith = D(d.pith), defects = (d.defects || []).map(x => Object.assign({}, x, D(x)));
      const pad = Ro + (compact ? 4 : 12);
      const circle = new LCO.Region(R).polygon(0, 120);
      let rings = '';
      if (!compact) {
        const far = R + Math.hypot(pith.x, pith.y);
        for (let r = 14; r < far; r += 14) rings += `<circle class="ring" cx="${pith.x}" cy="${-pith.y}" r="${r}"/>`;
      }
      const pieces = session.allPieces().map(p => {
        const poly = clipConvex(rectPoly(p.u0, p.v0, p.u1, p.v1).map(q => D(rot(q, -p.theta))), circle);
        if (poly.length < 3) return '';
        const selSt = d.selStep || nextStep;
        const next = selSt && (selSt.removes === p.id || selSt.removes === p.segId) ? ' next' : '';
        return `<g class="${pieceClass(p)}${next}"><polygon points="${P(poly)}"><title>${esc(p.label)}${p.origin ? ' · ' + esc(p.origin) : ''} · ${LCO.Dom.fmt.eur(p.value)}${p.done ? ' · done' : ''}</title></polygon>${compact ? '' : label(poly, p.label + (p.done ? ' ✓' : ''))}</g>`;
      }).join('');
      let outlines = '';
      if (session.status !== 'draft' && !compact) {
        if (session.block) outlines += `<polygon class="remain" points="${P(session.block.region.polygon(0).map(D))}"/>`;
        for (const u of session.units) outlines += `<polygon class="unit" points="${P(u.region.polygon(0).map(D))}"/>`;
      }
      const steps = d.steps || session.steps();
      const doneSteps = session.done.map(x => x.step);
      const selNo = d.selNo != null ? d.selNo : (nextStep ? nextStep.no : null);
      const cut = d.showCuts === false ? '' : cutLines(steps, doneSteps, selNo, D, compact);
      const dfs = defects.map(x => defectSvg(x, x)).join('');
      return `<svg viewBox="${-pad} ${-pad} ${2 * pad} ${2 * pad}" xmlns="http://www.w3.org/2000/svg">
        <defs><clipPath id="wc${compact ? 'c' : ''}"><circle r="${R}"/></clipPath></defs>
        <circle class="bark" r="${Ro}"/><circle class="wood" r="${R}"/>
        <g clip-path="url(#wc${compact ? 'c' : ''})">${rings}</g>${pieces}${outlines}${cut}${dfs}
        <circle class="pith" cx="${pith.x}" cy="${-pith.y}" r="${compact ? 4 : 3.5}"/></svg>`;
    }

    /** Next cut as a line segment in the log frame. */
    static cutSegment(session, st) {
      const m = session.materialFor(st);
      if (!m) return null;
      const th = m.theta;
      if (st.kind === 'h' || st.kind === 's') {
        const ch = m.region.chord(st.at, th);
        if (!ch) return null;
        return [rot({ x: ch[0] - 8, y: st.at }, -th), rot({ x: ch[1] + 8, y: st.at }, -th)];
      }
      const poly = m.region.polygon(th);
      const band = LCO.Geom.clipHalf(LCO.Geom.clipHalf(poly, 1, 0, st.at + 0.3), -1, 0, -(st.at - 0.3));
      if (band.length < 2) return null;
      const b = bbox(band);
      return [rot({ x: st.at, y: b.y0 - 8 }, -th), rot({ x: st.at, y: b.y1 + 8 }, -th)];
    }

    renderPattern(d) {
      const html = LogView.pattern(d);
      const tmp = document.createElement('div');
      tmp.innerHTML = html;
      const s = tmp.firstElementChild;
      this.svg.setAttribute('viewBox', s.getAttribute('viewBox'));
      this.svg.parentElement.classList.remove('lengthfig');
      this.svg.innerHTML = s.innerHTML;
      const vr = d.session.loadTheta || 0;
      this.inverse = p => rot(p, -vr);
    }

    /**
     * Length view: cross-section thumbnail (click a piece to select it), side
     * view (the selected beam's column) and top view (its layer) along the log,
     * with every cross-cut.
     */
    renderLength(d) {
      const T = LCO.t, { session, pieceId, cutAt } = d;
      const all = session.allPieces();
      const pref = all.slice().sort((a, b) => ((b.cuts || []).length > 1) - ((a.cuts || []).length > 1) || (b.u1 - b.u0) * (b.v1 - b.v0) - (a.u1 - a.u0) * (a.v1 - a.v0));
      const sel = all.find(p => p.id === pieceId) || pref[0];
      this.inverse = null;
      const W = 1000, H = 640;
      if (!sel) { this.svg.setAttribute('viewBox', `0 0 ${W} 200`); this.svg.innerHTML = `<text x="500" y="100" class="empty">${LCO.Dom.esc(T('No pieces in this plan'))}</text>`; return; }
      const R = session.R, Ro = d.Ro, Lg = session.length, vr = session.loadTheta || 0;
      // thumbnail
      const ts = 135 / Ro, tc = { x: 150, y: 175 };
      const TP = q => { const r = rot(q, vr); return `${(tc.x + r.x * ts).toFixed(1)},${(tc.y - r.y * ts).toFixed(1)}`; };
      const circle = new LCO.Region(R).polygon(0, 90);
      const sameCol = p => p.theta === sel.theta && p.u0 < sel.u1 - 0.1 && p.u1 > sel.u0 + 0.1;
      const sameLayer = p => p.layerId === sel.layerId;
      let thumb = `<circle cx="${tc.x}" cy="${tc.y}" r="${(Ro * ts).toFixed(1)}" class="bark"/><circle cx="${tc.x}" cy="${tc.y}" r="${(R * ts).toFixed(1)}" class="wood"/>`;
      for (const p of all) {
        const poly = clipConvex(rectPoly(p.u0, p.v0, p.u1, p.v1).map(q => rot(q, -p.theta)), circle);
        if (poly.length < 3) continue;
        const cls = pieceClass(p) + (p.id === sel.id ? ' picked' : sameCol(p) || sameLayer(p) ? ' related' : '');
        thumb += `<g class="${cls}" data-pid="${p.id}"><polygon points="${poly.map(TP).join(' ')}"><title>${LCO.Dom.esc(p.label)}</title></polygon></g>`;
      }
      thumb += `<text class="vlabel" x="${tc.x}" y="350">${LCO.Dom.esc(T('Cross-section: click a piece'))}</text>`;
      // panels
      const x0 = 330, pw = 650, sx = pw / Lg;
      const panel = (y0, title, list, v0, v1, lo, hi) => {
        const ph = 230, sy = ph / (hi - lo || 1);
        const Y = v => y0 + 30 + (hi - v) * sy;
        let g = `<text class="vlabel" x="${x0}" y="${y0 + 18}" style="text-anchor:start">${LCO.Dom.esc(title)}</text>`;
        g += `<rect class="logside" x="${x0}" y="${Y(hi)}" width="${pw}" height="${(hi - lo) * sy}"/>`;
        for (const p of list) {
          const a = v0(p), b = v1(p), top = Y(b), h = Math.max(2, (b - a) * sy);
          const cls = pieceClass(p) + (p.id === sel.id ? ' picked' : '');
          const cuts = p.cuts && p.cuts.length ? p.cuts : [{ from: 0, to: Lg, len: Lg }];
          for (const c of cuts) {
            const x = x0 + c.from * sx, w = (c.to - c.from) * sx;
            g += `<g class="${cls}" data-pid="${p.id}"><rect x="${x.toFixed(1)}" y="${top.toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}"/>`
              + (h >= 12 && w > 70 ? `<text x="${(x + w / 2).toFixed(1)}" y="${(top + h / 2).toFixed(1)}" style="font-size:${Math.min(17, h * 0.72).toFixed(1)}px">${w > 150 ? p.label + ' · ' : ''}${Math.round(c.len)}</text>` : '') + '</g>';
          }
          for (const c of cuts.slice(0, -1)) g += `<line class="xcut" x1="${(x0 + (c.to + session.kerf / 2) * sx).toFixed(1)}" x2="${(x0 + (c.to + session.kerf / 2) * sx).toFixed(1)}" y1="${(top - 4).toFixed(1)}" y2="${(top + h + 4).toFixed(1)}"/>`;
        }
        if (cutAt != null) g += `<line class="blade" x1="${(x0 + cutAt * sx).toFixed(1)}" x2="${(x0 + cutAt * sx).toFixed(1)}" y1="${y0 + 22}" y2="${y0 + 30 + ph + 6}"/>`;
        for (let m = 0; m <= Lg + 1; m += 1000) g += `<text class="tick" x="${(x0 + m * sx).toFixed(1)}" y="${y0 + 30 + ph + 22}">${m}</text>`;
        return g;
      };
      const col = all.filter(sameCol), lay = all.filter(sameLayer);
      const vR = [Math.min(...col.map(p => p.v0), -R), Math.max(...col.map(p => p.v1), R)];
      const uR = [Math.min(...lay.map(p => p.u0), -R), Math.max(...lay.map(p => p.u1), R)];
      const side = panel(0, T('Side view: beams above and below the selected one'), col, p => p.v0, p => p.v1, vR[0], vR[1]);
      const top = panel(320, T('Top view: the layer of the selected beam'), lay, p => p.u0, p => p.u1, uR[0], uR[1]);
      this.svg.setAttribute('viewBox', `0 0 ${W} ${H}`);
      this.svg.innerHTML = thumb + side + top;
      this.svg.parentElement.classList.add('lengthfig');
    }

    /** Saw view: the material for the next step, as it lies on the saw. */
    renderSaw(d) {
      const { session, step, defects, pith } = d;
      if (step && step.kind === 'x') return this.renderLength({ session, pieceId: step.pieceId, cutAt: step.at, Ro: d.Ro });
      this.svg.parentElement.classList.remove('lengthfig');
      const m = step && session.materialFor(step);
      if (!m) { this.svg.setAttribute('viewBox', '0 0 400 200'); this.svg.innerHTML = `<text x="200" y="100" class="empty">${LCO.t('No cut to show')}</text>`; this.inverse = null; return; }
      const th = m.theta, rr = step.rotation;
      const toS = q => rot(rot(q, th), rr);                 // log -> screen
      const planS = q => rot(q, rr);                        // plan -> screen
      this.inverse = s => rot(rot(s, -rr), -th);
      const poly = m.region.polygon(th).map(planS);
      const b = bbox(poly);
      const bedY = b.y0;
      const pieces = m.pieces.map(p => {
        const pp = clipConvex(rectPoly(p.u0, p.v0, p.u1, p.v1).map(planS), poly);
        if (pp.length < 3) return '';
        const next = step.removes === p.id ? ' next' : '';
        return `<g class="${pieceClass(p)}${next}"><polygon points="${P(pp)}"/>${label(pp, p.label, 14)}</g>`;
      }).join('');
      // the next cut and the following cuts on the same material
      const cutY = at => (step.kind === 'r' ? planS({ x: at, y: 0 }).y : planS({ x: 0, y: at }).y);
      const all = session.steps().filter(s2 => (s2.unitId || 'block') === (step.unitId || 'block') && s2.rotation === step.rotation);
      const x0 = b.x0 - 30, x1 = b.x1 + 30;
      const later = all.filter(s2 => s2.no > step.no).slice(0, 8).map(s2 => `<line class="latercut" x1="${x0}" x2="${x1}" y1="${(-cutY(s2.at)).toFixed(1)}" y2="${(-cutY(s2.at)).toFixed(1)}"/>`).join('');
      const y = cutY(step.at);
      const above = LCO.Geom.clipHalf(poly, 0, -1, -y);
      const dfs = (defects || []).map(x => defectSvg(x, toS(x))).join('');
      const pth = toS(pith);
      // fence against a vertical flat face (block turned 90°, or a layer on edge)
      const span = side => { const ys = poly.filter(q => Math.abs(q.x - (side < 0 ? b.x0 : b.x1)) < 0.6).map(q => q.y); return ys.length > 1 ? Math.max(...ys) - Math.min(...ys) : 0; };
      const fenceSide = step.kind === 'r' || span(-1) > 25 ? -1 : (span(1) > 25 ? 1 : 0);
      const fx = fenceSide < 0 ? b.x0 - 14 : b.x1 + 4;
      const fence = fenceSide ? `<rect class="fence" x="${fx.toFixed(1)}" y="${(-b.y1 - 10).toFixed(1)}" width="10" height="${(b.h + 10).toFixed(1)}"/><text class="note" x="${(fx - 4).toFixed(1)}" y="${(-b.y1 - 16).toFixed(1)}">${LCO.t('fence')}</text>` : '';
      const lab = Math.max(14, Math.min(26, b.w / 14));
      this.svg.setAttribute('viewBox', `${(b.x0 - 50).toFixed(0)} ${(-b.y1 - 60).toFixed(0)} ${(b.w + 100 + lab * 9).toFixed(0)} ${(b.h + 110).toFixed(0)}`);
      this.svg.innerHTML = `
        <rect class="bed" x="${(b.x0 - 40).toFixed(1)}" y="${(-bedY).toFixed(1)}" width="${(b.w + 80).toFixed(1)}" height="14"/>
        <text class="note" x="${(b.x0 - 40).toFixed(1)}" y="${(-bedY + 30).toFixed(1)}">${LCO.t('saw bed')}</text>${fence}
        <polygon class="wood saw" points="${P(poly)}"/>
        ${above.length > 2 ? `<polygon class="takeoff" points="${P(above)}"/>` : ''}
        ${pieces}${later}${dfs}
        ${m.region.contains(pith.x, pith.y) ? `<circle class="pith" cx="${pth.x.toFixed(1)}" cy="${(-pth.y).toFixed(1)}" r="3.5"/>` : ''}
        <line class="blade" x1="${x0 - 10}" x2="${x1}" y1="${(-y).toFixed(1)}" y2="${(-y).toFixed(1)}"/>
        <text class="bladelabel" x="${(x1 + 6).toFixed(1)}" y="${(-y + lab * 0.35).toFixed(1)}" style="font-size:${lab.toFixed(0)}px">${Math.round(y - bedY)} mm</text>
        <line class="dim" x1="${(x1 + lab * 2).toFixed(1)}" x2="${(x1 + lab * 2).toFixed(1)}" y1="${(-bedY).toFixed(1)}" y2="${(-y + lab * 0.8).toFixed(1)}"/>`;
    }
  }

  LogView.cutClass = cutClass;
  LCO.LogView = LogView;
})(window.LCO = window.LCO || {});
