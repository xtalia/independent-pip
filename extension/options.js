'use strict';
(async () => {
  const i18n = globalThis.IndependentPiPI18n;
  const { getMessage } = i18n;
  const settings = globalThis.IndependentPiPSettings;
  const form = document.querySelector('#prefs-form');
  const language = document.querySelector('#ui-language');
  const guide = document.querySelector('#guide');
  guide.open = new URLSearchParams(location.search).get('welcome') === '1';
  guide.addEventListener('toggle', () => {
    if (guide.open) return;
    const url = new URL(location.href);
    if (url.searchParams.has('welcome')) {
      url.searchParams.delete('welcome');
      history.replaceState(null, '', url);
    }
  });
  document.querySelector('#dismiss-guide').addEventListener('click', () => {
    guide.open = false;
    guide.querySelector('summary').focus();
  });

  const links = [...document.querySelectorAll('nav a')];
  const sections = links.map(link => document.querySelector(link.hash));
  let activeLink;
  const highlightSection = () => {
    const atEnd = scrollY + innerHeight >= document.documentElement.scrollHeight - 1;
    const index = atEnd ? sections.length - 1 : sections.findLastIndex(section => section.getBoundingClientRect().top <= 48);
    const link = links[Math.max(0, index)];
    if (link === activeLink) return;
    activeLink?.removeAttribute('aria-current');
    link.setAttribute('aria-current', 'location');
    activeLink = link;
  };
  document.addEventListener('scroll', highlightSection);
  window.addEventListener('resize', highlightSection);
  const controls = {
    speedMode: document.querySelector('#speed-mode'),
    speedStep: document.querySelector('#speed-step'),
    customRates: document.querySelector('#custom-rates'),
    fpsLimit: document.querySelector('#fps-limit'),
    autoHide: document.querySelector('#auto-hide'),
    waitForVideo: document.querySelector('#wait-for-video'),
    showSourceOverlay: document.querySelector('#show-source-overlay'),
    directToolbar: document.querySelector('#direct-toolbar'),
    showFavicons: document.querySelector('#show-favicons'),
    loadFavicons: document.querySelector('#load-favicons'),
    loadArtwork: document.querySelector('#load-artwork'),
  };
  const { customRates: custom, showFavicons } = controls;
  const fields = new Map(Object.entries(controls).map(([field, control]) => [control, field]));
  const status = document.querySelector('#prefs-status');
  const messages = new Map();
  let hideStatus;
  const report = (element, key, detail) => {
    // Validation errors have message keys; Chrome API errors supply their own text.
    const translate = () => {
      const value = typeof detail === 'string' ? getMessage(detail) : detail?.message;
      element.textContent = key ? getMessage(key, value) : '';
    };
    messages.set(element, translate);
    translate();
    if (element === status) {
      clearTimeout(hideStatus);
      status.classList.add('recent');
      hideStatus = setTimeout(() => status.classList.remove('recent'), 5000);
    }
  };
  try { await i18n.ready; }
  catch (error) { report(status, 'settingsReadError', error); return; }
  language.value = i18n.language;
  const choice = document.querySelector('#theme-choice').content.firstElementChild;
  const themes = { standard: getMessage('themeStandard'), winamp: 'Winamp', mpc: 'Media Player Classic' };
  const previews = [];
  for (const group of form.querySelectorAll('.themes')) {
    const field = group.dataset.field;
    const music = field === 'musicTheme';
    for (const [value, name] of Object.entries(themes)) {
      const label = choice.cloneNode(true);
      const radio = label.querySelector('input');
      radio.name = field;
      radio.value = value;
      fields.set(radio, field);
      const frame = label.querySelector('iframe');
      frame.title = label.querySelector('span').textContent = name;
      group.append(label);
      // Render actual controls over a local still, without attaching playback.
      const doc = frame.contentDocument;
      const view = IndependentPiPView.create({ document: doc, music, title: 'Independent PiP' });
      previews.push({ view, frame, music });
      if (value === 'standard') {
        label.querySelector('span').dataset.i18n = 'themeStandard';
        frame.dataset.i18nTitle = 'themeStandard';
      }
      view.layout({ ...settings.defaults, [field]: value }, { previous: music, next: music });
      if (music) {
        view.updateMusic(doc.body, { title: 'Independent PiP', artist: getMessage('musicPlayer'), artwork: [] });
        view.timeLabel.dataset.volume = '65%';
        view.timeLabel.style.setProperty('--volume', '65%');
      } else {
        view.subtitles.hidden = true;
        view.preview.style.background = `
          linear-gradient(155deg,transparent 58%,#17283d 58.2%),
          linear-gradient(205deg,transparent 60%,#294259 60.2%),
          radial-gradient(circle at 65% 42%,#ffedbc 0 8%,transparent 8.4%),
          linear-gradient(#253a69,#b07492 35%,#f9b37c 55%,#5f728e 56%,#1e2c47)`;
      }
      view.populateRates([1], 1);
      view.timeLabel.textContent = '1:24 / 3:30';
      view.timeLabel.dataset.state = getMessage('playing');
      view.mute.style.setProperty('--volume', '65%');
      view.seek.max = '210';
      view.seek.value = '84';
      view.seek.style.setProperty('--progress', '40%');
    }
    controls[field] = form.elements.namedItem(field);
  }
  const layouts = {
    buttonOrder: document.querySelector('#button-order'),
    headerOrder: document.querySelector('#header-order'),
  };
  const labelKeys = {
    previous: 'previousTrack', play: 'playPause', back: 'skipBack', forward: 'skipForward', next: 'nextTrack',
    mute: 'volume', time: 'timeLabel', rate: 'playbackSpeed', menu: 'pipMenu', return: 'returnToTab', close: 'closeWindow',
  };
  const rows = new Map();
  const withSettingsLock = (work) => navigator.locks.request(settings.key, work);
  let revision = 0;
  let faviconRequest;
  let faviconAllowed = false;
  let faviconEnabled;
  let customDraft = false;
  let customBaseline;
  let customError = '';
  const renderLayout = (prefs) => {
    const focused = document.activeElement;
    for (const [field, panel] of Object.entries(layouts)) {
      const order = prefs[field];
      order.forEach((id, index) => {
        const { row, toggle, up, down } = rows.get(id);
        toggle.checked = !prefs.hiddenButtons.includes(id);
        up.disabled = index === 0;
        down.disabled = index === order.length - 1;
        if (panel.children[index] !== row) panel.insertBefore(row, panel.children[index] || null);
      });
    }
    if (focused.matches('[data-move]') && focused !== document.activeElement) {
      const target = focused.disabled ? focused.parentElement.querySelector('button:enabled') : focused;
      target.focus({ preventScroll: true });
    }
  };
  const render = (prefs) => {
    renderLayout(prefs);
    faviconEnabled = prefs.showFavicons;
    for (const [field, control] of Object.entries(controls)) {
      if (field === 'customRates' && customDraft || field === 'showFavicons' && faviconRequest) continue;
      if (control.type === 'checkbox') {
        control.checked = prefs[field] && (control !== showFavicons || faviconAllowed);
      } else {
        const value = field === 'customRates' ? prefs[field].join('; ') : String(prefs[field]);
        if (field === 'customRates') customBaseline = value;
        if (control.value !== value) control.value = value;
      }
    }
  };
  const save = async (change, message = 'saved', reset = false) => {
    const current = ++revision;
    try {
      await withSettingsLock(async () => {
        const updates = {};
        // Derive individual moves and toggles from the latest layout under the shared lock.
        const baseline = reset ? settings.defaults : await settings.read();
        const patch = typeof change === 'function' ? change(baseline) : change;
        const prefs = reset ? settings.defaults : settings.normalize({ ...baseline, ...patch });
        // Direct favicon loading has a separate storage key.
        const onlyNetworkIcons = !reset && Object.hasOwn(patch, 'loadFavicons');
        const onlyFps = !reset && Object.hasOwn(patch, 'fpsLimit');
        if (reset || onlyFps) updates[settings.fpsKey] = prefs.fpsLimit;
        if (!onlyNetworkIcons && !onlyFps) {
          const { loadFavicons, fpsLimit, ...ordinaryPrefs } = prefs;
          updates[settings.key] = ordinaryPrefs;
        }
        if (reset || onlyNetworkIcons) updates[settings.loadFaviconsKey] = prefs.loadFavicons;
        await chrome.storage.local.set(updates);
        if (revision === current) {
          render(prefs);
          if (customError) report(status, 'errorDetail', customError);
          else report(status, message);
        }
      });
    } catch (error) {
      if (revision === current) report(status, 'errorDetail', error);
    }
  };

  const searchAccess = document.querySelector('#search-access');
  const faviconAccess = document.querySelector('#favicon-access');
  const revokeSearch = document.querySelector('#revoke-search');
  const revokeFavicon = document.querySelector('#revoke-favicon');
  const allHosts = ['http://*/*', 'https://*/*'];
  let searchOrigins = [];
  const renderAccess = () => {
    const permissionLabel = allowed => getMessage(allowed ? 'accessOn' : 'accessOff');
    const both = searchOrigins.length === allHosts.length;
    searchAccess.dataset.allowed = both;
    searchAccess.textContent = searchOrigins.length && !both
      ? allHosts.map(origin => `${origin.split(':')[0].toUpperCase()}: ${permissionLabel(searchOrigins.includes(origin))}`).join(' · ')
      : permissionLabel(both);
    faviconAccess.dataset.allowed = faviconAllowed;
    faviconAccess.textContent = permissionLabel(faviconAllowed);
    revokeSearch.disabled = !searchOrigins.length;
    revokeFavicon.disabled = !faviconAllowed;
  };
  const refreshAccess = async () => {
    const { origins, permissions } = await chrome.permissions.getAll();
    searchOrigins = allHosts.filter(origin => origins.includes(origin));
    faviconAllowed = permissions.includes('favicon');
    if (!faviconRequest) showFavicons.checked = faviconEnabled && faviconAllowed;
    renderAccess();
  };
  const accessChanged = () => refreshAccess().catch(error => report(status, 'errorDetail', error));
  chrome.permissions.onAdded.addListener(accessChanged);
  chrome.permissions.onRemoved.addListener(accessChanged);
  revokeSearch.addEventListener('click', async () => {
    revokeSearch.disabled = true;
    try {
      // Only remove the wildcard grants, not separately granted Media Session sites.
      if (!await chrome.permissions.remove({ origins: searchOrigins })) await accessChanged();
    } catch (error) {
      renderAccess();
      report(status, 'errorDetail', error);
    }
  });
  revokeFavicon.addEventListener('click', async () => {
    revokeFavicon.disabled = true;
    try {
      if (await chrome.permissions.remove({ permissions: ['favicon'] })) {
        faviconRequest = undefined;
        faviconAllowed = false;
        await save({ showFavicons: false });
      } else await accessChanged();
    } catch (error) {
      renderAccess();
      report(status, 'errorDetail', error);
    }
  });

  const sites = globalThis.IndependentPiPSites;
  const siteList = document.querySelector('#session-sites');
  const siteInput = document.querySelector('#session-site');
  const enable = document.querySelector('#session-add');
  const notice = document.querySelector('#session-status');
  const disableSites = async matches => {
    await sites.change(current => current.filter(site => !matches.includes(site)));
    // A broad grant for the cross-tab picker belongs to that separate feature.
    const { origins } = await chrome.permissions.getAll();
    const exact = matches.filter(site => origins.includes(site));
    if (exact.length) await chrome.permissions.remove({ origins: exact });
  };
  function renderSites(matches) {
    siteList.replaceChildren(...matches.map(match => {
      const row = document.createElement('div');
      row.className = 'row';
      const remove = document.createElement('button');
      remove.type = 'button';
      remove.dataset.i18n = 'sessionRemove';
      remove.textContent = getMessage('sessionRemove');
      row.append(match.slice(0, -2), remove);
      remove.addEventListener('click', async () => {
        try {
          await disableSites([match]);
          report(notice, 'saved');
        } catch (error) { report(notice, 'errorDetail', error); }
      });
      return row;
    }));
  }
  enable.addEventListener('click', async () => {
    enable.disabled = true;
    let match;
    try {
      match = sites.pattern(siteInput.value);
      const access = { origins: [match] };
      if (!await chrome.permissions.contains(access) && !await chrome.permissions.request(access)) {
        report(notice, 'sessionDenied');
        return;
      }
      const active = await sites.change(current => [...new Set([...current, match])]);
      report(notice, active.includes(match) ? 'sessionReload' : 'sessionDenied');
    } catch (error) { report(notice, 'errorDetail', match ? error : 'sessionInvalidSite'); }
    finally { enable.disabled = false; }
  });
  siteInput.addEventListener('keydown', event => {
    if (event.key === 'Enter') { event.preventDefault(); enable.click(); }
  });
  const template = document.querySelector('#button-row').content.firstElementChild;
  for (const [field, panel] of Object.entries(layouts)) {
    let dragged, marker;
    const clearMarker = () => {
      if (marker) delete marker.dataset.drop;
      marker = undefined;
    };
    const endDrag = () => {
      clearMarker();
      dragged?.classList.remove('dragging');
      dragged = undefined;
    };
    panel.addEventListener('dragstart', event => {
      dragged = event.target.closest('[data-button-id]');
      event.dataTransfer.effectAllowed = 'move';
      dragged.classList.add('dragging');
    });
    const showDrop = event => {
      if (!dragged) return;
      const target = event.target.closest('[data-button-id]');
      if (!target || target === dragged) return clearMarker();
      event.preventDefault();
      event.dataTransfer.dropEffect = 'move';
      const rect = target.getBoundingClientRect();
      const side = event.clientY < rect.top + rect.height / 2 ? 'before' : 'after';
      if (marker === target && marker.dataset.drop === side) return;
      clearMarker();
      marker = target;
      marker.dataset.drop = side;
    };
    panel.addEventListener('dragenter', showDrop);
    panel.addEventListener('dragover', showDrop);
    panel.addEventListener('dragleave', event => {
      if (!panel.contains(event.relatedTarget)) clearMarker();
    });
    panel.addEventListener('dragend', endDrag);
    panel.addEventListener('drop', event => {
      if (!dragged || !marker) return;
      event.preventDefault();
      const id = dragged.dataset.buttonId;
      const anchor = marker.dataset.buttonId;
      const after = marker.dataset.drop === 'after';
      endDrag();
      // Resolve the destination against the latest order under the settings lock.
      save(prefs => {
        const order = prefs[field].filter(item => item !== id);
        order.splice(order.indexOf(anchor) + Number(after), 0, id);
        return { [field]: order };
      });
    });
    for (const id of settings.defaults[field]) {
      const row = template.cloneNode(true);
      row.dataset.buttonId = id;
      const toggle = row.querySelector('input');
      toggle.disabled = id === 'time';
      toggle.addEventListener('change', () => {
        const visible = toggle.checked;
        save(({ hiddenButtons }) => ({
          hiddenButtons: visible ? hiddenButtons.filter(button => button !== id) : [...hiddenButtons, id],
        }));
      });
      const [up, down] = row.querySelectorAll('button');
      for (const button of [up, down]) {
        button.addEventListener('click', () => save(prefs => {
          const order = [...prefs[field]];
          const from = order.indexOf(id);
          const to = from + (button === up ? -1 : 1);
          if (to >= 0 && to < order.length) [order[from], order[to]] = [order[to], order[from]];
          return { [field]: order };
        }));
      }
      rows.set(id, { row, toggle, up, down });
    }
  }
  const translateRows = () => {
    for (const [id, { row, up, down }] of rows) {
      const label = getMessage(labelKeys[id]);
      row.querySelector('span').textContent = label;
      for (const button of [up, down]) {
        button.title = `${getMessage(button === up ? 'moveUp' : 'moveDown')}: ${label}`;
        button.setAttribute('aria-label', button.title);
      }
    }
  };
  translateRows();
  i18n.subscribe(() => {
    language.value = i18n.language;
    translateRows();
    renderAccess();
    for (const translate of messages.values()) translate();
    for (const { view, frame, music } of previews) {
      view.localize();
      view.timeLabel.dataset.state = getMessage('playing');
      if (music) {
        view.updateMusic(frame.contentDocument.body, { title: 'Independent PiP', artist: getMessage('musicPlayer'), artwork: [] });
      }
    }
    highlightSection();
  });
  language.addEventListener('change', async () => {
    language.disabled = true;
    try {
      await i18n.setLanguage(language.value);
      if (!customError) report(status, 'saved');
    } catch (error) {
      language.value = i18n.language;
      report(status, 'errorDetail', error);
    } finally { language.disabled = false; }
  });
  const refresh = () => {
    const current = revision;
    withSettingsLock(async () => {
      if (revision !== current) return;
      const prefs = await settings.read();
      if (revision === current) render(prefs);
    }).catch(error => {
      if (revision === current) report(status, 'errorDetail', customError || error);
    });
  };
  form.addEventListener('submit', event => event.preventDefault());
  custom.addEventListener('input', () => {
    const wasDraft = customDraft;
    customDraft = custom.value !== customBaseline;
    if (!customDraft && customError) {
      report(status, '');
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
            faviconAllowed = granted;
            renderAccess();
            control.checked = granted;
            save({ showFavicons: granted }, granted ? 'saved' : 'faviconPermissionDenied');
          }, error => {
            if (faviconRequest !== request) return;
            faviconRequest = undefined;
            control.checked = false;
            report(status, 'errorDetail', customError || error);
          });
          return;
        }
      }
      let value;
      if (field === 'customRates') {
        const input = custom.value.trim();
        const tokens = input ? input.split(/[;\s]+/) : [];
        if (tokens.length > 64) {
          customDraft = true;
          customError = 'tooManyCustomSpeeds';
          report(status, 'errorDetail', customError);
          return;
        }
        value = tokens.map(settings.parseRate);
        customDraft = false;
        customError = '';
      } else if (field === 'speedStep') {
        value = Number(control.value);
        if (![0.05, 0.1, 0.25, 0.5].includes(value)) {
          report(status, 'errorDetail', 'invalidSpeedStep');
          return;
        }
      } else {
        value = control.type === 'checkbox' ? control.checked : control.value;
      }
      save({ [field]: value });
    } catch (error) {
      if (field === 'customRates') {
        customDraft = true;
        customError = 'invalidRate';
      }
      report(status, 'errorDetail', customError || error);
    }
  });
  document.querySelector('#prefs-reset').addEventListener('click', async () => {
    try {
      await disableSites(await sites.read());
      if (i18n.language !== 'auto') await i18n.setLanguage('auto');
    } catch (error) { report(status, 'errorDetail', error); return; }
    faviconRequest = undefined;
    customDraft = false;
    customError = '';
    report(notice, '');
    save(null, 'settingsReset', true);
  });
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[sites.key]) renderSites(changes[sites.key].newValue || []);
    if (area === 'local' && (changes[settings.key] || changes[settings.loadFaviconsKey] || changes[settings.fpsKey])) refresh();
  });
  try {
    await refreshAccess();
    await withSettingsLock(async () => render(await settings.read()));
    renderSites(await sites.read());
    highlightSection();
    form.dataset.ready = 'true';
    form.inert = false;
    chrome.commands.getAll().then(commands => {
      const legacy = commands.some(command => command.name === '_execute_action' && command.shortcut);
      const dedicated = commands.some(command => command.name === 'toggle-pip' && command.shortcut);
      document.querySelector('#legacy-shortcut').hidden = !legacy || dedicated;
    }).catch(() => {});
  } catch (error) { report(status, 'settingsReadError', error); }
})();
