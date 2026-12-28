'use strict';
(() => {
  const key = 'pipSettings';
  const loadFaviconsKey = 'loadSiteFavicons';
  const fpsKey = 'fpsLimit';
  const presets = Object.freeze([0.5, 1, 1.10, 1.15, 1.25, 1.5, 2]);
  const defaults = Object.freeze({
    speedMode: 'presets', speedStep: 0.05, customRates: Object.freeze([]), fpsLimit: 'auto', autoHide: false,
    musicTheme: 'standard', videoTheme: 'standard', loadArtwork: false,
    buttonOrder: Object.freeze(['previous', 'play', 'back', 'forward', 'next', 'mute', 'time', 'rate', 'menu']),
    headerOrder: Object.freeze(['return', 'close']),
    hiddenButtons: Object.freeze([]),
    waitForVideo: true, showSourceOverlay: false, directToolbar: true, showFavicons: false, loadFavicons: false,
  });
  const hideable = new Set([...defaults.buttonOrder, ...defaults.headerOrder]);
  hideable.delete('time');
  const normalizeOrder = (order, standard) => {
    if (!Array.isArray(order)) return standard;
    const ids = new Set();
    for (const id of order) if (standard.includes(id)) ids.add(id);
    for (const id of standard) ids.add(id);
    return [...ids];
  };
  const normalizeHidden = (data) => {
    if (!Array.isArray(data.hiddenButtons)) return data.showSeekButtons === false ? ['back', 'forward'] : defaults.hiddenButtons;
    const ids = new Set();
    for (const id of data.hiddenButtons) if (hideable.has(id)) ids.add(id);
    return [...ids];
  };
  const parseRate = (text) => {
    const input = String(text).trim();
    const value = Number(input.replace(',', '.'));
    if (!/^(?:\d+(?:[.,]\d*)?|[.,]\d+)$/.test(input) || !Number.isFinite(value) || value < 0.25 || value > 4) {
      throw new Error((globalThis.IndependentPiPI18n || chrome.i18n).getMessage('invalidRate'));
    }
    return value;
  };
  const normalizeTheme = value => value === 'winamp' || value === 'mpc' ? value : 'standard';
  const normalize = (raw) => {
    const data = raw && typeof raw === 'object' ? raw : {};
    const customRates = Array.isArray(data.customRates) ? [...new Set(data.customRates.filter(value => typeof value === 'number' && Number.isFinite(value) && value >= 0.25 && value <= 4))].slice(0, 64).sort((a, b) => a - b) : [];
    const legacyCustomized = [0.1, 0.25, 0.5].includes(data.speedStep) || customRates.length > 0;
    return {
      speedMode: ['presets', 'step'].includes(data.speedMode) ? data.speedMode : legacyCustomized ? 'step' : defaults.speedMode,
      speedStep: [0.05, 0.1, 0.25, 0.5].includes(data.speedStep) ? data.speedStep : defaults.speedStep,
      customRates,
      fpsLimit: ['30', '60', 'screen'].includes(data.fpsLimit) ? data.fpsLimit : 'auto',
      autoHide: data.autoHide === true,
      musicTheme: normalizeTheme(data.musicTheme),
      videoTheme: normalizeTheme(data.videoTheme),
      buttonOrder: normalizeOrder(data.buttonOrder, defaults.buttonOrder),
      headerOrder: normalizeOrder(data.headerOrder, defaults.headerOrder),
      hiddenButtons: normalizeHidden(data),
      waitForVideo: data.waitForVideo !== false,
      showSourceOverlay: data.showSourceOverlay === true,
      directToolbar: data.directToolbar !== false,
      showFavicons: data.showFavicons === true,
      loadFavicons: data.loadFavicons === true,
      loadArtwork: data.loadArtwork === true,
    };
  };
  const rates = (raw) => {
    const prefs = normalize(raw);
    if (prefs.speedMode === 'presets') return [...new Set([...presets, ...prefs.customRates])].sort((a, b) => a - b);
    const values = new Set([0.25, 1, 4, ...prefs.customRates]);
    const stride = Math.round(prefs.speedStep * 100);
    for (let tick = stride; tick <= 400; tick += stride) if (tick >= 25) values.add(tick / 100);
    return [...values].sort((a, b) => a - b);
  };
  const allowedImage = url => /^(?:https:\/\/|blob:|data:image\/|http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?\/)/i.test(url);
  const read = async () => {
    const stored = await chrome.storage.local.get([key, loadFaviconsKey, fpsKey]);
    return normalize({ ...stored[key], loadFavicons: stored[loadFaviconsKey], fpsLimit: stored[fpsKey] });
  };
  globalThis.IndependentPiPSettings = Object.freeze({ key, loadFaviconsKey, fpsKey, defaults, parseRate, normalize, rates, read, allowedImage });
})();
