/**
 * Left column, part 1: log measurements, known defects and optimizer settings.
 * Re-renders only when its structure changes, so typing never loses focus.
 */
(function (LCO) {
  'use strict';

  const { esc } = LCO.Dom;
  const T = (x, v) => LCO.t(x, v);

  class InputPanel {
    constructor(root, app) {
      this.root = root;
      this.app = app;
      this._sig = '';
      root.addEventListener('input', e => this._input(e));
      root.addEventListener('change', e => this._input(e));
      root.addEventListener('click', e => this._click(e));
    }

    _input(e) {
      const el = e.target, a = this.app;
      if (el.dataset.k) {
        const [obj, key] = el.dataset.k.split('.');
        a.state[obj][key] = el.type === 'checkbox' ? el.checked : (el.type === 'number' ? parseFloat(el.value) || 0 : el.value);
        a.changed();
      } else if (el.dataset.def) {
        const d = a.state.expected.find(x => x.id === el.dataset.def);
        if (!d) return;
        const f = el.dataset.f;
        d[f] = f === 'type' ? el.value : parseFloat(el.value) || 0;
        a.changed();
      }
    }

    _click(e) {
      const a = this.app, b = e.target.closest('button');
      if (!b) return;
      if (b.dataset.act === 'add-def') { a.state.expected.push(new LCO.Defect({ x: 0, y: 90, d: 25, type: 'Knot' })); a.changed(true); }
      if (b.dataset.del) { a.state.expected = a.state.expected.filter(d => d.id !== b.dataset.del); a.changed(true); }
      if (b.dataset.act === 'sample') a.loadSampleLog();
    }

    render(force) {
      const a = this.app, st = a.state, lock = a.isLocked();
      const sig = [lock, st.expected.map(d => d.id).join(','), st.sampleN, LCO.I18n.lang].join('|');
      if (!force && sig === this._sig) return;
      this._sig = sig;
      const dis = lock ? ' disabled' : '';
      const num = (k, label, extra) => `<label class="f"><span>${label}</span><input type="number" data-k="${k}" value="${esc(k.split('.').reduce((o, p) => o[p], st))}"${extra || ''}${dis}></label>`;
      const types = LCO.DEFECT_TYPES;
      this.root.innerHTML = `
      <section class="card">
        <h2>${T('Log')}</h2>
        ${num('log.d', T('Ø small end, under bark (mm)'), ' min="100" step="5"')}
        ${num('log.bark', T('Bark thickness (mm)'), ' min="0"')}
        ${num('log.length', T('Length (mm)'), ' min="500" step="100"')}
        ${num('log.pithX', T('Pith offset X (mm)'))}
        ${num('log.pithY', T('Pith offset Y (mm)'))}
        <button class="btn small" data-act="sample"${dis}>${T('Load sample log')}</button>
      </section>
      <section class="card">
        <h2>${T('Known defects')}</h2>
        <p class="note">${T('Expected from the outside or a scan. Defects found while cutting are added from the cutting screen.')}</p>
        <div class="scroll"><table class="grid">
          <thead><tr><th>X</th><th>Y</th><th>Ø</th><th>${T('Type')}</th><th></th></tr></thead>
          <tbody>${st.expected.map(d => `<tr>
            <td><input type="number" data-def="${d.id}" data-f="x" value="${Math.round(d.x)}" aria-label="X"${dis}></td>
            <td><input type="number" data-def="${d.id}" data-f="y" value="${Math.round(d.y)}" aria-label="Y"${dis}></td>
            <td><input type="number" data-def="${d.id}" data-f="d" value="${d.d}" aria-label="Diameter"${dis}></td>
            <td><select data-def="${d.id}" data-f="type" aria-label="Type"${dis}>${types.map(t => `<option value="${t}"${t === d.type ? ' selected' : ''}>${T(t)}</option>`).join('')}</select></td>
            <td><button class="icon-btn" data-del="${d.id}" aria-label="${T('Remove defect')}"${dis}>×</button></td></tr>`).join('') || `<tr><td colspan="5" class="note">${T('None. Click on the log to add one.')}</td></tr>`}</tbody>
        </table></div>
        <button class="btn small" data-act="add-def"${dis}>${T('+ Add defect')}</button>
      </section>
      <section class="card">
        <h2>${T('Settings')}</h2>
        ${num('settings.kerf', T('Saw kerf (mm)'), ' min="0" step="0.5"')}
        ${num('settings.margin', T('Safety margin round defects (mm)'), ' min="0"')}
        ${num('settings.maxCenterRows', T('Max centre rows'), ' min="1" max="4"')}
        <label class="f"><span>${T('Keep the pith in the centre block')}</span><input type="checkbox" data-k="settings.keepPith"${st.settings.keepPith ? ' checked' : ''}${dis}></label>
        <label class="f"><span>${T('Turn the log to avoid defects')}</span><input type="checkbox" data-k="settings.allowRotate"${st.settings.allowRotate !== false ? ' checked' : ''}${dis}></label>
        <label class="f"><span>${T('Precision')}</span><select data-k="settings.resolution"${dis}>
          <option value="2"${+st.settings.resolution === 2 ? ' selected' : ''}>${T('2 mm (fast)')}</option>
          <option value="1"${+st.settings.resolution === 1 ? ' selected' : ''}>${T('1 mm (exact, slower)')}</option></select></label>
        <label class="f"><span>${T('Optimise for')}</span><select data-k="settings.mode"${dis}>
          <option value="value"${st.settings.mode === 'value' ? ' selected' : ''}>${T('Sales value (€)')}</option>
          <option value="volume"${st.settings.mode === 'volume' ? ' selected' : ''}>${T('Volume yield (m³)')}</option></select></label>
      </section>`;
    }
  }

  LCO.InputPanel = InputPanel;
})(window.LCO = window.LCO || {});
