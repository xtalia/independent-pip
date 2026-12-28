// Native PiP for a permitted embedded document. Document PiP is top-level only.
(() => {
  'use strict';
  if (globalThis.IndependentPiPFrame) return;
  let target;
  let active;
  function report() {
    if (window === window.top) return null;
    try {
      // Its same-origin parent already walks this document.
      if (window.parent.document) return null;
    } catch (error) {
      if (error.name !== 'SecurityError') throw error;
    }
    return { ...IndependentPiPMedia.list({ nativeOnly: true }), host: location.host };
  }
  async function open(videoId, start) {
    const media = IndependentPiPMedia;
    const video = media.collect().find(item => media.id(item) === videoId);
    try {
      if (video && start) await media.startSelected(video);
      if (!video || media.isAudio(video) || media.unavailableReason(video)) {
        const i18n = globalThis.IndependentPiPI18n || chrome.i18n;
        return { ok: false, message: i18n.getMessage('videoGone') };
      }
      if (video.getRootNode().pictureInPictureElement !== video) await video.requestPictureInPicture();
    } catch (error) { return { ok: false, message: error.message }; }
    if (active?.video !== video) {
      const selection = { videoId, video };
      active = selection;
      const listeners = new AbortController();
      const forget = () => {
        listeners.abort();
        if (active === selection) active = undefined;
        chrome.runtime.sendMessage({ type: 'independent-pip:frame-left', videoId }).catch(() => {});
      };
      video.addEventListener('leavepictureinpicture', forget, { signal: listeners.signal });
      video.ownerDocument.defaultView.addEventListener('pagehide', forget, { signal: listeners.signal });
    }
    return { ok: true, mode: 'native' };
  }
  async function close(videoId) {
    if (active?.videoId !== videoId || active.video.getRootNode().pictureInPictureElement !== active.video) return false;
    await active.video.ownerDocument.exitPictureInPicture();
    return true;
  }
  globalThis.IndependentPiPFrame = Object.freeze({
    report, open, close,
    remember: selection => { target = selection; },
    forget: (documentId, videoId) => {
      if (target?.documentId === documentId && target.videoId === videoId) target = undefined;
    },
    take: () => { const selection = target; target = undefined; return selection; },
  });
})();
