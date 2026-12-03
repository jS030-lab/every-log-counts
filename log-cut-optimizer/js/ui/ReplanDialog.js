/**
 * Shown after a defect is confirmed: the alternatives side by side with a
 * preview and their total value, so the sawyer can choose before cutting on.
 */
(function (LCO) {
  'use strict';

  const { esc, fmt } = LCO.Dom;

  class ReplanDialog {
    /**
     * options: [{ key, title, session (preview), value }]
     * current: { value } of the plan before the defect
     */
    static async choose(options, current, ctx) {
      const best = options.reduce((m, o) => (o.value > m.value ? o : m), options[0]);
      const extraCount = o => o.session.plannedPieces().filter(p => p.source === 'extra').length;
      const cards = options.map((o, i) => `
        <label class="optcard${o === best ? ' best' : ''}">
          <input type="radio" name="opt" value="${i}"${o === best ? ' checked' : ''}>
          <div class="optprev">${LCO.LogView.pattern(Object.assign({}, ctx, { session: o.session, compact: true }))}</div>
          <div class="opttext">
            ${o === best ? '<span class="tag best">Highest value</span>' : ''}
            <b>${esc(o.title)}</b>
            <div class="optval">${fmt.eur(o.value)} <span class="${o.value - current.value >= 0 ? 'up' : 'down'}">${fmt.delta(o.value - current.value)}</span></div>
            <div class="note">${o.session.plannedPieces().length} pieces still to cut${extraCount(o) ? `, ${extraCount(o)} for other trees` : ''}</div>
            ${o.key === 'extras' && !extraCount(o) ? '<div class="note">None of the other-tree orders fit better here, so this is the same as the best plan without them.</div>' : ''}
          </div>
        </label>`).join('');
      const res = await LCO.Modal.open({
        title: 'New cutting plan for the rest of the wood',
        wide: true,
        body: `<p class="note">The plan before the defect was worth ${fmt.eur(current.value)} in total. These options were fully recalculated around the defect. Values are for the whole log, including what is already cut.</p>
               <div class="opts">${cards}</div>`,
        actions: [
          { label: 'Keep the old plan', value: 'keep-old' },
          { label: 'Use the selected plan', kind: 'primary', value: root => +root.querySelector('input[name=opt]:checked').value },
        ],
      });
      if (res.value === null || res.value === 'keep-old') return null;
      return options[res.value];
    }
  }

  LCO.ReplanDialog = ReplanDialog;
})(window.LCO = window.LCO || {});
