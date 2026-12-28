// One synchronous MV3 message router; only recognized requests keep a channel open.
(() => {
  'use strict';
  // The cache endpoint is extension-only. Never accept a page URL from a message.
  async function cachedIcon(chrome, pageUrl) {
    const response = await fetch(chrome.runtime.getURL('/_favicon/?size=32&pageUrl=' + encodeURIComponent(pageUrl)));
    if (!response.ok) throw new Error(response.statusText);
    const bytes = new Uint8Array(await response.arrayBuffer());
    return { ok: true, url: `data:image/png;base64,${btoa(String.fromCharCode(...bytes))}` };
  }
  const register = ({ chrome, windows, discovery, playback }) => {
    const { validId, validDocumentId, pickerSender, failure } = IndependentPiPProtocol;
    chrome.runtime.onMessage.addListener((message, sender, respond) => {
      if (sender.id !== chrome.runtime.id) return false;
      let work;
      try {
        if (message?.type === 'independent-pip:options') work = chrome.runtime.openOptionsPage().then(() => ({ ok: true }));
        else if (['bind', 'release', 'drag-start', 'drag-move', 'drag-end'].some(type => message?.type === `independent-pip:${type}`)) work = windows.dispatch(message, sender);
        else if (message?.type === 'independent-pip:frame-left' && sender.frameId > 0 && Number.isInteger(sender.tab?.id)
          && validDocumentId(sender.documentId) && validId(message.videoId)) {
          work = playback.frameLeft(sender.tab.id, sender.documentId, message.videoId);
        } else if (message?.type === 'independent-pip:cached-icon' && sender.frameId === 0 && /^https?:\/\//.test(sender.url)) {
          work = cachedIcon(chrome, sender.url);
        } else if (message?.type === 'independent-pip:player-picked' && sender.frameId === 0 && Number.isInteger(sender.tab?.id)
          && validId(message.videoId) && typeof message.start === 'boolean') {
          work = playback.openTab(sender.tab, message.videoId, undefined, { start: message.start });
        } else if (!pickerSender(chrome.runtime, sender)) return false;
        else if (message?.type === 'independent-pip:pick-player' && Number.isInteger(message.tabId) && message.tabId >= 0) {
          work = playback.pickPlayer(message.tabId);
        } else if (message?.type === 'independent-pip:list' && Number.isInteger(message.sourceTabId)) work = discovery.listVideos(message.sourceTabId);
        else if (message?.type === 'independent-pip:focus-tab' && Number.isInteger(message.tabId) && message.tabId >= 0) {
          work = playback.focusTab(message.tabId);
        } else if (message?.type === 'independent-pip:select' && Number.isInteger(message.tabId) && validId(message.videoId)) {
          const frame = message.frame;
          if (frame !== undefined && (!validDocumentId(frame?.documentId) || !validDocumentId(frame.openerDocumentId)
            || frame.documentId === frame.openerDocumentId)) return false;
          // Dispatch now, not in a deferred .then(): this carries the click gesture.
          if (message.start !== undefined && typeof message.start !== 'boolean') return false;
          work = playback.openTab({ id: message.tabId }, message.videoId, frame, { start: message.start });
        } else return false;
      } catch (error) { respond(failure(error)); return false; }
      Promise.resolve(work).then(respond, error => respond(failure(error)));
      return true;
    });
  };
  globalThis.IndependentPiPMessages = Object.freeze({ register });
})();
