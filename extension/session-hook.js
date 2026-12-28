// MAIN world, top frame of an explicitly enabled site. No extension APIs here.
// Keep the site's callbacks in this closure; Chrome still gets the originals.
(() => {
  'use strict';
  const session = navigator.mediaSession;
  if (!session) return;
  const register = session.setActionHandler;
  const position = session.setPositionState;
  const handlers = new Map();
  const allowed = new Set(['play', 'pause', 'previoustrack', 'nexttrack', 'seekto', 'seekforward', 'seekbackward']);
  let timeline;
  function setActionHandler(action, handler) {
    const result = Reflect.apply(register, this, arguments);
    if (this === session && allowed.has(action)) {
      if (handler == null) handlers.delete(action);
      else handlers.set(action, handler);
    }
    return result;
  }
  function setPositionState(state) {
    const result = Reflect.apply(position, this, arguments);
    if (this === session) {
      timeline = Number.isFinite(state?.duration) ? [state.duration, state.position ?? 0, state.playbackRate ?? 1, performance.now()] : undefined;
    }
    return result;
  }
  session.setActionHandler = setActionHandler;
  session.setPositionState = setPositionState;
  function handle(event) {
    if (event.target !== document) return;
    const { action, value } = event.detail || {};
    if (action === 'inspect') {
      document.dispatchEvent(new CustomEvent('independent-pip:session-state', {
        detail: JSON.stringify([[...handlers.keys()], timeline]),
      }));
      return;
    }
    if (action === 'detach') {
      document.removeEventListener('independent-pip:session', handle);
      if (session.setActionHandler === setActionHandler) delete session.setActionHandler;
      if (session.setPositionState === setPositionState) delete session.setPositionState;
      handlers.clear();
      timeline = undefined;
      return;
    }
    const handler = handlers.get(action);
    if (!handler) return;
    const details = { action };
    if (action.startsWith('seek')) {
      if (!Number.isFinite(value) || value < 0) return;
      if (action === 'seekto') details.seekTime = value;
      else details.seekOffset = value;
    }
    // Claim before calling: an exception or an async callback must not cause a
    // second play/pause or track change through the DOM fallback.
    event.preventDefault();
    handler(details);
  }
  document.addEventListener('independent-pip:session', handle);
})();
