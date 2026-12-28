// Activation-sensitive PiP launch and explicit chooser entry points.
(() => {
  'use strict';
  const popupTabKey = 'toolbarPopupTab';
  const create = ({ chrome, windows, scripts, settings }) => {
    let directToolbar;
    // Do not let the initial read overwrite a newer storage notification.
    settings.read().then(prefs => { directToolbar ??= prefs.directToolbar; }, () => {});

    let popupTabId; // undefined before recovery, null when no override is pending
    let toolbar = Promise.resolve();
    const withToolbar = task => {
      const result = toolbar.then(task);
      toolbar = result.catch(() => {});
      return result;
    };
    async function clearAttachedPopup() {
      if (popupTabId === undefined) {
        popupTabId = (await chrome.storage.session.get(popupTabKey))[popupTabKey] ?? null;
      }
      if (popupTabId === null) return;
      // An empty string explicitly disables the per-tab popup. That matches
      // our permanent no-popup default; Chrome has no unset-to-inherit API.
      try { await chrome.action.setPopup({ tabId: popupTabId, popup: '' }); }
      catch (error) {
        // Chrome already cleared the override if the tab was closed.
        if (await chrome.tabs.get(popupTabId).catch(() => null)) throw error;
      }
      await chrome.storage.session.remove(popupTabKey);
      popupTabId = null;
    }
    const restoreToolbar = () => withToolbar(clearAttachedPopup);
    async function openAttachedPopup({ id: tabId, windowId }) {
      await clearAttachedPopup();
      const sourceIsActive = async () => {
        const tab = await chrome.tabs.get(tabId);
        return tab.active && tab.windowId === windowId;
      };
      if (!await sourceIsActive()) return false;
      // Action state survives worker loss. Journal before touching it so the
      // next worker can remove the override, even if this one never enters finally.
      await chrome.storage.session.set({ [popupTabKey]: tabId });
      popupTabId = tabId;
      try {
        await chrome.action.setPopup({ tabId, popup: `picker.html?source=${tabId}&popup=1` });
        if (!await sourceIsActive()) return false;
        // openPopup targets the active tab of a window, not a tab ID. If the
        // user switches tabs here, the other tab has no temporary popup to open.
        await chrome.action.openPopup({ windowId });
        return await sourceIsActive();
      } finally { await clearAttachedPopup(); }
    }
    async function openPicker(sourceTabId) {
      if (!Number.isInteger(sourceTabId)) return { ok: false, message: chrome.i18n.getMessage('tabUnavailable') };
      const source = await chrome.tabs.get(sourceTabId);
      await chrome.action.setBadgeText({ tabId: sourceTabId, text: '' });
      await chrome.action.setTitle({ tabId: sourceTabId, title: chrome.i18n.getMessage('chooseForPiP') });
      if (source.active && chrome.action.openPopup) {
        // openPopup can be unavailable or restricted (notably before Chrome 127).
        const opened = await withToolbar(() => openAttachedPopup(source)).catch(() => false);
        if (opened) return { ok: true, mode: 'choose' };
      }
      const url = chrome.runtime.getURL(`picker.html?source=${sourceTabId}`);
      const existing = (await chrome.tabs.query({})).find(tab => tab.url === url);
      if (existing) {
        await chrome.tabs.update(existing.id, { active: true });
        if (existing.windowId !== source.windowId) await chrome.windows.update(existing.windowId, { focused: true });
      } else await chrome.tabs.create({ url, windowId: source.windowId });
      return { ok: true, mode: 'choose' };
    }
    async function focusTab(tabId) {
      const tab = await chrome.tabs.update(tabId, { active: true }).catch(() => null);
      if (!tab) return { ok: false, message: chrome.i18n.getMessage('tabGoneRefresh') };
      await chrome.windows.update(tab.windowId, { focused: true });
      return { ok: true };
    }
    async function pickPlayer(tabId) {
      const [injected] = await chrome.scripting.executeScript({
        target: { tabId }, world: 'ISOLATED', files: [...scripts, 'player-picker.js'],
      });
      if (!injected?.result?.ok) return { ok: false, message: chrome.i18n.getMessage('openFailedOnPage') };
      return focusTab(tabId);
    }
    async function frameLeft(tabId, documentId, videoId) {
      await chrome.scripting.executeScript({
        target: { tabId }, world: 'ISOLATED',
        func: (id, video) => globalThis.IndependentPiPFrame?.forget(id, video),
        args: [documentId, videoId],
      });
      return { ok: true };
    }
    async function closeFrame(tabId, frame) {
      const results = await chrome.scripting.executeScript({
        target: { tabId, documentIds: [frame.documentId] }, world: 'ISOLATED',
        func: id => globalThis.IndependentPiPFrame?.close(id),
        args: [frame.videoId],
      }).catch(() => []);
      return results[0]?.result;
    }
    async function openTab(tab, selectedId, frame, { launchFile = 'launch.js', start = false } = {}) {
      if (!Number.isInteger(tab?.id)) return { ok: false, message: chrome.i18n.getMessage('tabUnavailable') };
      if (windows.hasOpening(tab.id)) return { ok: false, message: chrome.i18n.getMessage('alreadyOpening') };
      try {
        // Invoke the snapshot request first, but never await before executeScript:
        // doing so loses the toolbar's user gesture (notably on later reopen).
        windows.begin(tab.id);
        const injection = chrome.scripting.executeScript(frame ? {
          target: { tabId: tab.id, documentIds: [frame.documentId] }, world: 'ISOLATED',
          func: (id, start) => globalThis.IndependentPiPFrame?.open(id, start),
          args: [selectedId, start],
        } : selectedId ? {
          target: { tabId: tab.id }, world: 'ISOLATED',
          func: (id, options) => globalThis.IndependentPiPOpen?.(id, options) || { ok: false, message: chrome.i18n.getMessage('pageChangedRefresh') },
          args: [selectedId, { start }],
        } : {
          target: { tabId: tab.id, allFrames: false },
          world: 'ISOLATED',
          files: [...scripts, launchFile],
        }).catch(error => {
          if (frame) throw new Error(chrome.i18n.getMessage('frameGoneRefresh'), { cause: error });
          if (selectedId) throw error;
          // Browser/internal pages cannot be injected; other tabs can still play.
          return [{ result: { ok: true, mode: 'choose' } }];
        });
        // Bring lazy players into view without delaying the activating injection.
        const results = start ? (await Promise.all([injection, focusTab(tab.id)]))[0] : await injection;
        let result = results[0]?.result;
        if (result?.mode === 'close-frame') {
          if (await closeFrame(tab.id, result.frame)) result = { ok: true, mode: 'closed' };
          else {
            // The remembered document is gone. Resume the original action in the same opener.
            const [opener] = await chrome.scripting.executeScript({
              target: { tabId: tab.id, documentIds: [results[0].documentId] }, world: 'ISOLATED',
              func: () => navigator.userActivation.isActive
                ? globalThis.IndependentPiPOpen() : { ok: true, mode: 'choose' },
            });
            result = opener?.result;
          }
        }
        if (result?.mode === 'choose') {
          return await openPicker(tab.id);
        }
        if (!result?.ok) throw new Error(result?.message || chrome.i18n.getMessage('openFailedOnPage'));
        if (frame) {
          // Only the opener document that issued this selection can remember it.
          await chrome.scripting.executeScript({
            target: { tabId: tab.id, documentIds: [frame.openerDocumentId] }, world: 'ISOLATED',
            func: selection => globalThis.IndependentPiPFrame?.remember(selection),
            args: [{ documentId: frame.documentId, videoId: selectedId }],
          }).catch(() => {}); // The opener may have navigated after PiP entered.
        }
        await chrome.action.setBadgeText({ tabId: tab.id, text: '' });
        const title = result.mode === 'closed'
          ? chrome.i18n.getMessage('actionOpen')
          : result.mode === 'native'
            ? frame ? chrome.i18n.getMessage('actionCloseEmbedded') : chrome.i18n.getMessage('actionCloseNative')
            : chrome.i18n.getMessage('actionClose');
        await chrome.action.setTitle({ tabId: tab.id, title });
        return result;
      } catch (error) {
        const message = String(error?.message || error);
        await chrome.action.setBadgeBackgroundColor({ tabId: tab.id, color: '#c0392b' });
        await chrome.action.setBadgeText({ tabId: tab.id, text: '!' });
        await chrome.action.setTitle({ tabId: tab.id, title: message });
        return { ok: false, message };
      } finally { windows.finish(tab.id); }
    }
    // With no manifest popup, even a cold toolbar click reaches this listener
    // with its gesture. Resolve an unknown preference in the activated page,
    // not by awaiting storage before executeScript in the worker.
    const openToolbar = tab => directToolbar === false ? openPicker(tab?.id)
      : openTab(tab, undefined, undefined, { launchFile: directToolbar === undefined ? 'launch-cold.js' : 'launch.js' });
    const setDirectToolbar = value => { directToolbar = value; };
    return Object.freeze({ openTab, pickPlayer, openToolbar, openPicker, focusTab, frameLeft, restoreToolbar, setDirectToolbar });
  };
  globalThis.IndependentPiPPlayback = Object.freeze({ create });
})();
