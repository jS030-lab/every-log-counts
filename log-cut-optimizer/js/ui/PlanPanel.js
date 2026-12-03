/**
 * Right column: plan value and actions, plus tabs for the step list
 * (with feedback per cut), the cut list and the plan history.
 */
(function (LCO) {
  'use strict';

  const { esc, fmt } = LCO.Dom;
  const SS = () => LCO.SawSequence;

  class PlanPanel {
    constructor(root, app) {
      this.root = root;
      this.app = app;
      this.tab = 'steps';
      root.addEventListener('click', e => this._click(e));
    }

    _click(e) {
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
      const status = { draft: 'Draft: review and approve', cutting: 'Cutting', finished: 'Finished' }[s.status];
      let actions = '';
      if (!preview) {
        if (s.status === 'draft') actions = `<button class="btn primary" data-act="approve"${a.outdated ? ' disabled' : ''}>Approve plan and start cutting</button><button class="btn" data-act="refresh">Refresh plan</button>`;
        else if (s.status === 'cutting') actions = `<button class="btn" data-act="refresh">Refresh remaining plan</button>${s.done.length ? '' : '<button class="btn ghost" data-act="draft">Back to draft</button>'}`;
        else actions = '<button class="btn" data-act="copy-cut">Copy cut list</button>';
      }
      const tabs = [['steps', 'Steps'], ['cuts', 'Cut list'], ['hist', `History (${h.versions.length})`]];
      this.root.innerHTML = `
      <section class="card summary">
        <div class="status-row"><span class="chip ${s.status}">${status}</span>${cur ? `<span class="ver">Plan v${preview ? preview.n : cur.n}</span>` : ''}</div>
        ${a.outdated && !preview ? '<div class="warn">Inputs changed. Refresh the plan to update it.</div>' : ''}
        <div class="big">${fmt.eur(sum.value)}</div>
        <p class="note">total sales value of this log${s.status !== 'draft' ? `, ${fmt.eur(sum.producedValue)} already cut` : ''}</p>
        <div class="kv"><span>Product volume</span><b>${fmt.m3(sum.volume)}</b></div>
        <div class="kv"><span>Yield (under bark)</span><b>${fmt.pct(sum.yield)}</b></div>
        <div class="kv"><span>Pieces</span><b>${sum.pieces}${s.status !== 'draft' ? ` (${sum.producedCount} cut)` : ''}</b></div>
        <div class="actions">${actions}</div>
      </section>
      <section class="card">
        <div class="tabs" role="tablist">${tabs.map(([k, l]) => `<button role="tab" aria-selected="${this.tab === k}" class="tab${this.tab === k ? ' on' : ''}" data-tab="${k}">${l}</button>`).join('')}</div>
        <div class="tabbody">${this.tab === 'steps' ? this._steps(s) : this.tab === 'cuts' ? this._cuts(s) : this._hist(h)}</div>
      </section>`;
    }

    _steps(s) {
      const steps = s.steps(), rows = [];
      let phase = null;
      const fbIcon = { ok: '✓', deviation: '≈' };
      for (const d of s.done) {
        const st = d.step;
        rows.push(`<li class="st done"><span class="no">${st.no}</span><span class="tx">${esc(d.desc || SS().phaseName(st.phase))}${d.note ? `<br><span class="note">“${esc(d.note)}”</span>` : ''}</span>
          <span class="fb ${d.result}" title="${d.result === 'ok' ? 'Done as planned' : 'Done with deviation'}">${fbIcon[d.result] || '✓'}</span>
          <button class="icon-btn small" data-note="${st.no}" aria-label="Add a note to cut ${st.no}" title="Add note">✎</button></li>`);
      }
      steps.forEach((st, i) => {
        if (st.phase !== phase) { phase = st.phase; rows.push(`<li class="ph">${SS().phaseName(phase)}</li>`); }
        const turn = st.turn && st.turn !== 'load' ? `<span class="turn">↻ ${st.turn}°</span>` : '';
        rows.push(`<li class="st${i === 0 && s.status === 'cutting' ? ' cur' : ''}"><span class="no">${st.no}</span><span class="tx">${turn}${esc(SS().describe(st, s))}</span><span class="h">${Math.round(st.height)} mm</span></li>`);
      });
      if (!rows.length) return '<p class="note">No cuts left.</p>';
      return `<p class="note">Blade height is measured from the saw bed. ✓ done as planned, ≈ done with a deviation.</p><ol class="steps">${rows.join('')}</ol>`;
    }

    _cuts(s) {
      const g = new Map();
      for (const p of s.allPieces()) {
        const k = p.label + '|' + p.source + '|' + p.origin;
        if (!g.has(k)) g.set(k, { label: p.label, source: p.source, origin: p.origin, zone: p.zone, n: 0, done: 0, value: 0, price: p.price });
        const e = g.get(k);
        e.n++; if (p.done) e.done++; e.value += p.value;
      }
      const rows = [...g.values()].sort((a, b) => b.value - a.value);
      return `<div class="scroll"><table class="grid list">
        <thead><tr><th>Size</th><th>From</th><th class="n">Qty</th><th class="n">Cut</th><th class="n">Value</th></tr></thead>
        <tbody>${rows.map(r => `<tr><td><b>${r.label}</b></td><td>${r.source === 'extra' ? `<span class="tag extra">${esc(r.origin)}</span>` : r.zone === 'center' ? 'Centre' : 'Side'}</td><td class="n">${r.n}</td><td class="n">${r.done}</td><td class="n">${fmt.eur(r.value)}</td></tr>`).join('')}</tbody>
      </table></div><button class="btn small" data-act="copy-cut">Copy cut list</button>`;
    }

    _hist(h) {
      const vs = h.versions.slice().reverse();
      const fb = h.feedback.slice().reverse();
      const kindName = { approve: 'Approved', cut: 'Cut', deviation: 'Deviation', defect: 'Defect', note: 'Note', replan: 'Replan', refresh: 'Refresh', restore: 'Restore' };
      return `<h3 class="sub">Plan versions</h3><ul class="hist">${vs.map(v => `<li${this.app.preview && this.app.preview.n === v.n ? ' class="on"' : ''}>
          <div class="hrow"><b>v${v.n}</b> <span>${esc(v.reason)}</span><span class="time">${fmt.time(v.time)}</span></div>
          ${v.note ? `<div class="note">${esc(v.note)}</div>` : ''}
          <div class="hrow"><span>${fmt.eur(v.value)}</span>${v.n > 1 ? `<span class="${v.delta >= 0 ? 'up' : 'down'}">${fmt.delta(v.delta)}</span>` : ''}<span class="note">after ${v.stepsDone} cuts</span>
          <span class="grow"></span><button class="btn tiny" data-view="${v.n}">View</button>${v.n !== h.current.n ? `<button class="btn tiny" data-restore="${v.n}">Restore</button>` : ''}</div></li>`).join('')}</ul>
        <h3 class="sub">Feedback log</h3>
        ${fb.length ? `<ul class="fblog">${fb.map(f => `<li><span class="time">${fmt.time(f.time)}</span><span class="tag ${f.kind}">${kindName[f.kind] || f.kind}</span> ${esc(f.text)}</li>`).join('')}</ul>` : '<p class="note">No feedback yet.</p>'}
        <button class="btn small" data-act="copy-hist">Copy history as JSON</button>`;
    }
  }

  LCO.PlanPanel = PlanPanel;
})(window.LCO = window.LCO || {});
