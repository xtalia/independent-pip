'use strict';
(() => {
  document.documentElement.lang = chrome.i18n.getMessage('language') || document.documentElement.lang;
  for (const element of document.querySelectorAll('[data-i18n]')) {
    const text = chrome.i18n.getMessage(element.dataset.i18n);
    if (text) element.textContent = text;
  }
  for (const element of document.querySelectorAll('[data-i18n-label]')) {
    const label = chrome.i18n.getMessage(element.dataset.i18nLabel);
    if (label) element.setAttribute('aria-label', label);
  }
  for (const element of document.querySelectorAll('[data-i18n-title]')) {
    const title = chrome.i18n.getMessage(element.dataset.i18nTitle);
    if (title) element.title = title;
  }
})();
