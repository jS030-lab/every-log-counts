/**
 * Under the drawing: what to do next, how to turn the wood, the blade height,
 * and the feedback buttons for this cut.
 */
(function (LCO) {
  'use strict';

  const { esc, fmt } = LCO.Dom;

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
      });
    }

    render() {
      const a = this.app, s = a.viewSession();
      if (!s) { this.root.innerHTML = ''; return; }
      if (a.preview) {
        const v = a.history.get(a.preview.n);
        this.root.innerHTML = `<div class="stepcard preview"><div><b>Viewing plan v${v.n}</b>: ${esc(v.reason)} · ${fmt.eur(v.value)}</div>
          <div class="actions"><button class="btn primary" data-act="exit-preview">Back to current plan</button>${v.n !== a.history.current.n ? '<button class="btn" data-act="restore">Restore this version</button>' : ''}</div></div>`;
        return;
      }
      if (a.placing) {
        this.root.innerHTML = `<div class="stepcard placing"><div><b>Where is the defect?</b> Click on the wood in the drawing.</div>
          <div class="actions"><button class="btn" data-act="cancel-place">Cancel</button></div></div>`;
        return;
      }
      const steps = s.steps(), st = steps[0];
      if (s.status === 'finished' || !st) {
        const sum = s.summary();
        this.root.innerHTML = `<div class="stepcard"><div><b>All cuts are done.</b> ${sum.producedCount} pieces worth ${fmt.eur(sum.producedValue)}.</div></div>`;
        return;
      }
      const SS = LCO.SawSequence;
      const turn = SS.turnText(st);
      const draft = s.status === 'draft';
      this.root.innerHTML = `<div class="stepcard${draft ? ' draft' : ''}">
        <div class="stephead"><span class="stepno">${draft ? 'First cut' : `Cut ${st.no} of ${s.done.length + steps.length}`}</span><span class="phase">${SS.phaseName(st.phase)}</span></div>
        ${turn ? `<div class="turnbox">↻ ${esc(turn)}</div>` : ''}
        ${st.newPiece && st.kind === 'r' && st.turn !== '90' ? `<div class="turnbox">Next layer: ${Math.round(st.layerH)} mm, flat face against the fence.</div>` : ''}
        <div class="what">${esc(SS.describe(st, s))}</div>
        <div class="blade">Blade at <b>${Math.round(st.height)} mm</b> above the bed</div>
        ${draft
          ? `<p class="note">${steps.length} cuts in total. Check the plan, change inputs and press “Refresh plan” if needed, then approve it.</p>
             <div class="actions"><button class="btn primary" data-act="approve"${a.outdated ? ' disabled' : ''}>Approve plan and start cutting</button></div>`
          : `<div class="actions">
              <button class="btn primary" data-act="ok">✓ Done as planned</button>
              <button class="btn" data-act="dev">≈ Done, with a deviation</button>
              <button class="btn warn" data-act="defect">⚠ Found a defect</button></div>`}
      </div>`;
    }
  }

  LCO.StepCard = StepCard;
})(window.LCO = window.LCO || {});
