/**
 * Products (beam/board sizes), the price matrix and extra orders from other trees.
 * Value of a piece = price (€/m³) × thickness × width × log length.
 */
(function (LCO) {
  'use strict';

  const ZONES = ['center', 'side', 'any'];

  class Product {
    constructor(o) {
      let t = +o.t || 0, w = +o.w || 0;
      if (t > w) [t, w] = [w, t];
      this.id = o.id || LCO.uid('p');
      this.t = t;
      this.w = w;
      this.price = +o.price || 0;
      this.zone = ZONES.includes(o.zone) ? o.zone : 'any';
      this.maxQty = (o.maxQty === '' || o.maxQty == null || isNaN(+o.maxQty)) ? null : Math.max(0, Math.floor(+o.maxQty));
      this.enabled = o.enabled !== false;
      this.source = o.source || 'matrix';
      this.origin = o.origin || '';
    }
    get label() { return `${this.t}×${this.w}`; }
    get valid() { return this.t > 0 && this.w > 0; }
    volume(lengthMm) { return this.t * this.w * lengthMm / 1e9; }
    value(lengthMm) { return this.price * this.volume(lengthMm); }
    toJSON() {
      const { id, t, w, price, zone, maxQty, enabled, source, origin } = this;
      return { id, t, w, price, zone, maxQty, enabled, source, origin };
    }
  }

  class PriceMatrix {
    constructor(products) {
      this.products = (products || []).map(p => (p instanceof Product ? p : new Product(p)));
    }

    /**
     * Sizes from the interview use case. Prices are placeholders:
     * replace them with your own price matrix (Preismatrix).
     */
    static defaults() {
      return new PriceMatrix([
        { t: 80, w: 100, price: 520, zone: 'center' },
        { t: 45, w: 100, price: 480, zone: 'center' },
        { t: 32, w: 100, price: 460, zone: 'center' },
        { t: 18, w: 80, price: 380, zone: 'any' },
        { t: 25, w: 100, price: 420, zone: 'side' },
        { t: 23, w: 100, price: 410, zone: 'side' },
        { t: 18, w: 100, price: 390, zone: 'side' },
      ]);
    }

    active() { return this.products.filter(p => p.enabled && p.valid && p.price > 0); }
    find(t, w) {
      const [a, b] = t <= w ? [t, w] : [w, t];
      return this.products.find(p => p.t === a && p.w === b) || null;
    }
    add(o) { const p = new Product(o); this.products.push(p); return p; }
    remove(id) { this.products = this.products.filter(p => p.id !== id); }
    get(id) { return this.products.find(p => p.id === id) || null; }

    toJSON() { return this.products.map(p => p.toJSON()); }
    static fromJSON(a) { return new PriceMatrix(a || []); }

    /** Build from imported table rows (Excel/CSV). */
    static fromRows(rows) {
      const T = LCO.TableImport;
      const list = [];
      for (const r of rows) {
        const dims = T.dims(r);
        if (!dims) continue;
        list.push({
          t: dims[0], w: dims[1],
          price: T.num(T.pick(r, T.COLS.price)) || 0,
          zone: String(T.pick(r, T.COLS.zone) || 'any').toLowerCase().trim(),
          maxQty: T.pick(r, T.COLS.qty),
        });
      }
      return new PriceMatrix(list);
    }
  }

  /** Orders planned for other trees that may be cut from this log instead. */
  class ExtraOrders {
    constructor(rows) {
      this.rows = (rows || []).map(r => Object.assign({ id: LCO.uid('x'), use: true }, r));
    }
    static fromRows(rows, matrix, fallbackPrice) {
      const T = LCO.TableImport;
      const out = [];
      rows.forEach((r, i) => {
        const dims = T.dims(r);
        if (!dims) return;
        const known = matrix && matrix.find(dims[0], dims[1]);
        const price = T.num(T.pick(r, T.COLS.price)) || (known ? known.price : fallbackPrice || 400);
        out.push({
          order: String(T.pick(r, T.COLS.order) || `#${i + 1}`),
          tree: String(T.pick(r, T.COLS.tree) || ''),
          t: Math.min(dims[0], dims[1]), w: Math.max(dims[0], dims[1]),
          qty: Math.max(1, Math.floor(T.num(T.pick(r, T.COLS.qty)) || 1)),
          price,
        });
      });
      return new ExtraOrders(out);
    }
    /** Products with limited quantity, usable anywhere in the log. */
    products() {
      return this.rows.filter(r => r.use && r.qty > 0).map(r => new Product({
        id: 'x-' + r.id, t: r.t, w: r.w, price: r.price, zone: 'any', maxQty: r.qty,
        source: 'extra', origin: [r.order, r.tree].filter(Boolean).join(' · '),
      }));
    }
    toJSON() { return this.rows; }
    static fromJSON(a) { return new ExtraOrders(a || []); }
  }

  LCO.Product = Product;
  LCO.PriceMatrix = PriceMatrix;
  LCO.ExtraOrders = ExtraOrders;
  LCO.ZONES = ZONES;
})(window.LCO = window.LCO || {});
