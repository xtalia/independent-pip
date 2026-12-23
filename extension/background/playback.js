// Activation-sensitive PiP launch and explicit chooser entry points.
(() => {
  'use strict';
  const create = ({ chrome, windows, scripts, settings }) => {
    let toolbar = Promise.resolve();
    const withToolbar = task => {
      const result = toolbar.then(task);
      toolbar = result.catch(() => {});
      return result;
    };
    const applyToolbar = async () => {
      const { directToolbar } = await settings.read();
      await chrome.action.setPopup({ popup: directToolbar ? '' : 'picker.html' });
    };
    const restoreToolbar = () => withToolbar(applyToolbar);
    async function openPicker(sourceTabId) {
      if (!Number.isInteger(sourceTabId)) return { ok: false, message: chrome.i18n.getMessage('tabUnavailable') };
      const source = await chrome.tabs.get(sourceTabId);
      await chrome.action.setBadgeText({ tabId: sourceTabId, text: '' });
      await chrome.action.setTitle({ tabId: sourceTabId, title: chrome.i18n.getMessage('chooseForPiP') });
      if (source.active && chrome.action.openPopup) {
        const opened = await withToolbar(async () => {
          if (!(await chrome.tabs.get(sourceTabId)).active) return false;
          await chrome.action.setPopup({ popup: `picker.html?source=${sourceTabId}&popup=1` });
          try {
            if (!(await chrome.tabs.get(sourceTabId)).active) return false;
            await chrome.action.openPopup({ windowId: source.windowId });
            return (await chrome.tabs.get(sourceTabId)).active;
          } catch { return false; }
          finally { await applyToolbar(); }
        });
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
    async function openTab(tab, selectedId, frame) {
      if (!Number.isInteger(tab?.id)) return { ok: false, message: chrome.i18n.getMessage('tabUnavailable') };
      if (windows.hasOpening(tab.id)) return { ok: false, message: chrome.i18n.getMessage('alreadyOpening') };
      try {
        // Invoke the snapshot request first, but never await before executeScript:
        // doing so loses the toolbar's user gesture (notably on later reopen).
        windows.begin(tab.id);
        const results = await chrome.scripting.executeScript(frame ? {
          target: { tabId: tab.id, documentIds: [frame.documentId] }, world: 'ISOLATED',
          func: id => globalThis.IndependentPiPFrame?.open(id),
          args: [selectedId],
        } : selectedId ? {
          target: { tabId: tab.id }, world: 'ISOLATED',
          func: id => globalThis.IndependentPiPOpen?.(id) || { ok: false, message: chrome.i18n.getMessage('pageChangedRefresh') },
          args: [selectedId],
        } : {
          target: { tabId: tab.id, allFrames: false },
          world: 'ISOLATED',
          files: [...scripts, 'launch.js'],
        }).catch(error => {
          if (frame) throw new Error(chrome.i18n.getMessage('frameGoneRefresh'), { cause: error });
          if (selectedId) throw error;
          // Browser/internal pages cannot be injected; other tabs can still play.
          return [{ result: { ok: true, mode: 'choose' } }];
        });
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
    return Object.freeze({ openTab, openPicker, focusTab, frameLeft, restoreToolbar });
  };
  globalThis.IndependentPiPPlayback = Object.freeze({ create });
})();
