/** Entry point. */
(function (LCO) {
  'use strict';
  function start() {
    try {
      window.app = new LCO.App();
    } catch (e) {
      document.body.insertAdjacentHTML('afterbegin', `<div class="fatal">The app could not start: ${LCO.Dom ? LCO.Dom.esc(e.message) : e.message}</div>`);
      throw e;
    }
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', start);
  else start();
})(window.LCO = window.LCO || {});
