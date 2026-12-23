// One synchronous MV3 message router; only recognized requests keep a channel open.
(() => {
  'use strict';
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
        } else if (!pickerSender(chrome.runtime, sender)) return false;
        else if (message?.type === 'independent-pip:list' && Number.isInteger(message.sourceTabId)) work = discovery.listVideos(message.sourceTabId);
        else if (message?.type === 'independent-pip:focus-tab' && Number.isInteger(message.tabId) && message.tabId >= 0) {
          work = playback.focusTab(message.tabId);
        } else if (message?.type === 'independent-pip:select' && Number.isInteger(message.tabId) && validId(message.videoId)) {
          const frame = message.frame;
          if (frame !== undefined && (!validDocumentId(frame?.documentId) || !validDocumentId(frame.openerDocumentId)
            || frame.documentId === frame.openerDocumentId)) return false;
          // Dispatch now, not in a deferred .then(): this carries the click gesture.
          work = playback.openTab({ id: message.tabId }, message.videoId, frame);
        } else return false;
      } catch (error) { respond(failure(error)); return false; }
      Promise.resolve(work).then(respond, error => respond(failure(error)));
      return true;
    });
  };
  globalThis.IndependentPiPMessages = Object.freeze({ register });
})();
