import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';

const extensionFile = name => readFileSync(new URL(`../extension/${name}`, import.meta.url), 'utf8');
const workerSource = extensionFile('background/playback.js');
const sourceTab = { id: 1, windowId: 10 };
const otherTab = { id: 2, windowId: 10 };
const anotherWindowTab = { id: 3, windowId: 11 };
const attachedUrl = 'picker.html?source=1&popup=1';
const pickerUrl = 'chrome-extension://sample/picker.html?source=1';

function browser() {
  const active = new Map([[10, 1], [11, 3]]);
  const popups = new Map();
  const journal = {};
  const opened = [];
  const created = [];
  const popupFor = id => popups.get(id) ?? popups.get(undefined) ?? '';
  const chrome = {
    i18n: { getMessage: key => key },
    runtime: { getURL: path => `chrome-extension://sample/${path}` },
    storage: { session: {
      async get(key) { return { [key]: journal[key] }; },
      async set(value) { Object.assign(journal, value); },
      async remove(key) { delete journal[key]; },
    } },
    tabs: {
      async get(id) {
        const tab = [sourceTab, otherTab, anotherWindowTab].find(tab => tab.id === id);
        if (!tab) throw new Error('No tab with id');
        return { ...tab, active: active.get(tab.windowId) === id };
      },
      async query() { return []; },
      async create(details) { created.push({ ...details }); },
    },
    action: {
      async setBadgeText() {},
      async setTitle() {},
      async setPopup({ tabId, popup }) { popups.set(tabId, popup); },
      async openPopup({ windowId }) {
        const tabId = active.get(windowId);
        const url = popupFor(tabId);
        if (!url) throw new Error('Extension does not have a popup on the active tab');
        opened.push({ tabId, url });
      },
    },
  };
  return { chrome, active, popupFor, opened, created, journal };
}

function worker(chrome, read = async () => ({ directToolbar: true })) {
  const context = vm.createContext({});
  vm.runInContext(workerSource, context, { filename: 'background/playback.js' });
  const windows = { hasOpening: () => false, begin() {}, finish() {} };
  return context.IndependentPiPPlayback.create({ chrome, windows, scripts: [], settings: { read } });
}

test('changing the active tab inside openPopup cannot reveal the source chooser on another tab', async () => {
  const { chrome, active, popupFor, opened, created } = browser();
  const openPopup = chrome.action.openPopup;
  let unrelatedPopups;
  chrome.action.openPopup = options => {
    active.set(10, otherTab.id);
    unrelatedPopups = [popupFor(otherTab.id), popupFor(anotherWindowTab.id)];
    return openPopup(options);
  };
  const result = await worker(chrome).openPicker(sourceTab.id);
  assert.equal(result.mode, 'choose');
  assert.deepEqual(unrelatedPopups, ['', '']);
  assert.deepEqual(opened, []);
  assert.deepEqual(created, [{ windowId: sourceTab.windowId, url: pickerUrl }]);
  assert.equal(popupFor(sourceTab.id), '');
});

test('a replacement worker clears the temporary override left before openPopup finishes', async () => {
  const { chrome, popupFor, opened, created, journal } = browser();
  const openPopup = chrome.action.openPopup;
  let opening;
  const entered = new Promise(resolve => { opening = resolve; });
  chrome.action.openPopup = () => {
    opening();
    return new Promise(() => {}); // The interrupted worker never returns or reaches finally.
  };
  void worker(chrome).openPicker(sourceTab.id);
  await entered;
  assert.equal(popupFor(sourceTab.id), attachedUrl);
  assert.equal(popupFor(otherTab.id), '');

  chrome.action.openPopup = openPopup;
  const replacement = worker(chrome);
  await replacement.restoreToolbar();
  assert.equal(popupFor(sourceTab.id), '');
  assert.deepEqual(journal, {});
  await replacement.openPicker(sourceTab.id);
  assert.deepEqual(opened, [{ tabId: sourceTab.id, url: attachedUrl }]);
  assert.deepEqual(created, []);
  assert.equal(popupFor(sourceTab.id), '');
});

for (const [directToolbar, active] of [[true, true], [false, true], [true, false]]) {
  test(`cold toolbar transfers click before settings load (direct=${directToolbar}, active=${active})`, async () => {
    const { chrome, created } = browser();
    delete chrome.action.openPopup;
    let pageOpenings = 0;
    let duringClick = true;
    const injections = [];
    const page = vm.createContext({
      navigator: { userActivation: { isActive: false } },
      IndependentPiPSettings: { read: async () => ({ directToolbar }) },
      IndependentPiPOpen: () => {
        assert.equal(page.navigator.userActivation.isActive, true);
        pageOpenings++;
        return { ok: true, mode: 'document' };
      },
    });
    chrome.scripting = { async executeScript({ target, files }) {
      injections.push({ duringClick, tabId: target.tabId });
      page.navigator.userActivation.isActive = active;
      return [{ result: await vm.runInContext(extensionFile(files.at(-1)), page) }];
    } };
    const playback = worker(chrome, () => new Promise(() => {}));
    const result = playback.openToolbar(sourceTab);
    duringClick = false;
    const shouldOpen = directToolbar && active;
    assert.equal((await result).mode, shouldOpen ? 'document' : 'choose');
    assert.deepEqual(injections, [{ duringClick: true, tabId: sourceTab.id }]);
    assert.equal(pageOpenings, shouldOpen ? 1 : 0);
    assert.deepEqual(created, shouldOpen ? [] : [{ windowId: sourceTab.windowId, url: pickerUrl }]);
  });
}

test('explicit chooser mode does not inject, but the legacy playback command remains a direct toggle', async () => {
  const { chrome, opened } = browser();
  const context = vm.createContext({ IndependentPiPOpen: () => ({ ok: true, mode: 'closed' }) });
  let injections = 0;
  chrome.scripting = { async executeScript({ files }) {
    injections++;
    return [{ result: await vm.runInContext(extensionFile(files.at(-1)), context) }];
  } };
  let loadSettings;
  const playback = worker(chrome, () => new Promise(resolve => { loadSettings = resolve; }));
  playback.setDirectToolbar(false);
  loadSettings({ directToolbar: true }); // Read started before the settings change.
  await Promise.resolve();
  assert.equal((await playback.openToolbar(sourceTab)).mode, 'choose');
  assert.equal(injections, 0);
  assert.deepEqual(opened, [{ tabId: sourceTab.id, url: attachedUrl }]);
  assert.equal((await playback.openTab(sourceTab)).mode, 'closed');
});
