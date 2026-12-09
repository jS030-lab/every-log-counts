/**
 * Under the drawing: step navigator, what to do next, how to turn the wood,
 * the blade height, and the feedback buttons for this cut.
 */
(function (LCO) {
  'use strict';

  const { esc, fmt } = LCO.Dom;
  const T = (s, v) => LCO.t(s, v);

  class StepCard {
    constructor(root, app) {
      this.root = root;
      this.app = app;
      root.addEventListener('click', e => {
        const b = e.target.closest('[data-act]');
        if (!b) return;
        const a = this.app, act = b.dataset.act;
        if (act === 'ok') a.cutDone('ok');
        if (act === 'dev') a.cutDone('deviation');
        if (act === 'defect') a.startPlacing();
        if (act === 'cancel-place') a.cancelPlacing();
        if (act === 'exit-preview') a.closePreview();
        if (act === 'restore') a.restoreVersion(a.preview.n);
        if (act === 'approve') a.approve();
        if (act === 'prev') a.selectStep(a.selNo() - 1);
        if (act === 'next') a.selectStep(a.selNo() + 1);
        if (act === 'cur') a.selectStep(a.currentNo());
      });
    }

    render() {
      const a = this.app, s = a.viewSession();
      if (!s) { this.root.innerHTML = ''; return; }
      if (a.preview) {
        const v = a.history.get(a.preview.n);
        this.root.innerHTML = `<div class="stepcard preview"><div><b>${T('Viewing plan v{n}', { n: v.n })}</b>: ${esc(T(v.reason))} · ${fmt.eur(v.value)}</div>
          <div class="actions"><button class="btn primary" data-act="exit-preview">${T('Back to current plan')}</button>${v.n !== a.history.current.n ? `<button class="btn" data-act="restore">${T('Restore this version')}</button>` : ''}</div></div>`;
        return;
      }
      if (a.placing) {
        this.root.innerHTML = `<div class="stepcard placing"><div><b>${T('Where is the defect?')}</b> ${T('Click on the wood in the drawing.')}</div>
          <div class="actions"><button class="btn" data-act="cancel-place">${T('Cancel')}</button></div></div>`;
        return;
      }
      const steps = s.steps(), total = s.done.length + steps.length;
      if (!total) { this.root.innerHTML = `<div class="stepcard"><div><b>${T('No cuts in this plan.')}</b></div></div>`; return; }
      const SS = LCO.SawSequence;
      const no = a.selNo(), st = a.stepByNo(no), cur = steps[0];
      const isCurrent = !st.done && cur && st.no === cur.no;
      const draft = s.status === 'draft';
      let turn = SS.turnText(st);
      if (st.turn === 'load' && Math.abs(s.loadTheta || 0) > 0.5) turn = T('Before loading, turn the log {turn} (seen from the small end), as drawn.', { turn: LCO.App.turnWords(s.loadTheta) });
      const desc = SS.describe(st);
      const d = st.done ? s.done[no - 1] : null;
      const nav = `<div class="nav">
          <button class="btn" data-act="prev" aria-label="${T('Previous cut')}"${no <= 1 ? ' disabled' : ''}>◀</button>
          <span class="pos">${T('Cut {no} of {total}', { no, total })}</span>
          <button class="btn" data-act="next" aria-label="${T('Next cut')}"${no >= total ? ' disabled' : ''}>▶</button>
          <span class="phase">${SS.phaseName(st.phase)}</span>
          ${!isCurrent && cur && !draft ? `<button class="btn small" data-act="cur">${T('Back to the current cut')}</button>` : ''}
        </div>`;
      let status = '';
      if (d) status = `<div class="viewing">${d.result === 'deviation' ? T('Already cut, with a deviation') : T('Already cut')}${d.note ? `: “${esc(d.note)}”` : ''}.</div>`;
      else if (!isCurrent && !draft) status = `<div class="viewing">${T('Preview of a later cut. The buttons below apply to the current cut.')}</div>`;
      let actions = '';
      if (draft) actions = `<p class="note">${T('{n} cuts in total. Step through them with ◀ ▶, change inputs and press “Refresh plan” if needed, then approve.', { n: total })}</p>
             <div class="actions"><button class="btn primary" data-act="approve"${a.outdated ? ' disabled' : ''}>${T('Approve plan and start cutting')}</button></div>`;
      else if (cur && isCurrent) actions = `<div class="actions">
              <button class="btn primary" data-act="ok">✓ ${T('Done as planned')}</button>
              <button class="btn" data-act="dev">≈ ${T('Done, with a deviation')}</button>
              ${st.kind !== 'x' ? `<button class="btn warn" data-act="defect">⚠ ${T('Found a defect')}</button>` : ''}</div>`;
      else if (!cur) actions = `<div class="note">${T('All cuts are done. {n} pieces worth {v}.', { n: s.summary().producedCount, v: fmt.eur(s.summary().producedValue) })}</div>`;
      this.root.innerHTML = `<div class="stepcard${draft ? ' draft' : ''}">
        ${nav}${status}
        ${turn && !st.done ? `<div class="turnbox">↻ ${esc(turn)}</div>` : ''}
        ${st.newPiece && st.kind === 'r' && st.turn !== '90' && !st.done ? `<div class="turnbox">${T('Next layer: {h} mm, flat face against the fence.', { h: Math.round(st.layerH) })}</div>` : ''}
        ${st.newPiece && st.kind === 'x' && !st.done ? `<div class="turnbox">${T('Lay the beam on the cross-cut saw, measure from its end.')}</div>` : ''}
        <div class="what">${esc(desc)}</div>
        ${st.height != null ? `<div class="blade">${T('Blade at {h} above the bed', { h: `<b>${Math.round(st.height)} mm</b>` })}</div>` : ''}
        ${st.kind === 'x' ? `<div class="blade">${T('Cut at {h} from the end', { h: `<b>${Math.round(st.at)} mm</b>` })}</div>` : ''}
        ${actions}
      </div>`;
    }
  }

  LCO.StepCard = StepCard;
})(window.LCO = window.LCO || {});
