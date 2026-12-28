// Shared wire contract. This module has no browser side effects.
(() => {
  'use strict';
  const validId = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
  const validDocumentId = value => typeof value === 'string' && /^[a-f0-9]{32}$/i.test(value);
  const frameScripts = Object.freeze(['i18n.js', 'media.js', 'pip-frame.js']);
  const scripts = Object.freeze([...frameScripts, 'settings.js', 'yandex-music.js', 'pip-music.js', 'pip-tracks.js', 'pip-view.js', 'pip-drag.js', 'pip-source-overlay.js', 'pip-capture.js', 'pip-fps.js', 'pip.js']);
  const failure = error => ({ ok: false, message: String(error?.message || error) });
  const pickerSender = (runtime, sender) => sender.id === runtime.id && sender.url?.split('?')[0] === runtime.getURL('picker.html');
  globalThis.IndependentPiPProtocol = Object.freeze({ validId, validDocumentId, scripts, frameScripts, failure, pickerSender });
})();
