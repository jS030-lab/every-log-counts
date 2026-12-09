/**
 * Left column, part 2: price matrix (sizes the log is cut into) and extra
 * orders planned for other trees, imported from Excel or CSV.
 */
(function (LCO) {
  'use strict';

  const { esc } = LCO.Dom;
  const T = (x, v) => LCO.t(x, v);

  class ProductPanel {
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
      if (el.type === 'file') {
        const f = el.files && el.files[0];
        if (f) (el.dataset.imp === 'matrix' ? a.importMatrix(f) : a.importExtras(f));
        el.value = '';
        return;
      }
      if (el.dataset.p) {
        const p = a.state.matrix.get(el.dataset.p);
        if (!p) return;
        const f = el.dataset.f;
        if (f === 'enabled') p.enabled = el.checked;
        else if (f === 'zone') p.zone = el.value;
        else if (f === 'maxQty') p.maxQty = el.value === '' ? null : Math.max(0, parseInt(el.value, 10) || 0);
        else if (f === 'len') p.len = parseFloat(el.value) > 0 ? parseFloat(el.value) : null;
        else p[f] = parseFloat(el.value) || 0;
        a.changed();
      } else if (el.dataset.x) {
        const r = a.state.extras.rows.find(x => x.id === el.dataset.x);
        if (!r) return;
        const f = el.dataset.f;
        r[f] = f === 'use' ? el.checked : (f === 'order' || f === 'tree' ? el.value : (f === 'len' ? (parseFloat(el.value) > 0 ? parseFloat(el.value) : null) : parseFloat(el.value) || 0));
        a.changed();
      } else if (el.dataset.k === 'useExtras') {
        a.state.useExtras = el.checked;
        a.changed();
      }
    }

    _click(e) {
      const a = this.app, b = e.target.closest('button');
      if (!b) return;
      const act = b.dataset.act;
      if (act === 'add-p') { a.state.matrix.add({ t: 40, w: 100, price: 450, zone: 'any' }); a.changed(true); }
      if (b.dataset.delp) { a.state.matrix.remove(b.dataset.delp); a.changed(true); }
      if (b.dataset.delx) { a.state.extras.rows = a.state.extras.rows.filter(r => r.id !== b.dataset.delx); a.changed(true); }
      if (act === 'reset-p') { a.state.matrix = LCO.PriceMatrix.defaults(); a.changed(true); }
      if (act === 'export-p') a.copyText(JSON.stringify(a.state.matrix.toJSON().map(({ t, w, len, price, zone, maxQty }) => ({ t, w, len, price, zone, maxQty })), null, 2), LCO.t('Order list copied as JSON.'));
      if (act === 'sample-x') a.loadSampleExtras();
      if (act === 'clear-x') { a.state.extras = new LCO.ExtraOrders([]); a.changed(true); }
    }

    render(force) {
      const a = this.app, st = a.state, lock = a.isLocked();
      const sig = [lock, st.matrix.products.map(p => p.id).join(','), st.extras.rows.map(r => r.id).join(','), LCO.I18n.lang, st.log.length].join('|');
      if (!force && sig === this._sig) return;
      this._sig = sig;
      const dis = lock ? ' disabled' : '';
      const zones = LCO.ZONES;
      const zoneName = { center: T('Centre'), side: T('Side'), any: T('Both') };
      this.root.innerHTML = `
      <section class="card">
        <h2>${T('Orders and prices')}</h2>
        <p class="note">${T('Everything you need, with length, quantity and price. It may be far more than one log gives: the plan picks the combination with the highest value. “Plan” shows how many the current plan cuts. Empty length = whole log. Sample prices: replace them with yours.')}</p>
        <div class="scroll"><table class="grid">
          <thead><tr><th>${T('Use')}</th><th>T</th><th>W</th><th>L</th><th>€/m³</th><th>${T('Zone')}</th><th title="${T('Ordered quantity (empty = as many as possible)')}">${T('Qty')}</th><th class="n">${T('Plan')}</th><th></th></tr></thead>
          <tbody>${st.matrix.products.map(p => `<tr>
            <td><input type="checkbox" data-p="${p.id}" data-f="enabled"${p.enabled ? ' checked' : ''} aria-label="Use ${p.label}"${dis}></td>
            <td><input type="number" data-p="${p.id}" data-f="t" value="${p.t}" aria-label="Thickness"${dis}></td>
            <td><input type="number" data-p="${p.id}" data-f="w" value="${p.w}" aria-label="Width"${dis}></td>
            <td><input type="number" data-p="${p.id}" data-f="len" value="${p.len || ''}" placeholder="${a.state.log.length}" aria-label="${T('Length (mm)')}"${dis}></td>
            <td><input type="number" data-p="${p.id}" data-f="price" value="${p.price}" aria-label="Price per m³"${dis}></td>
            <td><select data-p="${p.id}" data-f="zone" aria-label="Zone"${dis}>${zones.map(z => `<option value="${z}"${z === p.zone ? ' selected' : ''}>${zoneName[z]}</option>`).join('')}</select></td>
            <td><input type="number" data-p="${p.id}" data-f="maxQty" value="${p.maxQty == null ? '' : p.maxQty}" placeholder="∞" aria-label="Ordered quantity"${dis}></td>
            <td class="n" data-pc="${p.id}">–</td>
            <td><button class="icon-btn" data-delp="${p.id}" aria-label="Remove size"${dis}>×</button></td></tr>`).join('')}</tbody>
        </table></div>
        <div class="row-btns">
          <button class="btn small" data-act="add-p"${dis}>${T('+ Add size')}</button>
          <label class="btn small file${lock ? ' off' : ''}">${T('Import')}<input type="file" data-imp="matrix" accept=".xlsx,.xls,.csv,.json"${dis}></label>
          <button class="btn small" data-act="export-p">${T('Copy JSON')}</button>
          <button class="btn small ghost" data-act="reset-p"${dis}>${T('Sample list')}</button>
        </div>
        <p class="note">${T('Zone: Centre = beams from the heart, Side = boards from the outer wood, Both = either. L = length in mm.')}</p>
      </section>
      <section class="card">
        <h2>${T('Orders from other trees')}</h2>
        <p class="note">${T('Sizes planned for other logs. When a defect spoils part of this log, the replanning can fit these in instead.')}</p>
        <div class="row-btns">
          <label class="btn small file">${T('Import Excel / CSV')}<input type="file" data-imp="extras" accept=".xlsx,.xls,.csv,.json"></label>
          <button class="btn small" data-act="sample-x">${T('Load sample')}</button>
          ${st.extras.rows.length ? `<button class="btn small ghost" data-act="clear-x">${T('Clear')}</button>` : ''}
        </div>
        ${st.extras.rows.length ? `<div class="scroll"><table class="grid">
          <thead><tr><th>${T('Use')}</th><th>${T('Order')}</th><th>${T('Size')}</th><th>L</th><th>${T('Qty')}</th><th>€/m³</th><th></th></tr></thead>
          <tbody>${st.extras.rows.map(r => `<tr>
            <td><input type="checkbox" data-x="${r.id}" data-f="use"${r.use ? ' checked' : ''} aria-label="Use order"></td>
            <td class="small nowrap">${esc(r.order)}<br><span class="note">${esc(r.tree)}</span></td>
            <td class="n">${r.t}×${r.w}</td>
            <td><input type="number" data-x="${r.id}" data-f="len" value="${r.len || ''}" placeholder="${a.state.log.length}" aria-label="${T('Length (mm)')}"></td>
            <td><input type="number" data-x="${r.id}" data-f="qty" value="${r.qty}" aria-label="Quantity"></td>
            <td><input type="number" data-x="${r.id}" data-f="price" value="${r.price}" aria-label="Price per m³"></td>
            <td><button class="icon-btn" data-delx="${r.id}" aria-label="Remove order">×</button></td></tr>`).join('')}</tbody>
        </table></div>
        <label class="f"><span>${T('Also use them in the first plan')}</span><input type="checkbox" data-k="useExtras"${st.useExtras ? ' checked' : ''}${dis}></label>` : `<p class="note">${T('Columns: Order, Tree, Thickness, Width, Length, Qty, Price €/m³ (German names work too).')}</p>`}
      </section>`;
    }
  }

  LCO.ProductPanel = ProductPanel;
})(window.LCO = window.LCO || {});
