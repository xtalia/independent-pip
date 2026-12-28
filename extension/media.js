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
        if (element.localName === 'video' || element.localName === 'audio') found.push(element);
        if (element.shadowRoot) visit(element.shadowRoot);
        if (element.localName === 'iframe') {
          const child = element.contentDocument;
          if (child) visit(child);
          else onInaccessibleFrame?.();
        }
      }
    };
    visit(document);
    const bar = globalThis.IndependentPiPYandex?.find();
    if (bar && !found.some(item => isAudio(item) && playing(item))) found.push(bar);
    const session = globalThis.IndependentPiPSession;
    if (session && !found.length) {
      // A detached audio player has no element to identify. Anchor this one
      // document-level session to its owning document, never to a video.
      session.refresh();
      if (session.available) found.push(document.documentElement);
    }
    return found;
  }
  const remote = item => item === document.documentElement ? globalThis.IndependentPiPSession : globalThis.IndependentPiPYandex?.get(item);
  const playing = video => !(remote(video) || video).paused && !video.ended;
  const isAudio = item => item.localName === 'audio' || (item.readyState >= 2 && item.videoWidth === 0) || !!remote(item);
  const hasSource = item => item.srcObject || item.currentSrc || item.getAttribute('src')?.trim() || item.querySelector('source[src]:not([src=""])');
  function unavailableReason(video) {
    const doc = video.ownerDocument;
    if (video.disablePictureInPicture || video.hasAttribute('disablepictureinpicture') || !doc.pictureInPictureEnabled || doc.featurePolicy?.allowsFeature('picture-in-picture') === false) return 'blocked';
    if (video.error) return 'mediaError';
    if (isAudio(video) && (!window.documentPictureInPicture || video.mediaKeys)) return 'blocked';
    // The music card controls the original element; it needs no decoded frame.
    // With preload="none" even metadata may be unavailable until the first play.
    if (!remote(video) && video.readyState < 2 && !(video.localName === 'audio' && hasSource(video))) return 'notReady';
  }
  // Only an explicit "start and open" click may start playback. Some players
  // never resolve play() until the user signs in or picks a stream on the page.
  async function startSelected(video) {
    const reason = unavailableReason(video);
    if (reason && reason !== 'notReady') return;
    video.scrollIntoView({ block: 'center' });
    const i18n = globalThis.IndependentPiPI18n || chrome.i18n;
    const notReady = () => new Error(i18n.getMessage(isAudio(video) ? 'audioNotReady' : 'videoNotReady'));
    let timer, onLoad;
    const timeout = new Promise((_, reject) => { timer = setTimeout(() => reject(notReady()), 2500); });
    try {
      // Lazy sites may only assign the URL after the tab becomes visible.
      if (!hasSource(video)) {
        const loading = new Promise(resolve => {
          onLoad = resolve;
          video.addEventListener('loadstart', onLoad, { once: true });
        });
        await Promise.race([loading, timeout]);
      }
      if (!video.isConnected) throw notReady();
      const current = unavailableReason(video);
      if (current && current !== 'notReady') return;
      if (video.paused || current === 'notReady') await Promise.race([video.play(), timeout]);
      if (!video.isConnected || unavailableReason(video) === 'notReady') throw notReady();
    } finally {
      clearTimeout(timer);
      if (onLoad) video.removeEventListener('loadstart', onLoad);
    }
  }
  function id(video) {
    // The SPA can remount its one transport between listing and selection.
    const key = globalThis.IndependentPiPYandex?.get(video) ? globalThis.IndependentPiPYandex : video;
    if (!ids.has(key)) ids.set(key, crypto.randomUUID());
    return ids.get(key);
  }
  function list({ nativeOnly = false } = {}) {
    const yandex = globalThis.IndependentPiPYandex;
    if (!nativeOnly && yandex) return yandex.whenReady(1000).then(() => enumerate(false));
    return enumerate(nativeOnly);
  }
  function enumerate(nativeOnly) {
    let inaccessibleFrame = false;
    const issues = new Set();
    const videos = [];
    for (const video of collect(() => { inaccessibleFrame = true; })) {
      const audio = isAudio(video);
      if (audio && nativeOnly) continue;
      const reason = unavailableReason(video);
      const notReady = reason === 'notReady';
      if (reason && !notReady) issues.add(reason);
      else videos.push({
        id: id(video), playing: !notReady && playing(video), notReady,
        title: remote(video)?.title || (audio && playing(video) && video.ownerDocument.defaultView.navigator.mediaSession?.metadata?.title)
          || video.getAttribute('aria-label')?.trim() || video.title.trim(),
        audio, width: video.videoWidth || 0, height: video.videoHeight || 0,
      });
    }
    return { videos, issues: [...issues], inaccessibleFrame };
  }
  globalThis.IndependentPiPMedia = Object.freeze({ collect, unavailableReason, playing, isAudio, id, list, startSelected });
})();
