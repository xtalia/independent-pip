// Chrome chooses the manifest language. A manual selection is shared with isolated
// worlds as plain strings, so no extension resources need to be web-accessible.
(() => {
  'use strict';
  if (globalThis.IndependentPiPI18n) return;
  const key = 'uiLanguage';
  const locales = ['en', 'ru', 'de', 'fr', 'es', 'zh_CN', 'ja', 'pl', 'uk', 'pt_BR'];
  const listeners = new Set();
  let current;
  let revision = 0;
  const apply = value => {
    const previous = current?.code;
    current = value;
    if (previous !== current?.code) for (const listener of listeners) listener();
  };
  const changed = (changes, area) => {
    if (area !== 'local' || !changes[key]) return;
    revision++;
    apply(changes[key].newValue);
  };
  const refresh = async () => {
    const request = ++revision;
    const stored = await chrome.storage.local.get(key);
    if (request === revision) apply(stored[key]);
  };
  // Discovery scans many tabs. Read the catalog only when a UI is actually shown.
  const extensionPage = location.protocol === 'chrome-extension:';
  const ready = extensionPage ? refresh() : Promise.resolve();
  const subscribe = listener => {
    if (!listeners.size) {
      chrome.storage.onChanged.addListener(changed);
      if (!extensionPage) refresh().catch(error => console.error(error));
    }
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
      if (!listeners.size) chrome.storage.onChanged.removeListener(changed);
    };
  };
  const getMessage = (name, value) => {
    const text = current?.strings[name];
    if (typeof text !== 'string') return chrome.i18n.getMessage(name, value);
    return value === undefined ? text : text.replace(/\$value\$|\$1/g, () => value);
  };
  const setLanguage = code => navigator.locks.request(key, async () => {
    if (code === 'auto') return chrome.storage.local.remove(key);
    if (!locales.includes(code)) throw new RangeError(code);
    const response = await fetch(chrome.runtime.getURL(`_locales/${code}/messages.json`));
    if (!response.ok) throw new Error(response.statusText);
    const catalog = await response.json();
    const strings = Object.fromEntries(Object.entries(catalog).map(([id, entry]) => [id, entry.message]));
    await chrome.storage.local.set({ [key]: { code, strings } });
  });
  globalThis.IndependentPiPI18n = Object.freeze({ getMessage, ready, subscribe, setLanguage,
    get language() { return current?.code || 'auto'; } });
})();
