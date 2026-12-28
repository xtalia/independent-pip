// ISOLATED counterpart of session-hook.js. Page replies carry no privileges:
// only action names and finite position data, never URLs, code or callbacks.
(() => {
  'use strict';
  const session = navigator.mediaSession;
  if (!session) return;
  const site = `${location.protocol}//${location.hostname}/*`;
  let enabled = true;
  let actions = new Set();
  let timeline;
  let pausedAt;
  let requestedPause = true;
  function send(action, value) {
    return enabled && !document.dispatchEvent(new CustomEvent('independent-pip:session', {
      cancelable: true, detail: { action, value },
    }));
  }
  function refresh() {
    if (!enabled) return;
    let reply;
    const receive = event => {
      if (typeof event.detail === 'string' && event.detail.length <= 512) reply = event.detail;
    };
    document.addEventListener('independent-pip:session-state', receive);
    send('inspect');
    document.removeEventListener('independent-pip:session-state', receive);
    let data;
    try { if (reply) data = JSON.parse(reply); }
    catch (error) { if (!(error instanceof SyntaxError)) throw error; }
    actions = new Set(Array.isArray(data?.[0]) ? data[0] : []);
    const next = data?.[1];
    if (!Array.isArray(next) || next.length !== 4 || !next.every(Number.isFinite) || next[0] <= 0) {
      timeline = undefined;
      return;
    }
    const now = performance.now();
    if (timeline?.stamp !== next[3]) {
      timeline = { duration: next[0], position: next[1], rate: next[2], stamp: next[3], origin: next[3] };
      pausedAt = paused() ? next[3] : undefined;
    }
    if (paused()) pausedAt ??= now;
    else if (pausedAt !== undefined) {
      timeline.origin += now - pausedAt;
      pausedAt = undefined;
    }
  }
  const paused = () => session.playbackState === 'none' ? requestedPause : session.playbackState === 'paused';
  function run(action, value) {
    if (!send(action, value)) return false;
    if (action === 'play' || action === 'pause') requestedPause = action === 'pause';
    return true;
  }
  function permissionsChanged(changes, area) {
    if (area !== 'local' || !changes.mediaSessionSites || changes.mediaSessionSites.newValue?.includes(site)) return;
    send('detach');
    enabled = false;
    actions.clear();
    timeline = undefined;
    chrome.storage.onChanged.removeListener(permissionsChanged);
    delete globalThis.IndependentPiPSession;
  }
  chrome.storage.onChanged.addListener(permissionsChanged);
  globalThis.IndependentPiPSession = Object.freeze({
    refresh, run, has: action => actions.has(action),
    get available() { return actions.has('play') || actions.has('pause'); },
    get paused() { return paused(); },
    get title() { return session.metadata?.title || document.title; },
    get duration() { return timeline?.duration ?? NaN; },
    get currentTime() {
      if (!timeline) return 0;
      const elapsed = ((pausedAt ?? performance.now()) - timeline.origin) / 1000;
      return Math.max(0, Math.min(timeline.duration, timeline.position + elapsed * timeline.rate));
    },
  });
})();
