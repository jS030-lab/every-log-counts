/**
 * Shown after a defect is confirmed: the alternatives side by side with a
 * preview and their total value, so the sawyer can choose before cutting on.
 */
(function (LCO) {
  'use strict';

  const { esc, fmt } = LCO.Dom;
  const T = (x, v) => LCO.t(x, v);

  class ReplanDialog {
    /**
     * options: [{ key, title, session (preview), value }]
     * current: { value } of the plan before the defect
     */
    static async choose(options, current, ctx) {
      const best = options.reduce((m, o) => (o.value > m.value ? o : m), options[0]);
      const extraCount = o => o.session.plannedPieces().reduce((a, p) => a + (p.cuts || []).filter(c => c.source === 'extra').length, 0);
      const cards = options.map((o, i) => `
        <label class="optcard${o === best ? ' best' : ''}">
          <input type="radio" name="opt" value="${i}"${o === best ? ' checked' : ''}>
          <div class="optprev">${LCO.LogView.pattern(Object.assign({}, ctx, { session: o.session, compact: true }))}</div>
          <div class="opttext">
            ${o === best ? `<span class="tag best">${T('Highest value')}</span>` : ''}
            <b>${esc(T(o.title))}</b>
            <div class="optval">${fmt.eur(o.value)} <span class="${o.value - current.value >= 0 ? 'up' : 'down'}">${fmt.delta(o.value - current.value)}</span></div>
            <div class="note">${T('{n} pieces still to cut', { n: o.session.plannedPieces().length })}${extraCount(o) ? `, ${T('{n} for other trees', { n: extraCount(o) })}` : ''}</div>
            ${o.key === 'extras' && !extraCount(o) ? `<div class="note">${T('None of the other-tree orders fit better here, so this is the same as the best plan without them.')}</div>` : ''}
          </div>
        </label>`).join('');
      const res = await LCO.Modal.open({
        title: T('New cutting plan for the rest of the wood'),
        wide: true,
        body: `<p class="note">${T('The plan before the defect was worth {v} in total. These options were fully recalculated around the defect. Values are for the whole log, including what is already cut.', { v: fmt.eur(current.value) })}</p>
               <div class="opts">${cards}</div>`,
        actions: [
          { label: T('Keep the old plan'), value: 'keep-old' },
          { label: T('Use the selected plan'), kind: 'primary', value: root => +root.querySelector('input[name=opt]:checked').value },
        ],
      });
      if (res.value === null || res.value === 'keep-old') return null;
      return options[res.value];
    }
  }

  LCO.ReplanDialog = ReplanDialog;
})(window.LCO = window.LCO || {});
