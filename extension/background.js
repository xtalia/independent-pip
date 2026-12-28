'use strict';
importScripts('i18n.js', 'protocol.js', 'settings.js', 'session-sites.js', 'background/windows.js', 'background/discovery.js', 'background/playback.js', 'background/messages.js', 'background/menus.js');
(() => {
  const scripts = IndependentPiPProtocol.scripts;
  const syncSessions = () => IndependentPiPSites.change().catch(error => console.error(error));
  chrome.runtime.onInstalled.addListener(({ reason }) => {
    syncSessions();
    if (reason === 'install') {
      chrome.tabs.create({ url: chrome.runtime.getURL('options.html?welcome=1'), active: false });
    } else if (reason === 'update') {
      IndependentPiPI18n.ready.then(() => IndependentPiPI18n.setLanguage(IndependentPiPI18n.language))
        .catch(error => console.error(error));
    }
  });
  chrome.permissions.onRemoved.addListener(({ origins }) => { if (origins?.length) syncSessions(); });
  const windows = IndependentPiPWindows.create({ chrome });
  const discovery = IndependentPiPDiscovery.create({ chrome, scripts });
  const settings = IndependentPiPSettings;
  const playback = IndependentPiPPlayback.create({ chrome, windows, scripts, settings });
  IndependentPiPMessages.register({ chrome, windows, discovery, playback });
  const menus = IndependentPiPMenus.register({ chrome, playback });
  IndependentPiPI18n.subscribe(() => {
    IndependentPiPMenus.install(chrome);
    chrome.action.setTitle({ title: IndependentPiPI18n.getMessage('actionTitle') });
  });
  chrome.action.onClicked.addListener(tab => { playback.openToolbar(tab).catch(() => {}); });
  chrome.commands.onCommand.addListener((command, tab) => {
    if (command === 'toggle-pip' && tab) playback.openTab(tab).catch(() => {});
  });
  playback.restoreToolbar().catch(() => {});
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area === 'local' && changes[settings.key]) {
      playback.setDirectToolbar(changes[settings.key].newValue?.directToolbar !== false);
    }
  });
  chrome.tabs.onRemoved.addListener(tabId => { windows.remove(tabId).catch(() => {}); });
  globalThis.IndependentPiPWorker = Object.freeze({ windows, discovery, playback, menus });
})();