/**
 * Application controller: holds the state, runs the optimizer and connects
 * the panels. Workflow: draft plan → user reviews/refreshes → approve →
 * cut step by step with feedback → on a confirmed defect the remaining wood
 * is replanned → every change becomes a plan version in the history.
 */
(function (LCO) {
  'use strict';

  const { fmt, qs } = LCO.Dom;

  const SAMPLE_LOG = {
    log: { d: 350, bark: 15, length: 4000, pithX: 8, pithY: -6 },
    expected: [{ x: -95, y: 120, d: 28, type: 'Knot' }],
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
        settings: { kerf: 4, waneSide: 25, waneCenter: 0, margin: 5, maxCenterRows: 2, keepPith: true, mode: 'value' },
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

      this.logView = new LCO.LogView(qs('#svg'));
      this.logView.onClick = (pt, e) => this.onDrawingClick(pt, e);
      this.inputs = new LCO.InputPanel(qs('#inputs'), this);
      this.products = new LCO.ProductPanel(qs('#products'), this);
      this.plan = new LCO.PlanPanel(qs('#plan'), this);
      this.stepCard = new LCO.StepCard(qs('#stepcard'), this);
      qs('#viewtabs').addEventListener('click', e => {
        const b = e.target.closest('[data-view]');
        if (b) { this.view = b.dataset.view; this.render(); }
      });

      this.computePlan('Initial plan', 'First plan from the price matrix');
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

    changed(structural) {
      if (this.session && this.session.status === 'draft') this.outdated = true;
      if (structural) { this.inputs.render(true); this.products.render(true); }
      this.renderDynamic();
    }

    // ---------- planning ----------

    computePlan(reason, note) {
      const st = this.state, R = st.log.d / 2;
      if (!(R > 20)) { LCO.Modal.toast('Enter a log diameter first.'); return; }
      const pl = this.planner();
      const defects = this.allDefects(null);
      const plan = pl.best(new LCO.Region(R), pl.logThetas(defects), this.planProducts(), defects, this.pith());
      this.session = LCO.CuttingSession.fromPlan(plan, this.plannerSettings(), st.log);
      const prev = this.history.current;
      const v = this.history.add(reason, note, this.session);
      if (prev && reason !== 'Initial plan') v.note = (note ? note + ' · ' : '') + `value ${fmt.delta(v.delta)}`;
      this.outdated = false;
      this.preview = null;
      this.render();
    }

    refreshPlan() {
      const s = this.session;
      if (!s) return;
      if (s.status === 'draft') {
        this.computePlan('Refreshed', 'Recalculated with the current inputs');
        this.history.log('refresh', 'Plan refreshed by the user');
        this.render();
        return;
      }
      const pl = this.planner(), defects = this.allDefects(), prods = this.planProducts(), pith = this.pith();
      if (s.block) s.replaceBlockPlan(pl.best(s.block.region, pl.blockThetas(s.block.theta), prods, defects, pith));
      for (const u of s.units.slice()) {
        const strip = pl.planner().planStrip(u.region, u.theta, u.layer, prods, defects, pith);
        s.replaceUnitPieces(u.id, strip);
      }
      const v = this.history.add('Refreshed', 'Remaining wood recalculated', s);
      v.note += ` · value ${fmt.delta(v.delta)}`;
      this.history.log('refresh', `Remaining plan refreshed after ${s.done.length} cuts`);
      this.render();
    }

    approve() {
      if (!this.session || this.outdated) return;
      this.session.status = 'cutting';
      this.history.log('approve', `Plan v${this.history.current.n} approved: ${fmt.eur(this.session.summary().value)}`);
      this.view = 'saw';
      this.render(true);
    }

    backToDraft() {
      if (!this.session || this.session.done.length) return;
      this.session.status = 'draft';
      this.history.log('note', 'Plan sent back to draft for changes');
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
        this.history.log(result === 'ok' ? 'cut' : 'deviation', `Cut ${st.no}: ${desc}${note ? ' · ' + note : ''}`);
        if (s.status === 'finished') {
          this.history.log('note', `All cuts done: ${fmt.eur(s.summary().producedValue)}`);
          LCO.Modal.toast('All cuts done.');
        }
        this.render();
      };
      if (result === 'ok') return finish('');
      LCO.Modal.open({
        title: `Cut ${st.no}: what was different?`,
        body: `<p class="note">${LCO.Dom.esc(desc)}</p><label class="stack">Note<textarea id="devnote" rows="3" placeholder="e.g. cut 2 mm lower, slab broke off"></textarea></label>`,
        actions: [{ label: 'Cancel', value: null }, { label: 'Save and continue', kind: 'primary', value: r => r.querySelector('#devnote').value.trim() || 'deviation' }],
      }).then(r => { if (r.value !== null) finish(r.value); });
    }

    addNote(stepNo) {
      const d = this.session.done.find(x => x.step.no === stepNo);
      if (!d) return;
      LCO.Modal.open({
        title: `Note for cut ${stepNo}`,
        body: `<p class="note">${LCO.Dom.esc(d.desc || '')}</p><label class="stack">Note<textarea id="n" rows="3">${LCO.Dom.esc(d.note || '')}</textarea></label>`,
        actions: [{ label: 'Cancel', value: null }, { label: 'Save', kind: 'primary', value: r => r.querySelector('#n').value.trim() }],
      }).then(r => {
        if (r.value === null) return;
        d.note = r.value;
        this.history.log('note', `Cut ${stepNo}: ${r.value}`);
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
      if (!loc) { LCO.Modal.toast('Click on wood that is not cut yet.'); return; }
      this.confirmDefect(pt, loc);
    }

    async confirmDefect(pt, loc) {
      const s = this.session, st = s.steps()[0];
      const types = LCO.DEFECT_TYPES;
      const r = await LCO.Modal.open({
        title: 'Confirm the defect',
        body: `<p class="note">Found ${loc.kind === 'block' ? 'in the block on the saw' : 'in a sawn-off layer'} before cut ${st ? st.no : ''}. The rest of the wood will be replanned around it.</p>
          <label class="f"><span>Type</span><select id="dt">${types.map(t => `<option${t === 'Hole' ? ' selected' : ''}>${t}</option>`).join('')}</select></label>
          <label class="f"><span>Diameter (mm)</span><input id="dd" type="number" value="35" min="5"></label>
          <label class="stack">Note<input id="dn" type="text" placeholder="optional"></label>`,
        actions: [{ label: 'Cancel', value: null }, { label: 'Confirm and replan', kind: 'primary', value: w => ({ type: w.querySelector('#dt').value, d: +w.querySelector('#dd').value || 30, note: w.querySelector('#dn').value.trim() }) }],
      });
      this.placing = false;
      if (r.value === null) { this.render(); return; }
      const def = new LCO.Defect({ x: Math.round(pt.x), y: Math.round(pt.y), d: r.value.d, type: r.value.type, note: r.value.note, discovered: true, step: st ? st.no : null });
      const before = s.summary().value;
      s.discovered.push(def.toJSON());
      this.history.log('defect', `${def.type} Ø${def.d} mm found before cut ${def.step}${def.note ? ' · ' + def.note : ''}`);
      await this.replanAfterDefect(def, loc, before);
    }

    async replanAfterDefect(def, loc, beforeValue) {
      const s = this.session, pl = this.planner(), defects = this.allDefects(), pith = this.pith();
      const prods = this.planProducts(), extras = this.state.useExtras ? [] : this.extraProducts();
      let options = [];
      if (loc.kind === 'block') {
        options = pl.blockOptions(s.block.region, s.block.theta, prods, extras, defects, pith).map(o => {
          const c = s.clone(); c.replaceBlockPlan(o.plan);
          return { key: o.key, title: o.title, session: c, value: c.summary().value, apply: x => x.replaceBlockPlan(o.plan) };
        });
      } else {
        options = pl.unitOptions(loc.unit, prods, extras, defects, pith).map(o => {
          const c = s.clone(); c.replaceUnitPieces(loc.unit.id, o.strip);
          return { key: o.key, title: o.title, session: c, value: c.summary().value, apply: x => x.replaceUnitPieces(loc.unit.id, o.strip) };
        });
      }
      const ctx = { R: s.R, Ro: s.R + (+this.state.log.bark || 0), pith, defects };
      const choice = await LCO.ReplanDialog.choose(options, { value: beforeValue }, ctx);
      if (!choice) {
        this.history.add('Defect noted', `${def.type} Ø${def.d} mm, old plan kept`, s);
        this.history.log('replan', 'Old plan kept after the defect');
      } else {
        choice.apply(s);
        const v = this.history.add('Defect replan', `${def.type} Ø${def.d} mm before cut ${def.step} → ${choice.title}`, s);
        this.history.log('replan', `${choice.title}: ${fmt.eur(v.value)} (${fmt.delta(v.value - beforeValue)})`);
      }
      this.render();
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
        title: `Restore plan v${n}?`,
        body: `<p>${LCO.Dom.esc(v.reason)} · ${fmt.eur(v.value)}</p>${cutsLost > 0 ? `<p class="warn">This version is from before the last ${cutsLost} cuts. Restoring it also restores the wood as it was then. Only do this if those cuts were recorded by mistake.</p>` : ''}`,
        actions: [{ label: 'Cancel', value: null }, { label: 'Restore', kind: 'primary', value: true }],
      });
      if (!r.value) return;
      this.session = LCO.CuttingSession.fromJSON(v.snapshot);
      this.preview = null;
      this.outdated = false;
      this.history.add('Restored', `Back to v${n}`, this.session);
      this.history.log('restore', `Plan v${n} restored`);
      this.render(true);
    }

    // ---------- import / export ----------

    async importMatrix(file) {
      try {
        const rows = await LCO.TableImport.readFile(file);
        const m = LCO.PriceMatrix.fromRows(rows);
        if (!m.products.length) throw new Error('No sizes found. Columns needed: Thickness, Width, Price (€/m³), optional Zone.');
        this.state.matrix = m;
        this.changed(true);
        LCO.Modal.toast(`${m.products.length} sizes imported.`);
      } catch (e) { LCO.Modal.open({ title: 'Import failed', body: `<p>${LCO.Dom.esc(e.message)}</p>`, actions: [{ label: 'OK', value: true, kind: 'primary' }] }); }
    }

    async importExtras(file) {
      try {
        const rows = await LCO.TableImport.readFile(file);
        const x = LCO.ExtraOrders.fromRows(rows, this.state.matrix);
        if (!x.rows.length) throw new Error('No orders found. Columns needed: Thickness and Width (or a size like 45x100), Qty, optional Price, Order, Tree.');
        this.state.extras = x;
        this.history.log('note', `${x.rows.length} orders from other trees imported (${file.name})`);
        this.changed(true);
        LCO.Modal.toast(`${x.rows.length} orders imported.`);
      } catch (e) { LCO.Modal.open({ title: 'Import failed', body: `<p>${LCO.Dom.esc(e.message)}</p>`, actions: [{ label: 'OK', value: true, kind: 'primary' }] }); }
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
        LCO.Modal.open({ title: 'Copy', body: `<p class="note">The browser blocked the clipboard. Select the text and copy it.</p><textarea rows="12" class="copybox">${LCO.Dom.esc(text)}</textarea>`, actions: [{ label: 'Close', value: true, kind: 'primary' }] });
      }
    }

    copyCutList() {
      const s = this.session, L = this.state.log.length;
      const rows = s.allPieces().map(p => [p.label, p.t, p.w, L, p.zone, p.source === 'extra' ? p.origin : 'price matrix', p.done ? 'cut' : 'planned', p.value.toFixed(2)].join(';'));
      this.copyText(['Size;Thickness;Width;Length;Zone;For;Status;Value €'].concat(rows).join('\n'), 'Cut list copied (CSV).');
    }

    copyHistory() { this.copyText(JSON.stringify(this.history.toJSON(), null, 2), 'History copied as JSON.'); }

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
      if (s) {
        if (this.view === 'saw' && next) this.logView.renderSaw({ session: s, step: next, defects, pith: this.pith() });
        else this.logView.renderPattern({ R: s.R, Ro: s.R + (+this.state.log.bark || 0), pith: this.pith(), session: s, defects, nextStep: s.status === 'draft' ? null : next });
      }
      qs('#viewhint').textContent = this.placing
        ? 'Click where the defect is.'
        : this.view === 'saw' && next ? 'As the sawyer sees it: the wood lies on the face cut before. Orange = blade, shaded = what this cut takes off.'
          : (s && s.status === 'draft' ? 'Click on the log to add a known defect. Log end view, Y up.' : 'Whole log. Dashed outline = wood still on the saw. ✓ = already cut.');
      this.stepCard.render();
      this.plan.render();
    }
  }

  LCO.App = App;
})(window.LCO = window.LCO || {});
