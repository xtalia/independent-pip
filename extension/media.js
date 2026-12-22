// Shared discovery; identifiers stay in the extension's isolated world, not the DOM.
(() => {
  'use strict';
  if (globalThis.IndependentPiPMedia) return;
  const ids = new WeakMap();
  function collect(onInaccessibleFrame) {
    const found = [], visited = new Set();
    const visit = root => {
      if (!root || visited.has(root)) return;
      visited.add(root);
      for (const element of root.querySelectorAll('*')) {
        if (element.localName === 'video') found.push(element);
        if (element.shadowRoot) visit(element.shadowRoot);
        if (element.localName === 'iframe') {
          const child = element.contentDocument;
          if (child) visit(child);
          else onInaccessibleFrame?.();
        }
      }
    };
    visit(document);
    return found;
  }
  const playing = video => !video.paused && !video.ended;
  function unavailableReason(video) {
    const doc = video.ownerDocument;
    if (video.disablePictureInPicture || !doc.pictureInPictureEnabled || doc.featurePolicy?.allowsFeature('picture-in-picture') === false) return 'blocked';
    if (video.error) return 'mediaError';
    if (video.readyState < 2) return 'notReady';
    if (video.videoWidth === 0) return 'noVideoTrack';
  }
  function id(video) {
    if (!ids.has(video)) ids.set(video, crypto.randomUUID());
    return ids.get(video);
  }
  function list() {
    let inaccessibleFrame = false;
    const issues = new Set();
    const videos = [];
    for (const video of collect(() => { inaccessibleFrame = true; })) {
      const reason = unavailableReason(video);
      const notReady = reason === 'notReady';
      if (reason && !notReady) issues.add(reason);
      else videos.push({
        id: id(video), playing: !notReady && playing(video), notReady,
        title: video.getAttribute('aria-label')?.trim() || video.title.trim(),
        width: video.videoWidth, height: video.videoHeight,
      });
    }
    return { videos, issues: [...issues], inaccessibleFrame };
  }
  globalThis.IndependentPiPMedia = Object.freeze({ collect, unavailableReason, playing, id, list });
})();
