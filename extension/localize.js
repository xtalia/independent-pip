'use strict';
(() => {
  const { getMessage, subscribe } = IndependentPiPI18n;
  const render = () => {
    document.documentElement.lang = getMessage('language');
    for (const element of document.querySelectorAll('[data-i18n]')) {
      element.textContent = getMessage(element.dataset.i18n);
    }
    for (const element of document.querySelectorAll('[data-i18n-label]')) {
      element.setAttribute('aria-label', getMessage(element.dataset.i18nLabel));
    }
    for (const element of document.querySelectorAll('[data-i18n-title]')) {
      element.title = getMessage(element.dataset.i18nTitle);
    }
  };
  render();
  subscribe(render);
})();
