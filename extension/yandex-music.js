// The desktop player can own its audio outside the DOM. Only use its public UI.
(() => {
  'use strict';
  if (globalThis.IndependentPiPYandex || !/^music\.yandex\.(ru|com|by|kz|uz|kg)$/.test(location.hostname)) return;
  const panel = 'section[class*="PlayerBarDesktopWithBackgroundProgressBar_root__"],section[class*="VibePlayerBar_root__"],[data-test-id="PLAYERBAR_DESKTOP"]';
  const buttons = 'button[class*="BaseSonataControlsDesktop_sonataButton__"],button[class*="VibePlayerControls_"],button[class*="VibePlayerBar_playButton__"],button[data-test-id]';
  const roles = { PLAY_BUTTON: 'play', PAUSE_BUTTON: 'pause', PREVIOUS_TRACK_BUTTON: 'previous', NEXT_TRACK_BUTTON: 'next' };
  const panels = new WeakMap();
  // Production strips data-test-id. Both transports use the site's SVG sprite.
  function controls(bar) {
    const result = {};
    if (!bar.isConnected) return result;
    for (const control of bar.querySelectorAll(buttons)) {
      if (control.form || control.closest('a,[hidden],[inert],:disabled,[aria-disabled="true"]')) continue;
      const icon = control.querySelector('use')?.href?.baseVal;
      const role = roles[control.dataset.testId] || /#(play|pause|previous|next)(?:_filled)?(?:_x*[sml])?$/.exec(icon)?.[1];
      if (role) result[role] = control;
    }
    return result;
  }
  function slider(bar, selector) {
    const input = bar.querySelector(selector);
    if (input?.isConnected && input.type === 'range' && !input.closest('[inert],:disabled,[aria-disabled="true"]') && Number(input.max) > 0) return input;
  }
  function setSlider(input, value) {
    if (!input) return;
    input.value = String(value);
    input.dispatchEvent(new Event('input', { bubbles: true }));
    input.dispatchEvent(new Event('change', { bubbles: true }));
  }
  function create(bar) {
    const time = () => slider(bar, 'input[class*="PlayerBarDesktopWithBackgroundProgressBar_slider__"],input[class*="VibePlayerbarMeta_slider__"],input[data-test-id="TIMECODE_SLIDER"]');
    const volume = () => slider(bar, 'input[class*="ChangeVolume_slider__"],input[data-test-id="CHANGE_VOLUME_SLIDER"]');
    return {
      get paused() { return !controls(bar).pause; },
      get title() {
        return bar.querySelector('[data-test-id="TRACK_TITLE"],[class*="Meta_title__"],a[href*="/track/"]')?.textContent.trim()
          || navigator.mediaSession?.metadata?.title || document.title;
      },
      metadata(loadArtwork = false) {
        const session = navigator.mediaSession?.metadata;
        const artist = bar.querySelector('[class*="Meta_artists__"],[class*="PlayerBarDesktopWithBackgroundProgressBar_artists__"]')?.textContent.trim()
          || [...bar.querySelectorAll('[data-test-id="SEPARATED_ARTIST_TITLE"],a[href*="/artist/"]')].map(node => node.textContent.trim()).join(', ');
        const metadata = { title: this.title, artist: artist || session?.artist };
        if (loadArtwork === true) {
          const image = bar.querySelector('[data-test-id="PLAYERBAR_DESKTOP_COVER_CONTAINER"] img,[class*="PlayerBarDesktopWithBackgroundProgressBar_coverContainer__"] img');
          const src = image?.currentSrc || image?.src;
          metadata.artwork = src ? [{ src }] : session?.artwork;
        }
        return metadata;
      },
      get currentTime() { return time()?.valueAsNumber ?? 0; },
      set currentTime(value) { setSlider(time(), value); },
      get duration() { return Number(time()?.max); },
      get volume() { return volume()?.valueAsNumber ?? 0; },
      set volume(value) { setSlider(volume(), value); },
      toggle() {
        const { play, pause } = controls(bar);
        (pause || play)?.click();
      },
      step(direction) {
        const control = controls(bar)[direction];
        if (!control) return false;
        control.click();
        return true;
      },
      attach({ signal, onChange, update }) {
        const refresh = () => {
          const seek = !!time();
          const { play, pause, previous, next } = controls(bar);
          onChange({ play: !!(play || pause), previous: !!previous, next: !!next, mute: !!volume(), back: seek, forward: seek, rate: false });
          update();
        };
        const observer = new MutationObserver(refresh);
        observer.observe(bar, { subtree: true, childList: true, characterData: true,
          attributeFilter: ['data-test-id', 'aria-label', 'href', 'disabled', 'aria-disabled', 'hidden', 'inert', 'src', 'srcset', 'value', 'max'] });
        bar.addEventListener('input', refresh, { signal });
        signal.addEventListener('abort', () => observer.disconnect(), { once: true });
        refresh();
      },
    };
  }
  function find() {
    for (const bar of document.querySelectorAll(panel)) {
      const { play, pause } = controls(bar);
      if (!play && !pause) continue;
      if (!panels.has(bar)) panels.set(bar, create(bar));
      return bar;
    }
  }
  // The SPA can briefly have neither panel during hydration or route changes.
  // Wait only on discovery/remount, never before opening a selected source.
  function whenReady(timeout, signal) {
    const current = find();
    if (current) return Promise.resolve(current);
    return new Promise(resolve => {
      const observer = new MutationObserver(() => {
        const bar = find();
        if (bar) finish(bar);
      });
      const stop = () => finish();
      const timer = setTimeout(stop, timeout);
      function finish(bar) {
        clearTimeout(timer);
        observer.disconnect();
        signal?.removeEventListener('abort', stop);
        resolve(bar);
      }
      signal?.addEventListener('abort', stop, { once: true });
      observer.observe(document, { childList: true, subtree: true, attributeFilter: ['aria-disabled', 'disabled', 'inert'] });
    });
  }
  globalThis.IndependentPiPYandex = Object.freeze({ find, whenReady, get: element => panels.get(element) });
})();
