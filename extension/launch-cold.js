'use strict';
// executeScript already transferred the click to this document. The document's
// transient activation can survive the preference read, unlike the worker's.
(async () => {
  const { directToolbar } = await globalThis.IndependentPiPSettings.read();
  return directToolbar && navigator.userActivation.isActive
    ? globalThis.IndependentPiPOpen() : { ok: true, mode: 'choose' };
})();
