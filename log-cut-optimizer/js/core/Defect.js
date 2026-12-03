/**
 * Wood defects in the cross-section (log frame, mm).
 * expected = known before cutting; discovered = found during cutting.
 */
(function (LCO) {
  'use strict';

  const TYPES = ['Hole', 'Rot', 'Knot', 'Crack', 'Resin pocket'];

  class Defect {
    constructor(o) {
      this.id = o.id || LCO.uid('d');
      this.x = +o.x || 0;
      this.y = +o.y || 0;
      this.d = Math.max(1, +o.d || 20);
      this.type = TYPES.includes(o.type) ? o.type : 'Knot';
      this.discovered = !!o.discovered;
      this.step = o.step || null;
      this.note = o.note || '';
    }
    toJSON() {
      const { id, x, y, d, type, discovered, step, note } = this;
      return { id, x, y, d, type, discovered, step, note };
    }
  }

  LCO.Defect = Defect;
  LCO.DEFECT_TYPES = TYPES;
})(window.LCO = window.LCO || {});
