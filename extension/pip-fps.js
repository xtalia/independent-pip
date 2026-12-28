// Refresh rate is estimated in the PiP window, not in the background source tab.
(() => {
  'use strict';
  const attach = ({ pipWindow, preview, fpsCurrent, setFrameLimit, signal, onError }) => {
    let mode = 'auto';
    const i18n = globalThis.IndependentPiPI18n || chrome.i18n;
    let visible = false;
    let refreshRate, sampleFrame, timer, screenX, screenY;
    let lastFrames, lastTime;
    const readFrames = () => {
      const quality = preview.getVideoPlaybackQuality();
      return quality.totalVideoFrames - quality.droppedVideoFrames;
    };
    let current = '…';
    const show = value => {
      current = value;
      fpsCurrent.textContent = i18n.getMessage('fpsCurrent', String(value));
    };
    const unsubscribe = i18n.subscribe?.(() => show(current));
    const resetCounter = () => {
      lastTime = pipWindow.performance.now();
      lastFrames = readFrames();
      show('…');
    };
    const failed = () => {
      mode = 'auto';
      const key = globalThis.IndependentPiPSettings.fpsKey;
      chrome.storage.local.set({ [key]: mode }).catch(error => onError(undefined, error.message));
      onError('fpsFailed');
      schedule();
    };
    const apply = () => {
      const value = mode;
      if (value === 'screen' && !refreshRate) return;
      const limit = value === 'screen' ? refreshRate : value === 'auto' ? undefined : Number(value);
      setFrameLimit(limit, failed);
    };
    const measureScreen = () => {
      if (sampleFrame !== undefined) return;
      screenX = pipWindow.screenX;
      screenY = pipWindow.screenY;
      const intervals = [];
      let previous;
      const sample = now => {
        if (previous !== undefined && now > previous) intervals.push(now - previous);
        previous = now;
        if (intervals.length < 15) {
          sampleFrame = pipWindow.requestAnimationFrame(sample);
          return;
        }
        sampleFrame = undefined;
        // A missed paint should not halve the estimated display frequency.
        intervals.sort((a, b) => a - b);
        refreshRate = Math.max(1, Math.round(1000 / intervals[7]));
        if (mode === 'screen') apply();
      };
      sampleFrame = pipWindow.requestAnimationFrame(sample);
    };
    const tick = () => {
      if (visible) {
        const now = pipWindow.performance.now();
        const frames = readFrames();
        show(frames < lastFrames ? '…' : Math.round((frames - lastFrames) * 1000 / (now - lastTime)));
        lastTime = now;
        lastFrames = frames;
      }
      if (mode === 'screen' && (screenX !== pipWindow.screenX || screenY !== pipWindow.screenY)) measureScreen();
      schedule();
    };
    function schedule() {
      pipWindow.clearTimeout(timer);
      if (visible || mode === 'screen') timer = pipWindow.setTimeout(tick, visible ? 1000 : 2000);
      if (mode !== 'screen' && sampleFrame !== undefined) {
        pipWindow.cancelAnimationFrame(sampleFrame);
        sampleFrame = undefined;
      }
    }
    const setLimit = value => {
      mode = value;
      if (mode === 'screen') measureScreen();
      else apply();
      if (visible) resetCounter();
      schedule();
    };
    signal.addEventListener('abort', () => {
      unsubscribe?.();
      pipWindow.clearTimeout(timer);
      if (sampleFrame !== undefined) pipWindow.cancelAnimationFrame(sampleFrame);
    }, { once: true });
    return { setLimit, setVisible(open) {
      visible = open;
      if (visible) resetCounter();
      schedule();
    } };
  };
  globalThis.IndependentPiPFps = Object.freeze({ attach });
})();
