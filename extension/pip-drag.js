// Pointer gestures and the latest-position queue for one owned PiP window.
(() => {
  'use strict';
  const attach = ({ document: doc, preview, pipWindow, signal, nonce, sendMessage, createGesture, onError, onBoundary }) => {
    const abort = new AbortController();
    const listen = (target, type, handler) => target.addEventListener(type, handler, { signal: abort.signal });
    let drag;
    let dragFrame;
    let suppressClick = false;
    let dragQueue = Promise.resolve();
    let pendingMove;
    const dragCommand = (type, data = {}) => {
      // Keep at most one unsent position; never replay old pointer samples.
      // Start/end remain ordering barriers between independent gestures.
      if (type === 'drag-move' && pendingMove?.data.gesture === data.gesture) {
        pendingMove.data = data;
        return;
      }
      const command = { type, data };
      pendingMove = type === 'drag-move' ? command : undefined;
      dragQueue = dragQueue.catch(() => {}).then(async () => {
        if (pendingMove === command) pendingMove = undefined;
        if (abort.signal.aborted) return;
        const message = { type: `independent-pip:${command.type}`, nonce, ...command.data };
        if (command.type === 'drag-move') {
          const { availLeft, availTop, availWidth, availHeight } = pipWindow.screen;
          message.workArea = [availLeft, availTop, availWidth, availHeight];
        }
        const response = await sendMessage(message);
        if (!response?.ok) {
          const i18n = globalThis.IndependentPiPI18n || chrome.i18n;
          throw new Error(response?.message || i18n.getMessage('pipWindowUnavailable'));
        }
        if (!abort.signal.aborted && drag?.gesture === command.data.gesture && command.type === 'drag-move') onBoundary?.(response.limited === true);
      }).catch(error => {
        if (!abort.signal.aborted) onError(error);
      });
    };
    const flushDrag = () => {
      pipWindow.cancelAnimationFrame(dragFrame);
      dragFrame = undefined;
      if (drag?.moved && drag.latest) {
        dragCommand('drag-move', { gesture: drag.gesture, sequence: ++drag.sequence, ...drag.latest });
        drag.latest = null;
      }
    };
    const sample = event => {
      if (!drag || !event.isTrusted || event.pointerId !== drag.pointerId) return false;
      const dx = Math.round(event.screenX - drag.x), dy = Math.round(event.screenY - drag.y);
      if (!drag.moved && Math.abs(dx) <= 4 && Math.abs(dy) <= 4) return false;
      drag.moved = true;
      if (drag.last?.dx !== dx || drag.last?.dy !== dy) drag.latest = drag.last = { dx, dy };
      return true;
    };
    const finishDrag = () => {
      if (!drag) return;
      flushDrag();
      suppressClick = drag.moved;
      dragCommand('drag-end', { gesture: drag.gesture });
      const pointerId = drag.pointerId;
      drag = undefined;
      onBoundary?.(false);
      preview.style.cursor = '';
      if (preview.hasPointerCapture(pointerId)) preview.releasePointerCapture(pointerId);
    };
    listen(preview, 'pointerdown', event => {
      suppressClick = false;
      if (!event.isTrusted || event.button !== 0 || doc.body.dataset.dragAvailable !== 'true') return;
      drag = { pointerId: event.pointerId, x: event.screenX, y: event.screenY, gesture: createGesture(), sequence: 0, moved: false };
      preview.setPointerCapture(event.pointerId);
      dragCommand('drag-start', { gesture: drag.gesture });
    });
    listen(preview, 'pointermove', event => {
      if (!sample(event)) return;
      event.preventDefault();
      preview.style.cursor = 'grabbing';
      if (drag.latest && dragFrame === undefined) dragFrame = pipWindow.requestAnimationFrame(flushDrag);
    });
    listen(preview, 'pointerup', event => {
      if (!event.isTrusted || event.pointerId !== drag?.pointerId) return;
      sample(event);
      finishDrag();
    });
    for (const type of ['pointercancel', 'lostpointercapture']) {
      listen(preview, type, event => {
        if (event.isTrusted && event.pointerId === drag?.pointerId) finishDrag();
      });
    }
    listen(pipWindow, 'blur', finishDrag);
    const shouldSuppressClick = (event) => {
      if (suppressClick && event.detail !== 0) { suppressClick = false; return true; }
      return false;
    };
    const cleanup = () => {
      abort.abort();
      pipWindow.cancelAnimationFrame(dragFrame);
      dragFrame = undefined;
      pendingMove = undefined;
      const pointerId = drag?.pointerId;
      drag = undefined;
      suppressClick = false;
      preview.style.cursor = '';
      if (pointerId !== undefined && preview.hasPointerCapture(pointerId)) preview.releasePointerCapture(pointerId);
    };
    if (signal.aborted) cleanup();
    else signal.addEventListener('abort', cleanup, { once: true, signal: abort.signal });
    return { cleanup, shouldSuppressClick };
  };
  globalThis.IndependentPiPDrag = Object.freeze({ attach });
})();
