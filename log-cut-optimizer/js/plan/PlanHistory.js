/**
 * Plan versions (why and when the plan changed) and the sawyer's feedback log.
 */
(function (LCO) {
  'use strict';

  class PlanHistory {
    constructor() {
      this.versions = [];
      this.feedback = [];
    }

    get current() { return this.versions[this.versions.length - 1] || null; }

    add(reason, note, session, inputs) {
      const sum = session.summary();
      const prev = this.current;
      const v = {
        n: this.versions.length + 1,
        time: new Date().toISOString(),
        reason, note: note || '',
        value: sum.value, volume: sum.volume, yield: sum.yield,
        delta: prev ? sum.value - prev.value : 0,
        stepsDone: session.done.length,
        snapshot: session.toJSON(),
        inputs: inputs || null,
      };
      this.versions.push(v);
      return v;
    }

    get(n) { return this.versions.find(v => v.n === n) || null; }

    log(kind, text, extra) {
      const e = Object.assign({ time: new Date().toISOString(), kind, text, version: this.current ? this.current.n : null }, extra || {});
      this.feedback.push(e);
      return e;
    }

    toJSON() {
      return {
        versions: this.versions.map(v => Object.assign({}, v, { snapshot: undefined, inputs: undefined })),
        feedback: this.feedback,
      };
    }
  }

  LCO.PlanHistory = PlanHistory;
})(window.LCO = window.LCO || {});
