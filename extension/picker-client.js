// Picker transport: only idempotent discovery may be retried after worker loss.
(() => {
  'use strict';
  const { getMessage } = globalThis.IndependentPiPI18n || chrome.i18n;
  const channelClosed = error => /message (?:channel|port) closed|receiving end does not exist/i.test(String(error?.message || error));
  const requestList = async (sourceTabId) => {
    for (let attempt = 0; attempt < 2; attempt++) {
      let timer;
      try {
        return await Promise.race([
          chrome.runtime.sendMessage({ type: 'independent-pip:list', sourceTabId }),
          new Promise((_, reject) => { timer = setTimeout(() => reject(new Error(getMessage('listTimeout'))), 9000); }),
        ]);
      } catch (error) {
        if (attempt === 0 && channelClosed(error)) {
          await new Promise(resolve => setTimeout(resolve, 150));
          continue;
        }
        if (channelClosed(error)) throw new Error(getMessage('listChannelClosed'), { cause: error });
        throw error;
      } finally { clearTimeout(timer); }
    }
  };
  // Call synchronously from the click handler. Never retry a playback side effect.
  const select = (tabId, videoId, frame, start) => chrome.runtime.sendMessage({
    type: 'independent-pip:select', tabId, videoId, frame, start,
  }).catch(error => {
    if (channelClosed(error)) throw new Error(getMessage('selectionChannelClosed'), { cause: error });
    throw error;
  });
  const focusTab = tabId => chrome.runtime.sendMessage({ type: 'independent-pip:focus-tab', tabId });
  const pickPlayer = tabId => chrome.runtime.sendMessage({ type: 'independent-pip:pick-player', tabId });
  globalThis.IndependentPiPPickerClient = Object.freeze({ requestList, select, focusTab, pickPlayer });
})();
