// Pick a source video beneath the page's controls without clicking the site.
(() => {
  'use strict';
  globalThis.__independentPiPCancelPick?.();
  const media = IndependentPiPMedia;
  const i18n = globalThis.IndependentPiPI18n || chrome.i18n;
  const overlay = document.createElement('div');
  overlay.dataset.independentPipPick = '';
  overlay.style.cssText = 'all:initial!important;position:fixed!important;inset:0!important;z-index:2147483647!important;cursor:crosshair!important;display:block!important;pointer-events:auto!important';
  const shadow = overlay.attachShadow({ mode: 'closed' });
  const outline = document.createElement('div');
  outline.style.cssText = 'position:fixed;outline:3px solid #639bff;background:#639bff30;pointer-events:none';
  const hint = document.createElement('div');
  hint.style.cssText = 'position:fixed;top:14px;left:50%;transform:translateX(-50%);background:#182748;color:white;border-radius:8px;padding:10px 16px;font:15px system-ui;pointer-events:none';
  shadow.append(outline, hint);
  overlay.tabIndex = -1;
  document.documentElement.append(overlay);
  overlay.focus({ preventScroll: true });
  const controller = new AbortController();
  const options = { capture: true, signal: controller.signal };
  const cancel = () => {
    controller.abort();
    overlay.remove();
    delete globalThis.__independentPiPCancelPick;
  };
  globalThis.__independentPiPCancelPick = cancel;
  window.addEventListener('pagehide', cancel, options);
  window.addEventListener('keydown', event => {
    if (event.key === 'Escape') { event.preventDefault(); event.stopImmediatePropagation(); cancel(); }
  }, options);
  function eligible(video) {
    const reason = media.unavailableReason(video);
    return !reason || reason === 'notReady';
  }
  function targetAt(event) {
    const stack = document.elementsFromPoint(event.clientX, event.clientY);
    let best;
    for (const video of candidates) {
      if (!video.isConnected || !eligible(video) || !video.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) continue;
      const box = video.getBoundingClientRect();
      let x = box.left, y = box.top, node = video;
      while (node.ownerDocument !== document) {
        node = node.ownerDocument.defaultView.frameElement;
        const frame = node.getBoundingClientRect();
        x += frame.left + node.clientLeft;
        y += frame.top + node.clientTop;
      }
      if (event.clientX < x || event.clientX >= x + box.width || event.clientY < y || event.clientY >= y + box.height) continue;
      while (node.getRootNode().host) node = node.getRootNode().host;
      const index = stack.indexOf(node);
      const rank = index < 0 ? Infinity : index;
      if (!best || rank < best.rank) best = { video, rank, x, y, width: box.width, height: box.height };
    }
    return best;
  }
  let candidates;
  function localize() {
    hint.lang = i18n.getMessage('language');
    hint.textContent = i18n.getMessage(candidates.some(eligible) ? 'pickPlayerHint' : 'pickPlayerEmpty');
  }
  function refresh() {
    candidates = media.collect().filter(item => item !== document.documentElement);
    localize();
    outline.hidden = true;
  }
  refresh();
  const unsubscribe = i18n.subscribe?.(localize);
  const observer = new MutationObserver(refresh);
  observer.observe(document, { childList: true, subtree: true });
  controller.signal.addEventListener('abort', () => {
    unsubscribe?.();
    observer.disconnect();
  }, { once: true });
  window.addEventListener('scroll', () => { outline.hidden = true; }, options);
  overlay.addEventListener('pointermove', event => {
    const rect = targetAt(event);
    outline.hidden = !rect;
    if (rect) Object.assign(outline.style, { left: `${rect.x}px`, top: `${rect.y}px`, width: `${rect.width}px`, height: `${rect.height}px` });
  }, options);
  overlay.addEventListener('click', async event => {
    event.preventDefault();
    event.stopImmediatePropagation();
    if (!event.isTrusted || event.button !== 0) return;
    const match = targetAt(event);
    if (!match) { refresh(); return; }
    cancel();
    const result = await chrome.runtime.sendMessage({ type: 'independent-pip:player-picked',
      videoId: media.id(match.video), start: media.unavailableReason(match.video) === 'notReady',
    }).catch(error => ({ ok: false, message: error.message }));
    if (!result.ok) {
      overlay.style.setProperty('pointer-events', 'none', 'important');
      outline.remove();
      hint.textContent = result.message;
      document.documentElement.append(overlay);
      setTimeout(() => overlay.remove(), 5000);
    }
  }, options);
  return { ok: true };
})();
