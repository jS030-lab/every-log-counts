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
    return `<g class="dft ${d.discovered ? 'found' : ''} ${cls || ''}"><circle class="dmar" cx="${pt.x.toFixed(1)}" cy="${(-pt.y).toFixed(1)}" r="${(d.d / 2 + 5).toFixed(1)}"/><circle class="dcore" cx="${pt.x.toFixed(1)}" cy="${(-pt.y).toFixed(1)}" r="${(d.d / 2).toFixed(1)}"><title>${esc(d.type)} Ø${d.d} mm${d.discovered ? ' (found while cutting)' : ''}</title></circle></g>`;
  }

  class LogView {
    constructor(svg) {
      this.svg = svg;
      this.inverse = null;
      this.onClick = null;
      svg.addEventListener('click', e => {
        if (!this.onClick || !this.inverse) return;
        const pt = svg.createSVGPoint();
        pt.x = e.clientX; pt.y = e.clientY;
        const p = pt.matrixTransform(svg.getScreenCTM().inverse());
        this.onClick(this.inverse({ x: p.x, y: -p.y }), e);
      });
    }

    /** Pattern view as an SVG string (also used for small previews). */
    static pattern(d) {
      const { R, Ro, pith, session, defects, nextStep, compact } = d;
      const pad = Ro + (compact ? 4 : 12);
      const circle = new LCO.Region(R).polygon(0, 120);
      let rings = '';
      if (!compact) {
        const far = R + Math.hypot(pith.x, pith.y);
        for (let r = 14; r < far; r += 14) rings += `<circle class="ring" cx="${pith.x}" cy="${-pith.y}" r="${r}"/>`;
      }
      const pieces = session.allPieces().map(p => {
        const poly = clipConvex(rectPoly(p.u0, p.v0, p.u1, p.v1).map(q => rot(q, -p.theta)), circle);
        if (poly.length < 3) return '';
        const next = nextStep && nextStep.removes === p.id ? ' next' : '';
        return `<g class="${pieceClass(p)}${next}"><polygon points="${P(poly)}"><title>${esc(p.label)}${p.origin ? ' · ' + esc(p.origin) : ''} · ${LCO.Dom.fmt.eur(p.value)}${p.done ? ' · done' : ''}</title></polygon>${compact ? '' : label(poly, p.label + (p.done ? ' ✓' : ''))}</g>`;
      }).join('');
      let outlines = '';
      if (session.status !== 'draft' && !compact) {
        if (session.block) outlines += `<polygon class="remain" points="${P(session.block.region.polygon(0))}"/>`;
        for (const u of session.units) outlines += `<polygon class="unit" points="${P(u.region.polygon(0))}"/>`;
      }
      let cut = '';
      if (nextStep && !compact) {
        const seg = LogView.cutSegment(session, nextStep);
        if (seg) cut = `<line class="cutline" x1="${seg[0].x.toFixed(1)}" y1="${(-seg[0].y).toFixed(1)}" x2="${seg[1].x.toFixed(1)}" y2="${(-seg[1].y).toFixed(1)}"/>`;
      }
      const dfs = (defects || []).map(x => defectSvg(x, x)).join('');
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
      if (st.kind === 'h') {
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
      this.svg.innerHTML = s.innerHTML;
      this.inverse = p => p;
    }

    /** Saw view: the material for the next step, as it lies on the saw. */
    renderSaw(d) {
      const { session, step, defects, pith } = d;
      const m = step && session.materialFor(step);
      if (!m) { this.svg.setAttribute('viewBox', '0 0 400 200'); this.svg.innerHTML = '<text x="200" y="100" class="empty">No cut to show</text>'; this.inverse = null; return; }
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
      const cutY = at => (step.kind === 'h' ? planS({ x: 0, y: at }).y : planS({ x: at, y: 0 }).y);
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
      const fence = fenceSide ? `<rect class="fence" x="${fx.toFixed(1)}" y="${(-b.y1 - 10).toFixed(1)}" width="10" height="${(b.h + 10).toFixed(1)}"/><text class="note" x="${(fx - 4).toFixed(1)}" y="${(-b.y1 - 16).toFixed(1)}">fence</text>` : '';
      const lab = Math.max(14, Math.min(26, b.w / 14));
      this.svg.setAttribute('viewBox', `${(b.x0 - 50).toFixed(0)} ${(-b.y1 - 60).toFixed(0)} ${(b.w + 100 + lab * 9).toFixed(0)} ${(b.h + 110).toFixed(0)}`);
      this.svg.innerHTML = `
        <rect class="bed" x="${(b.x0 - 40).toFixed(1)}" y="${(-bedY).toFixed(1)}" width="${(b.w + 80).toFixed(1)}" height="14"/>
        <text class="note" x="${(b.x0 - 40).toFixed(1)}" y="${(-bedY + 30).toFixed(1)}">saw bed</text>${fence}
        <polygon class="wood saw" points="${P(poly)}"/>
        ${above.length > 2 ? `<polygon class="takeoff" points="${P(above)}"/>` : ''}
        ${pieces}${later}${dfs}
        ${m.region.contains(pith.x, pith.y) ? `<circle class="pith" cx="${pth.x.toFixed(1)}" cy="${(-pth.y).toFixed(1)}" r="3.5"/>` : ''}
        <line class="blade" x1="${x0 - 10}" x2="${x1}" y1="${(-y).toFixed(1)}" y2="${(-y).toFixed(1)}"/>
        <text class="bladelabel" x="${(x1 + 6).toFixed(1)}" y="${(-y + lab * 0.35).toFixed(1)}" style="font-size:${lab.toFixed(0)}px">${Math.round(y - bedY)} mm</text>
        <line class="dim" x1="${(x1 + lab * 2).toFixed(1)}" x2="${(x1 + lab * 2).toFixed(1)}" y1="${(-bedY).toFixed(1)}" y2="${(-y + lab * 0.8).toFixed(1)}"/>`;
    }
  }

  LCO.LogView = LogView;
})(window.LCO = window.LCO || {});
