/**
 * Right column: plan value and actions, plus tabs for the step list
 * (with feedback per cut), the cut list and the plan history.
 */
(function (LCO) {
  'use strict';

  const { esc, fmt } = LCO.Dom;
  const SS = () => LCO.SawSequence;
  const T = (s, v) => LCO.t(s, v);

  class PlanPanel {
    constructor(root, app) {
      this.root = root;
      this.app = app;
      this.tab = 'steps';
      root.addEventListener('click', e => this._click(e));
    }

    _click(e) {
      const li = e.target.closest('li[data-no]');
      if (li && !e.target.closest('button')) { this.app.selectStep(+li.dataset.no); return; }
      const a = this.app, b = e.target.closest('[data-act],[data-tab],[data-view],[data-restore],[data-note]');
      if (!b) return;
      if (b.dataset.tab) { this.tab = b.dataset.tab; this.render(); return; }
      if (b.dataset.view) return a.previewVersion(+b.dataset.view);
      if (b.dataset.restore) return a.restoreVersion(+b.dataset.restore);
      if (b.dataset.note) return a.addNote(+b.dataset.note);
      const act = b.dataset.act;
      if (act === 'refresh') a.refreshPlan();
      if (act === 'approve') a.approve();
      if (act === 'draft') a.backToDraft();
      if (act === 'copy-cut') a.copyCutList();
      if (act === 'copy-hist') a.copyHistory();
    }

    render() {
      const a = this.app, s = a.viewSession(), h = a.history;
      if (!s) { this.root.innerHTML = ''; return; }
      const sum = s.summary(), cur = h.current, preview = a.preview;
      const status = { draft: T('Draft: review and approve'), cutting: T('Cutting'), finished: T('Finished') }[s.status];
      let actions = '';
      if (!preview) {
        if (s.status === 'draft') actions = `<button class="btn primary" data-act="approve"${a.outdated ? ' disabled' : ''}>${T('Approve plan and start cutting')}</button><button class="btn" data-act="refresh">${T('Refresh plan')}</button>`;
        else if (s.status === 'cutting') actions = `<button class="btn" data-act="refresh">${T('Refresh remaining plan')}</button>${s.done.length ? '' : `<button class="btn ghost" data-act="draft">${T('Back to draft')}</button>`}`;
        else actions = `<button class="btn" data-act="copy-cut">${T('Copy cut list')}</button>`;
      }
      const tabs = [['steps', T('Steps')], ['cuts', T('Cut list')], ['hist', `${T('History')} (${h.versions.length})`]];
      this.root.innerHTML = `
      <section class="card summary">
        <div class="status-row"><span class="chip ${s.status}">${status}</span>${cur ? `<span class="ver">${T('Plan')} v${preview ? preview.n : cur.n}</span>` : ''}</div>
        ${a.outdated && !preview ? `<div class="warn">${T('Inputs changed. Refresh the plan to update it.')}</div>` : ''}
        <div class="big">${fmt.eur(sum.value)}</div>
        <p class="note">${T('total sales value of this log')}${s.status !== 'draft' ? `, ${T('{v} already cut', { v: fmt.eur(sum.producedValue) })}` : ''}</p>
        <div class="kv"><span>${T('Product volume')}</span><b>${fmt.m3(sum.volume)}</b></div>
        <div class="kv"><span>${T('Yield (under bark)')}</span><b>${fmt.pct(sum.yield)}</b></div>
        <div class="kv"><span>${T('Beams and boards')}</span><b>${sum.beams}${s.status !== 'draft' ? ` (${T('{n} cut', { n: sum.producedCount })})` : ''}</b></div>
        <div class="actions">${actions}</div>
      </section>
      <section class="card">
        <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${this.tab === k}" class="tab${this.tab === k ? ' on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
        <div class="tabbody">${this.tab === 'steps' ? this._steps(s) : this.tab === 'cuts' ? this._cuts(s) : this._hist(h)}</div>
      </section>`;
    }

    _steps(s) {
      const steps = s.steps(), rows = [], sel = this.app.selNo();
      let phase = null;
      const fbIcon = { ok: '✓', deviation: '≈' };
      for (const d of s.done) {
        const st = d.step;
        rows.push(`<li class="st done${st.no === sel ? ' sel' : ''}" data-no="${st.no}"><span class="no">${st.no}</span><span class="tx">${esc(SS().describe(st))}${d.note ? `<br><span class="note">“${esc(d.note)}”</span>` : ''}</span>
          <span class="fb ${d.result}" title="${d.result === 'ok' ? T('Done as planned') : T('Done, with a deviation')}">${fbIcon[d.result] || '✓'}</span>
          <button class="icon-btn small" data-note="${st.no}" aria-label="${T('Add note')} ${st.no}" title="${T('Add note')}">✎</button></li>`);
      }
      steps.forEach((st, i) => {
        if (st.phase !== phase) { phase = st.phase; rows.push(`<li class="ph">${SS().phaseName(phase)}</li>`); }
        const turn = st.turn && st.turn !== 'load' ? `<span class="turn">↻ ${st.turn}°</span>` : '';
        const h = st.height != null ? `${Math.round(st.height)} mm` : `${Math.round(st.at)} mm`;
        rows.push(`<li class="st${i === 0 && s.status === 'cutting' ? ' cur' : ''}${st.no === sel ? ' sel' : ''}" data-no="${st.no}"><span class="no"><i class="lg line ${LCO.LogView.cutClass(st)}"></i> ${st.no}</span><span class="tx">${turn}${esc(SS().describe(st))}</span><span class="h">${h}</span></li>`);
      });
      if (!rows.length) return `<p class="note">${T('No cuts left.')}</p>`;
      return `<p class="note">${T('Blade height is measured from the saw bed. ✓ done as planned, ≈ done with a deviation.')}</p><ol class="steps">${rows.join('')}</ol>`;
    }

    _cuts(s) {
      const g = new Map();
      for (const p of s.allPieces()) {
        const parts = p.cuts && p.cuts.length ? p.cuts : [{ len: s.length, value: p.value, source: p.source, origin: p.origin }];
        for (const c of parts) {
          const k = p.label + '|' + Math.round(c.len) + '|' + c.source + '|' + c.origin;
          if (!g.has(k)) g.set(k, { label: p.label, len: Math.round(c.len), source: c.source, origin: c.origin, zone: p.zone, n: 0, done: 0, value: 0 });
          const e = g.get(k);
          e.n++; if (p.done) e.done++; e.value += c.value;
        }
      }
      const rows = [...g.values()].sort((a, b) => b.value - a.value);
      return `<div class="scroll"><table class="grid list">
        <thead><tr><th>${T('Size')}</th><th class="n">${T('Length')}</th><th>${T('For')}</th><th class="n">${T('Qty')}</th><th class="n">${T('Cut')}</th><th class="n">${T('Value')}</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td><b>${r.label}</b></td><td class="n">${r.len}</td><td>${r.source === 'extra' ? `<span class="tag extra">${esc(r.origin)}</span>` : r.zone === 'center' ? T('Centre') : T('Side')}</td><td class="n">${r.n}</td><td class="n">${r.done}</td><td class="n">${fmt.eur(r.value)}</td></tr>`).join('')}</tbody>
      </table></div><button class="btn small" data-act="copy-cut">${T('Copy cut list')}</button>`;
    }

    _hist(h) {
      const vs = h.versions.slice().reverse();
      const fb = h.feedback.slice().reverse();
      const kindName = { approve: T('Approved'), cut: T('Cut'), deviation: T('Deviation'), defect: T('Defect'), note: T('Note'), replan: T('Replan'), refresh: T('Refresh'), restore: T('Restore') };
      return `<h3 class="sub">${T('Plan versions')}</h3><ul class="hist">${vs.map(v => `<li${this.app.preview && this.app.preview.n === v.n ? ' class="on"' : ''}>
          <div class="hrow"><b>v${v.n}</b> <span>${esc(T(v.reason))}</span><span class="time">${fmt.time(v.time)}</span></div>
          ${v.note ? `<div class="note">${esc(v.note)}</div>` : ''}
          <div class="hrow"><span>${fmt.eur(v.value)}</span>${v.n > 1 ? `<span class="${v.delta >= 0 ? 'up' : 'down'}">${fmt.delta(v.delta)}</span>` : ''}<span class="note">${T('after {n} cuts', { n: v.stepsDone })}</span>
          <span class="grow"></span><button class="btn tiny" data-view="${v.n}">${T('View')}</button>${v.n !== h.current.n ? `<button class="btn tiny" data-restore="${v.n}">${T('Restore')}</button>` : ''}</div></li>`).join('')}</ul>
        <h3 class="sub">${T('Feedback log')}</h3>
        ${fb.length ? `<ul class="fblog">${fb.map(f => `<li><span class="time">${fmt.time(f.time)}</span><span class="tag ${f.kind}">${kindName[f.kind] || f.kind}</span> ${esc(f.text)}</li>`).join('')}</ul>` : `<p class="note">${T('No feedback yet.')}</p>`}
        <button class="btn small" data-act="copy-hist">${T('Copy history as JSON')}</button>`;
    }
  }

  LCO.PlanPanel = PlanPanel;
})(window.LCO = window.LCO || {});
