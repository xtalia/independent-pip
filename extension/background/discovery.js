// Bounded cross-tab discovery. Unresponsive renderers cannot hold the result channel.
(() => {
  'use strict';
  const rank = video => video.playing ? 0 : video.notReady ? 2 : 1;
  const create = ({ chrome, scripts }) => {
    const { getMessage } = globalThis.IndependentPiPI18n || chrome.i18n;
    async function listVideos(sourceTabId) {
      const tabs = await chrome.tabs.query({});
      const otherTabs = [];
      let currentTab = { tabId: sourceTabId, videos: [], issues: ['unscanned'] };
      // activeTab alone permits the originating tab, not unrelated tabs.
      const granted = await chrome.permissions.contains({ origins: ['http://*/*', 'https://*/*'] });
      const eligible = tabs.filter(tab => !tab.discarded && (tab.id === sourceTabId || (granted && /^https?:/.test(tab.url || '')))).sort((a, b) => Number(b.id === sourceTabId) - Number(a.id === sourceTabId) || Number(Boolean(b.audible)) - Number(Boolean(a.audible)));
      const deadline = Date.now() + 6000;
      let cursor = 0;
      let skippedTabs = 0;
      await Promise.all(Array.from({ length: Math.min(6, eligible.length) }, async () => {
        while (cursor < eligible.length && Date.now() < deadline) {
          const tab = eligible[cursor++];
          let timer;
          let main;
          let frames = [];
          try {
            const scan = async () => {
              await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'ISOLATED', files: [...scripts] });
              const [result] = await chrome.scripting.executeScript({ target: { tabId: tab.id }, world: 'ISOLATED', func: () => globalThis.IndependentPiPMedia.list() });
              main = result;
              if (!granted || !main.result.inaccessibleFrame) return;
              const injected = await chrome.scripting.executeScript({
                target: { tabId: tab.id, allFrames: true }, world: 'ISOLATED', files: IndependentPiPProtocol.frameScripts,
              });
              if (!injected.some(frame => frame.frameId === 0 && frame.documentId === main.documentId)) {
                main = undefined;
                throw new Error(getMessage('tabChangedDuringList'));
              }
              if (!injected.some(frame => frame.frameId !== 0)) return;
              // Re-enumerate live frames: a vanished document must not invalidate its siblings.
              const reported = await chrome.scripting.executeScript({
                target: { tabId: tab.id, allFrames: true }, world: 'ISOLATED', func: () => globalThis.IndependentPiPFrame?.report(),
              });
              if (reported[0]?.documentId !== main.documentId) {
                main = undefined;
                throw new Error(getMessage('tabChangedDuringList'));
              }
              frames = reported;
            };
            await Promise.race([scan(), new Promise((_, reject) => {
              timer = setTimeout(() => reject(new Error(getMessage('tabScanTimeout'))), Math.min(2000, Math.max(1, deadline - Date.now())));
            })]);
          } catch { skippedTabs++; }
          finally { clearTimeout(timer); }
          if (!main?.result) continue;
          const { videos, issues, inaccessibleFrame } = main.result;
          let scannedFrame = false;
          for (const { documentId, result } of frames) {
            if (!result) continue;
            scannedFrame = true;
            const frame = { documentId, openerDocumentId: main.documentId };
            for (const video of result.videos) videos.push({ ...video, frame, frameHost: result.host });
            for (const issue of result.issues) if (!issues.includes(issue)) issues.push(issue);
          }
          videos.sort((a, b) => rank(a) - rank(b));
          if (tab.id === sourceTabId && inaccessibleFrame && !scannedFrame && videos.every(video => video.notReady)) issues.push('inaccessibleFrame');
          const group = { tabId: tab.id, tabTitle: tab.title, site: tab.url ? new URL(tab.url).host : '',
            pageUrl: tab.url, favIconUrl: tab.favIconUrl, videos, issues };
          if (tab.id === sourceTabId) currentTab = group;
          else if (videos.length || issues.length) otherTabs.push(group);
        }
      }));
      otherTabs.sort((a, b) => Number(Boolean(b.videos[0]?.playing)) - Number(Boolean(a.videos[0]?.playing)) || a.tabId - b.tabId);
      return { ok: true, granted, incomplete: skippedTabs > 0 || cursor < eligible.length, currentTab, otherTabs };
    }
    return Object.freeze({ listVideos });
  };
  globalThis.IndependentPiPDiscovery = Object.freeze({ create });
})();
