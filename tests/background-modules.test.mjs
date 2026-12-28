import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

import { i18n } from './i18n-fixture.mjs';
const files = ['protocol.js', 'background/windows.js', 'background/discovery.js', 'background/playback.js', 'background/messages.js', 'background/menus.js'];
function load() {
  const scope = vm.createContext({ setTimeout, clearTimeout, URL, navigator: { userAgent: 'HeadlessChrome/test' } });
  for (const file of files) vm.runInContext(readFileSync(new URL(`../extension/${file}`, import.meta.url), 'utf8'), scope, { filename: file });
  return scope;
}

test('worker modules expose frozen namespaces, not ambient implementation variables', () => {
  const scope = load();
  for (const name of ['Protocol', 'Windows', 'Discovery', 'Playback', 'Messages', 'Menus']) assert.ok(Object.isFrozen(scope[`IndependentPiP${name}`]), name);
  for (const name of ['opening', 'queues', 'listVideos', 'openTab', 'handleDrag']) assert.equal(name in scope, false, name);
});

test('router ignores unknown or foreign messages and invokes selection before returning', async () => {
  const scope = load();
  let listener, started = false;
  const chrome = { runtime: { id: 'own', getURL: path => `chrome-extension://own/${path}`, onMessage: { addListener: value => { listener = value; } } } };
  scope.IndependentPiPMessages.register({ chrome, windows: {}, discovery: {}, playback: { openTab: () => { started = true; return Promise.resolve({ ok: true }); } } });
  const sender = { id: 'own', url: 'chrome-extension://own/picker.html?source=1' };
  assert.equal(listener({ type: 'unknown' }, sender, () => {}), false);
  assert.equal(listener({ type: 'independent-pip:list', sourceTabId: 1 }, { ...sender, id: 'foreign' }, () => {}), false);
  let response;
  assert.equal(listener({ type: 'independent-pip:select', tabId: 1, videoId: '01234567-89ab-4def-8123-456789abcdef' }, sender, value => { response = value; }), true);
  assert.equal(started, true);
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(response.ok, true);
});

async function dragAtCorner(left, top, dx, dy) {
  const scope = load();
  const nonce = '01234567-89ab-4def-8123-456789abcdef';
  const gesture = 'fedcba98-7654-4321-8765-fedcba987654';
  const win = { id: 2, alwaysOnTop: true, left, top, width: 400, height: 220, tabs: [{ id: 2, openerTabId: 1 }] };
  const state = { 'pipWindow:1': { nonce, windowId: 2, sourceWindowId: 1, childTabId: 2, sourceTabId: 1 } };
  const chrome = {
    i18n,
    windows: {
      get: async () => ({ ...win }),
      async update(id, { left, top }) {
        assert.equal(id, win.id);
        if ((1920 - left) * (1080 - top) < 44000) {
          throw new Error('Invalid value for bounds. Bounds must be at least 50% within visible screen space.');
        }
        Object.assign(win, { left, top });
      },
    },
    storage: { session: { get: async () => state, set: async values => Object.assign(state, values) } },
  };
  const windows = scope.IndependentPiPWindows.create({ chrome });
  const sender = { frameId: 0, tab: { id: 1 } };
  await windows.dispatch({ type: 'independent-pip:drag-start', nonce, gesture }, sender);
  await windows.dispatch({
    type: 'independent-pip:drag-move', nonce, gesture, sequence: 1, dx, dy,
    workArea: [0, 0, 1920, 1080],
  }, sender);
  return [win.left, win.top];
}

test('an almost tangential drag advances along the corner without skipping legal bounds', async () => {
  const [left, top] = await dragAtCorner(1612, 937, 30, -15);
  assert.ok(left > 1612 && left < 1642 && top < 937 && top > 922, `${left},${top}`);
});

test('drag reaches the last legal pixel even when half the window is exactly on screen', async () => {
  assert.deepEqual(await dragAtCorner(1719, 860, 100, 0), [1720, 860]);
});

test('drag back from a native position with less than half visible recovers immediately', async () => {
  assert.deepEqual(await dragAtCorner(1800, 860, -20, 0), [1720, 860]);
});

test('action menus register settings and both video pickers only in the toolbar context', async () => {
  const scope = load();
  const items = [];
  const chrome = { i18n, runtime: { lastError: undefined }, contextMenus: { removeAll: callback => callback(), create: (item, callback) => { items.push(item); callback(); } } };
  scope.IndependentPiPMenus.install(chrome);
  assert.deepEqual(items.map(item => [item.id, item.title, [...item.contexts]]), [
    ['pip-settings', 'Настройки', ['action']], ['pip-picker', 'Выбор видео', ['action']], ['pip-player', 'Выбрать плеер на странице', ['action']],
  ]);
});

test('a replaced iframe does not hide an unchanged sibling video from the picker', async () => {
  const scope = load();
  const main = { frameId: 0, documentId: 'main' };
  const stable = { frameId: 2, documentId: 'stable' };
  const removed = { frameId: 3, documentId: 'removed' };
  const chrome = {
    i18n,
    tabs: { query: async () => [{ id: 1, url: 'https://example.test/' }] },
    permissions: { contains: async () => true },
    scripting: {
      async executeScript({ target, files }) {
        if (target.documentIds?.includes(removed.documentId)) throw new Error('No document with ID removed');
        if (files) return target.allFrames ? [main, stable, removed] : [main];
        if (!target.allFrames) return [{ ...main, result: { videos: [], issues: [], inaccessibleFrame: true } }];
        return [main, { ...stable, result: { host: 'player.example.test', videos: [{ id: 'video', playing: true }], issues: [] } }];
      },
    },
  };
  const discovery = scope.IndependentPiPDiscovery.create({ chrome, scripts: scope.IndependentPiPProtocol.scripts });
  const result = await discovery.listVideos(1);
  assert.equal(result.currentTab.videos[0]?.frameHost, 'player.example.test');
  assert.equal(result.currentTab.videos[0]?.frame.documentId, stable.documentId);
});
