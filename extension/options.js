'use strict';
(async () => {
  const settings = globalThis.IndependentPiPSettings;
  const controls = {
    speedMode: document.querySelector('#speed-mode'),
    speedStep: document.querySelector('#speed-step'),
    customRates: document.querySelector('#custom-rates'),
    autoHide: document.querySelector('#auto-hide'),
    showSeekButtons: document.querySelector('#show-seek-buttons'),
    waitForVideo: document.querySelector('#wait-for-video'),
    showSourceOverlay: document.querySelector('#show-source-overlay'),
    directToolbar: document.querySelector('#direct-toolbar'),
    showFavicons: document.querySelector('#show-favicons'),
    loadFavicons: document.querySelector('#load-favicons'),
  };
  const { customRates: custom, showFavicons } = controls;
  const fields = new Map(Object.entries(controls).map(([field, control]) => [control, field]));
  const form = document.querySelector('#prefs-form');
  const status = document.querySelector('#prefs-status');
  const withSettingsLock = (work) => navigator.locks.request(settings.key, work);
  let revision = 0;
  let faviconRequest;
  let customDraft = false;
  let customBaseline;
  let customError = '';
  const render = (prefs) => {
    for (const [field, control] of Object.entries(controls)) {
      if (field === 'customRates' && customDraft || field === 'showFavicons' && faviconRequest) continue;
      if (control.type === 'checkbox') {
        control.checked = prefs[field];
      } else {
        const value = field === 'customRates' ? prefs[field].join('; ') : String(prefs[field]);
        if (field === 'customRates') customBaseline = value;
        if (control.value !== value) control.value = value;
      }
    }
  };
  const errorDetail = (error) => chrome.i18n.getMessage('errorDetail', String(error.message || error));
  const save = async (patch, message = chrome.i18n.getMessage('saved'), reset = false) => {
    const current = ++revision;
    try {
      await withSettingsLock(async () => {
        const updates = {};
        const onlyNetworkIcons = !reset && Object.hasOwn(patch, 'loadFavicons');
        // All options pages merge against storage while holding the same origin lock.
        // The network opt-in stays separate and is written only on explicit change or reset.
        const prefs = reset ? settings.defaults : settings.normalize({ ...await settings.read(), ...patch });
        if (!onlyNetworkIcons) {
          const { loadFavicons, ...ordinaryPrefs } = prefs;
          updates[settings.key] = ordinaryPrefs;
        }
        if (reset || onlyNetworkIcons) updates[settings.loadFaviconsKey] = prefs.loadFavicons;
        await chrome.storage.local.set(updates);
        if (revision === current) {
          render(prefs);
          status.textContent = customError || message;
        }
      });
    } catch (error) {
      if (revision === current) status.textContent = errorDetail(error);
    }
  };
  const refresh = () => {
    const current = revision;
    withSettingsLock(async () => {
      if (revision !== current) return;
      const prefs = await settings.read();
      if (revision === current) render(prefs);
    }).catch(error => {
      if (revision === current) status.textContent = customError || errorDetail(error);
    });
  };
  form.addEventListener('submit', event => event.preventDefault());
  custom.addEventListener('input', () => {
    const wasDraft = customDraft;
    customDraft = custom.value !== customBaseline;
    if (!customDraft && customError) {
      if (status.textContent === customError) status.textContent = '';
      customError = '';
    }
    if (wasDraft && !customDraft) refresh();
  });
  form.addEventListener('change', (event) => {
    const control = event.target;
    const field = fields.get(control);
    if (!field) return;
    try {
      if (field === 'showFavicons') {
        faviconRequest = undefined;
        if (control.checked) {
          const request = chrome.permissions.request({ permissions: ['favicon'] });
          faviconRequest = request;
          request.then(granted => {
            if (faviconRequest !== request) return;
            faviconRequest = undefined;
            control.checked = granted;
            save({ showFavicons: granted }, chrome.i18n.getMessage(granted ? 'saved' : 'faviconPermissionDenied'));
          }, error => {
            if (faviconRequest !== request) return;
            faviconRequest = undefined;
            control.checked = false;
            status.textContent = customError || errorDetail(error);
          });
          return;
        }
      }
      let value;
      if (field === 'customRates') {
        const input = custom.value.trim();
        const tokens = input ? input.split(/[;\s]+/) : [];
        if (tokens.length > 64) throw new Error(chrome.i18n.getMessage('tooManyCustomSpeeds'));
        value = tokens.map(settings.parseRate);
        customDraft = false;
        customError = '';
      } else if (field === 'speedStep') {
        value = Number(control.value);
        if (![0.05, 0.1, 0.25, 0.5].includes(value)) throw new Error(chrome.i18n.getMessage('invalidSpeedStep'));
      } else {
        value = control.type === 'checkbox' ? control.checked : control.value;
      }
      save({ [field]: value });
    } catch (error) {
      const message = errorDetail(error);
      if (field === 'customRates') {
        customDraft = true;
        customError = message;
      }
      status.textContent = message;
    }
  });
  document.querySelector('#prefs-reset').addEventListener('click', () => {
    faviconRequest = undefined;
    customDraft = false;
    customError = '';
    save(null, chrome.i18n.getMessage('settingsReset'), true);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && (changes[settings.key] || changes[settings.loadFaviconsKey])) refresh();
  });
  form.inert = true;
  try {
    await withSettingsLock(async () => render(await settings.read()));
    form.dataset.ready = 'true';
    form.inert = false;
    chrome.commands.getAll().then(commands => {
      const legacy = commands.some(command => command.name === '_execute_action' && command.shortcut);
      const dedicated = commands.some(command => command.name === 'toggle-pip' && command.shortcut);
      document.querySelector('#legacy-shortcut').hidden = !legacy || dedicated;
    }).catch(() => {});
  } catch (error) { status.textContent = chrome.i18n.getMessage('settingsReadError', String(error.message || error)); }
})();
