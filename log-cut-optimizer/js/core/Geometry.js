/**
 * Geometry for log cross-sections.
 *
 * Frames:
 *  - log frame: mm, origin = log centre, y up.
 *  - plan frame (theta): the log turned by theta degrees. Cuts in a plan are
 *    horizontal lines (v = const) or, for resawing, vertical lines (u = const).
 *    p_plan = rot(p_log, theta)
 */
(function (LCO) {
  'use strict';

  const DEG = Math.PI / 180;
  let uidCounter = 0;

  function rot(p, deg) {
    if (!deg) return { x: p.x, y: p.y };
    const a = deg * DEG, c = Math.cos(a), s = Math.sin(a);
    return { x: c * p.x - s * p.y, y: s * p.x + c * p.y };
  }
  const norm360 = d => ((Math.round(d) % 360) + 360) % 360;
  const norm180 = d => ((Math.round(d) % 180) + 180) % 180;

  /** Keep the part of a polygon where a*x + b*y <= d. */
  function clipHalf(poly, a, b, d) {
    const out = [], n = poly.length;
    for (let i = 0; i < n; i++) {
      const P = poly[i], Q = poly[(i + 1) % n];
      const fp = a * P.x + b * P.y - d, fq = a * Q.x + b * Q.y - d;
      if (fp <= 0) out.push(P);
      if ((fp < 0 && fq > 0) || (fp > 0 && fq < 0)) {
        const t = fp / (fp - fq);
        out.push({ x: P.x + t * (Q.x - P.x), y: P.y + t * (Q.y - P.y) });
      }
    }
    return out;
  }

  /** Clip a polygon by a convex counter-clockwise polygon. */
  function clipConvex(poly, convex) {
    let out = poly;
    for (let i = 0; i < convex.length && out.length; i++) {
      const P = convex[i], Q = convex[(i + 1) % convex.length];
      const a = Q.y - P.y, b = -(Q.x - P.x);
      out = clipHalf(out, a, b, a * P.x + b * P.y);
    }
    return out;
  }

  function area(poly) {
    let s = 0;
    for (let i = 0; i < poly.length; i++) {
      const P = poly[i], Q = poly[(i + 1) % poly.length];
      s += P.x * Q.y - Q.x * P.y;
    }
    return Math.abs(s) / 2;
  }

  function bbox(poly) {
    let x0 = Infinity, y0 = Infinity, x1 = -Infinity, y1 = -Infinity;
    for (const p of poly) { x0 = Math.min(x0, p.x); y0 = Math.min(y0, p.y); x1 = Math.max(x1, p.x); y1 = Math.max(y1, p.y); }
    return { x0, y0, x1, y1, w: x1 - x0, h: y1 - y0 };
  }

  const rectPoly = (u0, v0, u1, v1) => [{ x: u0, y: v0 }, { x: u1, y: v0 }, { x: u1, y: v1 }, { x: u0, y: v1 }];

  /** Half-plane n·p <= d in the log frame (one saw cut face). */
  class HalfPlane {
    constructor(nx, ny, d) { this.nx = nx; this.ny = ny; this.d = d; }
    /** Build from a plan-frame constraint a*u + b*v <= d. */
    static fromPlan(a, b, d, theta) {
      const n = rot({ x: a, y: b }, -theta);
      return new HalfPlane(n.x, n.y, d);
    }
    inPlan(theta) {
      const n = rot({ x: this.nx, y: this.ny }, theta);
      return { a: n.x, b: n.y, d: this.d };
    }
    /** Angle of the face normal in the log frame (degrees). */
    get angle() { return Math.atan2(this.ny, this.nx) / DEG; }
    toJSON() { return [this.nx, this.ny, this.d]; }
    static fromJSON(a) { return new HalfPlane(a[0], a[1], a[2]); }
  }

  /** Convex piece of wood: log circle (radius R, under bark) cut by half-planes. */
  class Region {
    constructor(R, halfPlanes) {
      this.R = R;
      this.hps = halfPlanes || [];
      this._coefs = new Map();
    }
    with(hp) { return new Region(this.R, this.hps.concat([hp])); }
    withPlan(a, b, d, theta) { return this.with(HalfPlane.fromPlan(a, b, d, theta)); }

    coefs(theta) {
      const key = Math.round(theta * 1000);
      if (!this._coefs.has(key)) this._coefs.set(key, this.hps.map(h => h.inPlan(theta)));
      return this._coefs.get(key);
    }

    /** Horizontal chord [uLo, uHi] at height v in plan frame theta, or null. */
    chord(v, theta) {
      const s = this.R * this.R - v * v;
      if (s <= 0) return null;
      let lo = -Math.sqrt(s), hi = -lo;
      for (const c of this.coefs(theta)) {
        const rhs = c.d - c.b * v;
        if (Math.abs(c.a) < 1e-9) { if (rhs < -1e-9) return null; }
        else if (c.a > 0) hi = Math.min(hi, rhs / c.a);
        else lo = Math.max(lo, rhs / c.a);
        if (hi - lo <= 1e-9) return null;
      }
      return [lo, hi];
    }

    /** [vMin, vMax] of the region in plan frame theta, or null if empty. */
    vRange(theta) {
      const R = this.R, has = v => this.chord(v, theta) !== null;
      let lo = null, hi = null;
      for (let v = -R + 0.25; v < R; v += 1) if (has(v)) { lo = v; break; }
      if (lo === null) return null;
      for (let v = R - 0.25; v > -R; v -= 1) if (has(v)) { hi = v; break; }
      const refine = (out, inside) => {
        for (let i = 0; i < 25; i++) { const m = (out + inside) / 2; if (has(m)) inside = m; else out = m; }
        return inside;
      };
      return [refine(Math.max(-R, lo - 1), lo), refine(Math.min(R, hi + 1), hi)];
    }

    /** Counter-clockwise outline in plan frame theta. */
    polygon(theta, n) {
      n = n || 144;
      let pts = [];
      for (let i = 0; i < n; i++) {
        const a = (2 * Math.PI * i) / n;
        pts.push({ x: this.R * Math.cos(a), y: this.R * Math.sin(a) });
      }
      for (const c of this.coefs(theta || 0)) pts = clipHalf(pts, c.a, c.b, c.d);
      return pts;
    }

    contains(x, y) {
      if (x * x + y * y > this.R * this.R) return false;
      return this.hps.every(h => h.nx * x + h.ny * y <= h.d + 1e-6);
    }

    area() { return area(this.polygon(0)); }

    toJSON() { return { R: this.R, hps: this.hps.map(h => h.toJSON()) }; }
    static fromJSON(o) { return new Region(o.R, (o.hps || []).map(HalfPlane.fromJSON)); }
  }

  LCO.uid = prefix => (prefix || 'id') + (++uidCounter).toString(36) + Math.random().toString(36).slice(2, 5);
  LCO.Geom = { rot, norm360, norm180, clipHalf, clipConvex, area, bbox, rectPoly, DEG };
  LCO.HalfPlane = HalfPlane;
  LCO.Region = Region;
})(window.LCO = window.LCO || {});
