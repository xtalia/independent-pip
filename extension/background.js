'use strict';
importScripts('protocol.js', 'settings.js', 'background/windows.js', 'background/discovery.js', 'background/playback.js', 'background/messages.js', 'background/menus.js');
(() => {
  const scripts = IndependentPiPProtocol.scripts;
  const windows = IndependentPiPWindows.create({ chrome });
  const discovery = IndependentPiPDiscovery.create({ chrome, scripts });
  const settings = IndependentPiPSettings;
  const playback = IndependentPiPPlayback.create({ chrome, windows, scripts, settings });
  IndependentPiPMessages.register({ chrome, windows, discovery, playback });
  const menus = IndependentPiPMenus.register({ chrome, playback });
  chrome.action.onClicked.addListener(tab => { playback.openTab(tab).catch(() => {}); });
  chrome.commands.onCommand.addListener((command, tab) => {
    if (command === 'toggle-pip' && tab) playback.openTab(tab).catch(() => {});
  });
  const restoreToolbar = () => playback.restoreToolbar().catch(() => {});
  restoreToolbar();
  chrome.runtime.onStartup.addListener(restoreToolbar);
  chrome.storage.onChanged.addListener((changes, area) => {
    if (area !== 'local' || !changes[settings.key]) return;
    const { oldValue, newValue } = changes[settings.key];
    if ((oldValue?.directToolbar !== false) !== (newValue?.directToolbar !== false)) {
      restoreToolbar();
    }
  });
  chrome.tabs.onRemoved.addListener(tabId => { windows.remove(tabId).catch(() => {}); });
  globalThis.IndependentPiPWorker = Object.freeze({ windows, discovery, playback, menus });
})();