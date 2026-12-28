// Own-window binding, durable session identity and ordered drag commands.
(() => {
  'use strict';
  const screenBoundaryError = 'Invalid value for bounds. Bounds must be at least 50% within visible screen space.';
  const clipMove = (win, left, top, workArea) => {
    if (!Array.isArray(workArea) || workArea.length !== 4 || !workArea.every(Number.isSafeInteger)) return;
    const [x, y, width, height] = workArea;
    const visible = (px, py) => {
      const w = Math.max(0, Math.min(px + win.width, x + width) - Math.max(px, x));
      const h = Math.max(0, Math.min(py + win.height, y + height) - Math.max(py, y));
      return 2 * w * h >= win.width * win.height;
    };
    if (visible(left, top)) return;
    // A native title-bar move can leave less than half visible. Recover from
    // a legal anchor on the same display, ignoring stale, disjoint screen data.
    if (!visible(win.left, win.top)) {
      if (width < win.width || height < win.height || win.left >= x + width || win.top >= y + height ||
          win.left + win.width <= x || win.top + win.height <= y) return;
      win = {
        ...win,
        left: Math.max(x, Math.min(left, x + width - win.width)),
        top: Math.max(y, Math.min(top, y + height - win.height)),
      };
    }

    // Search the continuous segment: rounding samples can introduce gaps in the legal region.
    const dx = left - win.left, dy = top - win.top;
    const steps = Math.max(Math.abs(dx), Math.abs(dy));
    let good = 0, bad = 1;
    while ((bad - good) * steps > .25) {
      const scale = (good + bad) / 2;
      if (visible(win.left + dx * scale, win.top + dy * scale)) good = scale;
      else bad = scale;
    }
    // Check the integer neighbours of both ends of the bracket, including an exact edge pixel.
    const minLeft = Math.floor(win.left + Math.min(dx * good, dx * bad));
    const maxLeft = Math.ceil(win.left + Math.max(dx * good, dx * bad));
    const minTop = Math.floor(win.top + Math.min(dy * good, dy * bad));
    const maxTop = Math.ceil(win.top + Math.max(dy * good, dy * bad));
    let closest = dx ** 2 + dy ** 2, clippedLeft, clippedTop;
    for (let px = minLeft; px <= maxLeft; px++) {
      for (let py = minTop; py <= maxTop; py++) {
        const distance = (left - px) ** 2 + (top - py) ** 2;
        if (distance < closest && visible(px, py)) {
          closest = distance;
          clippedLeft = px;
          clippedTop = py;
        }
      }
    }
    if (clippedLeft !== undefined) return { left: clippedLeft, top: clippedTop };
  };

  const create = ({ chrome, userAgent = navigator.userAgent }) => {
    const opening = new Map();
    const queues = new Map();
    const bindingKey = tabId => `pipWindow:${tabId}`;
    const { validId, pickerSender } = IndependentPiPProtocol;
    // Only virtual HeadlessChrome PiP windows may report alwaysOnTop=false.
    const headless = /HeadlessChrome\//.test(userAgent);
    const ownedWindow = async (binding) => {
      const win = await chrome.windows.get(binding.windowId, { populate: true });
      if (win.id === binding.sourceWindowId || (!win.alwaysOnTop && !headless) || win.tabs?.length !== 1 || win.tabs[0].id !== binding.childTabId || win.tabs[0].openerTabId !== binding.sourceTabId) throw new Error(chrome.i18n.getMessage('bindingInvalid'));
      return win;
    };
    const moveWindow = async (id, bounds) => {
      try { await chrome.windows.update(id, bounds); return true; }
      catch (error) {
        if (error?.message !== screenBoundaryError) throw error;
        return false;
      }
    };
    async function handleDrag(message, sender) {
      if (sender.frameId !== 0 || !Number.isInteger(sender.tab?.id) || !validId(message.nonce)) throw new Error(chrome.i18n.getMessage('invalidCommandSource'));
      const key = bindingKey(sender.tab.id);
      if (message.type === 'independent-pip:bind') {
        // The trusted chooser can open its own Document PiP without script injection.
        const snapshot = pickerSender(chrome.runtime, sender) && Array.isArray(message.priorWindowIds)
          ? new Set(message.priorWindowIds) : await opening.get(sender.tab.id);
        if (!snapshot) throw new Error(chrome.i18n.getMessage('notOpenedByExtension'));
        const candidates = (await chrome.windows.getAll({ populate: true })).filter(win => !snapshot.has(win.id) && win.id !== sender.tab.windowId && (win.alwaysOnTop || headless) && win.tabs?.length === 1 && win.tabs[0].openerTabId === sender.tab.id);
        if (candidates.length !== 1) throw new Error(chrome.i18n.getMessage('ambiguousWindow'));
        const win = candidates[0];
        await chrome.storage.session.set({ [key]: { nonce: message.nonce, windowId: win.id, childTabId: win.tabs[0].id, sourceTabId: sender.tab.id, sourceWindowId: sender.tab.windowId } });
        return { ok: true };
      }
      const binding = (await chrome.storage.session.get(key))[key];
      if (!binding || binding.nonce !== message.nonce || binding.sourceTabId !== sender.tab.id) throw new Error(chrome.i18n.getMessage('commandForClosedWindow'));
      if (message.type === 'independent-pip:release') { await chrome.storage.session.remove(key); return { ok: true }; }
      const win = await ownedWindow(binding);
      let limited = false;
      if (!validId(message.gesture)) throw new Error(chrome.i18n.getMessage('invalidGesture'));
      if (message.type === 'independent-pip:drag-start') binding.drag = { gesture: message.gesture, left: win.left, top: win.top, sequence: 0 };
      else {
        if (binding.drag?.gesture !== message.gesture) throw new Error(chrome.i18n.getMessage('gestureEnded'));
        if (message.type === 'independent-pip:drag-end') delete binding.drag;
        else if (message.type === 'independent-pip:drag-move') {
          if (![message.dx, message.dy].every(n => Number.isInteger(n) && Math.abs(n) <= 32000) || !Number.isSafeInteger(message.sequence) || message.sequence <= binding.drag.sequence) throw new Error(chrome.i18n.getMessage('invalidPositionSequence'));
          const left = binding.drag.left + message.dx, top = binding.drag.top + message.dy;
          if (![left, top].every(n => Number.isInteger(n) && Math.abs(n) <= 32767)) throw new Error(chrome.i18n.getMessage('positionOutOfRange'));
          limited = !await moveWindow(binding.windowId, { left, top });
          if (limited) {
            const clipped = clipMove(win, left, top, message.workArea);
            if (clipped) await moveWindow(binding.windowId, clipped);
          }
          binding.drag.sequence = message.sequence;
        } else throw new Error(chrome.i18n.getMessage('unknownCommand'));
      }
      await chrome.storage.session.set({ [key]: binding });
      return limited ? { ok: true, limited: true } : { ok: true };
    }

    const dispatch = (message, sender) => {
      const tabId = sender.tab?.id;
      const work = (queues.get(tabId) || Promise.resolve()).catch(() => {}).then(() => handleDrag(message, sender));
      queues.set(tabId, work);
      work.finally(() => { if (queues.get(tabId) === work) queues.delete(tabId); }).catch(() => {});
      return work;
    };
    return Object.freeze({
      hasOpening: tabId => opening.has(tabId),
      begin: tabId => opening.set(tabId, chrome.windows.getAll().then(windows => new Set(windows.map(win => win.id)))),
      finish: tabId => opening.delete(tabId),
      remove: tabId => chrome.storage.session.remove(bindingKey(tabId)),
      dispatch, handleDrag,
    });
  };
  globalThis.IndependentPiPWindows = Object.freeze({ create });
})();
