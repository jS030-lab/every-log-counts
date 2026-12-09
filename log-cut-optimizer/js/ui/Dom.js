/**
 * Small DOM helpers, number formatting and a promise-based modal dialog.
 */
(function (LCO) {
  'use strict';

  const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

  const loc = () => (LCO.I18n && LCO.I18n.lang === 'de' ? 'de-DE' : 'en-GB');
  const fmt = {
    eur: v => '€ ' + (Math.round(v * 100) / 100).toLocaleString(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    eur0: v => '€ ' + Math.round(v).toLocaleString(loc()),
    delta: v => (v >= 0 ? '+' : '−') + '€ ' + Math.abs(v).toLocaleString(loc(), { minimumFractionDigits: 2, maximumFractionDigits: 2 }),
    m3: v => v.toLocaleString(loc(), { minimumFractionDigits: 3, maximumFractionDigits: 3 }) + ' m³',
    pct: v => (v * 100).toLocaleString(loc(), { maximumFractionDigits: 1 }) + ' %',
    time: iso => new Date(iso).toLocaleTimeString(loc(), { hour: '2-digit', minute: '2-digit', second: '2-digit' }),
    mm: v => Math.round(v) + ' mm',
  };

  const qs = (sel, root) => (root || document).querySelector(sel);
  const qsa = (sel, root) => Array.from((root || document).querySelectorAll(sel));

  class Modal {
    /**
     * open({ title, body, actions: [{ label, value, kind }], wide })
     * resolves { value, root } when a button is pressed (value null on close).
     */
    static open(o) {
      return new Promise(resolve => {
        const wrap = document.createElement('div');
        wrap.className = 'modal-wrap';
        wrap.innerHTML = `<div class="modal${o.wide ? ' wide' : ''}" role="dialog" aria-modal="true" aria-label="${esc(o.title)}">
          <div class="modal-head"><h3>${esc(o.title)}</h3><button class="icon-btn" data-close aria-label="Close">×</button></div>
          <div class="modal-body">${o.body || ''}</div>
          <div class="modal-actions">${(o.actions || []).map((a, i) => `<button class="btn ${a.kind || ''}" data-i="${i}">${esc(a.label)}</button>`).join('')}</div>
        </div>`;
        document.body.appendChild(wrap);
        const done = value => { wrap.remove(); document.removeEventListener('keydown', onKey); resolve({ value, root: wrap }); };
        const onKey = e => { if (e.key === 'Escape') done(null); };
        document.addEventListener('keydown', onKey);
        wrap.addEventListener('click', e => {
          if (e.target === wrap || e.target.closest('[data-close]')) return done(null);
          const b = e.target.closest('[data-i]');
          if (b && b.closest('.modal-actions')) {
            const a = o.actions[+b.dataset.i];
            if (a.validate && !a.validate(wrap)) return;
            const val = typeof a.value === 'function' ? a.value(wrap) : a.value;
            done(val);
          }
        });
        if (o.onMount) o.onMount(wrap, done);
        const first = wrap.querySelector('input,select,textarea,.btn.primary');
        if (first) first.focus();
      });
    }

    static toast(msg) {
      const t = document.createElement('div');
      t.className = 'toast';
      t.textContent = msg;
      document.body.appendChild(t);
      setTimeout(() => t.classList.add('out'), 2600);
      setTimeout(() => t.remove(), 3100);
    }
  }

  LCO.Dom = { esc, fmt, qs, qsa };
  LCO.Modal = Modal;
})(window.LCO = window.LCO || {});
