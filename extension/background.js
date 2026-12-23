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