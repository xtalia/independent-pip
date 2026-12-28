// Optional host access and early injection are separate opt-ins. Never register
// the hook for a wildcard, even if cross-tab discovery has broad access.
(() => {
  'use strict';
  const key = 'mediaSessionSites';
  const ids = ['ipip-session-main', 'ipip-session-client'];
  function pattern(text) {
    const value = text.trim();
    let url;
    try { url = new URL(value.includes('://') ? value : `https://${value}`); }
    catch (error) { if (!(error instanceof TypeError)) throw error; }
    if (!url || url.username || url.password || !/^[a-z0-9.-]+$/.test(url.hostname) ||
        !(url.protocol === 'https:' || url.protocol === 'http:' && ['localhost', '127.0.0.1'].includes(url.hostname))) {
      throw new Error(IndependentPiPI18n.getMessage('sessionInvalidSite'));
    }
    return `${url.protocol}//${url.hostname}/*`;
  }
  const read = async () => (await chrome.storage.local.get(key))[key] || [];
  const change = transform => navigator.locks.request(key, async () => {
    const before = await read();
    const matches = transform ? transform(before) : before;
    const allowed = [];
    for (const match of matches) {
      if (await chrome.permissions.contains({ origins: [match] })) allowed.push(match);
    }
    const scripts = await chrome.scripting.getRegisteredContentScripts({ ids });
    if (!allowed.length) {
      if (scripts.length) await chrome.scripting.unregisterContentScripts({ ids: scripts.map(script => script.id) });
    } else {
      const definitions = ids.map((id, index) => ({ id, matches: allowed, runAt: 'document_start',
        world: index ? 'ISOLATED' : 'MAIN', js: [index ? 'session-client.js' : 'session-hook.js'] }));
      if (scripts.length === ids.length) await chrome.scripting.updateContentScripts(definitions);
      else {
        if (scripts.length) await chrome.scripting.unregisterContentScripts({ ids: scripts.map(script => script.id) });
        await chrome.scripting.registerContentScripts(definitions);
      }
    }
    if (before.length !== allowed.length || before.some((site, i) => site !== allowed[i])) {
      await chrome.storage.local.set({ [key]: allowed });
    }
    return allowed;
  });
  globalThis.IndependentPiPSites = Object.freeze({ key, pattern, read, change });
})();
