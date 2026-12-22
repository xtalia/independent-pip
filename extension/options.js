'use strict';
(async () => {
  const settings = globalThis.IndependentPiPSettings;
  const mode = document.querySelector('#speed-mode');
  const form = document.querySelector('#prefs-form');
  const step = document.querySelector('#speed-step');
  const custom = document.querySelector('#custom-rates');
  const autoHide = document.querySelector('#auto-hide');
  const showSeekButtons = document.querySelector('#show-seek-buttons');
  const waitForVideo = document.querySelector('#wait-for-video');
  const showSourceOverlay = document.querySelector('#show-source-overlay');
  const directToolbar = document.querySelector('#direct-toolbar');
  const showFavicons = document.querySelector('#show-favicons');
  const loadFavicons = document.querySelector('#load-favicons');
  const status = document.querySelector('#prefs-status');
  let saved;
  let customError = '';
  const render = (prefs) => {
    mode.value = prefs.speedMode;
    step.value = String(prefs.speedStep);
    custom.value = prefs.customRates.join('; ');
    autoHide.checked = prefs.autoHide;
    showSeekButtons.checked = prefs.showSeekButtons;
    waitForVideo.checked = prefs.waitForVideo;
    showSourceOverlay.checked = prefs.showSourceOverlay;
    directToolbar.checked = prefs.directToolbar;
    showFavicons.checked = prefs.showFavicons;
    loadFavicons.checked = prefs.loadFavicons;
  };
  let pending = Promise.resolve();
  const save = (prefs, message, reset = false, changeNetworkIcons = false) => {
    saved = prefs;
    if (reset) {
      customError = '';
      render(prefs);
    }
    pending = pending.then(async () => {
      try {
        const { loadFavicons, ...ordinaryPrefs } = prefs;
        const updates = { [settings.key]: ordinaryPrefs };
        if (reset || changeNetworkIcons) updates[settings.loadFaviconsKey] = loadFavicons;
        await chrome.storage.local.set(updates);
        if (saved === prefs) status.textContent = customError || message;
      } catch (error) {
        if (saved === prefs) status.textContent = `Ошибка: ${error.message || error}`;
      }
    });
  };
  form.addEventListener('submit', event => event.preventDefault());
  form.addEventListener('change', (event) => {
    try {
      if (event.target === showFavicons && showFavicons.checked) {
        chrome.permissions.request({ permissions: ['favicon'] }).then(granted => {
          if (!granted) showFavicons.checked = false;
          save({ ...saved, showFavicons: showFavicons.checked }, granted ? 'Сохранено' : 'Доступ к значкам не предоставлен');
        }, error => {
          showFavicons.checked = false;
          status.textContent = `Ошибка: ${error.message}`;
        });
        return;
      }
      let customRates = saved.customRates;
      if (event.target === custom) {
        const tokens = custom.value.trim() ? custom.value.trim().split(/[;\s]+/) : [];
        if (tokens.length > 64) throw new Error('Можно задать не более 64 значений');
        customRates = tokens.map(settings.parseRate);
        customError = '';
      }
      if (![0.05, 0.1, 0.25, 0.5].includes(Number(step.value))) throw new Error('Выбери допустимый шаг');
      save(settings.normalize({
        speedMode: mode.value, speedStep: Number(step.value), customRates,
        autoHide: autoHide.checked, showSeekButtons: showSeekButtons.checked, waitForVideo: waitForVideo.checked,
        showSourceOverlay: showSourceOverlay.checked,
        directToolbar: directToolbar.checked,
        showFavicons: event.target === showFavicons ? false : saved.showFavicons,
        loadFavicons: loadFavicons.checked,
      }), 'Сохранено', false, event.target === loadFavicons);
    } catch (error) {
      const message = `Ошибка: ${error.message || error}`;
      if (event.target === custom) customError = message;
      status.textContent = message;
    }
  });
  document.querySelector('#prefs-reset').addEventListener('click', () => save(settings.normalize(settings.defaults), 'Настройки сброшены', true));
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[settings.loadFaviconsKey]) {
      loadFavicons.checked = changes[settings.loadFaviconsKey].newValue === true;
    }
  });
  form.inert = true;
  try {
    saved = await settings.read();
    render(saved);
    form.dataset.ready = 'true';
    form.inert = false;
    chrome.commands.getAll().then(commands => {
      const legacy = commands.some(command => command.name === '_execute_action' && command.shortcut);
      const dedicated = commands.some(command => command.name === 'toggle-pip' && command.shortcut);
      document.querySelector('#legacy-shortcut').hidden = !legacy || dedicated;
    }).catch(() => {});
  } catch (error) { status.textContent = `Ошибка чтения настроек: ${error.message || error}`; }
})();
