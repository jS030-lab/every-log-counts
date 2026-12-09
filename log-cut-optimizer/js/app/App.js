/**
 * Application controller: holds the state, runs the optimizer and connects
 * the panels. Workflow: draft plan → user reviews/refreshes → approve →
 * cut step by step with feedback → on a confirmed defect the remaining wood
 * is replanned → every change becomes a plan version in the history.
 */
(function (LCO) {
  'use strict';

  const { fmt, qs } = LCO.Dom;
  const T = (x, v) => LCO.t(x, v);

  const SAMPLE_LOG = {
    log: { d: 350, bark: 15, length: 4100, pithX: 8, pithY: -6 },
    expected: [],
  };

  const SAMPLE_EXTRAS = [
    { Order: 'A-104', Tree: 'Tree B-17', Thickness: 60, Width: 60, Qty: 2, 'Price €/m³': 560 },
    { Order: 'A-105', Tree: 'Tree B-17', Thickness: 40, Width: 60, Qty: 4, 'Price €/m³': 540 },
    { Order: 'A-112', Tree: 'Tree K-03', Thickness: 100, Width: 100, Qty: 1, 'Price €/m³': 600 },
    { Order: 'A-118', Tree: 'Tree K-03', Thickness: 30, Width: 50, Qty: 6, 'Price €/m³': 500 },
  ];

  class App {
    constructor() {
      this.state = {
        log: Object.assign({}, SAMPLE_LOG.log),
        expected: SAMPLE_LOG.expected.map(d => new LCO.Defect(d)),
        settings: { kerf: 4, waneSide: 0, waneCenter: 0, margin: 2, maxCenterRows: 2, keepPith: true, mode: 'value', allowRotate: true, resolution: 2 },
        matrix: LCO.PriceMatrix.defaults(),
        extras: new LCO.ExtraOrders([]),
        useExtras: false,
        sampleN: 0,
      };
      this.session = null;
      this.history = new LCO.PlanHistory();
      this.view = 'pattern';
      this.placing = false;
      this.outdated = false;
      this.preview = null;

      LCO.I18n.setLang(LCO.I18n.lang);
      this.applyStaticText();
      qs('.lang').addEventListener('click', e => {
        const b = e.target.closest('[data-lang]');
        if (!b) return;
        LCO.I18n.setLang(b.dataset.lang);
        this.applyStaticText();
        this.render(true);
      });
      this.logView = new LCO.LogView(qs('#svg'));
      this.logView.onClick = (pt, e) => this.onDrawingClick(pt, e);
      this.logView.onCutClick = no => { if (!this.placing) this.selectStep(no); };
      this.logView.onPieceClick = id => { this.selPiece = id; this.renderDynamic(); };
      this.selPiece = null;
      qs('#lenedit').addEventListener('input', e => {
        const el = e.target, p = this.state.matrix.get(el.dataset.lp);
        if (!p) return;
        if (el.dataset.f === 'len') p.len = parseFloat(el.value) > 0 ? parseFloat(el.value) : null;
        if (el.dataset.f === 'qty') p.maxQty = el.value === '' ? null : Math.max(0, parseInt(el.value, 10) || 0);
        this.changed(false, true);
      });
      qs('#lenedit').addEventListener('click', e => {
        const b = e.target.closest('[data-act=addlen]');
        if (!b) return;
        const base = this.state.matrix.get(b.dataset.lp);
        this.state.matrix.add({ t: base.t, w: base.w, price: base.price, zone: base.zone, maxQty: 1, len: Math.round(this.state.log.length / 2) });
        this.changed(true);
      });
      this.sel = null;
      this._sb = new Map();
      document.addEventListener('keydown', e => {
        if (document.querySelector('.modal-wrap') || /INPUT|SELECT|TEXTAREA/.test((e.target.tagName || ''))) return;
        if (e.key === 'ArrowRight') { this.selectStep(this.selNo() + 1); e.preventDefault(); }
        if (e.key === 'ArrowLeft') { this.selectStep(this.selNo() - 1); e.preventDefault(); }
      });
      this.inputs = new LCO.InputPanel(qs('#inputs'), this);
      this.products = new LCO.ProductPanel(qs('#products'), this);
      this.plan = new LCO.PlanPanel(qs('#plan'), this);
      this.stepCard = new LCO.StepCard(qs('#stepcard'), this);
      qs('#viewtabs').addEventListener('click', e => {
        const b = e.target.closest('[data-view]');
        if (b) { this.view = b.dataset.view; this.render(); }
      });

      this.render(true);
      this.busy(() => this.computePlan('Initial plan', T('Best plan for the order list')));
    }

    /** Texts written in the HTML page itself. */
    applyStaticText() {
      for (const el of document.querySelectorAll('[data-i18n]')) el.textContent = LCO.t(el.dataset.i18n);
      for (const b of document.querySelectorAll('[data-lang]')) b.classList.toggle('on', b.dataset.lang === LCO.I18n.lang);
      document.title = LCO.t('Log cut optimizer');
    }

    // ---------- state helpers ----------

    isLocked() { return !!this.session && this.session.status !== 'draft'; }
    viewSession() { return this.preview ? this.preview.session : this.session; }

    plannerSettings() { return Object.assign({}, this.state.settings, { length: this.state.log.length }); }
    planner() { return new LCO.CutPlanner(this.plannerSettings()); }
    pith() { return { x: +this.state.log.pithX || 0, y: +this.state.log.pithY || 0 }; }
    matrixProducts() { return this.state.matrix.active(); }
    extraProducts() { return this.state.extras.products(); }
    planProducts() { return this.matrixProducts().concat(this.state.useExtras ? this.extraProducts() : []); }

    allDefects(session) {
      const s = session || this.session;
      return this.state.expected.concat((s ? s.discovered : []).map(d => new LCO.Defect(d)));
    }

    /** Everything the plan depends on, stored with each plan version. */
    inputsJSON() {
      const st = this.state;
      return JSON.parse(JSON.stringify({
        log: st.log, expected: st.expected.map(d => d.toJSON()), settings: st.settings,
        matrix: st.matrix.toJSON(), extras: st.extras.toJSON(), useExtras: st.useExtras,
      }));
    }

    applyInputs(inp) {
      const st = this.state;
      st.log = Object.assign({}, inp.log);
      st.expected = inp.expected.map(d => new LCO.Defect(d));
      st.settings = Object.assign({}, st.settings, inp.settings);
      st.matrix = LCO.PriceMatrix.fromJSON(inp.matrix);
      st.extras = LCO.ExtraOrders.fromJSON(inp.extras);
      st.useExtras = !!inp.useExtras;
      st.sampleN++;
    }

    sameInputs(version) {
      if (!version || !version.inputs) return false;
      const a = JSON.stringify(version.inputs), b = JSON.stringify(this.inputsJSON());
      return a === b;
    }

    /** Show a short "calculating" note, then run the (synchronous) optimizer. */
    busy(fn) {
      const el = qs('#busy');
      el.hidden = false;
      setTimeout(() => {
        try { fn(); } finally { el.hidden = true; }
      }, 40);
    }

    changed(structural, keepLenEditor) {
      if (this.session && this.session.status === 'draft') this.outdated = true;
      if (structural) { this.inputs.render(true); this.products.render(true); }
      this._keepLen = !!keepLenEditor;
      this.renderDynamic();
      this._keepLen = false;
    }

    // ---------- planning ----------

    computePlan(reason, note) {
      const st = this.state, R = st.log.d / 2;
      if (!(R > 20)) { LCO.Modal.toast(T('Enter a log diameter first.')); return; }
      const pl = this.planner();
      const defects = this.allDefects(null);
      const lines = this.planProducts();
      const plan = pl.bestForLog(new LCO.Region(R), pl.sections(lines), defects, this.pith());
      this.session = LCO.CuttingSession.fromPlan(plan, this.plannerSettings(), st.log);
      pl.lengths.assign(this.session, lines);
      const prev = this.history.current;
      const v = this.history.add(reason, note, this.session, this.inputsJSON());
      if (prev && reason !== 'Initial plan') {
        v.note = Math.abs(v.delta) < 0.005 && this.sameInputs(prev)
          ? T('Same result: this is already the best plan for these inputs')
          : (note ? note + ' · ' : '') + T('value {d}', { d: fmt.delta(v.delta) });
      }
      this.outdated = false;
      this.preview = null;
      this.sel = null;
      this.render();
    }

    refreshPlan() { this.busy(() => this._refreshPlan()); }

    _refreshPlan() {
      const s = this.session;
      if (!s) return;
      if (s.status === 'draft') {
        this.computePlan('Refreshed', T('Recalculated with the current inputs'));
        this.history.log('refresh', T('Plan refreshed by the user'));
        this.render();
        return;
      }
      const pl = this.planner(), defects = this.allDefects(), pith = this.pith();
      const opts = pl.remainingOptions(s, this.planProducts(), [], defects, pith);
      const best = opts.reduce((m, o) => (o.value > m.value + 1e-6 ? o : m));
      if (best.value >= s.summary().value - 1e-6) this.session = best.session;
      const sNew = this.session;
      const v = this.history.add('Refreshed', T('Remaining wood recalculated'), sNew, this.inputsJSON());
      v.note += Math.abs(v.delta) < 0.005 ? ' · ' + T('no better plan exists for the remaining wood') : ' · ' + T('value {d}', { d: fmt.delta(v.delta) });
      this.history.log('refresh', T('Remaining plan refreshed after {n} cuts', { n: sNew.done.length }));
      this.render();
    }

    approve() {
      if (!this.session || this.outdated) return;
      this.session.status = 'cutting';
      this.sel = null;
      this.history.log('approve', T('Plan v{n} approved: {v}', { n: this.history.current.n, v: fmt.eur(this.session.summary().value) }));
      this.view = 'saw';
      this.render(true);
    }

    backToDraft() {
      if (!this.session || this.session.done.length) return;
      this.session.status = 'draft';
      this.history.log('note', T('Plan sent back to draft for changes'));
      this.view = 'pattern';
      this.render(true);
    }

    // ---------- cutting ----------

    cutDone(result) {
      const s = this.session, st = s.steps()[0];
      if (!st) return;
      const desc = LCO.SawSequence.describe(st, s);
      const finish = note => {
        s.execute(st, { result, note: note || '', desc, version: this.history.current.n });
        this.sel = null;
        this.history.log(result === 'ok' ? 'cut' : 'deviation', `${T('Cut')} ${st.no}: ${desc}${note ? ' · ' + note : ''}`);
        if (s.status === 'finished') {
          this.history.log('note', T('All cuts done: {v}', { v: fmt.eur(s.summary().producedValue) }));
          LCO.Modal.toast(T('All cuts done.'));
        }
        this.render();
      };
      if (result === 'ok') return finish('');
      LCO.Modal.open({
        title: T('Cut {no}: what was different?', { no: st.no }),
        body: `<p class="note">${LCO.Dom.esc(desc)}</p><label class="stack">${T('Note')}<textarea id="devnote" rows="3" placeholder="${T('e.g. cut 2 mm lower, slab broke off')}"></textarea></label>`,
        actions: [{ label: T('Cancel'), value: null }, { label: T('Save and continue'), kind: 'primary', value: r => r.querySelector('#devnote').value.trim() || T('deviation') }],
      }).then(r => { if (r.value !== null) finish(r.value); });
    }

    addNote(stepNo) {
      const d = this.session.done.find(x => x.step.no === stepNo);
      if (!d) return;
      LCO.Modal.open({
        title: T('Note for cut {no}', { no: stepNo }),
        body: `<p class="note">${LCO.Dom.esc(LCO.SawSequence.describe(d.step))}</p><label class="stack">${T('Note')}<textarea id="n" rows="3">${LCO.Dom.esc(d.note || '')}</textarea></label>`,
        actions: [{ label: T('Cancel'), value: null }, { label: T('Save'), kind: 'primary', value: r => r.querySelector('#n').value.trim() }],
      }).then(r => {
        if (r.value === null) return;
        d.note = r.value;
        this.history.log('note', `${T('Cut')} ${stepNo}: ${r.value}`);
        this.render();
      });
    }

    startPlacing() { this.placing = true; this.view = this.view || 'saw'; this.render(); }
    cancelPlacing() { this.placing = false; this.render(); }

    onDrawingClick(pt) {
      if (this.preview) return;
      const s = this.session;
      if (!s) return;
      const R = this.state.log.d / 2;
      if (s.status === 'draft') {
        if (this.view !== 'pattern' || Math.hypot(pt.x, pt.y) > R) return;
        this.state.expected.push(new LCO.Defect({ x: Math.round(pt.x), y: Math.round(pt.y), d: 25, type: 'Knot' }));
        this.changed(true);
        return;
      }
      if (!this.placing) return;
      const loc = s.locate(pt.x, pt.y);
      if (!loc) { LCO.Modal.toast(T('Click on wood that is not cut yet.')); return; }
      this.confirmDefect(pt, loc);
    }

    async confirmDefect(pt, loc) {
      const s = this.session, st = s.steps()[0];
      const types = LCO.DEFECT_TYPES;
      const r = await LCO.Modal.open({
        title: T('Confirm the defect'),
        body: `<p class="note">${T(loc.kind === 'block' ? 'Found in the block on the saw before cut {no}. Everything not cut yet will be recalculated around it.' : 'Found in a sawn-off layer before cut {no}. Everything not cut yet will be recalculated around it.', { no: st ? st.no : '' })}</p>
          <label class="f"><span>${T('Type')}</span><select id="dt">${types.map(t => `<option value="${t}"${t === 'Hole' ? ' selected' : ''}>${T(t)}</option>`).join('')}</select></label>
          <label class="f"><span>${T('Diameter (mm)')}</span><input id="dd" type="number" value="35" min="5"></label>
          <label class="stack">${T('Note')}<input id="dn" type="text" placeholder="${T('optional')}"></label>`,
        actions: [{ label: T('Cancel'), value: null }, { label: T('Confirm and replan'), kind: 'primary', value: w => ({ type: w.querySelector('#dt').value, d: +w.querySelector('#dd').value || 30, note: w.querySelector('#dn').value.trim() }) }],
      });
      this.placing = false;
      if (r.value === null) { this.render(); return; }
      const def = new LCO.Defect({ x: Math.round(pt.x), y: Math.round(pt.y), d: r.value.d, type: r.value.type, note: r.value.note, discovered: true, step: st ? st.no : null });
      const before = s.summary().value;
      s.discovered.push(def.toJSON());
      this.history.log('defect', T('{type} Ø{d} mm found before cut {no}', { type: T(def.type), d: def.d, no: def.step }) + (def.note ? ' · ' + def.note : ''));
      document.getElementById('busy').hidden = false;
      await new Promise(res => setTimeout(res, 40));
      try { await this.replanAfterDefect(def, loc, before); } finally { document.getElementById('busy').hidden = true; }
    }

    async replanAfterDefect(def, loc, beforeValue) {
      const s = this.session, pl = this.planner(), defects = this.allDefects(), pith = this.pith();
      const extras = this.state.useExtras ? [] : this.extraProducts();
      const options = pl.remainingOptions(s, this.planProducts(), extras, defects, pith);
      const ctx = { R: s.R, Ro: s.R + (+this.state.log.bark || 0), pith, defects };
      document.getElementById('busy').hidden = true;
      const choice = await LCO.ReplanDialog.choose(options, { value: beforeValue }, ctx);
      if (!choice) {
        this.history.add('Defect noted', T('{type} Ø{d} mm, old plan kept', { type: T(def.type), d: def.d }), s, this.inputsJSON());
        this.history.log('replan', T('Old plan kept after the defect'));
      } else {
        this.session = choice.session;
        const v = this.history.add('Defect replan', T('{type} Ø{d} mm before cut {no}', { type: T(def.type), d: def.d, no: def.step }) + ' → ' + T(choice.title), this.session, this.inputsJSON());
        this.history.log('replan', `${T(choice.title)}: ${fmt.eur(v.value)} (${fmt.delta(v.value - beforeValue)})`);
      }
      this.sel = null;
      this.render();
    }

    /** Order lines of the selected size, editable right below the length view. */
    renderLenEditor(s, piece) {
      const el = qs('#lenedit');
      if (this._keepLen) return;
      if (!piece) { el.innerHTML = ''; return; }
      const T = LCO.t, lock = this.isLocked(), dis = lock ? ' disabled' : '';
      const ls = this.state.matrix.products.filter(p => p.t === piece.t && p.w === piece.w);
      const cnt = new Map();
      for (const p of s.allPieces()) for (const c of p.cuts || []) cnt.set(c.lineId, (cnt.get(c.lineId) || 0) + 1);
      el.innerHTML = `<h3 class="sub">${T('Lengths ordered for {size}', { size: piece.label })}</h3>
        <table class="grid"><thead><tr><th>${T('Length (mm)')}</th><th>${T('Qty')}</th><th class="n">${T('Plan')}</th></tr></thead><tbody>
        ${ls.map(l => `<tr><td><input type="number" data-lp="${l.id}" data-f="len" value="${l.len || ''}" placeholder="${this.state.log.length}"${dis}></td>
          <td><input type="number" data-lp="${l.id}" data-f="qty" value="${l.maxQty == null ? '' : l.maxQty}" placeholder="∞"${dis}></td><td class="n">${cnt.get(l.id) || 0}</td></tr>`).join('')}
        </tbody></table>
        ${ls.length && !lock ? `<button class="btn small" data-act="addlen" data-lp="${ls[0].id}">${T('+ Add another length')}</button>` : ''}
        <p class="note">${lock ? T('Lengths are locked while cutting.') : T('Empty length = the whole log. Press “Refresh plan” after changing.')}</p>`;
    }

    // ---------- step navigation ----------

    totalSteps() { const s = this.viewSession(); return s ? s.done.length + s.steps().length : 0; }
    currentNo() { const s = this.viewSession(); return s ? Math.min(s.done.length + 1, Math.max(1, this.totalSteps())) : 1; }
    selNo() { return this.sel == null ? this.currentNo() : this.sel; }

    selectStep(no) {
      const n = this.totalSteps();
      if (!n) return;
      no = Math.max(1, Math.min(n, no));
      this.sel = no === this.currentNo() ? null : no;
      this.renderDynamic();
    }

    /** The cutting state just before step `no` (for viewing any step on the saw). */
    sessionBefore(no) {
      const s = this.viewSession(), k = no - 1;
      if (k === s.done.length) return s;
      const base = (this.preview ? 'p' + this.preview.n : 'v' + this.history.current.n) + '|' + s.done.length + '|' + s.summary().value.toFixed(4);
      if (this._sbBase !== base) { this._sb = new Map(); this._sbBase = base; }
      if (this._sb.has(k)) return this._sb.get(k);
      let c;
      if (k > s.done.length) {
        // start from the nearest state already computed
        let from = s.done.length;
        for (const key of this._sb.keys()) if (key < k && key > from) from = key;
        c = (from === s.done.length ? s : this._sb.get(from)).clone();
        for (let g = 0; c.done.length < k && g < 600; g++) { const st = c.steps()[0]; if (!st) break; c.execute(st, {}); }
      } else {
        const vs = this.history.versions.filter(v => v.stepsDone <= k && (!this.preview || v.n <= this.preview.n));
        c = LCO.CuttingSession.fromJSON(vs[vs.length - 1].snapshot);
        for (let i = c.done.length; i < k && i < s.done.length; i++) c.execute(s.done[i].step, {});
      }
      this._sb.set(k, c);
      return c;
    }

    /** Step object for a step number (done or still to come). */
    stepByNo(no) {
      const s = this.viewSession();
      if (!s) return null;
      if (no <= s.done.length) return Object.assign({ done: true }, s.done[no - 1].step);
      return s.steps().find(st => st.no === no) || null;
    }

    // ---------- history ----------

    previewVersion(n) {
      const v = this.history.get(n);
      if (!v) return;
      if (n === this.history.current.n) { this.preview = null; this.render(); return; }
      this.preview = { n, session: LCO.CuttingSession.fromJSON(v.snapshot) };
      this.view = 'pattern';
      this.render();
    }
    closePreview() { this.preview = null; this.render(); }

    async restoreVersion(n) {
      const v = this.history.get(n);
      if (!v) return;
      const cutsLost = this.session.done.length - v.stepsDone;
      const r = await LCO.Modal.open({
        title: T('Restore plan v{n}?', { n }),
        body: `<p>${LCO.Dom.esc(T(v.reason))} · ${fmt.eur(v.value)}</p>${cutsLost > 0 ? `<p class="warn">${T('This version is from before the last {n} cuts. Restoring it also restores the wood as it was then. Only do this if those cuts were recorded by mistake.', { n: cutsLost })}</p>` : ''}`,
        actions: [{ label: T('Cancel'), value: null }, { label: T('Restore'), kind: 'primary', value: true }],
      });
      if (!r.value) return;
      this.session = LCO.CuttingSession.fromJSON(v.snapshot);
      if (v.inputs) this.applyInputs(v.inputs);
      this.preview = null;
      this.outdated = false;
      this.history.add('Restored', T('Back to v{n}, including its inputs', { n }), this.session, this.inputsJSON());
      this.history.log('restore', T('Plan v{n} restored', { n }));
      this.render(true);
    }

    // ---------- import / export ----------

    async importMatrix(file) {
      try {
        const rows = await LCO.TableImport.readFile(file);
        const m = LCO.PriceMatrix.fromRows(rows);
        if (!m.products.length) throw new Error(T('No sizes found. Columns needed: Thickness, Width, Price (€/m³), optional Length, Qty, Zone.'));
        this.state.matrix = m;
        this.changed(true);
        LCO.Modal.toast(T('{n} sizes imported.', { n: m.products.length }));
      } catch (e) { LCO.Modal.open({ title: T('Import failed'), body: `<p>${LCO.Dom.esc(e.message)}</p>`, actions: [{ label: 'OK', value: true, kind: 'primary' }] }); }
    }

    async importExtras(file) {
      try {
        const rows = await LCO.TableImport.readFile(file);
        const x = LCO.ExtraOrders.fromRows(rows, this.state.matrix);
        if (!x.rows.length) throw new Error(T('No orders found. Columns needed: Thickness and Width (or a size like 45x100), Qty, optional Length, Price, Order, Tree.'));
        this.state.extras = x;
        this.history.log('note', T('{n} orders from other trees imported ({file})', { n: x.rows.length, file: file.name }));
        this.changed(true);
        LCO.Modal.toast(T('{n} orders imported.', { n: x.rows.length }));
      } catch (e) { LCO.Modal.open({ title: T('Import failed'), body: `<p>${LCO.Dom.esc(e.message)}</p>`, actions: [{ label: 'OK', value: true, kind: 'primary' }] }); }
    }

    loadSampleExtras() {
      this.state.extras = LCO.ExtraOrders.fromRows(SAMPLE_EXTRAS, this.state.matrix);
      this.changed(true);
    }

    loadSampleLog() {
      this.state.log = Object.assign({}, SAMPLE_LOG.log);
      this.state.expected = SAMPLE_LOG.expected.map(d => new LCO.Defect(d));
      this.state.sampleN++;
      this.changed(true);
    }

    async copyText(text, okMsg) {
      try { await navigator.clipboard.writeText(text); LCO.Modal.toast(okMsg); }
      catch (e) {
        LCO.Modal.open({ title: T('Copy'), body: `<p class="note">${T('The browser blocked the clipboard. Select the text and copy it.')}</p><textarea rows="12" class="copybox">${LCO.Dom.esc(text)}</textarea>`, actions: [{ label: 'Close', value: true, kind: 'primary' }] });
      }
    }

    copyCutList() {
      const s = this.session, rows = [];
      for (const p of s.allPieces()) {
        const parts = p.cuts && p.cuts.length ? p.cuts : [{ len: s.length, value: p.value, source: p.source, origin: p.origin }];
        for (const c of parts) rows.push([p.label, p.t, p.w, Math.round(c.len), p.zone, c.source === 'extra' ? c.origin : T('order list'), p.done ? T('cut') : T('planned'), c.value.toFixed(2)].join(';'));
      }
      this.copyText([T('Size;Thickness;Width;Length;Zone;For;Status;Value €')].concat(rows).join('\n'), T('Cut list copied (CSV).'));
    }

    copyHistory() { this.copyText(JSON.stringify(this.history.toJSON(), null, 2), T('History copied as JSON.')); }

    // ---------- rendering ----------

    render(force) {
      this.inputs.render(force);
      this.products.render(force);
      this.renderDynamic();
    }

    renderDynamic() {
      const s = this.viewSession();
      const defects = this.allDefects(s);
      const next = s && s.status !== 'finished' ? s.steps()[0] : null;
      for (const b of document.querySelectorAll('#viewtabs [data-view]')) {
        const on = b.dataset.view === this.view;
        b.classList.toggle('on', on);
        b.setAttribute('aria-selected', on);
      }
      const svg = qs('#svg');
      svg.classList.toggle('placing', this.placing);
      const selNo = this.selNo(), selStep = s ? this.stepByNo(selNo) : null;
      if (s) {
        const sawable = selStep && !selStep.done;
        if (this.view === 'length') {
          const pid = this.selPiece || (selStep && (selStep.pieceId || selStep.removes));
          const piece = s.allPieces().find(p => p.id === pid || p.segId === pid);
          this.logView.renderLength({ session: s, pieceId: piece ? piece.id : null, Ro: s.R + (+this.state.log.bark || 0), cutAt: selStep && selStep.kind === 'x' && piece && selStep.pieceId === piece.id ? selStep.at : null });
          this.renderLenEditor(s, piece);
        } else if (this.view === 'saw' && sawable) {
          const sb = this.sessionBefore(selNo);
          this.logView.renderSaw({ session: sb, step: sb.steps()[0], defects, pith: this.pith(), Ro: s.R + (+this.state.log.bark || 0) });
        } else this.logView.renderPattern({ R: s.R, Ro: s.R + (+this.state.log.bark || 0), pith: this.pith(), session: s, defects, nextStep: next, selNo, selStep });
      }
      if (this.view !== 'length') qs('#lenedit').innerHTML = '';
      qs('#viewhint').textContent = this.view === 'length' ? LCO.t('Each beam is a full-length stick of the log. Ordered lengths are cut from it at the very end (dashed lines). Click a piece in the cross-section to see its column and layer.') : this.placing
        ? T('Click where the defect is.')
        : this.view === 'saw' && selStep && !selStep.done ? T('Cut {no} as the sawyer sees it: the wood lies on a sawn face. Orange = blade, shaded = what this cut takes off. Use ◀ ▶ or the arrow keys to step through.', { no: selNo })
          : (s && s.status === 'draft' ? T('Every cut is drawn and numbered in sawing order. Click a number or use ◀ ▶ to step through; click on the wood to add a known defect.') : T('Every cut, numbered in sawing order; grey = already cut. Dashed outline = wood still on the saw.'))
            + (s && Math.abs(s.loadTheta || 0) > 0.5 && !(this.view === 'saw' && next) ? ' ' + T('The log is turned {turn} before loading, so the defects end up where they cost least.', { turn: LCO.App.turnWords(s.loadTheta) }) : '');
      this.stepCard.render();
      this.plan.render();
      const cnt = new Map();
      if (s) for (const p of s.allPieces()) for (const c of p.cuts || []) cnt.set(c.lineId, (cnt.get(c.lineId) || 0) + 1);
      for (const td of document.querySelectorAll('[data-pc]')) td.textContent = s ? (cnt.get(td.dataset.pc) || 0) : '–';
    }
  }

  /** "15° counter-clockwise" for a loading angle (seen on the small end). */
  App.turnWords = th => `${Math.abs(Math.round(th * 10) / 10)}° ${th > 0 ? T('counter-clockwise') : T('clockwise')}`;

  LCO.App = App;
})(window.LCO = window.LCO || {});
